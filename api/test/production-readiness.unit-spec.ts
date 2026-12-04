import { ServiceUnavailableException } from '@nestjs/common';
import { validateEnv } from '../src/config/env.validation';
import { HealthController } from '../src/modules/health/health.controller';
import type { PrismaService } from '../src/prisma/prisma.service';

const valid = {
  DATABASE_URL: 'postgresql://localhost:5432/debate',
  JWT_SECRET: 'production-secret-with-at-least-thirty-two-characters',
  CLIENT_URL: 'https://debate.example.com',
  NODE_ENV: 'production',
  PORT: 8800,
  MAIL_HOST: 'smtp-relay.brevo.com',
  MAIL_PORT: 587,
  MAIL_USER: 'smtp-login@example.com',
  MAIL_PASS: 'smtp-key-from-provider',
  MAIL_FROM: 'Debate <no-reply@debate.example.com>',
};

describe('production environment hardening', () => {
  it('accepts a valid HTTPS frontend origin and strongly configured JWT', () => {
    expect(() => validateEnv(valid)).not.toThrow();
  });

  it.each([
    [{ ...valid, CLIENT_URL: 'http://debate.example.com' }, 'HTTPS'],
    [{ ...valid, CLIENT_URL: 'https://debate.example.com/path' }, 'single HTTP(S) origin'],
    [{ ...valid, CLIENT_URL: 'https://user:pass@debate.example.com' }, 'single HTTP(S) origin'],
    [{ ...valid, CLIENT_URL: '' }, 'required'],
    [{ ...valid, JWT_SECRET: 'replace-with-a-long-random-secret-at-least-32-characters' }, 'placeholder'],
    [{ ...valid, PORT: '8800.5' }, 'integer'],
    [{ ...valid, PORT: '65536' }, 'integer'],
    [{ ...valid, TURN_URLS: 'turn:relay.example.com:3478' }, 'together'],
    [{ ...valid, MAIL_HOST: '' }, 'MAIL_HOST is required'],
    [{ ...valid, MAIL_PASS: undefined }, 'MAIL_PASS is required'],
    [{ ...valid, MAIL_FROM: 'not an address' }, 'MAIL_FROM'],
    [{ ...valid, MAIL_PORT: '99999' }, 'MAIL_PORT'],
    [{ ...valid, MAIL_TRANSPORT: 'memory' }, 'tests only'],
    [{ ...valid, MAIL_TRANSPORT: 'pigeon' }, 'MAIL_TRANSPORT'],
    [{ ...valid, MAIL_TRANSPORT: 'disabled' }, 'needs EMAIL_VERIFICATION_REQUIRED=false'],
    [{ ...valid, EMAIL_VERIFICATION_REQUIRED: 'false', MAIL_PASS: '' }, 'MAIL_PASS is required'],
    [{ ...valid, EMAIL_VERIFICATION_REQUIRED: 'maybe' }, 'EMAIL_VERIFICATION_REQUIRED'],
  ])('rejects unsafe production configuration', (config, phrase) => {
    expect(() => validateEnv(config)).toThrow(phrase);
  });

  it('allows production with email switched off and no MAIL settings', () => {
    const { MAIL_HOST, MAIL_USER, MAIL_PASS, MAIL_FROM, ...rest } = valid as Record<string, unknown>;
    void MAIL_HOST; void MAIL_USER; void MAIL_PASS; void MAIL_FROM;
    expect(() => validateEnv({ ...rest, EMAIL_VERIFICATION_REQUIRED: 'false' })).not.toThrow();
    expect(() =>
      validateEnv({ ...rest, EMAIL_VERIFICATION_REQUIRED: 'false', MAIL_TRANSPORT: 'disabled' })
    ).not.toThrow();
  });

  it('allows local HTTP development without requiring TURN', () => {
    expect(() => validateEnv({
      ...valid, NODE_ENV: 'development', CLIENT_URL: 'http://localhost:3000',
    })).not.toThrow();
  });

  it('allows development without SMTP and without verification (Mailpit or tests)', () => {
    expect(() => validateEnv({
      DATABASE_URL: valid.DATABASE_URL,
      JWT_SECRET: valid.JWT_SECRET,
      CLIENT_URL: 'http://localhost:3000',
      NODE_ENV: 'development',
      EMAIL_VERIFICATION_REQUIRED: 'false',
    })).not.toThrow();
  });
});

describe('health readiness', () => {
  it('reports liveness independently from database readiness', async () => {
    const query = jest.fn().mockResolvedValue([{ '?column?': 1 }]);
    const health = new HealthController({ $queryRaw: query } as unknown as PrismaService);
    expect(health.check()).toEqual({ status: 'ok', service: 'debate-api' });
    await expect(health.ready()).resolves.toEqual({ status: 'ready', service: 'debate-api' });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('returns a generic 503 without leaking database connection details', async () => {
    const health = new HealthController({
      $queryRaw: jest.fn().mockRejectedValue(new Error('postgresql://admin:password@private-host')),
    } as unknown as PrismaService);
    await expect(health.ready()).rejects.toThrow(ServiceUnavailableException);
    try {
      await health.ready();
    } catch (error) {
      expect((error as ServiceUnavailableException).getResponse()).toMatchObject({
        message: 'Service temporarily unavailable',
      });
      expect(JSON.stringify((error as ServiceUnavailableException).getResponse())).not.toContain('password');
    }
  });
});
