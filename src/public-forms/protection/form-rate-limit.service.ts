import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { PrismaService } from '../../prisma/prisma.service';

export const TOO_MANY_REQUESTS_MESSAGE =
  'Too many requests. Please try again later.';

/**
 * Counters for the website forms, kept in the same Postgres table the rest of
 * the API's rate limiting uses ("RateLimitBucket"), so they are shared by every
 * backend instance and survive restarts. One atomic upsert per hit.
 */
@Injectable()
export class FormRateLimitService {
  private readonly logger = new Logger(FormRateLimitService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Counts one hit on `key`; says whether it is still within `limit` per window. */
  async hit(key: string, limit: number, windowSeconds: number, now = new Date()) {
    const { count, resetAt } = await this.increment(key, windowSeconds, now);
    return {
      allowed: count <= limit,
      count,
      retryAfter: Math.max(1, Math.ceil((resetAt.getTime() - now.getTime()) / 1000)),
    };
  }

  /**
   * Counts one hit; when over the limit answers 429 with a Retry-After header
   * (seconds). `label` only goes to the log, never the key (it can hold an IP).
   */
  async assertWithin(
    res: Response,
    key: string,
    limit: number,
    windowSeconds: number,
    label: string,
  ) {
    const result = await this.hit(key, limit, windowSeconds);
    if (result.allowed) return;
    this.logger.warn(`Rate limited (${label}); retry in ${result.retryAfter}s`);
    res.setHeader('Retry-After', result.retryAfter);
    throw new HttpException(TOO_MANY_REQUESTS_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
  }

  protected async increment(key: string, windowSeconds: number, now: Date) {
    const resetAt = new Date(now.getTime() + windowSeconds * 1000);
    const [bucket] = await this.prisma.$queryRaw<
      { count: number; resetAt: Date }[]
    >(Prisma.sql`
      INSERT INTO "RateLimitBucket" ("key", "count", "resetAt")
      VALUES (${key}, 1, ${resetAt})
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE
          WHEN "RateLimitBucket"."resetAt" <= ${now} THEN 1
          ELSE "RateLimitBucket"."count" + 1
        END,
        "resetAt" = CASE
          WHEN "RateLimitBucket"."resetAt" <= ${now} THEN ${resetAt}
          ELSE "RateLimitBucket"."resetAt"
        END
      RETURNING "count", "resetAt"
    `);

    // Same opportunistic clean-up of long-expired rows as RateLimitGuard.
    if (Math.random() < 0.01) {
      this.prisma.rateLimitBucket
        .deleteMany({ where: { resetAt: { lt: new Date(now.getTime() - 60_000) } } })
        .catch(() => undefined);
    }
    return bucket;
  }
}
