import { describe, expect, it } from '@jest/globals';
import { ExecutionContext, HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { FormAbuseGuard, FORM_KIND_KEY } from '../protection/form-abuse.guard';
import { FormRateLimitService } from '../protection/form-rate-limit.service';

/** In-memory stand-in for the Postgres counter. */
class MemoryRate extends FormRateLimitService {
  buckets = new Map<string, { count: number; resetAt: Date }>();
  constructor() {
    super(undefined as never);
  }
  protected async increment(key: string, windowSeconds: number, now: Date) {
    const b = this.buckets.get(key);
    if (!b || b.resetAt <= now) {
      const nb = { count: 1, resetAt: new Date(now.getTime() + windowSeconds * 1000) };
      this.buckets.set(key, nb);
      return nb;
    }
    b.count++;
    return b;
  }
}

function ctx(ip: string, headers: Record<string, string> = {}) {
  const res = { headers: {} as Record<string, unknown>, setHeader(k: string, v: unknown) { this.headers[k] = v; } };
  const context = {
    getHandler: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ ip, headers, socket: {} }),
      getResponse: () => res,
    }),
  } as unknown as ExecutionContext;
  return { context, res };
}

function guard(kind: string | undefined, env: Record<string, string> = {}) {
  const rate = new MemoryRate();
  const reflector = { get: (k: string) => (k === FORM_KIND_KEY ? kind : undefined) } as unknown as Reflector;
  return { g: new FormAbuseGuard({ get: (k: string) => env[k] } as ConfigService, reflector, rate), rate };
}

describe('rate limiting', () => {
  it('5 per IP per 15 minutes; the 6th is 429 with Retry-After', async () => {
    const { g } = guard('enquiry');
    for (let i = 0; i < 5; i++) expect(await g.canActivate(ctx('1.1.1.1').context)).toBe(true);
    const { context, res } = ctx('1.1.1.1');
    const err = await g.canActivate(context).catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(429);
    expect(Number(res.headers['Retry-After'])).toBeGreaterThan(0);
  });
  it('a different IP is not affected', async () => {
    const { g } = guard('enquiry');
    for (let i = 0; i < 5; i++) await g.canActivate(ctx('1.1.1.1').context);
    expect(await g.canActivate(ctx('2.2.2.2').context)).toBe(true);
  });
  it('stricter hourly limit applies to careers', async () => {
    const { g } = guard('careers');
    for (let i = 0; i < 3; i++) await g.canActivate(ctx('3.3.3.3').context);
    await expect(g.canActivate(ctx('3.3.3.3').context)).rejects.toMatchObject({ status: 429 });
  });
  it('session header limits across IPs', async () => {
    const { g } = guard('enquiry');
    const h = { 'x-form-session': 'abcdefgh12345678' };
    for (let i = 0; i < 5; i++) await g.canActivate(ctx(`9.9.9.${i}`, h).context);
    await expect(g.canActivate(ctx('9.9.9.99', h).context)).rejects.toMatchObject({ status: 429 });
  });
  it('per-email limit: the 4th within the hour is 429', async () => {
    const rate = new MemoryRate();
    const { res } = ctx('1.1.1.1');
    for (let i = 0; i < 3; i++) await rate.assertWithin(res as never, 'forms:email:x:1h', 3, 3600, 'email/hour');
    await expect(rate.assertWithin(res as never, 'forms:email:x:1h', 3, 3600, 'email/hour')).rejects.toMatchObject({ status: 429 });
    expect(res.headers['Retry-After']).toBeDefined();
  });
});
