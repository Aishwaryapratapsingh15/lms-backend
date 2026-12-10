import { ApiProperty } from '@nestjs/swagger';
import {
  Allow,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { KNOWN_BUDGETS } from '../protection/known-values';
import { CleanLine, CleanText } from '../protection/text.util';
import {
  CompanyName,
  EmailAddress,
  PersonName,
} from '../protection/validators';

export const WEBSITE_FORM_NAMES = [
  'contact',
  'requirements',
  'talk-to-expert',
  'enquiry',
] as const;
export type WebsiteFormName = (typeof WEBSITE_FORM_NAMES)[number];

/**
 * One body for every enquiry form on the new website. Field names match the
 * `name` attributes of the website's inputs, so the frontend can send
 * `Object.fromEntries(new FormData(form))` plus `formName`. Several forms use
 * different names for the same thing (interest/lookingFor, start/timeline,
 * requirements/message); all are accepted and merged by the service.
 *
 * The website posts its <form> fields as they are, so an empty select or
 * input arrives as "". Every text field is cleaned first (Unicode NFC, control
 * characters removed, trimmed) and "" is treated as "not sent".
 */
export class WebsiteEnquiryDto {
  @ApiProperty({ enum: WEBSITE_FORM_NAMES, example: 'enquiry' })
  @CleanLine()
  @IsIn(WEBSITE_FORM_NAMES, {
    message: `formName must be one of: ${WEBSITE_FORM_NAMES.join(', ')}`,
  })
  formName!: WebsiteFormName;

  @ApiProperty({ example: 'Asha Verma', description: 'Letters, spaces . \' - ; 2 to 80 characters' })
  @CleanLine()
  @PersonName()
  name!: string;

  @ApiProperty({
    example: 'asha@company.com',
    description: 'Up to 254 characters; the domain must be able to receive mail',
  })
  @CleanLine()
  @EmailAddress()
  email!: string;

  @ApiProperty({ required: false, example: '+91' })
  @CleanLine()
  @IsOptional()
  @Matches(/^\+?\d{1,4}$/, { message: 'countryCode must look like +91' })
  countryCode?: string;

  @ApiProperty({ required: false, example: '98765 43210' })
  @CleanLine()
  @IsOptional()
  @Matches(/^[\d\s()-]{5,20}$/, { message: 'phone must be a valid number' })
  phone?: string;

  // Optional only on the contact-page form; on the others it is required.
  @ValidateIf(
    (o: WebsiteEnquiryDto) => o.formName !== 'enquiry' || o.company !== undefined,
  )
  @CleanLine()
  @CompanyName()
  @ApiProperty({ required: false, description: 'Up to 120 characters' })
  company?: string;

  @ApiProperty({
    required: false,
    description: '"Services"/"Products" tab (home page, Talk to an Expert)',
  })
  @CleanLine()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  lookingFor?: string;

  @ApiProperty({
    required: false,
    description: '"service"/"product" tab (contact page)',
  })
  @CleanLine()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  interest?: string;

  @ApiProperty({ required: false })
  @CleanLine()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  service?: string;

  @ApiProperty({ required: false })
  @CleanLine()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  product?: string;

  @ApiProperty({ required: false })
  @CleanLine()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  industry?: string;

  @ApiProperty({ required: false })
  @CleanLine()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  projectType?: string;

  @ApiProperty({ required: false })
  @CleanLine()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  location?: string;

  @ApiProperty({ required: false, description: 'Contact page timeline' })
  @CleanLine()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  timeline?: string;

  @ApiProperty({ required: false, description: 'Home page start timeline' })
  @CleanLine()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  start?: string;

  @ApiProperty({
    required: false,
    enum: ['INR', 'USD'],
    description: 'Hidden field from the budget currency toggle',
  })
  @CleanLine()
  @IsOptional()
  @IsIn(['INR', 'USD'])
  currency?: 'INR' | 'USD';

  @ApiProperty({
    required: false,
    enum: [...KNOWN_BUDGETS],
    example: '₹2–10 L / yr',
    description: 'One of the budget labels the website offers',
  })
  @CleanLine()
  @IsOptional()
  @IsIn(KNOWN_BUDGETS, {
    message: 'budget must be one of the options offered by the form',
  })
  budget?: string;

  @ApiProperty({ required: false })
  @CleanText()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  message?: string;

  @ApiProperty({
    required: false,
    description: 'Talk to an Expert uses this name for the message',
  })
  @CleanText()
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
}
