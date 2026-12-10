import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  Allow,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { CleanLine } from '../protection/text.util';
import {
  EmailAddress,
  PersonName,
  RequiredLine,
} from '../protection/validators';

// Text fields of the website careers form (multipart/form-data). The resume
// itself arrives as the `resume` file part, not as a body field. The global
// ValidationPipe is forbidNonWhitelisted, so every field the page posts must
// be listed here. Every text field is cleaned first (Unicode NFC, control
// characters removed, trimmed).
export class CareerApplicationDto {
  @ApiProperty()
  @CleanLine()
  @RequiredLine(200)
  role!: string;

  @ApiProperty()
  @CleanLine()
  @RequiredLine(100)
  experience!: string;

  @ApiProperty({ description: 'Letters, spaces . \' - ; 2 to 80 characters' })
  @CleanLine()
  @PersonName()
  name!: string;

  @ApiProperty({ description: 'Up to 254 characters; the domain must be able to receive mail' })
  @CleanLine()
  @EmailAddress()
  email!: string;

  @ApiProperty()
  @CleanLine()
  @RequiredLine(50)
  phone!: string;

  @ApiProperty()
  @CleanLine()
  @RequiredLine(200)
  location!: string;

  @ApiProperty()
  @CleanLine()
  @RequiredLine(100)
  notice!: string;

  @ApiProperty({ required: false, example: '+91' })
  @IsOptional()
  @ValidateIf((o: CareerApplicationDto) => o.countryCode !== '')
  @Matches(/^\+?\d{1,4}$/, { message: 'countryCode must look like +91' })
  countryCode?: string;

  @ApiProperty({ description: 'Current CTC in lakh per annum (0 for freshers)', example: 6.5 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1000)
  currentCtc!: number;

  @ApiProperty({ description: 'Expected CTC in lakh per annum', example: 9 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1000)
  expectedCtc!: number;

  @ApiProperty({ required: false, description: 'LinkedIn or portfolio URL' })
  @IsOptional()
  @ValidateIf((o: CareerApplicationDto) => o.profile !== '')
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
  @MaxLength(500)
  profile?: string;

  @ApiProperty({ required: false, description: 'Old name for `profile`' })
  @IsOptional()
  @ValidateIf((o: CareerApplicationDto) => o.link !== '')
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
  @MaxLength(500)
  link?: string;

  @ApiProperty({ required: false, description: 'Checkbox value, e.g. "on"' })
  @IsOptional()
  @IsIn(['on', 'true'])
  consent?: string;

  @ApiProperty({
    required: false,
    description:
      'Cloudflare Turnstile token from the website widget. Single use, valid 5 minutes. Required when the server sets TURNSTILE_ENFORCE=true.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  captchaToken?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  source?: string;

  @ApiProperty({
    required: false,
    description:
      'Honeypot: a hidden input real visitors never fill. Send it empty; any value gets the submission rejected.',
  })
  @Allow()
  contactPreferenceNote?: string;

  @ApiProperty({
    required: false,
    description:
      'When the visitor opened the form (epoch milliseconds or ISO date). A form sent within seconds is treated as a bot.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  formStartedAt?: string;

  @ApiProperty({ type: 'string', format: 'binary', description: 'PDF/DOC/DOCX, max 5 MB' })
  resume?: unknown;
}
