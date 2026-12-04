import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  OnModuleDestroy,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { RateLimitService } from '../../common/rate-limit/rate-limit.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AccountAccessService, assertActive } from '../access/account-access.service';
import { MailService } from '../mail/mail.service';
import { AcceptRulesDto } from './dto/accept-rules.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { EmailTokenService } from './email-token.service';
import { emailVerificationRequired } from './email-verification.policy';

const publicUserSelect = {
  role: true,
  id: true,
  fullname: true,
  email: true,
  gender: true,
  education: true,
  country: true,
  acceptedRulesAt: true,
  ageConfirmedAt: true,
  emailVerifiedAt: true,
} as const;

export const FORGOT_PASSWORD_MESSAGE =
  'If an account exists for that email, we sent a link to reset the password.';
export const EMAIL_UNAVAILABLE_MESSAGE =
  'Email is not available on this platform yet, so this cannot be done right now. Please contact support.';
const EMAIL_LIMIT_PER_HOUR = 3;

function isPrismaError(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === code
  );
}

@Injectable()
export class AuthService implements OnModuleDestroy {
  private readonly logger = new Logger(AuthService.name);
  private readonly background = new Set<Promise<unknown>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly access: AccountAccessService,
    private readonly tokens: EmailTokenService,
    private readonly mail: MailService,
    private readonly limits: RateLimitService,
    private readonly config: ConfigService
  ) {}

  /** Waits for emails that are being prepared in the background (shutdown and tests). */
  async idle(): Promise<void> {
    while (this.background.size) await Promise.allSettled([...this.background]);
  }

  async onModuleDestroy() {
    await this.idle();
  }

  /**
   * Tells the frontend whether to ask for email verification. False when the
   * platform runs with verification switched off (see EMAIL_VERIFICATION_REQUIRED).
   */
  private withEmailState<T extends object>(user: T) {
    return { ...user, emailVerificationRequired: emailVerificationRequired() };
  }

  /**
   * Runs email preparation after the response is sent: HTTP answers then take
   * the same time whether or not an account exists, and never wait for SMTP.
   */
  private inBackground(label: string, job: () => Promise<void>) {
    const running = job()
      .catch(() => this.logger.error(`Could not prepare the ${label} email.`))
      .finally(() => this.background.delete(running));
    this.background.add(running);
  }

  private linkFor(path: 'verify-email' | 'reset-password', token: string) {
    const origin = (this.config.get<string>('CLIENT_URL') ?? 'http://localhost:3000').replace(/\/$/, '');
    // The token goes in the URL fragment: browsers never send it to servers, logs or other sites.
    return `${origin}/${path}#token=${token}`;
  }

  private async sendVerificationEmail(user: { id: number; email: string; fullname: string }) {
    const token = await this.tokens.issue(user.id, 'VERIFY_EMAIL');
    this.mail.queueVerification(user.email, user.fullname, this.linkFor('verify-email', token));
  }

  async register(dto: RegisterDto) {
    // dto is already trimmed, lower-cased (email) and validated
    const { fullname, email, gender, education, country } = dto;
    const password = await bcrypt.hash(dto.password, 10);

    try {
      // the DTO guarantees acceptRules and confirmAge are true
      const now = new Date();
      const created = await this.prisma.user.create({
        select: { id: true, email: true, fullname: true },
        data: {
          fullname,
          email,
          gender,
          education,
          country,
          password,
          acceptedRulesAt: now,
          ageConfirmedAt: now,
        },
      });

      const verificationEmailSent = this.mail.enabled;
      if (verificationEmailSent) {
        this.inBackground('verification', () => this.sendVerificationEmail(created));
      }
      return { message: 'Account created successfully!', verificationEmailSent };
    } catch (error) {
      // unique constraint on email: an expected outcome, not a server error
      if (isPrismaError(error, 'P2002')) {
        throw new ConflictException('Email already exists!');
      }

      console.error('Register error:', error);
      throw new InternalServerErrorException('Something went wrong!');
    }
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    const valid = user
      ? await bcrypt.compare(dto.password, user.password)
      : false;

    if (!user || !valid) {
      throw new UnauthorizedException('Invalid email or password!');
    }

    assertActive(user);
    const accessToken = await this.jwtService.signAsync({ id: user.id, jti: randomUUID() });

    return {
      accessToken,
      user: await this.me(user.id),
    };
  }

  async issueSocketTicket(userId: number, token: string): Promise<string> {
    const { exp, iat } = this.jwtService.decode<{ exp: number; iat?: number }>(token);
    // The parent login session is checked again by Socket.IO and per packet.
    // No raw access token is returned to browser JavaScript.
    return this.jwtService.signAsync({
      id: userId,
      kind: 'socket-ticket',
      sessionHash: this.access.tokenHash(token),
      sessionExp: exp,
      sessionIat: iat,
      jti: randomUUID(),
    }, { expiresIn: '30s' });
  }

  async logout(token: string | undefined): Promise<void> {
    if (!token) return;
    let payload: { id: number; exp?: number };
    try {
      payload = await this.jwtService.verifyAsync<{ id: number; exp?: number }>(token);
    } catch {
      // Idempotent logout: invalid or expired cookies are simply cleared.
      return;
    }
    if (!Number.isInteger(payload.id) || !payload.exp) return;
    await this.access.revokeToken(payload.id, token, new Date(payload.exp * 1000));
  }

  async me(userId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: publicUserSelect,
    });

    if (!user) {
      throw new UnauthorizedException('User not found!');
    }

    const warning = await this.prisma.moderationAction.findFirst({
      where: { targetId: userId, kind: 'WARN' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { createdAt: true },
    });
    return this.withEmailState({ ...user, lastWarningAt: warning?.createdAt ?? null });
  }

  /** For accounts created before the rules existed (or any future rules update). */
  async acceptRules(userId: number, _dto: AcceptRulesDto) {
    const now = new Date();
    try {
      return this.withEmailState(await this.prisma.user.update({
        where: { id: userId },
        data: { acceptedRulesAt: now, ageConfirmedAt: now },
        select: publicUserSelect,
      }));
    } catch (error) {
      if (isPrismaError(error, 'P2025')) {
        throw new UnauthorizedException('User not found!');
      }

      console.error('Accept rules error:', error);
      throw new InternalServerErrorException('Something went wrong!');
    }
  }

  async updateMe(userId: number, dto: UpdateProfileDto) {
    try {
      return this.withEmailState(await this.prisma.user.update({
        where: { id: userId },
        data: {
          fullname: dto.fullname,
          gender: dto.gender,
          education: dto.education,
          country: dto.country,
        },
        select: publicUserSelect,
      }));
    } catch (error) {
      // record not found: the account was deleted while the token was valid
      if (isPrismaError(error, 'P2025')) {
        throw new UnauthorizedException('User not found!');
      }

      console.error('Update profile error:', error);
      throw new InternalServerErrorException('Something went wrong!');
    }
  }

  async verifyEmail(dto: VerifyEmailDto) {
    try {
      // One transaction: a parallel request using the same link must never see
      // "link used" while the account is still unverified.
      await this.prisma.$transaction(async (tx) => {
        const { userId } = await this.tokens.consume(dto.token, 'VERIFY_EMAIL', tx);
        await tx.user.updateMany({
          where: { id: userId, emailVerifiedAt: null },
          data: { emailVerifiedAt: new Date() },
        });
      });
      return { message: 'Your email has been verified.' };
    } catch (error) {
      // Opening the same link twice (or in a second tab) is harmless.
      if (
        error instanceof BadRequestException &&
        (await this.tokens.isUsedVerificationLinkOfVerifiedUser(dto.token))
      ) {
        return { message: 'Your email is already verified.' };
      }
      throw error;
    }
  }

  async resendVerification(userId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, fullname: true, emailVerifiedAt: true },
    });
    if (!user) throw new UnauthorizedException('User not found!');
    if (user.emailVerifiedAt) return { message: 'Your email is already verified.' };
    if (!this.mail.enabled) throw new ServiceUnavailableException(EMAIL_UNAVAILABLE_MESSAGE);
    const allowed = await this.limits.allow(
      'mail:verify', String(user.id), EMAIL_LIMIT_PER_HOUR, 60 * 60 * 1000
    );
    if (!allowed) {
      throw new HttpException(
        'Too many emails requested. Please try again in an hour.', 429
      );
    }
    this.inBackground('verification', () => this.sendVerificationEmail(user));
    return { message: 'Verification email sent. Please check your inbox.' };
  }

  /** Always answers the same way, so nobody can find out which emails are registered. */
  forgotPassword(email: string) {
    // Same answer for every address, so "not available" does not reveal accounts either.
    if (!this.mail.enabled) throw new ServiceUnavailableException(EMAIL_UNAVAILABLE_MESSAGE);
    this.inBackground('password reset', async () => {
      const user = await this.prisma.user.findUnique({
        where: { email },
        select: { id: true, email: true, fullname: true },
      });
      if (!user) return;
      const allowed = await this.limits.allow(
        'mail:reset', email, EMAIL_LIMIT_PER_HOUR, 60 * 60 * 1000
      );
      if (!allowed) return;
      const token = await this.tokens.issue(user.id, 'RESET_PASSWORD');
      this.mail.queuePasswordReset(user.email, user.fullname, this.linkFor('reset-password', token));
    });
    return { message: FORGOT_PASSWORD_MESSAGE };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const { userId } = await this.tokens.consume(dto.token, 'RESET_PASSWORD');
    const password = await bcrypt.hash(dto.password, 10);
    const now = new Date();
    try {
      await this.prisma.$transaction([
        // Sessions issued before this moment stop working (see AccountAccessService.requireActive).
        this.prisma.user.update({
          where: { id: userId },
          data: { password, passwordChangedAt: now },
        }),
        // Clicking a link sent to the address proves the user owns it.
        this.prisma.user.updateMany({
          where: { id: userId, emailVerifiedAt: null },
          data: { emailVerifiedAt: now },
        }),
        this.prisma.emailToken.deleteMany({ where: { userId, kind: 'RESET_PASSWORD' } }),
      ]);
    } catch (error) {
      this.logger.error('Reset password error.');
      throw new InternalServerErrorException('Something went wrong!');
    }
    // Disconnect live sockets of the old sessions straight away.
    this.access.events.emit('sessions-revoked', { userId });
    return { message: 'Your password has been changed. Please log in.' };
  }
}
