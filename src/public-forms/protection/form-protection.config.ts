/**
 * Every threshold of the website-form protection (spam scoring, email checks,
 * rate limits) in one place. Each value has a default here and can be
 * overridden with the env var named in the comment, so tuning never needs a
 * code change. See WEBSITE_FORMS_API.md ("Validation, spam and rate limits").
 */

export type DisposableMode = 'reject' | 'flag' | 'off';

export interface FormProtectionConfig {
  spam: {
    /** Score at or above which a submission is rejected (FORM_SPAM_REJECT_SCORE). */
    rejectScore: number;
    /** Score at or above which it is stored for review (FORM_SPAM_REVIEW_SCORE). */
    reviewScore: number;
    /** A form sent faster than this is suspicious (FORM_MIN_FILL_SECONDS). */
    minFillSeconds: number;
    /** A message shorter than this is "very short" (FORM_SPAM_MIN_MESSAGE_LENGTH). */
    minMessageLength: number;
    /** The same character this many times in a row (FORM_SPAM_REPEAT_RUN). */
    repeatRun: number;
    /** Consecutive keys of one keyboard row (FORM_SPAM_KEYBOARD_RUN). */
    keyboardRun: number;
    /** Latin word with this many consonants in a row looks random (FORM_SPAM_CONSONANT_RUN). */
    consonantRun: number;
    /** Words at least this long are also checked for entropy (FORM_SPAM_ENTROPY_MIN_LENGTH). */
    entropyMinLength: number;
    /** Shannon entropy (bits per character) of a random-looking word (FORM_SPAM_MIN_ENTROPY). */
    minEntropy: number;
    /** Vowel share below which a long, high-entropy word looks random (FORM_SPAM_MAX_VOWEL_RATIO). */
    maxVowelRatio: number;
  };
  email: {
    /** Look up MX/A records of the email domain (FORM_EMAIL_DNS_CHECK=false to skip). */
    dnsCheck: boolean;
    /** Per-lookup timeout in ms (FORM_EMAIL_DNS_TIMEOUT_MS). */
    dnsTimeoutMs: number;
    /** How long a lookup result is cached (FORM_EMAIL_DNS_CACHE_HOURS). */
    dnsCacheHours: number;
    /** Accept a domain with no MX record but an A/AAAA record (FORM_EMAIL_A_FALLBACK). */
    allowAFallback: boolean;
    /** What to do with temporary-email providers: reject, flag or off (FORM_DISPOSABLE_EMAIL_MODE). */
    disposableMode: DisposableMode;
    /** Extra blocked domains, comma separated (FORM_DISPOSABLE_EMAIL_EXTRA). */
    extraDisposableDomains: string[];
  };
  rate: {
    /** Submissions per IP per 15 minutes, all forms together (FORM_RATE_IP_15MIN). */
    ipPer15Min: number;
    /** Submissions per IP per day, all forms together (FORM_RATE_IP_DAY). */
    ipPerDay: number;
    /** Submissions per email address per hour (FORM_RATE_EMAIL_HOUR). */
    emailPerHour: number;
    /** Submissions per browser session id per 15 minutes (FORM_RATE_SESSION_15MIN). */
    sessionPer15Min: number;
    /** Extra, stricter limit for job applications per IP per hour (FORM_RATE_CAREERS_IP_HOUR). */
    careersIpPerHour: number;
  };
  /** Where submissions held for review are mailed, if anywhere (FORM_REVIEW_TO). */
  reviewTo: string[];
}

export const FORM_PROTECTION_DEFAULTS: FormProtectionConfig = {
  spam: {
    rejectScore: 9,
    reviewScore: 4,
    minFillSeconds: 3,
    minMessageLength: 10,
    repeatRun: 4,
    keyboardRun: 5,
    consonantRun: 6,
    entropyMinLength: 8,
    minEntropy: 3.0,
    maxVowelRatio: 0.2,
  },
  email: {
    dnsCheck: true,
    dnsTimeoutMs: 2500,
    dnsCacheHours: 6,
    allowAFallback: true,
    disposableMode: 'flag',
    extraDisposableDomains: [],
  },
  rate: {
    ipPer15Min: 5,
    ipPerDay: 20,
    emailPerHour: 3,
    sessionPer15Min: 5,
    careersIpPerHour: 3,
  },
  reviewTo: [],
};

/**
 * How much each spam signal adds to the score. Kept apart from the
 * thresholds above on purpose. Weak signals (links, html, too-fast fill, repeats,
 * short messages) stay under the review score alone. Gibberish in an identity
 * field (keyboard row, filler word) reaches it alone by design: a company named
 * "asdfghj" is held for review.
 */
export const SPAM_WEIGHTS = {
  /** Hidden honeypot field filled in: always rejected. */
  honeypot: 100,
  /** Form sent faster than a person can fill it. */
  tooFast: 3,
  /** Link or HTML inside a name or company field. */
  urlInIdentity: 6,
  /** HTML tags in any plain-text field. */
  html: 3,
  /** One / two / three-or-more links in a message. */
  links: [0, 1, 3, 6] as const,
  /** The same character repeated. */
  repeatedChars: 3,
  /** Keyboard-row or counting sequence in a name, company or email. */
  keyboardIdentity: 4,
  /** Keyboard-row sequence in a message (less telling: people type "asdf" in prose). */
  keyboardMessage: 2,
  /** Random-looking word. */
  randomText: 3,
  /** "test", "asdf", "xxx"... as the whole value of an identity field. */
  fillerIdentity: 4,
  /** The same as the whole message. */
  fillerMessage: 3,
  /** Name and company are the same text. */
  nameEqualsCompany: 2,
  /** Company equals the email local part. */
  companyEqualsLocalPart: 2,
  /** Name equals the email local part (common for real people, so light). */
  nameEqualsLocalPart: 1,
  /** Message shorter than the minimum length. */
  shortMessage: 1,
  /** Message of a single word. */
  oneWordMessage: 2,
} as const;

type Getter = (key: string) => string | undefined;

function num(value: string | undefined, fallback: number, min = 0): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
}

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  return ['true', '1', 'yes', 'on'].includes(value.trim().toLowerCase());
}

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function loadFormProtectionConfig(get: Getter): FormProtectionConfig {
  const d = FORM_PROTECTION_DEFAULTS;
  const mode = get('FORM_DISPOSABLE_EMAIL_MODE')?.trim().toLowerCase();
  return {
    spam: {
      rejectScore: num(get('FORM_SPAM_REJECT_SCORE'), d.spam.rejectScore, 1),
      reviewScore: num(get('FORM_SPAM_REVIEW_SCORE'), d.spam.reviewScore, 1),
      minFillSeconds: num(get('FORM_MIN_FILL_SECONDS'), d.spam.minFillSeconds),
      minMessageLength: num(get('FORM_SPAM_MIN_MESSAGE_LENGTH'), d.spam.minMessageLength),
      repeatRun: num(get('FORM_SPAM_REPEAT_RUN'), d.spam.repeatRun, 2),
      keyboardRun: num(get('FORM_SPAM_KEYBOARD_RUN'), d.spam.keyboardRun, 3),
      consonantRun: num(get('FORM_SPAM_CONSONANT_RUN'), d.spam.consonantRun, 3),
      entropyMinLength: num(get('FORM_SPAM_ENTROPY_MIN_LENGTH'), d.spam.entropyMinLength, 4),
      minEntropy: num(get('FORM_SPAM_MIN_ENTROPY'), d.spam.minEntropy),
      maxVowelRatio: num(get('FORM_SPAM_MAX_VOWEL_RATIO'), d.spam.maxVowelRatio),
    },
    email: {
      dnsCheck: bool(get('FORM_EMAIL_DNS_CHECK'), d.email.dnsCheck),
      dnsTimeoutMs: num(get('FORM_EMAIL_DNS_TIMEOUT_MS'), d.email.dnsTimeoutMs, 200),
      dnsCacheHours: num(get('FORM_EMAIL_DNS_CACHE_HOURS'), d.email.dnsCacheHours),
      allowAFallback: bool(get('FORM_EMAIL_A_FALLBACK'), d.email.allowAFallback),
      disposableMode:
        mode === 'reject' || mode === 'flag' || mode === 'off'
          ? mode
          : d.email.disposableMode,
      extraDisposableDomains: list(get('FORM_DISPOSABLE_EMAIL_EXTRA')),
    },
    rate: {
      ipPer15Min: num(get('FORM_RATE_IP_15MIN'), d.rate.ipPer15Min, 1),
      ipPerDay: num(get('FORM_RATE_IP_DAY'), d.rate.ipPerDay, 1),
      emailPerHour: num(get('FORM_RATE_EMAIL_HOUR'), d.rate.emailPerHour, 1),
      sessionPer15Min: num(get('FORM_RATE_SESSION_15MIN'), d.rate.sessionPer15Min, 1),
      careersIpPerHour: num(get('FORM_RATE_CAREERS_IP_HOUR'), d.rate.careersIpPerHour, 1),
    },
    reviewTo: (get('FORM_REVIEW_TO') ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  };
}
