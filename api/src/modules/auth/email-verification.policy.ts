/**
 * Whether an unverified email may start debates. Read at call time so tests can
 * switch it. Startup validation refuses "false" in production.
 */
export const emailVerificationRequired = (): boolean =>
  (process.env.EMAIL_VERIFICATION_REQUIRED ?? 'true').trim().toLowerCase() !== 'false';
