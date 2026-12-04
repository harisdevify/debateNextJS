import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../src/app.setup';
import { AuthService } from '../src/modules/auth/auth.service';
import { MailService } from '../src/modules/mail/mail.service';
import { PrismaService } from '../src/prisma/prisma.service';

const RUN = `nomail${Date.now()}`;
const ORIGIN = 'http://localhost:3000';

describe('Platform running with email off (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let mail: MailService;
  let auth: AuthService;
  const previous = {
    transport: process.env.MAIL_TRANSPORT,
    required: process.env.EMAIL_VERIFICATION_REQUIRED,
  };

  beforeAll(async () => {
    process.env.MAIL_TRANSPORT = 'disabled';
    process.env.EMAIL_VERIFICATION_REQUIRED = 'false';
    // The app is loaded after the variables are set because ConfigModule reads them at import time.
    const { AppModule } = await import('../src/app.module');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    mail = app.get(MailService);
    auth = app.get(AuthService);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { startsWith: RUN } } });
    await app.close();
    for (const [key, value] of [
      ['MAIL_TRANSPORT', previous.transport],
      ['EMAIL_VERIFICATION_REQUIRED', previous.required],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  beforeEach(async () => {
    await prisma.rateLimit.deleteMany();
  });

  const body = {
    fullname: 'No Mail User',
    email: `${RUN}@test.dev`,
    gender: 'male',
    education: 'BS',
    country: 'PK',
    password: 'password123',
    acceptRules: true,
    confirmAge: true,
  };

  it('registers, logs in and reports that verification is not required', async () => {
    expect(mail.enabled).toBe(false);
    const created = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .set('Origin', ORIGIN)
      .send(body)
      .expect(201);
    expect(created.body.verificationEmailSent).toBe(false);
    await auth.idle();
    expect(mail.outbox).toHaveLength(0);

    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: body.email, password: body.password })
      .expect(200);
    const cookie = login.headers['set-cookie'];
    const me = await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', cookie).expect(200);
    expect(me.body.emailVerificationRequired).toBe(false);
    expect(me.body.emailVerifiedAt).toBeNull();

    await request(app.getHttpServer())
      .post('/api/v1/auth/resend-verification')
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .send({})
      .expect(503);
  });

  it('answers 503 for password reset requests, whatever the address', async () => {
    for (const email of [body.email, `${RUN}-unknown@test.dev`]) {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/forgot-password')
        .set('Origin', ORIGIN)
        .send({ email })
        .expect(503);
      expect(res.body.message).toMatch(/not available/i);
    }
    expect(mail.outbox).toHaveLength(0);
  });
});
