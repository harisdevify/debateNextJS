import { IsString, Matches } from 'class-validator';
import { INVALID_LINK_MESSAGE } from '../email-token.service';

// Tokens are 32 random bytes in base64url (43 characters).
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,100}$/;

export class VerifyEmailDto {
  @IsString({ message: INVALID_LINK_MESSAGE })
  @Matches(TOKEN_PATTERN, { message: INVALID_LINK_MESSAGE })
  token!: string;
}
