import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';
import {
  resetPasswordContent,
  verifyEmailContent,
  type EmailContent,
} from './mail.templates';

export interface SentMail extends EmailContent {
  to: string;
}

/** Keep the in-memory test outbox from growing without bound. */
const MAX_OUTBOX = 200;

/**
 * Sends account emails over SMTP (Brevo, Resend, Postmark, Mailpit, ...).
 *
 * - MAIL_TRANSPORT=memory keeps messages in `outbox` (automated tests only).
 * - Without MAIL_HOST in development it talks to Mailpit on localhost:1025.
 * - Sending never throws into request handlers: callers use `queue()`, which
 *   runs in the background and logs a failure without the link or the address.
 */
@Injectable()
export class MailService implements OnModuleDestroy {
  private readonly logger = new Logger(MailService.name);
  private readonly transport: Transporter;
  private readonly from: string;
  private readonly pending = new Set<Promise<unknown>>();
  /** Only filled when MAIL_TRANSPORT=memory. */
  readonly outbox: SentMail[] = [];
  private readonly memory: boolean;
  /**
   * False when the platform runs without email: MAIL_TRANSPORT=disabled, or
   * production without MAIL_HOST. Nothing is sent and email-based features
   * (verification, password reset) answer "not available".
   */
  readonly enabled: boolean;

  constructor(config: ConfigService) {
    const transportName = String(config.get('MAIL_TRANSPORT') ?? '').trim().toLowerCase();
    this.memory = transportName === 'memory';
    this.from = String(config.get('MAIL_FROM') ?? '').trim() || 'Debate <no-reply@localhost>';
    const production = String(config.get('NODE_ENV') ?? process.env.NODE_ENV) === 'production';
    this.enabled =
      transportName !== 'disabled' &&
      (this.memory || !!String(config.get('MAIL_HOST') ?? '').trim() || !production);

    if (!this.enabled) {
      this.logger.warn(
        'Email is OFF: no verification or password-reset emails will be sent. ' +
          'Set the MAIL_* variables to turn it on (docs/email-verification-password-reset.md).'
      );
      this.transport = createTransport({ jsonTransport: true });
      return;
    }

    if (this.memory) {
      this.transport = createTransport({ jsonTransport: true });
      return;
    }

    const host = String(config.get('MAIL_HOST') ?? '').trim() || 'localhost';
    const port = Number(config.get('MAIL_PORT') ?? 0) || (config.get('MAIL_HOST') ? 587 : 1025);
    const user = String(config.get('MAIL_USER') ?? '').trim();
    const pass = String(config.get('MAIL_PASS') ?? '');
    this.transport = createTransport({
      host,
      port,
      // Port 465 is implicit TLS; 587/2525 upgrade with STARTTLS, which we require when logging in.
      secure: port === 465,
      requireTLS: !!user && port !== 465,
      auth: user ? { user, pass } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }

  /** Sends one message; rejects if the SMTP server refuses it. */
  async send(to: string, content: EmailContent): Promise<void> {
    await this.transport.sendMail({
      from: this.from,
      to,
      subject: content.subject,
      text: content.text,
      html: content.html,
    });
    if (this.memory) {
      this.outbox.push({ to, ...content });
      if (this.outbox.length > MAX_OUTBOX) this.outbox.shift();
    }
  }

  /**
   * Fire-and-forget send. Responses to users must not depend on how fast the
   * mail server answers (and must not reveal whether an account exists).
   */
  queue(kind: 'verify-email' | 'reset-password', to: string, content: EmailContent): void {
    if (!this.enabled) return;
    const job = this.send(to, content)
      .catch((error: unknown) => {
        const code = (error as { code?: string })?.code ?? 'UNKNOWN';
        this.logger.error(`Could not send ${kind} email (${code}). Check the MAIL_* settings.`);
      })
      .finally(() => this.pending.delete(job));
    this.pending.add(job);
  }

  queueVerification(to: string, fullname: string, url: string): void {
    this.queue('verify-email', to, verifyEmailContent(fullname, url));
  }

  queuePasswordReset(to: string, fullname: string, url: string): void {
    this.queue('reset-password', to, resetPasswordContent(fullname, url));
  }

  /** Waits for queued emails (graceful shutdown and tests). */
  async flush(): Promise<void> {
    while (this.pending.size) await Promise.allSettled([...this.pending]);
  }

  /** Newest message sent to this address (memory transport only). */
  lastTo(address: string): SentMail | undefined {
    return [...this.outbox].reverse().find((mail) => mail.to === address);
  }

  async onModuleDestroy() {
    await this.flush();
    this.transport.close();
  }
}
