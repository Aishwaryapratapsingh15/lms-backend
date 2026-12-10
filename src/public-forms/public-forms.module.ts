import { Module } from '@nestjs/common';
import { PublicFormsController } from './public-forms.controller';
import { PublicFormsService } from './public-forms.service';
import { TurnstileService } from './turnstile.service';
import { FormSubmissionsController } from './form-submissions.controller';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { NotificationsModule } from '../notifications/notifications.module';
import { EmailModule } from '../email/email.module';
import { EmailDomainService } from './protection/email-domain.service';
import { FormAbuseGuard } from './protection/form-abuse.guard';
import { FormProtectionService } from './protection/form-protection.service';
import { FormRateLimitService } from './protection/form-rate-limit.service';

@Module({
  imports: [NotificationsModule, EmailModule],
  controllers: [PublicFormsController, FormSubmissionsController],
  providers: [
    PublicFormsService,
    TurnstileService,
    RateLimitGuard,
    FormRateLimitService,
    EmailDomainService,
    FormProtectionService,
    FormAbuseGuard,
  ],
})
export class PublicFormsModule {}
