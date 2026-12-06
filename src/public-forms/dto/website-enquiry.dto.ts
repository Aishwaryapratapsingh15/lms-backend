import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export const WEBSITE_FORM_NAMES = [
  'contact',
  'requirements',
  'talk-to-expert',
  'enquiry',
] as const;
export type WebsiteFormName = (typeof WEBSITE_FORM_NAMES)[number];

// The website posts its <form> fields as they are, so an empty select or
// input arrives as "". Trim every string and treat "" as "not sent".
const Trim = () =>
  Transform(({ value }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  );

/**
 * One body for every enquiry form on the new website. Field names match the
 * `name` attributes of the website's inputs, so the frontend can send
 * `Object.fromEntries(new FormData(form))` plus `formName`. Several forms use
 * different names for the same thing (interest/lookingFor, start/timeline,
 * requirements/message); all are accepted and merged by the service.
 */
export class WebsiteEnquiryDto {
  @ApiProperty({ enum: WEBSITE_FORM_NAMES, example: 'enquiry' })
  @Trim()
  @IsIn(WEBSITE_FORM_NAMES)
  formName!: WebsiteFormName;

  @ApiProperty({ example: 'Asha Verma' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @ApiProperty({ example: 'asha@company.com' })
  @Trim()
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @ApiProperty({ required: false, example: '+91' })
  @Trim()
  @IsOptional()
  @Matches(/^\+?\d{1,4}$/, { message: 'countryCode must look like +91' })
  countryCode?: string;

  @ApiProperty({ required: false, example: '98765 43210' })
  @Trim()
  @IsOptional()
  @Matches(/^[\d\s()-]{5,20}$/, { message: 'phone must be a valid number' })
  phone?: string;

  @ApiProperty({ required: false })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  company?: string;

  @ApiProperty({
    required: false,
    description: '"Services"/"Products" tab (home page, Talk to an Expert)',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  lookingFor?: string;

  @ApiProperty({
    required: false,
    description: '"service"/"product" tab (contact page)',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  interest?: string;

  @ApiProperty({ required: false })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  service?: string;

  @ApiProperty({ required: false })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  product?: string;

  @ApiProperty({ required: false })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  industry?: string;

  @ApiProperty({ required: false })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  projectType?: string;

  @ApiProperty({ required: false })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  location?: string;

  @ApiProperty({ required: false, description: 'Contact page timeline' })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  timeline?: string;

  @ApiProperty({ required: false, description: 'Home page start timeline' })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  start?: string;

  @ApiProperty({
    required: false,
    enum: ['INR', 'USD'],
    description: 'Hidden field from the budget currency toggle',
  })
  @Trim()
  @IsOptional()
  @IsIn(['INR', 'USD'])
  currency?: 'INR' | 'USD';

  @ApiProperty({ required: false, example: '₹5 – 20 Lakh' })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  budget?: string;

  @ApiProperty({ required: false })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  message?: string;

  @ApiProperty({
    required: false,
    description: 'Talk to an Expert uses this name for the message',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  requirements?: string;

  @ApiProperty({ required: false, description: 'Checkbox value, e.g. "on"' })
  @IsOptional()
  @IsIn(['on', 'true', true])
  consent?: string | boolean;

  @ApiProperty({
    required: false,
    description:
      'Cloudflare Turnstile token from the website widget. Single use, valid 5 minutes. Required when the server sets TURNSTILE_ENFORCE=true.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  captchaToken?: string;
}
