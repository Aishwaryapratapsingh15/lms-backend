import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import type { Response } from 'express';
import { EmailDomainService } from './email-domain.service';
import { FormKindName } from './form-abuse.guard';
import { FormRateLimitService } from './form-rate-limit.service';
import {
  FormProtectionConfig,
  loadFormProtectionConfig,
} from './form-protection.config';
import { evaluateSpam, SpamInput, spamVerdict } from './spam-detector';
import { maskEmail, maskIp } from './text.util';

/** What the checks decided about a submission that was let through. */
export interface Screening {
  /** Stored, but kept out of the normal inbox until someone looks at it. */
  needsReview: boolean;
  score: number;
  /** Signals that fired, e.g. "keyboard_sequence:company". Never visitor text. */
  reasons: string[];
}

export const CLEAN_SCREENING: Screening = {
  needsReview: false,
  score: 0,
  reasons: [],
};

// Deliberately vague: it must not tell a bot which signal fired.
export const SPAM_REJECTION_MESSAGE =
  'We could not accept your submission. Please check your details and try again.';
export const DISPOSABLE_EMAIL_MESSAGE =
  'Temporary email addresses are not accepted. Please use a permanent email address.';
export const UNDELIVERABLE_EMAIL_MESSAGE =
  'This email domain cannot receive email';

/**
 * The checks every website form submission goes through, cheapest first:
 *   screen()        per-email limit, spam score, disposable email provider
 *   verifyDomain()  DNS lookup of the email domain (run after the captcha, so
 *                   bots must solve it before they can make us do DNS work)
 * Rejections are 400 { message: [...] } (429 for the limit); submissions that
 * only look doubtful are accepted and sent on as normal (needsReview marks them
 * in the log only; nothing is held back). Each decision is logged
 * with the email and IP masked and no message text.
 */
@Injectable()
export class FormProtectionService {
  private readonly logger = new Logger('FormProtection');
  readonly cfg: FormProtectionConfig;

  constructor(
    config: ConfigService,
    private readonly rate: FormRateLimitService,
    private readonly emailDomain: EmailDomainService,
  ) {
    this.cfg = loadFormProtectionConfig((key) => config.get<string>(key));
  }

  async screen(
    form: FormKindName,
    input: SpamInput,
    ctx: { ip?: string; res: Response },
  ): Promise<Screening> {
    // At most N submissions per email address per hour. Keyed by a hash so the
    // counter table never holds addresses.
    const emailKey = createHash('sha256')
      .update(input.email.trim().toLowerCase())
      .digest('hex')
      .slice(0, 32);
    await this.rate.assertWithin(
      ctx.res,
      `forms:email:${emailKey}:1h`,
      this.cfg.rate.emailPerHour,
      3600,
      'email/hour',
    );

    const spam = evaluateSpam(input, this.cfg.spam);
    const verdict = spamVerdict(spam, this.cfg.spam);
    if (verdict === 'reject') {
      this.log('rejected', form, spam.score, spam.reasons, input.email, ctx.ip);
      throw new BadRequestException({ message: [SPAM_REJECTION_MESSAGE] });
    }

    const reasons = [...spam.reasons];
    let needsReview = verdict === 'review';

    if (this.emailDomain.isDisposable(input.email)) {
      if (this.cfg.email.disposableMode === 'reject') {
        this.log('rejected', form, spam.score, [...reasons, 'disposable_email'], input.email, ctx.ip);
        throw new BadRequestException({ message: [DISPOSABLE_EMAIL_MESSAGE] });
      }
      reasons.push('disposable_email');
      needsReview = true;
    }

    if (needsReview) {
      this.log('flagged, sent to sales', form, spam.score, reasons, input.email, ctx.ip);
    }
    return { needsReview, score: spam.score, reasons };
  }

  /**
   * The email domain must be able to receive mail. A DNS timeout or error does
   * not reject: the submission is accepted and only logged as flagged.
   */
  async verifyDomain(
    form: FormKindName,
    email: string,
    screening: Screening,
    ip?: string,
  ): Promise<Screening> {
    const status = await this.emailDomain.check(email);
    if (status === 'undeliverable') {
      this.log('rejected', form, screening.score, [...screening.reasons, 'email_domain'], email, ip);
      throw new BadRequestException({ message: [UNDELIVERABLE_EMAIL_MESSAGE] });
    }
    if (status === 'unverified') {
      const reasons = [...screening.reasons, 'dns_unverified'];
      this.log('flagged, sent to sales', form, screening.score, reasons, email, ip);
      return { ...screening, needsReview: true, reasons };
    }
    return screening;
  }

  private log(
    action: string,
    form: FormKindName,
    score: number,
    reasons: string[],
    email: string,
    ip?: string,
  ) {
    this.logger.warn(
      `${action} form=${form} score=${score} reasons=${reasons.join(',') || '-'} email=${maskEmail(email)} ip=${maskIp(ip)}`,
    );
  }
}
