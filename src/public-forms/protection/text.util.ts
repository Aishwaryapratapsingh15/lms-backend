import { Transform } from 'class-transformer';

// Characters that draw nothing but can hide or reorder text (zero-width space,
// word joiner, BOM, bidirectional overrides). Removed outright. The
// zero-width (non-)joiners U+200C/U+200D are kept: Indic scripts and emoji
// need them.
const INVISIBLE = /[\u200B\u2060\uFEFF\u202A-\u202E\u2066-\u2069]/gu;
// Control characters, including line and paragraph separators.
const CONTROL = /[\p{Cc}\u2028\u2029]/gu;
// Control characters other than tab and newline (kept in multi-line text).
const CONTROL_EXCEPT_BREAKS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u2028\u2029]/gu;

/**
 * One-line fields (name, company, email, ...): Unicode NFC, invisible
 * characters removed, every control character (newline, tab, ...) replaced by
 * a space, then trimmed.
 */
export function cleanLine(value: string): string {
  return value
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .replace(CONTROL, ' ')
    .trim();
}

/**
 * Multi-line fields (message): like cleanLine, but line breaks and tabs
 * survive; CRLF and lone CR become LF.
 */
export function cleanText(value: string): string {
  return value
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL_EXCEPT_BREAKS, '')
    .trim();
}

/** class-transformer hooks: clean the value, and treat "" as "not sent". */
export const CleanLine = () =>
  Transform(({ value }) =>
    typeof value === 'string' ? cleanLine(value) || undefined : value,
  );

export const CleanText = () =>
  Transform(({ value }) =>
    typeof value === 'string' ? cleanText(value) || undefined : value,
  );

/**
 * Makes a value safe for a mail header such as the subject: no line breaks or
 * control characters (header injection), whitespace collapsed, and no longer
 * than maxLength (cut with an ellipsis).
 */
export function sanitizeHeaderValue(value: string, maxLength = 150): string {
  const clean = value
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .replace(CONTROL, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

/** "amit@example.com" -> "a***@example.com": enough to correlate, not to identify. */
export function maskEmail(email: string | undefined): string {
  if (!email) return '-';
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

/** Hides the last IPv4 octet / the tail of an IPv6 address in logs. */
export function maskIp(ip: string | undefined): string {
  if (!ip) return '-';
  const v4 = ip.match(/(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/);
  if (v4) return `${v4[1]}.x`;
  const groups = ip.split(':');
  return groups.length > 3 ? `${groups.slice(0, 3).join(':')}:…` : ip;
}
