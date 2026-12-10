import { ValidateBy, ValidationArguments } from 'class-validator';

/**
 * Name, company and email rules of the website forms. The pattern strings are
 * the ones in the website's src/lib/validity.ts, character for character, so
 * the browser and this API accept and reject exactly the same text (a test
 * checks it). Each pattern is anchored to the WHOLE value and uses Unicode
 * property escapes: \p{L} letter, \p{M} combining mark, \p{N} number.
 */
export const NAME_MAX_LENGTH = 80;
export const COMPANY_MAX_LENGTH = 120;
export const EMAIL_MAX_LENGTH = 254;

/** Letters of any script, spaces . ' -; at least 2 letters. */
export const NAME_PATTERN =
  "(?=.*[\\p{L}\\p{M}].*[\\p{L}\\p{M}]) *[\\p{L}\\p{M}][\\p{L}\\p{M} .'\\-]*";

/** Letters, digits, spaces and & . , ' - ( ) / +; at least 2 characters incl. a letter. */
export const COMPANY_PATTERN =
  "(?=.*[\\p{L}\\p{M}])(?=.*[\\p{L}\\p{M}\\p{N}].*[\\p{L}\\p{M}\\p{N}]) *[\\p{L}\\p{M}\\p{N}][\\p{L}\\p{M}\\p{N} &.,'\\-\\(\\)\\/+]*";

/** One @, a local part of letters/digits/._%+'-, a dotted domain ending in 2+ letters. */
export const EMAIL_PATTERN =
  "[\\p{L}\\p{N}._%+'\\-]+@(?:[\\p{L}\\p{N}](?:[\\p{L}\\p{N}\\-]*[\\p{L}\\p{N}])?\\.)+\\p{L}{2,}";

const whole = (source: string) => new RegExp(`^(?:${source})$`, 'u');

export const NAME_RE = whole(NAME_PATTERN);
export const COMPANY_RE = whole(COMPANY_PATTERN);
export const EMAIL_RE = whole(EMAIL_PATTERN);

export const isValidName = (value: string) =>
  value.length <= NAME_MAX_LENGTH && NAME_RE.test(value);
export const isValidCompany = (value: string) =>
  value.length <= COMPANY_MAX_LENGTH && COMPANY_RE.test(value);
export const isValidEmail = (value: string) =>
  value.length <= EMAIL_MAX_LENGTH && EMAIL_RE.test(value);

type TextRule = { re: RegExp; max: number; rule: string };

/**
 * One validator per field, so a bad value yields exactly one message naming
 * the field and the rule ("name is required", "company must be at most 120
 * characters", "name must have at least 2 letters ..."), never the visitor's
 * text.
 */
function textRule({ re, max, rule }: TextRule) {
  return ValidateBy({
    name: 'textRule',
    validator: {
      validate: (value: unknown) =>
        typeof value === 'string' && value.length <= max && re.test(value),
      defaultMessage: ({ property, value }: ValidationArguments) => {
        if (value === undefined || value === null || value === '') {
          return `${property} is required`;
        }
        if (typeof value !== 'string') return `${property} must be a string`;
        if (value.length > max) {
          return `${property} must be at most ${max} characters`;
        }
        return `${property} ${rule}`;
      },
    },
  });
}

/** Any single-line text, required, up to `max` characters (role, location, ...). */
export const RequiredLine = (max: number) =>
  textRule({ re: /^[^\r\n]+$/u, max, rule: 'is invalid' });

/** A person's name: required, max 80. */
export const PersonName = () =>
  textRule({
    re: NAME_RE,
    max: NAME_MAX_LENGTH,
    rule: 'must have at least 2 letters and use only letters, spaces, dots, apostrophes and hyphens',
  });

/** A company name: max 120. Pair with IsOptional/ValidateIf where it is not always required. */
export const CompanyName = () =>
  textRule({
    re: COMPANY_RE,
    max: COMPANY_MAX_LENGTH,
    rule: "must have at least 2 characters including a letter, and use only letters, numbers, spaces and & . , ' - ( ) / +",
  });

/** An email address: required, max 254, no whitespace. */
export const EmailAddress = () =>
  textRule({
    re: EMAIL_RE,
    max: EMAIL_MAX_LENGTH,
    rule: 'must be a valid email address',
  });
