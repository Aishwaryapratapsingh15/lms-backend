import {
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TIMEOUT_MS = 5000;

// Production domains of the new website. Override with
// TURNSTILE_ALLOWED_HOSTNAMES (comma separated) when a domain changes.
const DEFAULT_HOSTNAMES = [
  'eicetechnology.com',
  'www.eicetechnology.com',
  'newstaging.eicetechnology.com',
  'developer.eicetechnology.com',
];

// Cloudflare's published test secrets. They return a dummy hostname, so the
// hostname check is skipped while one of them is configured.
const TEST_SECRETS = new Set([
  '1x0000000000000000000000000000000AA',
  '2x0000000000000000000000000000000AA',
  '3x0000000000000000000000000000000AA',
]);

// Error codes that mean our side or Cloudflare is broken, not the visitor.
const SERVICE_ERRORS = new Set([
  'missing-input-secret',
  'invalid-input-secret',
  'internal-error',
]);

type SiteverifyReply = {
  success?: boolean;
  hostname?: string;
  'error-codes'?: string[];
};

/**
 * Checks the Cloudflare Turnstile token the website sends with each public
 * form. With TURNSTILE_ENFORCE=false a failed check is only logged, so the
 * website and the API can be deployed independently. Never logs the token
 * or the secret.
 */
@Injectable()
export class TurnstileService {
  private readonly logger = new Logger(TurnstileService.name);

  constructor(private readonly config: ConfigService) {}

  async verify(form: string, token: string | undefined, ip: string | undefined) {
    const enforce = this.config.get<string>('TURNSTILE_ENFORCE') === 'true';
    const secret = this.config.get<string>('TURNSTILE_SECRET_KEY')?.trim();

    if (!secret) {
      if (enforce) {
        this.logger.error('TURNSTILE_ENFORCE is true but TURNSTILE_SECRET_KEY is not set');
        throw this.unavailable();
      }
      return;
    }

    const failure = await this.check(secret, token, ip);
    if (!failure) return;

    if (!enforce) {
      this.logger.warn(`Captcha check failed on ${form} (${failure.reason}); accepted because TURNSTILE_ENFORCE is not true`);
      return;
    }
    this.logger.warn(`Captcha check failed on ${form} (${failure.reason})`);
    throw failure.kind === 'unavailable'
      ? this.unavailable()
      : new ForbiddenException('Captcha check failed');
  }

  /** Returns null when the token is good, else why it is not. */
  private async check(
    secret: string,
    token: string | undefined,
    ip: string | undefined,
  ): Promise<{ kind: 'rejected' | 'unavailable'; reason: string } | null> {
    if (!token?.trim()) return { kind: 'rejected', reason: 'no token' };

    const body = new URLSearchParams({ secret, response: token.trim() });
    if (ip) body.set('remoteip', ip);

    let reply: SiteverifyReply;
    try {
      const res = await fetch(VERIFY_URL, {
        method: 'POST',
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) {
        return { kind: 'unavailable', reason: `siteverify HTTP ${res.status}` };
      }
      reply = (await res.json()) as SiteverifyReply;
    } catch (error) {
      const name = error instanceof Error ? error.name : 'error';
      return { kind: 'unavailable', reason: `siteverify ${name}` };
    }

    const codes = reply['error-codes'] ?? [];
    if (!reply.success) {
      const kind = codes.some((code) => SERVICE_ERRORS.has(code))
        ? 'unavailable'
        : 'rejected';
      return { kind, reason: codes.join(',') || 'not successful' };
    }

    if (!TEST_SECRETS.has(secret) && !this.allowedHostnames().has(reply.hostname ?? '')) {
      return { kind: 'rejected', reason: `hostname ${reply.hostname ?? 'missing'}` };
    }
    return null;
  }

  private allowedHostnames() {
    const configured = this.config.get<string>('TURNSTILE_ALLOWED_HOSTNAMES');
    const hosts = configured
      ? configured.split(',').map((host) => host.trim().toLowerCase()).filter(Boolean)
      : [...DEFAULT_HOSTNAMES];
    if (this.config.get<string>('NODE_ENV') !== 'production') {
      hosts.push('localhost', '127.0.0.1');
    }
    return new Set(hosts);
  }

  private unavailable() {
    return new ServiceUnavailableException('Captcha service unavailable');
  }
}
