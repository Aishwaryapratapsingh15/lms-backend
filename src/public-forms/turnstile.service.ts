import {
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/**
 * Checks the Cloudflare Turnstile token the website forms send as `captchaToken`.
 * With TURNSTILE_SECRET_KEY unset the check is skipped (local development); set it on every server.
 * A missing or rejected token is a 403; Cloudflare being unreachable is a 503.
 */
@Injectable()
export class TurnstileService {
  private readonly logger = new Logger(TurnstileService.name);

  constructor(private readonly config: ConfigService) {}

  async verify(token: string | undefined, remoteIp?: string) {
    const secret = this.config.get<string>('TURNSTILE_SECRET_KEY')?.trim();
    if (!secret) {
      this.logger.warn(
        'TURNSTILE_SECRET_KEY is not set; captcha check skipped.',
      );
      return;
    }
    if (!token?.trim()) {
      throw new ForbiddenException({ message: 'Captcha verification failed' });
    }

    const body = new URLSearchParams({ secret, response: token.trim() });
    if (remoteIp) body.set('remoteip', remoteIp);

    let result: { success?: boolean; 'error-codes'?: string[] };
    try {
      const response = await fetch(VERIFY_URL, {
        method: 'POST',
        body,
        signal: AbortSignal.timeout(10_000),
      });
      result = (await response.json()) as typeof result;
    } catch (error) {
      this.logger.error(
        `Turnstile verification unavailable: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new ServiceUnavailableException({
        message: 'Captcha service unavailable, please try again.',
      });
    }

    if (!result.success) {
      this.logger.warn(
        `Turnstile rejected a token: ${(result['error-codes'] ?? []).join(', ')}`,
      );
      throw new ForbiddenException({ message: 'Captcha verification failed' });
    }
  }
}
