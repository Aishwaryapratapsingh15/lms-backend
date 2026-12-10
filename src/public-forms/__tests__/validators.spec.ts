import { describe, expect, it } from '@jest/globals';
import { existsSync, readFileSync } from 'fs';
import {
  COMPANY_PATTERN,
  EMAIL_PATTERN,
  NAME_PATTERN,
  isValidCompany,
  isValidEmail,
  isValidName,
} from '../protection/validators';

// On CI set WEBSITE_VALIDITY_PATH to the website's src/lib/validity.ts to enforce parity.
const WEBSITE_VALIDITY =
  process.env.WEBSITE_VALIDITY_PATH ??
  'C:/eicegit/eicetech_latest_site/src/lib/validity.ts';

describe('name', () => {
  it.each(['Asha Rao', 'José Álvarez', '李明', 'Li', "O'Brien-Smith", 'Dr. Ng', 'Анна Иванова', 'अमित कुमार'])(
    'accepts %s',
    (v) => expect(isValidName(v)).toBe(true),
  );
  it.each(['', 'A', '1234', 'Asha<script>', 'Asha_Rao', '  ', 'John@Doe', '😀😀'])(
    'rejects %j',
    (v) => expect(isValidName(v)).toBe(false),
  );
});

describe('company', () => {
  it.each(['Acme', 'Tata Consultancy Services (TCS)', 'A&B Co., Ltd.', '3M', 'IBM', 'Société Générale', '株式会社テスト'])(
    'accepts %s',
    (v) => expect(isValidCompany(v)).toBe(true),
  );
  it.each(['', 'A', '12345', '&&', 'Acme <b>', 'Acme;DROP', '!!'])(
    'rejects %j',
    (v) => expect(isValidCompany(v)).toBe(false),
  );
});

describe('email', () => {
  it.each(['a@b.co', 'first.last+tag@sub.example.com', "o'brien@example.org", 'user@münchen.de'])(
    'accepts %s',
    (v) => expect(isValidEmail(v)).toBe(true),
  );
  it.each(['', 'plain', 'a@b', 'a@@b.com', 'a b@c.com', '@c.com', 'a@.com', 'a@b.c', 'a@-b.com', 'a@b..com'])(
    'rejects %j',
    (v) => expect(isValidEmail(v)).toBe(false),
  );
});

describe('frontend/backend pattern parity', () => {
  const site = existsSync(WEBSITE_VALIDITY)
    ? readFileSync(WEBSITE_VALIDITY, 'utf8')
    : null;
  // Pattern strings as they appear in the website source (escaped backslashes).
  const asSource = (p: string) => p.replace(/\\/g, '\\\\');

  (site ? it : it.skip).each([
    ['name', NAME_PATTERN],
    ['company', COMPANY_PATTERN],
    ['email', EMAIL_PATTERN],
  ])('website validity.ts uses the same %s pattern', (_n, pattern) => {
    expect(site).toContain(asSource(pattern));
  });
});
