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

const NAME_PATTERN_RULE =
  'must have at least 2 letters and use only letters, spaces, dots, apostrophes and hyphens';
const NAME_REAL_RULE =
  'does not look like a real name (every name needs vowels, and cannot start with 3 consonants or use sequences like abc/xyz)';

// Letter pairs/triples that sound as one consonant: Shreya, Christopher, Dhruv, Schmidt.
const CONSONANT_UNITS = /sch|sh|ch|th|kh|gh|ph|dh|bh|jh|wh|zh|ck|ng/g;
// 3-consonant starts that are genuine English/European names: Strauss, Spring, Scribner.
const ALLOWED_TRIPLE_START = /^(?:str|spr|spl|scr|skr|spy)/;

const foldLatin = (word: string) =>
  word
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

function hasAlphabetRun(word: string, length = 3): boolean {
  for (let i = 0; i + length <= word.length; i++) {
    let up = true;
    let down = true;
    for (let j = 1; j < length; j++) {
      const d = word.charCodeAt(i + j) - word.charCodeAt(i + j - 1);
      if (d !== 1) up = false;
      if (d !== -1) down = false;
    }
    if (up || down) return true;
  }
  return false;
}

/**
 * Is this word plausible as (part of) a person's name? Only Latin-script words
 * are judged; other scripts pass. Rejects: no vowel (y counts), 3 consonants at
 * the start (unless a known cluster like "str"), 5+ consonants in a row, and
 * 3 alphabet-order letters (abc, xyz, zyx). Sh/ch/th/dh... count as one sound.
 */
export function isPlausibleNameWord(raw: string): boolean {
  const word = foldLatin(raw).replace(/[^a-z]/g, '');
  if (word.length < 3 || word.length !== foldLatin(raw).replace(/[^\p{L}]/gu, '').length) {
    return true; // initials, "Ng", or non-Latin letters: nothing to judge
  }
  if (!/[aeiouy]/.test(word)) return false;
  if (hasAlphabetRun(word)) return false;
  const collapsed = word.replace(CONSONANT_UNITS, 'k');
  if (/^[^aeiouy]{3}/.test(collapsed) && !ALLOWED_TRIPLE_START.test(word)) return false;
  if (/[^aeiouy]{5}/.test(collapsed)) return false;
  return true;
}

export function isPlausibleName(value: string): boolean {
  const words = value.split(/[\s.'\-]+/).filter(Boolean);
  const latin = words.filter((w) => /^[a-z]+$/.test(foldLatin(w)));
  // A Latin name with no vowel at all (even two-letter words) is not a name.
  if (latin.length === words.length && !/[aeiouy]/.test(foldLatin(value))) return false;
  return words.every(isPlausibleNameWord);
}

/** A person's name: required, max 80, and must look like a real name. */
export const PersonName = () =>
  ValidateBy({
    name: 'personName',
    validator: {
      validate: (value: unknown) =>
        typeof value === 'string' &&
        value.length <= NAME_MAX_LENGTH &&
        NAME_RE.test(value) &&
        isPlausibleName(value),
      defaultMessage: ({ property, value }: ValidationArguments) => {
        if (value === undefined || value === null || value === '') {
          return `${property} is required`;
        }
        if (typeof value !== 'string') return `${property} must be a string`;
        if (value.length > NAME_MAX_LENGTH) {
          return `${property} must be at most ${NAME_MAX_LENGTH} characters`;
        }
        return `${property} ${NAME_RE.test(value) ? NAME_REAL_RULE : NAME_PATTERN_RULE}`;
      },
    },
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
