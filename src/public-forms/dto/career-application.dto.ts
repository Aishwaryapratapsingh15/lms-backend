import { ApiProperty } from '@nestjs/swagger';
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  ValidateIf,
} from 'class-validator';

// Text fields of the website careers form (multipart/form-data). The resume
// itself arrives as the `resume` file part, not as a body field. The global
// ValidationPipe is forbidNonWhitelisted, so every field the page posts must
// be listed here.
export class CareerApplicationDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  role!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  experience!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @ApiProperty()
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  phone!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  location!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  notice!: string;

  @ApiProperty({ required: false, description: 'LinkedIn or portfolio URL' })
  @IsOptional()
  @ValidateIf((o: CareerApplicationDto) => o.link !== '')
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
  @MaxLength(500)
  link?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  source?: string;

  @ApiProperty({ required: false, example: '+91' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  countryCode?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  currentCtc?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  expectedCtc?: string;

  @ApiProperty({
    required: false,
    description:
      'LinkedIn or portfolio URL (the website posts it as `profile`)',
  })
  @IsOptional()
  @ValidateIf((o: CareerApplicationDto) => o.profile !== '')
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
  @MaxLength(500)
  profile?: string;

  @ApiProperty({
    required: false,
    description: 'Consent checkbox ("on" when ticked)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  consent?: string;

  @ApiProperty({ required: false, description: 'Cloudflare Turnstile token' })
  @IsOptional()
  @IsString()
  @MaxLength(4096)
  captchaToken?: string;

  @ApiProperty({
    type: 'string',
    format: 'binary',
    description: 'PDF/DOC/DOCX, max 5 MB',
  })
  resume?: unknown;
}
