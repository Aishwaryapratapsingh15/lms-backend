import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  LeadActivityType,
  Prisma,
  QuotationStatus,
  Role,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { EmailService } from '../email/email.service';
import { CreateQuotationDto, QuotationFieldsDto } from './dto/create-quotation.dto';
import { SendQuotationDto } from './dto/send-quotation.dto';
import {
  computeQuotation,
  initialsOf,
  isInterState,
  QuotationItemComputed,
} from './quotation-calc';
import { renderQuotationPdf } from './quotation-pdf';

type Actor = { id: string; role: Role; name?: string };

const quotationInclude = {
  createdBy: { select: { id: true, name: true, email: true } },
  lead: { select: { id: true, fullName: true, email: true, company: true, archivedAt: true } },
} satisfies Prisma.QuotationInclude;

@Injectable()
export class QuotationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly email: EmailService,
  ) {}

  // Same visibility rule as leads: Sales only see their assigned leads.
  private leadScope(actor: Actor): Prisma.LeadWhereInput {
    return actor.role === Role.SALES ? { assignedToId: actor.id } : {};
  }

  private async accessibleLead(leadId: string, actor: Actor) {
    const lead = await this.prisma.lead.findFirst({
      where: { id: leadId, ...this.leadScope(actor) },
    });
    if (!lead) throw new NotFoundException('Lead not found');
    return lead;
  }

  private async accessibleQuotation(id: string, actor: Actor) {
    const quotation = await this.prisma.quotation.findFirst({
      where: { id, lead: this.leadScope(actor) },
      include: quotationInclude,
    });
    if (!quotation) throw new NotFoundException('Quotation not found');
    return quotation;
  }

  private assertActiveLead(lead: { archivedAt: Date | null }) {
    if (lead.archivedAt)
      throw new BadRequestException('Restore the lead before working on its quotations');
  }

  // Turns the submitted fields into the stored shape, recalculating every
  // amount on the server.
  private async buildData(dto: QuotationFieldsDto) {
    const quotationDate = new Date(dto.quotationDate);
    const validUntil = new Date(dto.validUntil);
    if (validUntil < quotationDate)
      throw new BadRequestException('Valid till date cannot be before the quotation date');
    const company = await this.settings.getCompanyProfile();
    const interState = isInterState(company.stateCode, dto.placeOfSupplyCode);
    const totals = computeQuotation(dto.items, interState);
    return {
      quotationDate,
      validUntil,
      clientName: dto.clientName.trim(),
      clientAddress: dto.clientAddress?.trim() || null,
      clientGstin: dto.clientGstin?.trim().toUpperCase() || null,
      countryOfSupply: dto.countryOfSupply?.trim() || 'India',
      placeOfSupply: dto.placeOfSupply.trim(),
      placeOfSupplyCode: dto.placeOfSupplyCode || null,
      interState,
      items: totals.items as unknown as Prisma.InputJsonValue,
      subtotal: totals.subtotal,
      taxTotal: totals.taxTotal,
      grandTotal: totals.grandTotal,
      notes: dto.notes?.trim() || null,
      terms: dto.terms?.trim() || null,
    };
  }

  // Creates the row, then names it from its database serial so numbers are
  // unique and sequential even with many people saving at once:
  // PREFIX/INITIALS/0001.
  private async insertWithNumber(
    data: Omit<Prisma.QuotationUncheckedCreateInput, 'number'>,
    actor: Actor,
  ) {
    const company = await this.settings.getCompanyProfile();
    const prefix = (company.quotationPrefix || 'EICE').toUpperCase();
    const initials = initialsOf(actor.name);
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.quotation.create({
        data: { ...data, number: `pending-${randomUUID()}` },
      });
      return tx.quotation.update({
        where: { id: created.id },
        data: { number: `${prefix}/${initials}/${String(created.serial).padStart(4, '0')}` },
        include: quotationInclude,
      });
    });
  }

  async listForLead(leadId: string, actor: Actor) {
    await this.accessibleLead(leadId, actor);
    return this.prisma.quotation.findMany({
      where: { leadId },
      include: quotationInclude,
      orderBy: { createdAt: 'desc' },
    });
  }

  findOne(id: string, actor: Actor) {
    return this.accessibleQuotation(id, actor);
  }

  async create(dto: CreateQuotationDto, actor: Actor) {
    const lead = await this.accessibleLead(dto.leadId, actor);
    this.assertActiveLead(lead);
    const data = await this.buildData(dto);
    const quotation = await this.insertWithNumber(
      { ...data, leadId: lead.id, createdById: actor.id },
      actor,
    );
    await this.logActivity(lead.id, actor.id, LeadActivityType.QUOTATION_CREATED, {
      quotationId: quotation.id,
      number: quotation.number,
      grandTotal: Number(quotation.grandTotal),
    });
    return quotation;
  }

  async update(id: string, dto: QuotationFieldsDto, actor: Actor) {
    const existing = await this.accessibleQuotation(id, actor);
    this.assertActiveLead(existing.lead);
    if (existing.status !== QuotationStatus.DRAFT)
      throw new BadRequestException(
        'Only draft quotations can be edited. Duplicate it to make a revised version.',
      );
    const data = await this.buildData(dto);
    return this.prisma.quotation.update({
      where: { id },
      data,
      include: quotationInclude,
    });
  }

  async duplicate(id: string, actor: Actor) {
    const source = await this.accessibleQuotation(id, actor);
    this.assertActiveLead(source.lead);
    const company = await this.settings.getCompanyProfile();
    const today = new Date();
    const validUntil = new Date(today);
    validUntil.setDate(validUntil.getDate() + (company.validityDays || 15));
    const copy = await this.insertWithNumber(
      {
        leadId: source.leadId,
        createdById: actor.id,
        quotationDate: today,
        validUntil,
        clientName: source.clientName,
        clientAddress: source.clientAddress,
        clientGstin: source.clientGstin,
        countryOfSupply: source.countryOfSupply,
        placeOfSupply: source.placeOfSupply,
        placeOfSupplyCode: source.placeOfSupplyCode,
        interState: source.interState,
        items: source.items as Prisma.InputJsonValue,
        subtotal: source.subtotal,
        taxTotal: source.taxTotal,
        grandTotal: source.grandTotal,
        notes: source.notes,
        terms: source.terms,
      },
      actor,
    );
    await this.logActivity(source.leadId, actor.id, LeadActivityType.QUOTATION_CREATED, {
      quotationId: copy.id,
      number: copy.number,
      grandTotal: Number(copy.grandTotal),
      copiedFrom: source.number,
    });
    return copy;
  }

  async updateStatus(id: string, status: QuotationStatus, actor: Actor) {
    const existing = await this.accessibleQuotation(id, actor);
    if (existing.status === status) return existing;
    const updated = await this.prisma.quotation.update({
      where: { id },
      data: {
        status,
        ...(status === QuotationStatus.SENT && !existing.sentAt ? { sentAt: new Date() } : {}),
      },
      include: quotationInclude,
    });
    await this.logActivity(existing.leadId, actor.id, LeadActivityType.QUOTATION_STATUS_CHANGED, {
      quotationId: id,
      number: existing.number,
      previousStatus: existing.status,
      status,
    });
    return updated;
  }

  async remove(id: string, actor: Actor) {
    const existing = await this.accessibleQuotation(id, actor);
    if (existing.status !== QuotationStatus.DRAFT)
      throw new BadRequestException('Only draft quotations can be deleted');
    await this.prisma.quotation.delete({ where: { id } });
    return { message: 'Quotation deleted' };
  }

  async pdf(id: string, actor: Actor) {
    const quotation = await this.accessibleQuotation(id, actor);
    const company = await this.settings.getCompanyProfile();
    const buffer = await renderQuotationPdf({
      number: quotation.number,
      quotationDate: quotation.quotationDate,
      validUntil: quotation.validUntil,
      createdByName: quotation.createdBy?.name ?? null,
      clientName: quotation.clientName,
      clientAddress: quotation.clientAddress,
      clientGstin: quotation.clientGstin,
      countryOfSupply: quotation.countryOfSupply,
      placeOfSupply: quotation.placeOfSupply,
      placeOfSupplyCode: quotation.placeOfSupplyCode,
      interState: quotation.interState,
      items: quotation.items as unknown as QuotationItemComputed[],
      subtotal: Number(quotation.subtotal),
      taxTotal: Number(quotation.taxTotal),
      grandTotal: Number(quotation.grandTotal),
      notes: quotation.notes,
      terms: quotation.terms,
      company: {
        name: company.name,
        address: company.address,
        gstin: company.gstin,
        pan: company.pan,
        email: company.email,
        phone: company.phone,
        bankDetails: company.bankDetails,
      },
    });
    const filename = `Quotation-${quotation.number.replace(/[^A-Za-z0-9-]+/g, '-')}.pdf`;
    return { buffer, filename, quotation };
  }

  // Emails the PDF through the normal lead email flow, so it shows up in the
  // lead's Emails tab and timeline like any other email (CC/BCC defaults,
  // Sales-only-on-assigned-leads and archived checks all apply there too).
  async send(id: string, dto: SendQuotationDto, actor: Actor) {
    const { buffer, filename, quotation } = await this.pdf(id, actor);
    this.assertActiveLead(quotation.lead);
    const attachment = {
      originalname: filename,
      buffer,
      mimetype: 'application/pdf',
      size: buffer.length,
    } as Express.Multer.File;
    const result = await this.email.sendLeadEmail(
      {
        leadId: quotation.leadId,
        toEmail: dto.toEmail,
        ccEmails: dto.ccEmails,
        bccEmails: dto.bccEmails,
        subject: dto.subject,
        body: dto.body,
        attachments: [attachment],
      },
      actor,
    );
    const delivered = result.emailLog.status === 'SENT';
    if (!delivered) {
      return { ...result, delivered, quotation };
    }
    const updated = await this.prisma.quotation.update({
      where: { id },
      data: {
        sentAt: new Date(),
        ...(quotation.status === QuotationStatus.DRAFT ? { status: QuotationStatus.SENT } : {}),
      },
      include: quotationInclude,
    });
    await this.logActivity(quotation.leadId, actor.id, LeadActivityType.QUOTATION_SENT, {
      quotationId: id,
      number: quotation.number,
      toEmail: dto.toEmail,
      emailLogId: result.emailLog.id,
    });
    return { ...result, delivered, quotation: updated };
  }

  private logActivity(
    leadId: string,
    actorId: string,
    type: LeadActivityType,
    details: Prisma.InputJsonObject,
  ) {
    return this.prisma.leadActivity.create({
      data: { leadId, actorId, type, details },
    });
  }
}
