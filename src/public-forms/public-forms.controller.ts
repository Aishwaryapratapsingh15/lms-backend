import {
  Body,
  Controller,
  Delete,
  Ip,
  Post,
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
} from '@nestjs/swagger';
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

const MAX_RESUME_SIZE = 5 * 1024 * 1024;

@ApiTags('Public Forms')
@Controller()
@UseGuards(RateLimitGuard)
@SkipCsrf()
export class PublicFormsController {
  constructor(
    private readonly publicFormsService: PublicFormsService,
    private readonly turnstile: TurnstileService,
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
  @RateLimit(10, 600)
  @ApiOperation({
    summary:
      'Submit any enquiry form of the new website (no OTP); creates or updates a lead',
  })
  @ApiForbiddenResponse({ description: 'Captcha check failed' })
  @ApiServiceUnavailableResponse({ description: 'Captcha service unavailable' })
  async submitEnquiry(@Body() dto: WebsiteEnquiryDto, @Ip() ip: string) {
    await this.turnstile.verify('enquiry', dto.captchaToken, ip);
    return this.publicFormsService.submitEnquiry(dto);
  }

  @Post('public/forms/careers')
  @RateLimit(5, 600)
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
  @ApiServiceUnavailableResponse({ description: 'Captcha service unavailable' })
  async submitCareers(
    @Body() dto: CareerApplicationDto,
    @Ip() ip: string,
    @UploadedFile() resume?: Express.Multer.File,
  ) {
    await this.turnstile.verify('careers', dto.captchaToken, ip);
    return this.publicFormsService.submitCareerApplication(dto, resume);
  }
}
