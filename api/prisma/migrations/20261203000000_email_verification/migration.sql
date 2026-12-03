-- Email verification and password reset.
-- Existing accounts keep email_verified_at = NULL and must verify their address.
CREATE TYPE "EmailTokenKind" AS ENUM ('VERIFY_EMAIL', 'RESET_PASSWORD');

ALTER TABLE "debate_users"
  ADD COLUMN "email_verified_at" TIMESTAMPTZ,
  ADD COLUMN "password_changed_at" TIMESTAMPTZ;

CREATE TABLE "email_tokens" (
    "token_hash" VARCHAR(64) NOT NULL,
    "user_id" INTEGER NOT NULL,
    "kind" "EmailTokenKind" NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "used_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "email_tokens_pkey" PRIMARY KEY ("token_hash")
);

CREATE INDEX "email_tokens_user_id_kind_idx" ON "email_tokens"("user_id", "kind");
CREATE INDEX "email_tokens_expires_at_idx" ON "email_tokens"("expires_at");

ALTER TABLE "email_tokens" ADD CONSTRAINT "email_tokens_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "debate_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
