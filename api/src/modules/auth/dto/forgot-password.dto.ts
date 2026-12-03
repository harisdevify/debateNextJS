import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, MaxLength } from 'class-validator';
import { Trim } from '../../../common/decorators/trim.decorator';

export class ForgotPasswordDto {
  @Trim()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.toLowerCase() : value
  )
  @IsNotEmpty({ message: 'Email is required!' })
  @IsEmail({}, { message: 'Invalid email address!' })
  @MaxLength(150, { message: 'Email is too long!' })
  email!: string;
}
