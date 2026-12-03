import { IsNotEmpty, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { INVALID_LINK_MESSAGE } from '../email-token.service';
import { TOKEN_PATTERN } from './verify-email.dto';
import { REQUIRED_MESSAGE } from './register.dto';

export class ResetPasswordDto {
  @IsString({ message: INVALID_LINK_MESSAGE })
  @Matches(TOKEN_PATTERN, { message: INVALID_LINK_MESSAGE })
  token!: string;

  // Not trimmed on purpose: spaces are valid password characters.
  @IsString({ message: REQUIRED_MESSAGE })
  @IsNotEmpty({ message: REQUIRED_MESSAGE })
  @MinLength(8, { message: 'Password must be at least 8 characters!' })
  @MaxLength(128, { message: 'Password is too long!' })
  password!: string;
}
