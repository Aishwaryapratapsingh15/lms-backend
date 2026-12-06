import { createHmac, randomInt } from 'crypto';
import {
  BadRequestException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { LeadActivityType } from '@prisma/client';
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
import { EnquiryDto, EnquiryFormName } from './dto/enquiry.dto';

const ENQUIRY_FORM_LABELS: Record<EnquiryFormName, string> = {
  contact: 'Contact',
  requirements: 'Requirements',
  'talk-to-expert': 'Talk to an Expert',
  enquiry: 'Website',
};

@Injectable()
export class PublicFormsService {
  private readonly logger = new Logger(PublicFormsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly teamsNotifications: TeamsNotificationService,
    private readonly email: EmailService,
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

      // Someone who already has an open lead and contacts again should land
      // on that SAME lead, not spawn a second competing record — this is
      // the "one active lead per email/phone" rule the DB now enforces via
      // partial unique indexes (see migration
      // 20260910000000_add_lead_active_duplicate_unique_indexes). Without
      // this check, a repeat public-form submission from an existing
      // customer would crash with an unhandled unique-constraint error
      // instead of gracefully attaching to their existing lead.
      const existing = await tx.lead.findFirst({
        where: {
          archivedAt: null,
          OR: [{ email: { equals: email, mode: 'insensitive' } }, { phone }],
        },
      });
      if (existing) {
        await tx.leadActivity.create({
          data: {
            leadId: existing.id,
            type: LeadActivityType.UPDATED,
            details: {
              source: 'contact-form-resubmission',
              name: dto.name.trim(),
              companyName: dto.companyName.trim(),
              requirement: dto.requirement.trim(),
              product: this.optional(dto.product),
              message: this.optional(dto.message),
            },
          },
        });
        return { submission: created, lead: existing };
      }

      const leadRecord = await tx.lead.create({
        data: {
          fullName: dto.name.trim(),
          email,
          phone,
          company: dto.companyName.trim(),
          source: 'WEBSITE',
          leadType: 'EXTERNAL',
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
      return { submission: created, lead: leadRecord };
    });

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

  /**
   * The four website enquiry forms. Each one becomes a WEBSITE lead (or an
   * activity on the visitor's open lead), then the sales inbox is emailed.
   * A 500 after the lead is saved means only the email failed; the website
   * treats that as received.
   */
  async submitEnquiry(dto: EnquiryDto) {
    const email = dto.email.trim().toLowerCase();
    const name = dto.name.trim();
    const phone = this.fullPhone(dto.countryCode, dto.phone);
    const formLabel = ENQUIRY_FORM_LABELS[dto.formName];
    const details: Array<[string, string | undefined]> = [
      ['Form', formLabel],
      ['Company', dto.company],
      ['Industry', dto.industry],
      ['Looking for', dto.lookingFor],
      ['Interest', dto.interest],
      ['Service', dto.service],
      ['Product', dto.product],
      ['Project type', dto.projectType],
      ['Budget', dto.budget],
      ['Start', dto.start],
      ['Timeline', dto.timeline],
      ['Location', dto.location],
      ['Requirements', dto.requirements],
      ['Message', dto.message],
    ];

    const lead = await this.prisma.$transaction(async (tx) => {
      // Same "one active lead per email/phone" rule as submitContact.
      const existing = await tx.lead.findFirst({
        where: {
          archivedAt: null,
          OR: [
            { email: { equals: email, mode: 'insensitive' } },
            ...(phone ? [{ phone }] : []),
          ],
        },
      });
      if (existing) {
        await tx.leadActivity.create({
          data: {
            leadId: existing.id,
            type: LeadActivityType.UPDATED,
            details: {
              source: `website-${dto.formName}-resubmission`,
              name,
              ...Object.fromEntries(
                details
                  .filter(([, value]) => Boolean(value?.trim()))
                  .map(([label, value]) => [label, value!.trim()]),
              ),
            },
          },
        });
        return existing;
      }

      return tx.lead.create({
        data: {
          fullName: name,
          email,
          phone,
          company: this.optional(dto.company),
          product: this.optional(dto.product) ?? this.optional(dto.service),
          source: 'WEBSITE',
          leadType: 'EXTERNAL',
          notes: this.leadNotes(details),
        },
      });
    });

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
        subject: `New ${formLabel} enquiry from ${name}`,
        html: this.tableEmailHtml(`New ${formLabel} enquiry`, [
          ['Name', name],
          ['Email', email],
          ['Phone', phone ?? ''],
          ...details.map(([label, value]): [string, string] => [
            label,
            value?.trim() ?? '',
          ]),
        ]),
        text: `New ${formLabel} enquiry from ${name}. Email: ${email}, Phone: ${phone ?? 'N/A'}`,
      });
    } catch (error) {
      this.logger.error(
        `Enquiry email failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new InternalServerErrorException({
        message: 'Enquiry stored, but email failed to send.',
        leadId: lead.id,
      });
    }

    return {
      status: 200,
      message: 'Enquiry received.',
      leadId: lead.id,
    };
  }

  async submitCareerApplication(
    dto: CareerApplicationDto,
    resume?: Express.Multer.File,
  ) {
    if (!resume?.size) {
      throw new BadRequestException('Resume is required');
    }
    const fileName = sanitizeFilename(resume.originalname);
    if (!/\.(pdf|docx?)$/i.test(fileName)) {
      throw new BadRequestException('Resume must be a PDF or Word file');
    }
    assertSafeAttachment(fileName, resume.buffer);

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
        link: this.optional(dto.link) ?? this.optional(dto.profile),
        source: this.optional(dto.source),
        resumeFileName: fileName,
        resumeSize: resume.size,
      },
    });

    try {
      await this.sendMail({
        to: this.recipientList('CAREERS_TO', 'HR@EICETECHNOLOGY.COM'),
        replyTo: application.email,
        subject: `Job application: ${application.role} - ${name}`,
        html: this.careerEmailHtml(application, {
          currentCtc: this.optional(dto.currentCtc),
          expectedCtc: this.optional(dto.expectedCtc),
        }),
        text: `Job application for ${application.role} from ${name}. Email: ${application.email}, Phone: ${application.phone}, Experience: ${application.experience}, Current CTC: ${dto.currentCtc ?? 'N/A'}, Expected CTC: ${dto.expectedCtc ?? 'N/A'}`,
        attachments: [{ filename: fileName, content: resume.buffer }],
      });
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

  /** "+91" + "99999 99999" -> "+91 9999999999"; null without a number. */
  private fullPhone(countryCode?: string, phone?: string) {
    const number = phone?.replace(/\s+/g, '').trim();
    if (!number) return null;
    const code = countryCode?.trim().replace(/^\+?/, '+');
    return code && code !== '+' ? `${code} ${number}` : number;
  }

  private tableEmailHtml(title: string, rows: Array<[string, string]>) {
    const tableRows = rows
      .filter(([, value]) => value !== '')
      .map(
        ([label, value]) =>
          `<tr><th align="left">${this.escape(label)}</th><td>${this.escape(value)}</td></tr>`,
      )
      .join('');
    return `<html><body><h2 style="text-align:center">${this.escape(title)}</h2><table style="width:100%;border-collapse:collapse" border="1">${tableRows}</table></body></html>`;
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

  private careerEmailHtml(
    application: {
      role: string;
      experience: string;
      name: string;
      email: string;
      phone: string;
      location: string;
      notice: string;
      link: string | null;
      source: string | null;
    },
    ctc: { currentCtc: string | null; expectedCtc: string | null },
  ) {
    const rows: Array<[string, string]> = [
      ['Position', application.role],
      ['Experience', application.experience],
      ['Current CTC', ctc.currentCtc ?? 'N/A'],
      ['Expected CTC', ctc.expectedCtc ?? 'N/A'],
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
