import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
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

  @ApiProperty({ type: 'string', format: 'binary', description: 'PDF/DOC/DOCX, max 5 MB' })
  resume?: unknown;
}
