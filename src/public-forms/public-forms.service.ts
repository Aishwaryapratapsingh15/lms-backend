import { createHmac, randomInt } from 'crypto';
import {
  BadRequestException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { Lead, LeadActivityType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ContactSubmissionDto } from './dto/contact-submission.dto';
import { SendOtpDto } from './dto/send-otp.dto';
import { SubmitPublicFormDto } from './dto/submit-public-form.dto';
import { TeamsNotificationService } from '../notifications/teams-notification.service';
import { EmailService } from '../email/email.service';
import {
  assertSafeAttachment,
  sanitizeFilename,
} from '../email/attachment.util';
import { CareerApplicationDto } from './dto/career-application.dto';
import {
  WebsiteEnquiryDto,
  WebsiteFormName,
} from './dto/website-enquiry.dto';

import {
  CLEAN_SCREENING,
  FormProtectionService,
  Screening,
} from './protection/form-protection.service';
import { buildEnquirySubject } from './protection/subject.util';
import { sanitizeHeaderValue } from './protection/text.util';

const MAX_RESUME_BYTES = 5 * 1024 * 1024;

const WEBSITE_FORM_LABELS: Record<WebsiteFormName, string> = {
  contact: 'Website contact',
  requirements: 'Home page requirements',
  'talk-to-expert': 'Talk to an Expert',
  enquiry: 'Contact page',
};

@Injectable()
export class PublicFormsService {
  private readonly logger = new Logger(PublicFormsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly teamsNotifications: TeamsNotificationService,
    private readonly email: EmailService,
    private readonly protection: FormProtectionService,
  ) {}

  async sendOtp(dto: SendOtpDto) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.publicEmailOtp.findUnique({
      where: { email },
    });
    const cooldownSeconds = Number(
      this.config.get('PUBLIC_OTP_RESEND_SECONDS') ?? 60,
    );

    if (
      existing &&
      Date.now() - existing.lastSentAt.getTime() < cooldownSeconds * 1000
    ) {
      throw new HttpException(
        {
          message: `Please wait ${cooldownSeconds} seconds before requesting another OTP`,
        },
        429,
      );
    }

    const otp = randomInt(100000, 1000000).toString();
    const ttlMinutes = Number(this.config.get('PUBLIC_OTP_TTL_MINUTES') ?? 10);

    await this.sendMail({
      to: email,
      subject: 'Your One-Time Password (OTP)',
      html: this.otpEmailHtml(otp),
      text: `Your OTP is ${otp}. It is valid for ${ttlMinutes} minutes.`,
    });

    await this.prisma.publicEmailOtp.upsert({
      where: { email },
      create: {
        email,
        otpHash: this.hashOtp(email, otp),
        expiresAt: new Date(Date.now() + ttlMinutes * 60_000),
      },
      update: {
        otpHash: this.hashOtp(email, otp),
        expiresAt: new Date(Date.now() + ttlMinutes * 60_000),
        lastSentAt: new Date(),
        attempts: 0,
      },
    });

    return { status: 200, message: 'OTP sent successfully', email };
  }

  async clearOtp(rawEmail: string) {
    const email = rawEmail.trim().toLowerCase();
    await this.prisma.publicEmailOtp.deleteMany({ where: { email } });
    return { status: 200, message: 'OTP cleared successfully' };
  }

  async submitVerifiedForm(dto: SubmitPublicFormDto) {
    const email = dto.email.trim().toLowerCase();
    const storedOtp = await this.prisma.publicEmailOtp.findUnique({
      where: { email },
    });

    const otpFailed = new HttpException(
      { message: 'OTP verification failed' },
      400,
    );

    if (!storedOtp || storedOtp.expiresAt.getTime() < Date.now()) {
      throw otpFailed;
    }

    const maxAttempts = Number(
      this.config.get('PUBLIC_OTP_MAX_ATTEMPTS') ?? 5,
    );
    if (storedOtp.attempts >= maxAttempts) {
      // Lock this OTP out regardless of which IP the guesses came from —
      // the per-route rate limit alone only throttles a single source IP.
      await this.prisma.publicEmailOtp.delete({ where: { email } });
      throw new HttpException(
        {
          message: 'Too many incorrect attempts. Please request a new OTP.',
        },
        400,
      );
    }

    if (storedOtp.otpHash !== this.hashOtp(email, dto.otp.trim())) {
      await this.prisma.publicEmailOtp.update({
        where: { email },
        data: { attempts: { increment: 1 } },
      });
      throw otpFailed;
    }

    const submission = await this.prisma.$transaction(async (tx) => {
      const created = await tx.publicFormSubmission.create({
        data: {
          name: this.optional(dto.name),
          email,
          contact: this.optional(dto.contact),
          service: this.optional(dto.product),
          message: this.optional(dto.message),
        },
      });
      await tx.publicEmailOtp.delete({ where: { email } });
      return created;
    });

    try {
      const name = this.optional(dto.name) ?? 'Website visitor';
      await this.sendMail({
        to: this.recipientList(
          'PUBLIC_ENQUIRY_TO',
          'HR@EICETECHNOLOGY.COM,harshita.chaurasiya@eicetechnology.com,info@eicetechnology.com,amit.srivastava@eicetechnology.com',
        ),
        subject: `User Message from ${name}`,
        html: this.enquiryEmailHtml(dto),
        text: `User Query - Name: ${name}, Email: ${email}, Contact: ${dto.contact ?? ''}, Message: ${dto.message ?? ''}`,
      });
    } catch {
      throw new InternalServerErrorException({
        message: 'User data stored, but email sending failed',
        submissionId: submission.id,
      });
    }

    return {
      status: 200,
      message: 'User data stored, email sent successfully',
      email_verified: true,
      submissionId: submission.id,
    };
  }

  async submitContact(dto: ContactSubmissionDto) {
    const email = dto.email.trim().toLowerCase();
    const phone = `+${dto.phoneCode.trim()} ${dto.phone.trim()}`;
    const { submission, lead } = await this.prisma.$transaction(async (tx) => {
      const created = await tx.contactSubmission.create({
        data: {
          name: dto.name.trim(),
          companyName: dto.companyName.trim(),
          role: this.optional(dto.role),
          email,
          phone: dto.phone.trim(),
          phoneCode: dto.phoneCode.trim(),
          country: this.optional(dto.country),
          address: dto.address.trim(),
          requirement: dto.requirement.trim(),
          product: this.optional(dto.product),
          message: this.optional(dto.message),
        },
      });

      const lead = await this.attachOrCreateLead(tx, {
        email,
        phone,
        resubmissionSource: 'contact-form-resubmission',
        details: {
          name: dto.name.trim(),
          companyName: dto.companyName.trim(),
          requirement: dto.requirement.trim(),
          product: this.optional(dto.product),
          message: this.optional(dto.message),
        },
        create: {
          fullName: dto.name.trim(),
          company: dto.companyName.trim(),
          notes: this.leadNotes([
            ['Form', 'Contact'],
            ['Role', dto.role],
            ['Country', dto.country],
            ['Address', dto.address],
            ['Product', dto.product],
            ['Requirement', dto.requirement],
            ['Message', dto.message],
          ]),
        },
      });
      return { submission: created, lead };
    });

    await this.announceLead(lead, email);

    try {
      await this.sendMail({
        to: this.recipientList(
          'PUBLIC_CONTACT_TO',
          'rahul.singh@eicetechnology.com,sameer.parashar@eicetechnology.com,amit.srivastava@eicetechnology.com',
        ),
        bcc: this.recipientList(
          'PUBLIC_CONTACT_BCC',
          'uma.tripathi@eicetechnology.com,ankit.rawat@eicetechnology.com',
        ),
        subject: `New Contact Form Submission from ${dto.name.trim()}`,
        html: this.contactEmailHtml(dto),
        text: `New contact form from ${dto.name.trim()}. Email: ${email}, Phone: +${dto.phoneCode.trim()} ${dto.phone.trim()}`,
      });
    } catch {
      throw new InternalServerErrorException({
        message: 'Form stored, but email failed to send.',
        submissionId: submission.id,
      });
    }

    return {
      status: 200,
      message: 'Form data stored and email sent successfully.',
      submissionId: submission.id,
    };
  }

  /** Any enquiry form on the new website. No OTP: the lead is created at once. */
  async submitEnquiry(
    dto: WebsiteEnquiryDto,
    screening: Screening = CLEAN_SCREENING,
  ) {
    const email = dto.email.toLowerCase();
    const phone = this.fullPhone(dto.countryCode, dto.phone);
    const formLabel = WEBSITE_FORM_LABELS[dto.formName];
    const lookingFor = dto.lookingFor ?? dto.interest;
    const timeline = dto.timeline ?? dto.start;
    const message = dto.message ?? dto.requirements;
    const fields: Array<[string, string | undefined]> = [
      ['Form', formLabel],
      ['Looking for', lookingFor],
      ['Service', dto.service],
      ['Product', dto.product],
      ['Industry', dto.industry],
      ['Project type', dto.projectType],
      ['Location', dto.location],
      ['Timeline', timeline],
      ['Budget', dto.budget],
      ['Currency', dto.currency],
      ['Message', message],
    ];

    const screeningData = {
      needsReview: screening.needsReview,
      spamScore: screening.score,
      spamReasons: screening.reasons,
    };

    // Doubtful submissions are stored for the team to look at, but they do not
    // become leads, ping Teams or reach the sales inbox.
    if (screening.needsReview) {
      const held = await this.prisma.websiteEnquiry.create({
        data: {
          formName: dto.formName,
          name: dto.name,
          email,
          phone,
          company: dto.company,
          lookingFor,
          service: dto.service,
          product: dto.product,
          industry: dto.industry,
          projectType: dto.projectType,
          location: dto.location,
          timeline,
          budget: dto.budget,
          currency: dto.currency,
          message,
          ...screeningData,
        },
      });
      await this.notifyReviewers(
        `[REVIEW] ${buildEnquirySubject({ ...dto, formName: formLabel })}`,
        this.tableEmailHtml(`Enquiry held for review (${formLabel})`, [
          ['Name', dto.name],
          ['Email', email],
          ['Company', dto.company ?? ''],
          ['Spam score', String(screening.score)],
          ['Reasons', screening.reasons.join(', ')],
          ['Message', message ?? ''],
        ]),
        `Enquiry ${held.id} held for review. Score ${screening.score}: ${screening.reasons.join(', ')}`,
        undefined,
        // Not the main sales list: the BCC list, so a held enquiry is never silent.
        this.recipientList(
          'PUBLIC_CONTACT_BCC',
          'uma.tripathi@eicetechnology.com,ankit.rawat@eicetechnology.com',
        ),
      );
      return {
        status: 200,
        message: 'Enquiry received',
        enquiryId: held.id,
      };
    }

    const { enquiry, lead } = await this.prisma.$transaction(async (tx) => {
      const lead = await this.attachOrCreateLead(tx, {
        email,
        phone,
        resubmissionSource: `website-${dto.formName}-resubmission`,
        details: Object.fromEntries(
          fields.filter(([, value]) => value).map(([k, v]) => [k, v!]),
        ),
        create: {
          fullName: dto.name,
          company: dto.company ?? null,
          product: dto.product ?? dto.service ?? null,
          notes: this.leadNotes(fields),
        },
      });
      const enquiry = await tx.websiteEnquiry.create({
        data: {
          formName: dto.formName,
          name: dto.name,
          email,
          phone,
          company: dto.company,
          lookingFor,
          service: dto.service,
          product: dto.product,
          industry: dto.industry,
          projectType: dto.projectType,
          location: dto.location,
          timeline,
          budget: dto.budget,
          currency: dto.currency,
          message,
          leadId: lead.id,
          ...screeningData,
        },
      });
      return { enquiry, lead };
    });

    await this.announceLead(lead, email);

    try {
      await this.sendMail({
        to: this.recipientList(
          'PUBLIC_CONTACT_TO',
          'rahul.singh@eicetechnology.com,sameer.parashar@eicetechnology.com,amit.srivastava@eicetechnology.com',
        ),
        bcc: this.recipientList(
          'PUBLIC_CONTACT_BCC',
          'uma.tripathi@eicetechnology.com,ankit.rawat@eicetechnology.com',
        ),
        replyTo: email,
        subject: buildEnquirySubject({ ...dto, formName: formLabel }),
        html: this.tableEmailHtml(`New ${formLabel} enquiry`, [
          ['Name', dto.name],
          ['Email', email],
          ['Phone', phone ?? ''],
          ['Company', dto.company ?? ''],
          ...fields.slice(1).map(([k, v]): [string, string] => [k, v ?? '']),
        ]),
        text: `New ${formLabel} enquiry from ${dto.name}. Email: ${email}, Phone: ${phone ?? 'N/A'}`,
      });
    } catch (error) {
      this.logger.error(
        `Website enquiry email failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new InternalServerErrorException({
        message: 'Form stored, but email failed to send.',
        enquiryId: enquiry.id,
      });
    }

    return {
      status: 200,
      message: 'Enquiry received',
      enquiryId: enquiry.id,
    };
  }

  /**
   * An admin has looked at a held enquiry and decided it is real: it now gets
   * the normal treatment (lead created or attached, Teams, acknowledgement and
   * the sales email), exactly as if it had passed screening.
   */
  async releaseEnquiry(id: string) {
    const held = await this.prisma.websiteEnquiry.findUnique({ where: { id } });
    if (!held) throw new NotFoundException('Enquiry not found');
    if (!held.needsReview) {
      throw new BadRequestException({
        message: ['This enquiry is not held for review'],
      });
    }

    const formLabel =
      WEBSITE_FORM_LABELS[held.formName as WebsiteFormName] ?? held.formName;
    const fields: Array<[string, string | undefined]> = [
      ['Form', formLabel],
      ['Looking for', held.lookingFor ?? undefined],
      ['Service', held.service ?? undefined],
      ['Product', held.product ?? undefined],
      ['Industry', held.industry ?? undefined],
      ['Project type', held.projectType ?? undefined],
      ['Location', held.location ?? undefined],
      ['Timeline', held.timeline ?? undefined],
      ['Budget', held.budget ?? undefined],
      ['Currency', held.currency ?? undefined],
      ['Message', held.message ?? undefined],
    ];

    const lead = await this.prisma.$transaction(async (tx) => {
      const lead = await this.attachOrCreateLead(tx, {
        email: held.email,
        phone: held.phone,
        resubmissionSource: `website-${held.formName}-resubmission`,
        details: Object.fromEntries(
          fields.filter(([, value]) => value).map(([k, v]) => [k, v!]),
        ),
        create: {
          fullName: held.name,
          company: held.company ?? null,
          product: held.product ?? held.service ?? null,
          notes: this.leadNotes(fields),
        },
      });
      // updateMany with the flag in the filter: two admins releasing at once
      // cannot both win.
      const { count } = await tx.websiteEnquiry.updateMany({
        where: { id, needsReview: true },
        data: { needsReview: false, leadId: lead.id },
      });
      if (count === 0) {
        throw new BadRequestException({
          message: ['This enquiry is not held for review'],
        });
      }
      return lead;
    });

    await this.announceLead(lead, held.email);

    try {
      await this.sendMail({
        to: this.recipientList(
          'PUBLIC_CONTACT_TO',
          'rahul.singh@eicetechnology.com,sameer.parashar@eicetechnology.com,amit.srivastava@eicetechnology.com',
        ),
        bcc: this.recipientList(
          'PUBLIC_CONTACT_BCC',
          'uma.tripathi@eicetechnology.com,ankit.rawat@eicetechnology.com',
        ),
        replyTo: held.email,
        subject: buildEnquirySubject({ ...held, formName: formLabel }),
        html: this.tableEmailHtml(`New ${formLabel} enquiry`, [
          ['Name', held.name],
          ['Email', held.email],
          ['Phone', held.phone ?? ''],
          ['Company', held.company ?? ''],
          ...fields.slice(1).map(([k, v]): [string, string] => [k, v ?? '']),
        ]),
        text: `New ${formLabel} enquiry from ${held.name}. Email: ${held.email}, Phone: ${held.phone ?? 'N/A'}`,
      });
    } catch (error) {
      this.logger.error(
        `Released enquiry email failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new InternalServerErrorException({
        message: 'Enquiry released and lead created, but email failed to send.',
        enquiryId: id,
        leadId: lead.id,
      });
    }

    return { status: 200, message: 'Enquiry released', enquiryId: id, leadId: lead.id };
  }

  /** Server-side resume checks: present, not empty, PDF/Word, within size. */
  validateResume(resume?: Express.Multer.File): string {
    if (!resume?.size) {
      throw new BadRequestException({ message: ['Resume is required'] });
    }
    if (resume.size > MAX_RESUME_BYTES) {
      throw new BadRequestException({
        message: ['Resume must be 5 MB or smaller'],
      });
    }
    const fileName = sanitizeFilename(resume.originalname);
    if (!/\.(pdf|docx?)$/i.test(fileName)) {
      throw new BadRequestException({
        message: ['Resume must be a PDF or Word file'],
      });
    }
    assertSafeAttachment(fileName, resume.buffer);
    return fileName;
  }

  /** Mail to the review inbox only (never the sales inbox). Failures are logged. */
  private async notifyReviewers(
    subject: string,
    html: string,
    text: string,
    attachments?: Array<{ filename: string; content: Buffer }>,
    fallbackTo?: string[],
  ) {
    const to = this.protection.cfg.reviewTo.length
      ? this.protection.cfg.reviewTo
      : (fallbackTo ?? []);
    if (!to.length) {
      this.logger.warn(
        'Submission held for review; FORM_REVIEW_TO is not set so no email was sent',
      );
      return;
    }
    try {
      await this.sendMail({
        to,
        subject: sanitizeHeaderValue(subject),
        html,
        text,
        attachments,
      });
    } catch (error) {
      this.logger.error(
        `Review email failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  listWebsiteEnquiries(needsReview?: boolean) {
    return this.prisma.websiteEnquiry.findMany({
      where: needsReview === undefined ? {} : { needsReview },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
  }

  listJobApplications(needsReview?: boolean) {
    return this.prisma.jobApplication.findMany({
      where: needsReview === undefined ? {} : { needsReview },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
  }

  async submitCareerApplication(
    dto: CareerApplicationDto,
    resume?: Express.Multer.File,
    screening: Screening = CLEAN_SCREENING,
  ) {
    const fileName = this.validateResume(resume);
    resume = resume!;

    const name = dto.name.trim();
    const application = await this.prisma.jobApplication.create({
      data: {
        role: dto.role.trim(),
        experience: dto.experience.trim(),
        name,
        email: dto.email.trim().toLowerCase(),
        phone: this.fullPhone(dto.countryCode, dto.phone) ?? dto.phone.trim(),
        location: dto.location.trim(),
        notice: dto.notice.trim(),
        currentCtc: dto.currentCtc,
        expectedCtc: dto.expectedCtc,
        link: this.optional(dto.profile) ?? this.optional(dto.link),
        source: this.optional(dto.source),
        resumeFileName: fileName,
        resumeSize: resume.size,
        needsReview: screening.needsReview,
        spamScore: screening.score,
        spamReasons: screening.reasons,
      },
    });

    const subject = sanitizeHeaderValue(
      `Job application: ${application.role} - ${name}`,
    );
    const attachments = [{ filename: fileName, content: resume.buffer }];

    try {
      if (screening.needsReview) {
        // Not for HR's normal inbox. The resume is only in memory, so it goes
        // to the review inbox (or HR, clearly marked, if none is configured).
        await this.sendReviewApplication(
          `[REVIEW] ${subject}`,
          application,
          screening,
          attachments,
        );
      } else {
        await this.sendMail({
          to: this.recipientList('CAREERS_TO', 'HR@EICETECHNOLOGY.COM'),
          replyTo: application.email,
          subject,
          html: this.careerEmailHtml(application),
          text: `Job application for ${application.role} from ${name}. Email: ${application.email}, Phone: ${application.phone}, Experience: ${application.experience}`,
          attachments,
        });
      }
    } catch (error) {
      // The resume is only ever held in memory, so if HR never got it the
      // row is useless. Drop it and fail so the applicant can retry.
      this.logger.error(
        `Career application email failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      await this.prisma.jobApplication
        .delete({ where: { id: application.id } })
        .catch(() => undefined);
      throw new InternalServerErrorException({
        message: 'We could not send your application. Please try again later.',
      });
    }

    await this.prisma.jobApplication
      .update({
        where: { id: application.id },
        data: { emailSentAt: new Date() },
      })
      .catch((error) =>
        this.logger.error(`Could not mark application sent: ${String(error)}`),
      );

    return {
      status: 200,
      message: 'Application received',
      applicationId: application.id,
    };
  }

  private async sendReviewApplication(
    subject: string,
    application: { email: string } & Parameters<
      PublicFormsService['careerEmailHtml']
    >[0],
    screening: Screening,
    attachments: Array<{ filename: string; content: Buffer }>,
  ) {
    const to = this.protection.cfg.reviewTo.length
      ? this.protection.cfg.reviewTo
      : this.recipientList('CAREERS_TO', 'HR@EICETECHNOLOGY.COM');
    await this.sendMail({
      to,
      subject,
      html: `<p><strong>Held for review.</strong> Score ${screening.score}: ${this.escape(screening.reasons.join(', '))}</p>${this.careerEmailHtml(application)}`,
      text: `Application held for review. Score ${screening.score}: ${screening.reasons.join(', ')}`,
      attachments,
    });
  }

  listGeneralEnquiries() {
    return this.prisma.publicFormSubmission.findMany({
      orderBy: { createdAt: 'desc' },
    });
  }

  private async sendMail(data: {
    to: string | string[];
    bcc?: string[];
    replyTo?: string;
    subject: string;
    html: string;
    text: string;
    attachments?: Array<{ filename: string; content: Buffer }>;
  }) {
    const host = this.config.get<string>('SMTP_HOST');
    const port = Number(this.config.get('SMTP_PORT') ?? 587);
    const user = this.config.get<string>('SMTP_USER');
    const pass = this.config.get<string>('SMTP_PASS');
    const from = this.config.get<string>('SMTP_FROM') ?? user;

    if (!host || !user || !pass || !from) {
      throw new Error('SMTP is not configured');
    }

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });

    await transporter.sendMail({ from, ...data });
  }

  /**
   * Someone who already has an open lead and contacts again should land on
   * that SAME lead, not spawn a second competing record — this is the "one
   * active lead per email/phone" rule the DB enforces via partial unique
   * indexes (see migration
   * 20260910000000_add_lead_active_duplicate_unique_indexes). Without this
   * check, a repeat public-form submission from an existing customer would
   * crash with a unique-constraint error instead of attaching to their lead.
   */
  private async attachOrCreateLead(
    tx: Prisma.TransactionClient,
    input: {
      email: string;
      phone: string | null;
      resubmissionSource: string;
      details: Record<string, string | null>;
      create: {
        fullName: string;
        company: string | null;
        product?: string | null;
        notes: string;
      };
    },
  ) {
    const existing = await tx.lead.findFirst({
      where: {
        archivedAt: null,
        OR: [
          { email: { equals: input.email, mode: 'insensitive' } },
          ...(input.phone ? [{ phone: input.phone }] : []),
        ],
      },
    });
    if (existing) {
      await tx.leadActivity.create({
        data: {
          leadId: existing.id,
          type: LeadActivityType.UPDATED,
          details: { source: input.resubmissionSource, ...input.details },
        },
      });
      return existing;
    }

    return tx.lead.create({
      data: {
        ...input.create,
        email: input.email,
        phone: input.phone,
        source: 'WEBSITE',
        leadType: 'EXTERNAL',
      },
    });
  }

  /** Teams ping for sales and the acknowledgement email to the visitor. */
  private async announceLead(lead: Lead, email: string) {
    await this.teamsNotifications.notifyNewLead({
      id: lead.id,
      fullName: lead.fullName,
      company: lead.company,
      email: lead.email,
      phone: lead.phone,
      source: lead.source,
      assignedToName: null,
    });

    await this.email.sendLeadAcknowledgementEmail({
      leadId: lead.id,
      toEmail: email,
      clientName: lead.fullName,
    });
  }

  /** "+91" + "98765 43210" -> "+91 98765 43210"; null when there is no number. */
  private fullPhone(countryCode?: string, phone?: string) {
    const number = phone?.trim();
    if (!number) return null;
    const code = countryCode?.trim().replace(/^\+/, '');
    return code ? `+${code} ${number}` : number;
  }

  private tableEmailHtml(title: string, rows: Array<[string, string]>) {
    const tableRows = rows
      .filter(([, value]) => value)
      .map(
        ([label, value]) =>
          `<tr><th align="left">${this.escape(label)}</th><td>${this.escape(value)}</td></tr>`,
      )
      .join('');
    return `<html><body><h2 style="text-align:center">${this.escape(title)}</h2><table style="width:100%;border-collapse:collapse" border="1">${tableRows}</table></body></html>`;
  }

  private hashOtp(email: string, otp: string) {
    const secret =
      this.config.get<string>('PUBLIC_OTP_HASH_SECRET') ??
      this.config.get<string>('JWT_ACCESS_SECRET');
    if (!secret) {
      throw new Error(
        'PUBLIC_OTP_HASH_SECRET or JWT_ACCESS_SECRET must be configured',
      );
    }
    return createHmac('sha256', secret).update(`${email}:${otp}`).digest('hex');
  }

  private recipientList(key: string, fallback: string) {
    return (this.config.get<string>(key) ?? fallback)
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
  }

  private optional(value?: string) {
    const trimmed = value?.trim();
    return trimmed ? trimmed : null;
  }

  private leadNotes(entries: Array<[string, string | undefined]>) {
    return entries
      .filter(([, value]) => Boolean(value?.trim()))
      .map(([label, value]) => `${label}: ${value!.trim()}`)
      .join('\n');
  }

  private escape(value?: string) {
    return (value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  private otpEmailHtml(otp: string) {
    const minutes = Number(this.config.get('PUBLIC_OTP_TTL_MINUTES') ?? 10);
    return `<html><body style="font-family:Arial,sans-serif;background:#f4f4f4;padding:20px"><div style="max-width:600px;margin:auto;background:#fff;padding:20px;border-radius:10px;text-align:center"><h2>Email verification</h2><p>Use this one-time password to complete verification:</p><div style="font-size:24px;font-weight:bold;background:#4CAF50;color:#fff;padding:10px 20px;border-radius:5px;display:inline-block">${otp}</div><p>This OTP is valid for ${minutes} minutes.</p><p>If you did not request it, you can ignore this email.</p></div></body></html>`;
  }

  private enquiryEmailHtml(dto: SubmitPublicFormDto) {
    return `<html><body style="font-family:Arial,sans-serif"><h2>User Message</h2><p><strong>Name:</strong> ${this.escape(dto.name) || 'N/A'}</p><p><strong>Email:</strong> ${this.escape(dto.email)}</p><p><strong>Contact:</strong> ${this.escape(dto.contact) || 'N/A'}</p><p><strong>Service/Product:</strong> ${this.escape(dto.product) || 'N/A'}</p><p><strong>Message:</strong><br>${this.escape(dto.message) || 'N/A'}</p></body></html>`;
  }

  private careerEmailHtml(application: {
    role: string;
    experience: string;
    name: string;
    email: string;
    phone: string;
    location: string;
    notice: string;
    currentCtc: { toString(): string } | null;
    expectedCtc: { toString(): string } | null;
    link: string | null;
    source: string | null;
  }) {
    const lpa = (value: { toString(): string } | null) =>
      value === null ? 'N/A' : `${value.toString()} LPA`;
    const rows: Array<[string, string]> = [
      ['Position', application.role],
      ['Experience', application.experience],
      ['Current CTC', lpa(application.currentCtc)],
      ['Expected CTC', lpa(application.expectedCtc)],
      ['Name', application.name],
      ['Email', application.email],
      ['Phone', application.phone],
      ['Current location', application.location],
      ['Notice period', application.notice],
      ['LinkedIn / portfolio', application.link ?? 'N/A'],
      ['Source', application.source ?? ''],
    ];
    const tableRows = rows
      .map(
        ([label, value]) =>
          `<tr><th align="left">${label}</th><td>${this.escape(value)}</td></tr>`,
      )
      .join('');
    return `<html><body><h2 style="text-align:center">New Job Application</h2><table style="width:100%;border-collapse:collapse" border="1">${tableRows}</table><p>The resume is attached.</p></body></html>`;
  }

  private contactEmailHtml(dto: ContactSubmissionDto) {
    const rows: Array<[string, string]> = [
      ['Name', dto.name],
      ['Company', dto.companyName],
      ['Role', dto.role ?? ''],
      ['Email', dto.email],
      ['Phone', `+${dto.phoneCode} ${dto.phone}`],
      ['Country', dto.country ?? ''],
      ['Address', dto.address],
      ['Product', dto.product ?? ''],
      ['Requirement', dto.requirement],
      ['Message', dto.message ?? ''],
    ];
    const tableRows = rows
      .map(
        ([label, value]) =>
          `<tr><th align="left">${label}</th><td>${this.escape(value)}</td></tr>`,
      )
      .join('');
    return `<html><body><h2 style="text-align:center">New Submission</h2><table style="width:100%;border-collapse:collapse" border="1">${tableRows}</table></body></html>`;
  }
}
