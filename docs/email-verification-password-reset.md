# Email verification and password reset

Users must confirm their email address before they can join a debate, and can
reset a forgotten password by email.

## Running without email (no domain yet)

Email is optional. To run the platform **without any email setup**, set these
on the API server and nothing else (no `MAIL_*` needed):

```
EMAIL_VERIFICATION_REQUIRED=false
MAIL_TRANSPORT=disabled        # optional; also the default in production when MAIL_HOST is empty
```

Effects: nobody is asked to verify their email, registration sends nothing,
the "confirm your email" banner is hidden, and "Forgot password" / "Resend
email" answer *not available* (HTTP 503) instead of failing silently. The API
logs `Email is OFF` once at startup. Setting only some `MAIL_*` values (for
example a host without a password) is still rejected as a likely mistake.

To turn email on later, fill in the `MAIL_*` values below and set
`EMAIL_VERIFICATION_REQUIRED=true`. Accounts created while it was off have no
verified email; use the SQL further down to mark them verified.

## How it works

| Step | What happens |
|---|---|
| Register | Account is created and a **verification email** is sent. The user can log in, but matchmaking answers `email-verification-required` until the link is used. |
| Verify | `POST /auth/verify-email { token }`. Links work once and expire after **24 hours**. Opening a used link for an already verified account is harmless. |
| Resend | `POST /auth/resend-verification` (logged in, trusted origin, JSON body). Maximum **3 emails per hour** per account. A new link replaces the old one. |
| Forgot password | `POST /auth/forgot-password { email }`. The answer is always the same, whether or not the account exists, and is sent before any email work starts, so response time does not reveal accounts either. Maximum 3 reset emails per hour per address. |
| Reset | `POST /auth/reset-password { token, password }`. Links work once and expire after **1 hour**. |

After a reset, **every login session issued before it stops working** (HTTP and
live sockets). A reset link also proves the user owns the address, so it marks
the email as verified.

## Security notes

- Only the **SHA-256 hash** of each token is stored (`email_tokens`). A database
  leak does not reveal usable links.
- Links put the token in the URL **fragment** (`/reset-password#token=...`).
  Browsers never send fragments to servers, logs or other sites, and the pages
  remove it from the address bar after reading it.
- Consuming a token is a single atomic database update, so two simultaneous
  requests cannot both use one link.
- Sessions are compared per whole second: a login in the same second as a reset
  is accepted, and a session issued in an earlier second is not.
- Emails are sent in the background; a slow or failing mail server never delays
  or changes an API answer. Failures are logged without the address or link.

## Existing accounts

The migration adds `email_verified_at` as empty. **Existing users must verify
their email** (they see a banner with a "Resend email" button). To trust the
current accounts instead, run once:

```sql
UPDATE debate_users SET email_verified_at = now() WHERE email_verified_at IS NULL;
```

## Local development (no real emails)

```bash
docker compose up -d      # starts PostgreSQL and Mailpit
```

Leave `MAIL_HOST` empty. The API sends to Mailpit (`localhost:1025`). Open
http://localhost:8025 to read the emails and click the links. To skip
verification locally, set `EMAIL_VERIFICATION_REQUIRED=false`.

## Production with Brevo

Brevo's free plan allows about 300 emails per day (check
[current limits](https://help.brevo.com/hc/en-us/articles/208580669); the free
plan adds a Brevo footer to emails, so test how your messages look).

1. Create a Brevo account and **add your sending domain**. Add the **SPF, DKIM
   and DMARC** records Brevo shows you in your DNS. Without them, emails land in
   spam.
2. Create a **sender** using an address on that domain (for example
   `no-reply@your-domain.example`).
3. In Brevo open **SMTP & API**, **SMTP** tab, and create an **SMTP key**. Use
   the SMTP *key*, not an API key.
4. Set these on the API server only. Never commit them or paste them in chat:

   ```
   MAIL_HOST=smtp-relay.brevo.com
   MAIL_PORT=587
   MAIL_USER=<SMTP login shown on the Brevo SMTP page>
   MAIL_PASS=<SMTP key>
   MAIL_FROM=Debate <no-reply@your-domain.example>
   ```

   Port 587 uses STARTTLS (required whenever `MAIL_USER` is set); port 465 uses
   implicit TLS. Any other SMTP provider (Resend, Postmark, Amazon SES) works
   with the same variables.
5. Run `npm run preflight:prod`. It fails if mail settings are missing, if
   `EMAIL_VERIFICATION_REQUIRED=false`, or if `MAIL_TRANSPORT=memory` is set.
6. **Send one real email** to yourself and a second mailbox (for example
   Gmail) and confirm it arrives in the inbox, not spam. This cannot be checked
   automatically.

## Tests

- `api/test/email-verification.e2e-spec.ts`: both flows against a real database
  (`MAIL_TRANSPORT=memory` keeps mails in memory; nothing is sent).
- Other suites run with `EMAIL_VERIFICATION_REQUIRED=false`.
- Frontend: `src/app/(auth)/email-pages.test.tsx`,
  `src/components/auth/VerifyEmailBanner.test.tsx`,
  `src/lib/emailLinkToken.test.ts`.

## Not included yet

- Changing the email address from the profile page.
- A reminder email for users who never verify, or deleting old unverified accounts.
- CAPTCHA on forgot-password (rate limits are in place).
