import {
  Body,
  Controller,
  Delete,
  Ip,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiConsumes,
  ApiForbiddenResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { FormAbuseGuard, FormKind } from './protection/form-abuse.guard';
import { FormProtectionService } from './protection/form-protection.service';
import { TurnstileService } from './turnstile.service';
import { CareerApplicationDto } from './dto/career-application.dto';
import { ContactSubmissionDto } from './dto/contact-submission.dto';
import { SendOtpDto } from './dto/send-otp.dto';
import { SubmitPublicFormDto } from './dto/submit-public-form.dto';
import { WebsiteEnquiryDto } from './dto/website-enquiry.dto';
import { PublicFormsService } from './public-forms.service';
import { RateLimit } from '../common/decorators/rate-limit.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { SkipCsrf } from '../common/decorators/skip-csrf.decorator';

/** Either honeypot name counts; any non-empty value (even non-string) is a bot. */
const honeypotValue = (...values: unknown[]) =>
  values.find((v) => (typeof v === 'string' ? v.trim() !== '' : v != null)) as
    | string
    | undefined;

const MAX_RESUME_SIZE = 5 * 1024 * 1024;

@ApiTags('Public Forms')
@Controller()
@UseGuards(RateLimitGuard)
@SkipCsrf()
export class PublicFormsController {
  constructor(
    private readonly publicFormsService: PublicFormsService,
    private readonly turnstile: TurnstileService,
    private readonly protection: FormProtectionService,
  ) {}

  @Post(['public/forms/otp', 'otp.php'])
  @RateLimit(5, 600)
  @ApiOperation({ summary: 'Send an email verification OTP (public)' })
  sendOtp(@Body() dto: SendOtpDto) {
    return this.publicFormsService.sendOtp(dto);
  }

  @Post(['public/forms/change-email', 'changeEmail.php'])
  @RateLimit(10, 600)
  @ApiOperation({
    summary: 'Clear an OTP when the form email changes (public)',
  })
  clearOtp(@Body() dto: SendOtpDto) {
    return this.publicFormsService.clearOtp(dto.email);
  }

  @Delete('public/forms/otp')
  @RateLimit(10, 600)
  @ApiOperation({
    summary: 'Clear an OTP when the form email changes (public)',
  })
  deleteOtp(@Body() dto: SendOtpDto) {
    return this.publicFormsService.clearOtp(dto.email);
  }

  @Post(['public/forms/final-submission', 'finalsubmission.php'])
  @RateLimit(10, 600)
  @ApiOperation({ summary: 'Verify OTP and submit the public enquiry form' })
  submitVerifiedForm(@Body() dto: SubmitPublicFormDto) {
    return this.publicFormsService.submitVerifiedForm(dto);
  }

  @Post(['public/forms/contact', 'contact.php'])
  @RateLimit(10, 600)
  @ApiOperation({ summary: 'Submit the public contact form' })
  submitContact(@Body() dto: ContactSubmissionDto) {
    return this.publicFormsService.submitContact(dto);
  }

  @Post('public/forms/enquiry')
  @UseGuards(FormAbuseGuard)
  @FormKind('enquiry')
  @ApiOperation({
    summary:
      'Submit any enquiry form of the new website (no OTP); creates or updates a lead',
  })
  @ApiForbiddenResponse({ description: 'Captcha check failed' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit hit; see Retry-After' })
  @ApiServiceUnavailableResponse({ description: 'Captcha service unavailable' })
  async submitEnquiry(
    @Body() dto: WebsiteEnquiryDto,
    @Ip() ip: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    // Cheap checks first, then the captcha, then the DNS lookup, then email.
    let screening = await this.protection.screen(
      'enquiry',
      {
        name: dto.name,
        company: dto.company,
        message: [dto.message, dto.requirements].filter(Boolean).join('\n'),
        email: dto.email,
        honeypot: honeypotValue(dto.contactPreferenceNote),
        startedAt: dto.formStartedAt,
      },
      { ip, res },
    );
    await this.turnstile.verify('enquiry', dto.captchaToken, ip);
    screening = await this.protection.verifyDomain(
      'enquiry',
      dto.email,
      screening,
      ip,
    );
    return this.publicFormsService.submitEnquiry(dto, screening);
  }

  @Post('public/forms/careers')
  @UseGuards(FormAbuseGuard)
  @FormKind('careers')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Submit a job application; the resume is emailed to HR (public)',
  })
  @UseInterceptors(
    FileInterceptor('resume', {
      limits: { fileSize: MAX_RESUME_SIZE, files: 1 },
    }),
  )
  @ApiForbiddenResponse({ description: 'Captcha check failed' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit hit; see Retry-After' })
  @ApiServiceUnavailableResponse({ description: 'Captcha service unavailable' })
  async submitCareers(
    @Body() dto: CareerApplicationDto,
    @Ip() ip: string,
    @Res({ passthrough: true }) res: Response,
    @UploadedFile() resume?: Express.Multer.File,
  ) {
    // Resume type/size is checked before the captcha and DNS work.
    this.publicFormsService.validateResume(resume);
    let screening = await this.protection.screen(
      'careers',
      {
        name: dto.name,
        email: dto.email,
        honeypot: honeypotValue(dto.contactPreferenceNote),
        startedAt: dto.formStartedAt,
      },
      { ip, res },
    );
    await this.turnstile.verify('careers', dto.captchaToken, ip);
    screening = await this.protection.verifyDomain(
      'careers',
      dto.email,
      screening,
      ip,
    );
    return this.publicFormsService.submitCareerApplication(
      dto,
      resume,
      screening,
    );
  }
}
