import { describe, expect, it } from '@jest/globals';
import { FORM_PROTECTION_DEFAULTS } from '../protection/form-protection.config';
import { evaluateSpam, spamVerdict } from '../protection/spam-detector';

const cfg = FORM_PROTECTION_DEFAULTS.spam;
const base = {
  name: 'Asha Rao',
  company: 'Acme Technologies',
  message: 'We need a learning platform for about 500 employees across two offices.',
  email: 'asha.rao@acme.com',
};
const verdict = (over: Record<string, unknown>) => {
  const r = evaluateSpam({ ...base, ...over } as never, cfg);
  return { r, v: spamVerdict(r, cfg) };
};

describe('genuine submissions are accepted', () => {
  it.each([
    ['plain', {}],
    ['accented name', { name: 'José Álvarez' }],
    ['non-Latin name', { name: '李明', company: '株式会社テスト' }],
    ['short real name', { name: 'Li Ng' }],
    ['short company', { company: '3M' }],
    ['IBM', { company: 'IBM' }],
    ['Indic name', { name: 'अमित कुमार' }],
    ['message "testing"', { message: 'testing' }],
    ['one-word message', { message: 'Hello' }],
    ['digits in email', { email: 'priya12345@gmail.com' }],
    ['numeric email', { email: '9876543210@example.com' }],
    ['punctuation message', { message: 'Thanks!!!! Please call us back....' }],
    ['fast human', { email: 'ar@acme.com', startedAt: 1_700_000_000_000 - 1000, now: 1_700_000_000_000 }],
  ])('%s', (_l, over) => {
    const { r, v } = verdict(over);
    expect(v).toBe('accept');
    expect(r.score).toBeLessThan(cfg.reviewScore);
  });
});

describe('spam signals', () => {
  it('non-string honeypot values are treated as bots, not a crash', () => {
    expect(verdict({ honeypot: 1 }).v).toBe('reject');
    expect(verdict({ honeypot: {} }).v).toBe('reject');
  });
  it('honeypot is always rejected', () => {
    expect(verdict({ honeypot: 'http://x.y' }).v).toBe('reject');
  });
  it('borderline company asdfghj goes to review, not reject', () => {
    const { v, r } = verdict({ company: 'asdfghj' });
    expect(v).toBe('review');
    expect(r.reasons.join()).toMatch(/company/);
  });
  it.each([
    ['repeated chars', { name: 'aaaaaaaa' }],
    ['keyboard sequence', { name: 'qwertyuiop' }],
    ['reversed keyboard', { name: 'poiuytrewq' }],
    ['random string', { company: 'xkcvbnqzrt' }],
  ])('%s is flagged', (_l, over) => {
    expect(verdict(over).r.score).toBeGreaterThan(0);
  });
  it('several strong signals together are rejected', () => {
    const { v } = verdict({
      name: 'asdfgh',
      company: 'asdfgh',
      message: 'test',
      email: 'asdfgh@acme.com',
    });
    expect(v).toBe('reject');
  });
  it('links and html in the message add to the score', () => {
    const clean = verdict({}).r.score;
    const spammy = verdict({
      message: '<a href="http://a.com">x</a> http://b.com http://c.com http://d.com',
    }).r.score;
    expect(spammy).toBeGreaterThan(clean);
  });
  it('too-fast fill counts only when a timestamp is sent', () => {
    const now = 1_700_000_000_000;
    const fast = evaluateSpam({ ...base, startedAt: now - 1000, now }, cfg).score;
    const slow = evaluateSpam({ ...base, startedAt: now - 60_000, now }, cfg).score;
    const none = evaluateSpam({ ...base, now }, cfg).score;
    expect(fast).toBeGreaterThan(slow);
    expect(none).toBe(slow);
  });
  it('reasons never contain visitor text', () => {
    const { r } = verdict({ name: 'qwertyuiop' });
    expect(r.reasons.join()).not.toContain('qwerty');
  });
});

describe('spamVerdict thresholds', () => {
  it.each([
    [0, 'accept'],
    [cfg.reviewScore - 1, 'accept'],
    [cfg.reviewScore, 'review'],
    [cfg.rejectScore - 1, 'review'],
    [cfg.rejectScore, 'reject'],
  ])('score %d -> %s', (score, expected) => {
    expect(spamVerdict({ score, reasons: [], honeypot: false }, cfg)).toBe(expected);
  });
});
