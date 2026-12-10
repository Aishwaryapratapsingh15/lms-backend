import {
  FormProtectionConfig,
  SPAM_WEIGHTS as W,
} from './form-protection.config';

/**
 * Scores a website-form submission for spam. Pure: no I/O, no logging, and the
 * reasons it returns name the signal and the field ("keyboard_sequence:name"),
 * never the visitor's text. The caller decides what a score means (see
 * spamVerdict).
 *
 * Latin-only checks (random-looking words, keyboard rows) skip words in other
 * scripts and words shorter than their minimum length, so accented and
 * non-Latin names ("José Álvarez", "李明") and short real names ("Li", "Ng",
 * "3M", "IBM") are never penalised.
 */

export interface SpamInput {
  name?: string;
  company?: string;
  message?: string;
  email: string;
  /** Value of the hidden honeypot field; anything non-empty is a bot. */
  honeypot?: string;
  /** When the visitor opened the form: epoch seconds/ms or an ISO date. */
  startedAt?: string | number;
  /** Injected clock for tests. */
  now?: number;
}

export interface SpamResult {
  score: number;
  reasons: string[];
  honeypot: boolean;
}

export type SpamVerdict = 'accept' | 'review' | 'reject';

export function spamVerdict(
  result: SpamResult,
  cfg: FormProtectionConfig['spam'],
): SpamVerdict {
  if (result.honeypot || result.score >= cfg.rejectScore) return 'reject';
  if (result.score >= cfg.reviewScore) return 'review';
  return 'accept';
}

const KEYBOARD_ROWS = [
  'qwertyuiop',
  'asdfghjkl',
  'zxcvbnm',
  'abcdefghijklmnopqrstuvwxyz',
];
const DIGIT_ROW = '1234567890';
const SYMBOL_ROW = '!@#$%^&*()';

// Whole-value placeholders typed to get past a form.
const FILLERS = new Set([
  'test',
  'testing',
  'testuser',
  'testname',
  'testtest',
  'tester',
  'asdf',
  'asdfg',
  'asdfgh',
  'asdfghj',
  'asdfghjk',
  'asdfghjkl',
  'qwerty',
  'qwertyuiop',
  'xxx',
  'xxxx',
  'xxxxx',
  'abcd',
  'abcde',
  'abc123',
  'sample',
  'dummy',
  'fake',
  'null',
  'undefined',
  'nothing',
  'firstnamelastname',
  'yourname',
  'yourcompany',
]);

const LOCAL_FILLERS = new Set(['test', 'testing', 'asdf', 'qwerty', 'abc', 'abcd', 'xxx']);

const URL_RE = /(?:https?:\/\/|www\.)[^\s]+/gi;
const HTML_RE = /<\/?[a-z][^>]*>/i;

/** Lower-case, accents removed: "Álvarez" -> "alvarez". */
const fold = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const alnum = (value: string) => fold(value).replace(/[^\p{L}\p{N}]/gu, '');

const reverse = (value: string) => [...value].reverse().join('');

function hasRun(text: string, rows: string[], run: number): boolean {
  if (text.length < run) return false;
  for (const row of rows) {
    for (const line of [row, reverse(row)]) {
      for (let i = 0; i + run <= line.length; i += 1) {
        if (text.includes(line.slice(i, i + run))) return true;
      }
    }
  }
  return false;
}

/** Words of a value, split on anything that is not a letter or digit. */
const tokens = (value: string) =>
  fold(value)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Latin letters only after folding, i.e. a word the vowel checks make sense for. */
const isLatinWord = (token: string) => /^[a-z]+$/.test(token);

function entropy(token: string): number {
  const counts = new Map<string, number>();
  for (const ch of token) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) {
    const p = count / token.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}

function longestConsonantRun(token: string): number {
  let longest = 0;
  let current = 0;
  for (const ch of token) {
    if ('aeiouy'.includes(ch)) current = 0;
    else {
      current += 1;
      if (current > longest) longest = current;
    }
  }
  return longest;
}

function looksRandom(token: string, cfg: FormProtectionConfig['spam']): boolean {
  if (!isLatinWord(token)) return false;
  if (longestConsonantRun(token) >= cfg.consonantRun) return true;
  if (token.length >= cfg.entropyMinLength) {
    const vowels = [...token].filter((ch) => 'aeiouy'.includes(ch)).length;
    return (
      entropy(token) >= cfg.minEntropy && vowels / token.length < cfg.maxVowelRatio
    );
  }
  return false;
}

function hasKeyboardSequence(
  value: string,
  cfg: FormProtectionConfig['spam'],
  withDigits: boolean,
): boolean {
  const rows = withDigits ? [...KEYBOARD_ROWS, DIGIT_ROW] : KEYBOARD_ROWS;
  if (tokens(value).some((token) => hasRun(token, rows, cfg.keyboardRun))) {
    return true;
  }
  return hasRun(fold(value), [SYMBOL_ROW], cfg.keyboardRun);
}

const hasRepeats = (value: string, cfg: FormProtectionConfig['spam']) =>
  new RegExp(`(\\p{L})\\1{${cfg.repeatRun - 1},}`, 'u').test(value);

function parseStart(startedAt: string | number | undefined): number | null {
  if (startedAt === undefined || startedAt === '') return null;
  const text = String(startedAt).trim();
  if (/^\d+(\.\d+)?$/.test(text)) {
    const n = Number(text);
    return n < 1e11 ? n * 1000 : n; // seconds or milliseconds
  }
  const parsed = Date.parse(text);
  return Number.isNaN(parsed) ? null : parsed;
}

export function evaluateSpam(
  input: SpamInput,
  cfg: FormProtectionConfig['spam'],
): SpamResult {
  const reasons: string[] = [];
  let score = 0;
  const add = (points: number, reason: string) => {
    score += points;
    if (!reasons.includes(reason)) reasons.push(reason);
  };

  // Gibberish signals (repeats, keyboard rows, random letters, filler words)
  // usually fire together on one value; the value is penalised once, for the
  // strongest of them. All the reasons are still recorded.
  const gibberish = (hits: Array<[points: number, reason: string]>) => {
    if (!hits.length) return;
    score += Math.max(...hits.map(([points]) => points));
    for (const [, reason] of hits) if (!reasons.includes(reason)) reasons.push(reason);
  };

  if (typeof input.honeypot === 'string' ? input.honeypot.trim() : input.honeypot != null) {
    return { score: W.honeypot, reasons: ['honeypot'], honeypot: true };
  }

  const started = parseStart(input.startedAt);
  if (started !== null) {
    const elapsed = (input.now ?? Date.now()) - started;
    if (elapsed >= 0 && elapsed < cfg.minFillSeconds * 1000) {
      add(W.tooFast, 'too_fast');
    }
  }

  // Name and company: identity fields, judged strictly.
  for (const [field, value] of [
    ['name', input.name],
    ['company', input.company],
  ] as const) {
    if (!value) continue;
    if (URL_RE.test(value)) add(W.urlInIdentity, `url:${field}`);
    URL_RE.lastIndex = 0;
    if (HTML_RE.test(value)) add(W.html, `html:${field}`);
    const hits: Array<[number, string]> = [];
    if (hasRepeats(value, cfg)) hits.push([W.repeatedChars, `repeated_chars:${field}`]);
    if (hasKeyboardSequence(value, cfg, true)) {
      hits.push([W.keyboardIdentity, `keyboard_sequence:${field}`]);
    }
    if (tokens(value).some((token) => looksRandom(token, cfg))) {
      hits.push([W.randomText, `random_text:${field}`]);
    }
    if (FILLERS.has(alnum(value))) hits.push([W.fillerIdentity, `filler:${field}`]);
    gibberish(hits);
  }

  if (input.name && input.company) {
    const name = alnum(input.name);
    if (name.length >= 2 && name === alnum(input.company)) {
      add(W.nameEqualsCompany, 'name_equals_company');
    }
  }

  // Email local part (before the @).
  const local = input.email.slice(0, Math.max(0, input.email.lastIndexOf('@')));
  if (local) {
    const words = fold(local)
      .split(/[._%+\-']+/)
      .map((word) => word.replace(/\d+$/, ''))
      .filter(Boolean);
    const hits: Array<[number, string]> = [];
    if (hasRepeats(local, cfg)) hits.push([W.repeatedChars, 'repeated_chars:email']);
    if (hasKeyboardSequence(local, cfg, false)) {
      hits.push([W.keyboardIdentity, 'keyboard_sequence:email']);
    }
    if (words.some((word) => looksRandom(word, cfg))) {
      hits.push([W.randomText, 'random_text:email']);
    }
    if (words.some((word) => LOCAL_FILLERS.has(word))) {
      hits.push([W.fillerIdentity, 'filler:email']);
    }
    gibberish(hits);
    const localKey = alnum(local).replace(/\d+/g, '');
    if (input.company && localKey.length >= 3 && localKey === alnum(input.company)) {
      add(W.companyEqualsLocalPart, 'company_equals_email');
    }
    if (input.name && localKey.length >= 3 && localKey === alnum(input.name)) {
      add(W.nameEqualsLocalPart, 'name_equals_email');
    }
  }

  // Message: free text, judged more leniently.
  const message = input.message;
  if (message) {
    const links = message.match(URL_RE)?.length ?? 0;
    URL_RE.lastIndex = 0;
    if (links > 0) add(W.links[Math.min(links, 3)], `links:message`);
    if (HTML_RE.test(message)) add(W.html, 'html:message');
    const hits: Array<[number, string]> = [];
    if (hasRepeats(message, cfg)) hits.push([W.repeatedChars, 'repeated_chars:message']);
    if (hasKeyboardSequence(message, cfg, false)) {
      hits.push([W.keyboardMessage, 'keyboard_sequence:message']);
    }
    if (tokens(message).some((token) => looksRandom(token, cfg))) {
      hits.push([W.randomText, 'random_text:message']);
    }
    if (FILLERS.has(alnum(message))) hits.push([W.fillerMessage, 'filler:message']);
    gibberish(hits);
    // Length and word count only mean something in space-separated scripts.
    if (/^[\p{Script=Latin}\p{N}\p{P}\p{S}\s]+$/u.test(message)) {
      if (message.length < cfg.minMessageLength) add(W.shortMessage, 'short_message');
      if (message.split(/\s+/).filter(Boolean).length === 1) {
        add(W.oneWordMessage, 'one_word_message');
      }
    }
  }

  return { score, reasons, honeypot: false };
}
