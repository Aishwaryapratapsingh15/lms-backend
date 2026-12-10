import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import {
  FormProtectionConfig,
  loadFormProtectionConfig,
} from './form-protection.config';
import { FormRateLimitService } from './form-rate-limit.service';

export type FormKindName = 'enquiry' | 'careers';

export const FORM_KIND_KEY = 'form_kind';
/** Marks a handler as one of the website forms so FormAbuseGuard can tell them apart. */
export const FormKind = (kind: FormKindName) => SetMetadata(FORM_KIND_KEY, kind);

// A browser session id the website may send in the `x-form-session` header.
const SESSION_ID = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Limits by IP (and by browser session, when the website sends one) across all
 * website forms together, before anything else runs: the body has not been
 * validated or parsed yet, so a flood costs one counter update and nothing
 * more. The limit per email address needs the body, so it lives in
 * FormProtectionService.
 *
 * The IP comes from req.ip. main.ts sets `trust proxy` to 1, so Express takes
 * it from the X-Forwarded-For header the reverse proxy adds, and ignores any
 * X-Forwarded-For value the client sent itself.
 */
@Injectable()
export class FormAbuseGuard implements CanActivate {
  private readonly cfg: FormProtectionConfig['rate'];

  constructor(
    config: ConfigService,
    private readonly reflector: Reflector,
    private readonly rate: FormRateLimitService,
  ) {
    this.cfg = loadFormProtectionConfig((key) => config.get<string>(key)).rate;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const kind = this.reflector.get<FormKindName | undefined>(
      FORM_KIND_KEY,
      context.getHandler(),
    );
    const ip = req.ip || req.socket.remoteAddress || 'unknown';

    const checks: Array<[key: string, limit: number, seconds: number, label: string]> = [
      [`forms:ip:${ip}:15m`, this.cfg.ipPer15Min, 15 * 60, 'ip/15min'],
      [`forms:ip:${ip}:1d`, this.cfg.ipPerDay, 24 * 3600, 'ip/day'],
    ];

    const session = req.headers['x-form-session'];
    if (typeof session === 'string' && SESSION_ID.test(session)) {
      checks.push([
        `forms:session:${session}:15m`,
        this.cfg.sessionPer15Min,
        15 * 60,
        'session/15min',
      ]);
    }
    if (kind === 'careers') {
      checks.push([
        `forms:careers:ip:${ip}:1h`,
        this.cfg.careersIpPerHour,
        3600,
        'careers-ip/hour',
      ]);
    }

    for (const [key, limit, seconds, label] of checks) {
      await this.rate.assertWithin(res, key, limit, seconds, label);
    }
    return true;
  }
}
