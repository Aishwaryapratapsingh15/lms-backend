import { ApiProperty } from '@nestjs/swagger';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export const ENQUIRY_FORM_NAMES = [
  'contact',
  'requirements',
  'talk-to-expert',
  'enquiry',
] as const;
export type EnquiryFormName = (typeof ENQUIRY_FORM_NAMES)[number];

// The four enquiry forms on the EICE website all post here as JSON, each with
// its own subset of the optional fields below and `formName` saying which form
// it was. The global ValidationPipe is forbidNonWhitelisted, so every field any
// of the forms posts must be listed here.
export class EnquiryDto {
  @ApiProperty({ enum: ENQUIRY_FORM_NAMES })
  @IsIn(ENQUIRY_FORM_NAMES)
  formName!: EnquiryFormName;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @ApiProperty()
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @ApiProperty({ description: 'Cloudflare Turnstile token' })
  @IsString()
  @MaxLength(4096)
  captchaToken!: string;

  @ApiProperty({ required: false, example: '+91' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  countryCode?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  company?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  industry?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  service?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  product?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  budget?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  lookingFor?: string;

  @ApiProperty({
    required: false,
    description: 'When the visitor wants to start',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  start?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  interest?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  projectType?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  timeline?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  location?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  message?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  requirements?: string;

  @ApiProperty({
    required: false,
    description: 'Consent checkbox ("on" when ticked)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  consent?: string;
}
