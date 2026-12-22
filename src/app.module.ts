import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { LeadsModule } from './leads/leads.module';
import { EmailModule } from './email/email.module';
import { PublicFormsModule } from './public-forms/public-forms.module';
import { SettingsModule } from './settings/settings.module';
import { VendorEventsModule } from './vendor-events/vendor-events.module';
import { ActivityModule } from './activity/activity.module';
import { QuotationsModule } from './quotations/quotations.module';
import { CsrfGuard } from './common/guards/csrf.guard';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuthModule,
    UsersModule,
    LeadsModule,
    EmailModule,
    PublicFormsModule,
    SettingsModule,
    VendorEventsModule,
    ActivityModule,
    QuotationsModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
  ],
})
export class AppModule {}
