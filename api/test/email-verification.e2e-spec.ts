import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AuthService, FORGOT_PASSWORD_MESSAGE } from '../src/modules/auth/auth.service';
import { RealtimeGateway } from '../src/modules/realtime/realtime.gateway';
import { MailService } from '../src/modules/mail/mail.service';
import { PrismaService } from '../src/prisma/prisma.service';

const RUN = `mail${Date.now()}`;
const PASSWORD = 'password123';
const NEW_PASSWORD = 'a-brand-new-password';
const ORIGIN = 'http://localhost:3000';
let counter = 0;

const newUser = () => ({
  fullname: `Mail User ${++counter}`,
  email: `${RUN}-${counter}@test.dev`,
  gender: 'male',
  education: 'BS',
  country: 'PK',
  password: PASSWORD,
  acceptRules: true,
  confirmAge: true,
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Email verification and password reset (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let mail: MailService;
  let auth: AuthService;
  let http: ReturnType<typeof request>;
  let baseUrl: string;
  const sockets: Socket[] = [];
  const previousRequired = process.env.EMAIL_VERIFICATION_REQUIRED;

  beforeAll(async () => {
    process.env.EMAIL_VERIFICATION_REQUIRED = 'true';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    mail = app.get(MailService);
    auth = app.get(AuthService);
    const { port } = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
    http = request(baseUrl);
  });

  beforeEach(async () => {
    await prisma.rateLimit.deleteMany();
  });

  afterAll(async () => {
    sockets.forEach((socket) => socket.disconnect());
    await app.get(RealtimeGateway).drainHistoryWrites();
    await prisma.user.deleteMany({ where: { email: { startsWith: RUN } } });
    await app.close();
    if (previousRequired === undefined) delete process.env.EMAIL_VERIFICATION_REQUIRED;
    else process.env.EMAIL_VERIFICATION_REQUIRED = previousRequired;
  });

  /** Lets background email preparation and sending finish. */
  const settle = async () => {
    await auth.idle();
    await mail.flush();
  };

  const tokenFrom = (address: string) => {
    const message = mail.lastTo(address);
    const match = message?.text.match(/#token=([A-Za-z0-9_-]+)/);
    if (!match) throw new Error(`No link found in the email to ${address}`);
    return match[1];
  };

  async function register() {
    const user = newUser();
    await http.post('/api/v1/auth/register').send(user).expect(201);
    await settle();
    return user;
  }

  async function login(user: { email: string }, password = PASSWORD) {
    const res = await http.post('/api/v1/auth/login').send({ email: user.email, password });
    return {
      status: res.status,
      cookie: ((res.headers['set-cookie'] ?? []) as unknown as string[])[0]?.split(';')[0] ?? '',
    };
  }

  const verifiedAt = async (email: string) =>
    (await prisma.user.findUniqueOrThrow({ where: { email } })).emailVerifiedAt;

  describe('verification email', () => {
    it('is sent at registration with a one-time link in the URL fragment', async () => {
      const user = await register();
      const message = mail.lastTo(user.email);
      expect(message).toBeDefined();
      expect(message!.subject).toMatch(/confirm your email/i);
      expect(message!.text).toContain(`${ORIGIN}/verify-email#token=`);
      expect(message!.html).toContain(`${ORIGIN}/verify-email#token=`);
      expect(await verifiedAt(user.email)).toBeNull();
    });

    it('does not reveal the account name as HTML or in the subject line', async () => {
      const user = { ...newUser(), fullname: '<img src=x onerror=alert(1)> Evil' };
      await http.post('/api/v1/auth/register').send(user).expect(201);
      await settle();
      const message = mail.lastTo(user.email)!;
      expect(message.html).not.toContain('<img');
      expect(message.subject).not.toContain('Evil');
    });

    it('stores only a hash of the token', async () => {
      const user = await register();
      const token = tokenFrom(user.email);
      const rows = await prisma.emailToken.findMany({
        where: { user: { email: user.email } },
      });
      expect(rows).toHaveLength(1);
      expect(rows[0].tokenHash).toMatch(/^[a-f0-9]{64}$/);
      expect(rows[0].tokenHash).not.toContain(token);
    });

    it('verifies the email once; opening the link again is harmless', async () => {
      const user = await register();
      const token = tokenFrom(user.email);
      const first = await http.post('/api/v1/auth/verify-email').send({ token }).expect(200);
      expect(first.body.message).toMatch(/verified/i);
      expect(await verifiedAt(user.email)).not.toBeNull();
      const again = await http.post('/api/v1/auth/verify-email').send({ token }).expect(200);
      expect(again.body.message).toMatch(/already verified/i);
      const { cookie } = await login(user);
      const me = await http.get('/api/v1/auth/me').set('Cookie', cookie).expect(200);
      expect(me.body.emailVerifiedAt).toBeTruthy();
    });

    it('rejects malformed, unknown, expired and wrong-kind tokens', async () => {
      const user = await register();
      await http.post('/api/v1/auth/verify-email').send({}).expect(400);
      await http.post('/api/v1/auth/verify-email').send({ token: 'short' }).expect(400);
      await http
        .post('/api/v1/auth/verify-email')
        .send({ token: 'A'.repeat(43) })
        .expect(400);
      await http.post('/api/v1/auth/verify-email').send({ token: { $ne: 1 } }).expect(400);

      const token = tokenFrom(user.email);
      await prisma.emailToken.updateMany({
        where: { user: { email: user.email } },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const expired = await http.post('/api/v1/auth/verify-email').send({ token }).expect(400);
      expect(expired.body.message).toMatch(/invalid or has expired/i);
      expect(await verifiedAt(user.email)).toBeNull();

      // A password-reset link must not verify an email address.
      await http.post('/api/v1/auth/forgot-password').send({ email: user.email }).expect(200);
      await settle();
      const resetToken = tokenFrom(user.email);
      await http.post('/api/v1/auth/verify-email').send({ token: resetToken }).expect(400);
    });

    it('two simultaneous requests cannot both use the same link', async () => {
      const user = await register();
      const token = tokenFrom(user.email);
      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          http.post('/api/v1/auth/verify-email').send({ token }),
        ),
      );
      expect(results.every((r) => r.status === 200)).toBe(true);
      expect(
        await prisma.emailToken.count({
          where: { user: { email: user.email }, usedAt: { not: null } },
        }),
      ).toBe(1);
    });
  });

  describe('resend verification', () => {
    it('requires login and a trusted origin', async () => {
      await http.post('/api/v1/auth/resend-verification').set('Origin', ORIGIN).send({}).expect(401);
      const user = await register();
      const { cookie } = await login(user);
      // Wrong or missing Origin is refused even with a valid cookie.
      await http.post('/api/v1/auth/resend-verification').set('Cookie', cookie).send({}).expect(403);
      await http
        .post('/api/v1/auth/resend-verification')
        .set('Cookie', cookie)
        .set('Origin', 'https://evil.example')
        .send({})
        .expect(403);
    });

    it('sends a fresh link and invalidates the previous one', async () => {
      const user = await register();
      const oldToken = tokenFrom(user.email);
      const { cookie } = await login(user);
      await http
        .post('/api/v1/auth/resend-verification')
        .set('Cookie', cookie)
        .set('Origin', ORIGIN)
        .send({})
        .expect(200);
      await settle();
      const newToken = tokenFrom(user.email);
      expect(newToken).not.toBe(oldToken);
      await http.post('/api/v1/auth/verify-email').send({ token: oldToken }).expect(400);
      await http.post('/api/v1/auth/verify-email').send({ token: newToken }).expect(200);
    });

    it('does nothing for an already verified account', async () => {
      const user = await register();
      await http.post('/api/v1/auth/verify-email').send({ token: tokenFrom(user.email) }).expect(200);
      const { cookie } = await login(user);
      const before = mail.outbox.length;
      const res = await http
        .post('/api/v1/auth/resend-verification')
        .set('Cookie', cookie)
        .set('Origin', ORIGIN)
        .send({})
        .expect(200);
      await settle();
      expect(res.body.message).toMatch(/already verified/i);
      expect(mail.outbox.length).toBe(before);
    });

    it('allows only a few emails per hour', async () => {
      const user = await register();
      const { cookie } = await login(user);
      const statuses: number[] = [];
      for (let i = 0; i < 4; i += 1) {
        const res = await http
          .post('/api/v1/auth/resend-verification')
          .set('Cookie', cookie)
          .set('Origin', ORIGIN)
          .send({});
        statuses.push(res.status);
      }
      expect(statuses).toEqual([200, 200, 200, 429]);
    });
  });

  describe('forgot and reset password', () => {
    it('answers the same way whether or not the account exists', async () => {
      const user = await register();
      const before = mail.outbox.length;
      const known = await http.post('/api/v1/auth/forgot-password').send({ email: user.email }).expect(200);
      const unknown = await http
        .post('/api/v1/auth/forgot-password')
        .send({ email: `${RUN}-nobody@test.dev` })
        .expect(200);
      await settle();
      expect(known.body).toEqual({ message: FORGOT_PASSWORD_MESSAGE });
      expect(unknown.body).toEqual(known.body);
      // Only the real account received an email.
      expect(mail.outbox.length).toBe(before + 1);
      expect(mail.lastTo(`${RUN}-nobody@test.dev`)).toBeUndefined();
      expect(mail.lastTo(user.email)!.subject).toMatch(/reset your/i);
    });

    it('treats the email case-insensitively and rejects invalid input', async () => {
      const user = await register();
      await http
        .post('/api/v1/auth/forgot-password')
        .send({ email: user.email.toUpperCase() })
        .expect(200);
      await settle();
      expect(mail.lastTo(user.email)!.subject).toMatch(/reset your/i);
      await http.post('/api/v1/auth/forgot-password').send({ email: 'not-an-email' }).expect(400);
      await http.post('/api/v1/auth/forgot-password').send({}).expect(400);
    });

    it('caps reset emails per account per hour without telling the requester', async () => {
      const user = await register();
      const before = mail.outbox.length;
      for (let i = 0; i < 5; i += 1) {
        await http.post('/api/v1/auth/forgot-password').send({ email: user.email }).expect(200);
        await settle();
      }
      expect(mail.outbox.length - before).toBe(3);
    });

    it('resets the password once, ends old sessions and verifies the email', async () => {
      const user = await register();
      const old = await login(user);
      expect(old.status).toBe(200);
      await http.get('/api/v1/auth/me').set('Cookie', old.cookie).expect(200);

      await http.post('/api/v1/auth/forgot-password').send({ email: user.email }).expect(200);
      await settle();
      const token = tokenFrom(user.email);
      // The cookie is only rejected if it was issued before the reset second.
      await sleep(1100);

      await http.post('/api/v1/auth/reset-password').send({ token, password: 'short' }).expect(400);
      const done = await http
        .post('/api/v1/auth/reset-password')
        .send({ token, password: NEW_PASSWORD })
        .expect(200);
      expect(done.body.message).toMatch(/password has been changed/i);

      // The same link cannot be used again.
      await http
        .post('/api/v1/auth/reset-password')
        .send({ token, password: 'another-password-1' })
        .expect(400);

      // Old password and old session no longer work; the new password does.
      expect((await login(user, PASSWORD)).status).toBe(401);
      await http.get('/api/v1/auth/me').set('Cookie', old.cookie).expect(401);
      const fresh = await login(user, NEW_PASSWORD);
      expect(fresh.status).toBe(200);
      await http.get('/api/v1/auth/me').set('Cookie', fresh.cookie).expect(200);

      // Clicking an emailed link proves ownership of the address.
      expect(await verifiedAt(user.email)).not.toBeNull();
    });

    it('a newer reset link replaces the older one', async () => {
      const user = await register();
      await http.post('/api/v1/auth/forgot-password').send({ email: user.email }).expect(200);
      await settle();
      const first = tokenFrom(user.email);
      await http.post('/api/v1/auth/forgot-password').send({ email: user.email }).expect(200);
      await settle();
      const second = tokenFrom(user.email);
      expect(second).not.toBe(first);
      await http
        .post('/api/v1/auth/reset-password')
        .send({ token: first, password: NEW_PASSWORD })
        .expect(400);
      await http
        .post('/api/v1/auth/reset-password')
        .send({ token: second, password: NEW_PASSWORD })
        .expect(200);
    });

    it('rejects an expired link and a verification link', async () => {
      const user = await register();
      const verifyToken = tokenFrom(user.email);
      await http
        .post('/api/v1/auth/reset-password')
        .send({ token: verifyToken, password: NEW_PASSWORD })
        .expect(400);

      await http.post('/api/v1/auth/forgot-password').send({ email: user.email }).expect(200);
      await settle();
      const token = tokenFrom(user.email);
      await prisma.emailToken.updateMany({
        where: { user: { email: user.email }, kind: 'RESET_PASSWORD' },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      await http
        .post('/api/v1/auth/reset-password')
        .send({ token, password: NEW_PASSWORD })
        .expect(400);
      expect((await login(user, PASSWORD)).status).toBe(200);
    });
  });

  describe('debates need a verified email', () => {
    const connect = (cookie: string) =>
      new Promise<Socket>((resolve, reject) => {
        const s = io(baseUrl, {
          extraHeaders: { Cookie: cookie },
          transports: ['websocket'],
          reconnection: false,
        });
        sockets.push(s);
        s.on('connect', () => resolve(s));
        s.on('connect_error', reject);
      });

    const once = <T = unknown>(s: Socket, event: string, ms = 4000) =>
      new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timeout waiting for "${event}"`)), ms);
        s.once(event, (data: T) => {
          clearTimeout(timer);
          resolve(data);
        });
      });

    it('refuses matchmaking until the email is verified', async () => {
      const user = await register();
      const { cookie } = await login(user);
      const socket = await connect(cookie);

      const refused = once(socket, 'email-verification-required');
      socket.emit('find-partner');
      await refused;

      await http.post('/api/v1/auth/verify-email').send({ token: tokenFrom(user.email) }).expect(200);
      const waiting = once(socket, 'waiting');
      socket.emit('find-partner');
      await waiting;
      socket.emit('leave');
    });

    it('can be switched off for local development', async () => {
      const user = await register();
      const { cookie } = await login(user);
      const socket = await connect(cookie);
      process.env.EMAIL_VERIFICATION_REQUIRED = 'false';
      try {
        const waiting = once(socket, 'waiting');
        socket.emit('find-partner');
        await waiting;
        socket.emit('leave');
      } finally {
        process.env.EMAIL_VERIFICATION_REQUIRED = 'true';
      }
    });

    it('a password reset disconnects live sockets of the old session', async () => {
      const user = await register();
      const { cookie } = await login(user);
      const socket = await connect(cookie);
      await http.post('/api/v1/auth/forgot-password').send({ email: user.email }).expect(200);
      await settle();
      const revoked = once(socket, 'session-revoked');
      const closed = once(socket, 'disconnect');
      await http
        .post('/api/v1/auth/reset-password')
        .send({ token: tokenFrom(user.email), password: NEW_PASSWORD })
        .expect(200);
      await revoked;
      await closed;
    });
  });
});
