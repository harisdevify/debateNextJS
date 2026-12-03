import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';

export type AccountState = { status: string; suspendedUntil: Date | null };
export function effectiveStatus(user: AccountState, now = Date.now()) {
  if (
    user.status === 'SUSPENDED' &&
    user.suspendedUntil &&
    user.suspendedUntil.getTime() <= now
  )
    return 'ACTIVE';
  return user.status;
}
export function assertActive(user: AccountState) {
  const status = effectiveStatus(user);
  if (status === 'BANNED')
    throw new ForbiddenException('This account is banned.');
  if (status === 'SUSPENDED')
    throw new ForbiddenException(
      `This account is suspended${user.suspendedUntil ? ` until ${user.suspendedUntil.toISOString()}` : ''}.`
    );
}
@Injectable()
export class AccountAccessService {
  readonly events = new EventEmitter();
  constructor(private readonly prisma: PrismaService) {}
  tokenHash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  async requireValidTokenHash(tokenHash: string): Promise<void> {
    const revoked = await this.prisma.revokedToken.findUnique({
      where: { tokenHash },
      select: { tokenHash: true },
    });
    if (revoked) throw new UnauthorizedException('Session has ended.');
  }

  async requireValidToken(token: string): Promise<void> {
    await this.requireValidTokenHash(this.tokenHash(token));
  }

  async revokeToken(userId: number, token: string, expiresAt: Date): Promise<void> {
    const tokenHash = this.tokenHash(token);
    await this.prisma.revokedToken.upsert({
      where: { tokenHash },
      create: { tokenHash, userId, expiresAt },
      update: {},
    });
    // Local sockets are disconnected immediately; other instances reject
    // the token on their next packet or handshake.
    this.events.emit('session-revoked', { userId, tokenHash });
  }

  async requireActive(id: number) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, role: true, status: true, suspendedUntil: true },
    });
    if (!user) throw new UnauthorizedException('Account not found.');
    assertActive(user);
    return user;
  }

  /**
   * A password reset ends every login session issued before it, so a stolen
   * cookie stops working. `sessionIssuedAt` is the session JWT `iat` in seconds.
   * Compared per whole second so a login right after the reset still works.
   */
  async requireSessionCurrent(userId: number, sessionIssuedAt: number | undefined) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordChangedAt: true },
    });
    if (!user) throw new UnauthorizedException('Account not found.');
    if (
      user.passwordChangedAt &&
      (sessionIssuedAt === undefined ||
        sessionIssuedAt < Math.floor(user.passwordChangedAt.getTime() / 1000))
    ) {
      throw new UnauthorizedException('Session has ended.');
    }
  }
}
