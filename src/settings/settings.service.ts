import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateEmailSettingsDto } from './dto/update-email-settings.dto';
import { UpdateCompanyProfileDto } from '../quotations/dto/update-company-profile.dto';

const SETTINGS_ID = 'global';

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getEmailSettings() {
    const settings = await this.prisma.emailSettings.findUnique({
      where: { id: SETTINGS_ID },
    });
    return settings ?? { id: SETTINGS_ID, ccEmails: [], bccEmails: [] };
  }

  async updateEmailSettings(
    dto: UpdateEmailSettingsDto,
    actorId: string,
  ) {
    return this.prisma.emailSettings.upsert({
      where: { id: SETTINGS_ID },
      create: {
        id: SETTINGS_ID,
        ccEmails: dto.ccEmails,
        bccEmails: dto.bccEmails,
        updatedById: actorId,
      },
      update: {
        ccEmails: dto.ccEmails,
        bccEmails: dto.bccEmails,
        updatedById: actorId,
      },
    });
  }

  // Seller details printed on quotations. Returns empty defaults until an
  // admin fills them in, so quotations still render before setup.
  async getCompanyProfile() {
    const profile = await this.prisma.companyProfile.findUnique({
      where: { id: SETTINGS_ID },
    });
    return (
      profile ?? {
        id: SETTINGS_ID,
        name: '',
        address: '',
        gstin: null,
        pan: null,
        email: null,
        phone: null,
        state: '',
        stateCode: '',
        quotationPrefix: 'EICE',
        validityDays: 15,
        defaultTerms: null,
        bankDetails: null,
        updatedById: null,
        updatedAt: null,
      }
    );
  }

  async updateCompanyProfile(dto: UpdateCompanyProfileDto, actorId: string) {
    const data = {
      ...dto,
      ...(dto.quotationPrefix !== undefined
        ? { quotationPrefix: dto.quotationPrefix.toUpperCase() }
        : {}),
      updatedById: actorId,
    };
    return this.prisma.companyProfile.upsert({
      where: { id: SETTINGS_ID },
      create: { id: SETTINGS_ID, ...data },
      update: data,
    });
  }
}
