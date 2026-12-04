import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { EmailTokenKind } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';

export const VERIFY_EMAIL_TTL_MS = 24 * 60 * 60 * 1000;
export const RESET_PASSWORD_TTL_MS = 60 * 60 * 1000;
export const INVALID_LINK_MESSAGE = 'This link is invalid or has expired.';

const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

/**
 * One-time email links. The raw token only exists in the email; the database
 * stores its SHA-256 hash, and a link can be used once.
 */
@Injectable()
export class EmailTokenService {
  constructor(private readonly prisma: PrismaService) {}

  /** Creates a link token and invalidates the user's earlier unused tokens of the same kind. */
  async issue(userId: number, kind: EmailTokenKind): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const ttl = kind === 'VERIFY_EMAIL' ? VERIFY_EMAIL_TTL_MS : RESET_PASSWORD_TTL_MS;
    await this.prisma.$transaction([
      this.prisma.emailToken.deleteMany({ where: { userId, kind, usedAt: null } }),
      this.prisma.emailToken.create({
        data: { tokenHash: hashToken(token), userId, kind, expiresAt: new Date(Date.now() + ttl) },
      }),
      // Housekeeping: rows that expired more than a day ago are useless.
      this.prisma.emailToken.deleteMany({
        where: { expiresAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
      }),
    ]);
    return token;
  }

  /** Marks a valid, unused, unexpired token as used. Atomic: two requests cannot both succeed. */
  async consume(
    token: string,
    kind: EmailTokenKind,
    db: Pick<PrismaService, 'emailToken'> = this.prisma
  ): Promise<{ userId: number }> {
    const tokenHash = hashToken(token);
    const now = new Date();
    const result = await db.emailToken.updateMany({
      where: { tokenHash, kind, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (result.count !== 1) throw new BadRequestException(INVALID_LINK_MESSAGE);
    const row = await db.emailToken.findUniqueOrThrow({
      where: { tokenHash },
      select: { userId: true },
    });
    return { userId: row.userId };
  }

  /** True when this verification link was already used and the account is verified. */
  async isUsedVerificationLinkOfVerifiedUser(token: string): Promise<boolean> {
    const row = await this.prisma.emailToken.findUnique({
      where: { tokenHash: hashToken(token) },
      select: { kind: true, usedAt: true, user: { select: { emailVerifiedAt: true } } },
    });
    return !!row && row.kind === 'VERIFY_EMAIL' && !!row.usedAt && !!row.user.emailVerifiedAt;
  }
}
