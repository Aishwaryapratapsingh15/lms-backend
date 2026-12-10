import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { EmailDomainService } from '../protection/email-domain.service';

const err = (code: string) => Object.assign(new Error(code), { code });

function make(env: Record<string, string> = {}) {
  const svc = new EmailDomainService({ get: (k: string) => env[k] } as ConfigService);
  const resolver = {
    resolveMx: jest.fn<(...a: any[]) => Promise<any>>(),
    resolve4: jest.fn<(...a: any[]) => Promise<any>>(),
    resolve6: jest.fn<(...a: any[]) => Promise<any>>(),
  };
  (svc as any).resolver = resolver;
  return { svc, resolver };
}

describe('DNS check', () => {
  let t: ReturnType<typeof make>;
  beforeEach(() => { t = make(); });

  it('MX present -> ok', async () => {
    t.resolver.resolveMx.mockResolvedValue([{ exchange: 'mx.a.com', priority: 10 }]);
    expect(await t.svc.check('a@a.com')).toBe('ok');
  });
  it('nonexistent domain -> undeliverable', async () => {
    t.resolver.resolveMx.mockRejectedValue(err('ENOTFOUND'));
    expect(await t.svc.check('a@nope.invalid')).toBe('undeliverable');
  });
  it('null MX -> undeliverable', async () => {
    t.resolver.resolveMx.mockResolvedValue([{ exchange: '.', priority: 0 }]);
    expect(await t.svc.check('a@nomail.com')).toBe('undeliverable');
  });
  it('no MX but A record -> ok', async () => {
    t.resolver.resolveMx.mockRejectedValue(err('ENODATA'));
    t.resolver.resolve4.mockResolvedValue(['1.2.3.4']);
    expect(await t.svc.check('a@web.com')).toBe('ok');
  });
  it('no MX, no A/AAAA -> undeliverable', async () => {
    t.resolver.resolveMx.mockRejectedValue(err('ENODATA'));
    t.resolver.resolve4.mockRejectedValue(err('ENODATA'));
    t.resolver.resolve6.mockRejectedValue(err('ENODATA'));
    expect(await t.svc.check('a@empty.com')).toBe('undeliverable');
  });
  it('DNS failure -> unverified (accept + flag), and not cached', async () => {
    t.resolver.resolveMx.mockRejectedValue(err('ESERVFAIL'));
    expect(await t.svc.check('a@flaky.com')).toBe('unverified');
    t.resolver.resolveMx.mockResolvedValue([{ exchange: 'mx', priority: 1 }]);
    expect(await t.svc.check('a@flaky.com')).toBe('ok');
  });
  it('timeout -> unverified', async () => {
    t = make({ FORM_EMAIL_DNS_TIMEOUT_MS: '50' });
    t.resolver.resolveMx.mockReturnValue(new Promise(() => undefined));
    expect(await t.svc.check('a@slow.com')).toBe('unverified');
  });
  it('caches successful answers', async () => {
    t.resolver.resolveMx.mockResolvedValue([{ exchange: 'mx', priority: 1 }]);
    await t.svc.check('a@cache.com');
    await t.svc.check('b@cache.com');
    expect(t.resolver.resolveMx).toHaveBeenCalledTimes(1);
  });
  it('can be switched off', async () => {
    t = make({ FORM_EMAIL_DNS_CHECK: 'false' });
    expect(await t.svc.check('a@a.com')).toBe('skipped');
    expect(t.resolver.resolveMx).not.toHaveBeenCalled();
  });
});

describe('disposable providers', () => {
  it('flag/reject modes both detect, off does not', () => {
    expect(make({ FORM_DISPOSABLE_EMAIL_MODE: 'flag' }).svc.isDisposable('a@mailinator.com')).toBe(true);
    expect(make({ FORM_DISPOSABLE_EMAIL_MODE: 'reject' }).svc.isDisposable('a@mailinator.com')).toBe(true);
    expect(make({ FORM_DISPOSABLE_EMAIL_MODE: 'off' }).svc.isDisposable('a@mailinator.com')).toBe(false);
  });
  it('normal domains pass; extra domains are honoured', () => {
    expect(make().svc.isDisposable('a@gmail.com')).toBe(false);
    expect(make({ FORM_DISPOSABLE_EMAIL_EXTRA: 'junk.example' }).svc.isDisposable('a@junk.example')).toBe(true);
  });
});
