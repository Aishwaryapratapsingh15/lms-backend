import { Module } from '@nestjs/common';
import { QuotationsController } from './quotations.controller';
import { QuotationsService } from './quotations.service';
import { SettingsModule } from '../settings/settings.module';
import { EmailModule } from '../email/email.module';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';

@Module({
  imports: [SettingsModule, EmailModule],
  controllers: [QuotationsController],
  providers: [QuotationsService, RateLimitGuard],
})
export class QuotationsModule {}
