import { AccountAccessService } from '../../access/account-access.service';
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';

interface TokenPayload {
  id: number;
  exp: number;
  iat?: number;
  kind?: string;
}
type AuthenticatedRequest = Request & { user?: { id: number } };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwtService: JwtService, private readonly access: AccountAccessService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = request.cookies?.accessToken as string | undefined;
    if (!token) throw new UnauthorizedException('Not authenticated');
    let issuedAt: number | undefined;
    try {
      const payload = await this.jwtService.verifyAsync<TokenPayload>(token);
      if (!Number.isInteger(payload.id) || !Number.isSafeInteger(payload.exp) || payload.kind)
        throw new Error('Invalid token subject');
      await this.access.requireValidToken(token);
      request.user = { id: payload.id };
      issuedAt = payload.iat;
    } catch {
      throw new UnauthorizedException('Not authenticated');
    }
    await this.access.requireActive(request.user!.id);
    await this.access.requireSessionCurrent(request.user!.id, issuedAt);
    return true;
  }
}

