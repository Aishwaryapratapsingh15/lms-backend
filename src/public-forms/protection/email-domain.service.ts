import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resolver } from 'dns/promises';
import { domainToASCII } from 'url';
import {
  FormProtectionConfig,
  loadFormProtectionConfig,
} from './form-protection.config';
import { isDisposableDomain } from './disposable-domains';

export type DomainStatus =
  /** The domain can receive mail. */
  | 'ok'
  /** The domain does not exist or publishes no way to receive mail. Reject. */
  | 'undeliverable'
  /** DNS timed out or errored: could not tell. Accept and flag for review. */
  | 'unverified'
  /** The lookup is switched off by config. */
  | 'skipped';

export interface DnsResolverLike {
  resolveMx(domain: string): Promise<Array<{ exchange: string; priority: number }>>;
  resolve4(domain: string): Promise<string[]>;
  resolve6(domain: string): Promise<string[]>;
}

type CacheEntry = { status: DomainStatus; expires: number };

const MAX_CACHE_ENTRIES = 5000;

// DNS answers that mean "no such thing", as opposed to "could not ask".
const NO_RECORD_CODES = new Set(['ENODATA', 'ENOTFOUND', 'NXDOMAIN']);

/**
 * Checks, with plain DNS lookups, that an email domain can receive mail, and
 * whether it is a disposable-mail provider. Results are cached (a failed
 * lookup is never cached), so a busy form does not repeat the same lookup.
 * Never sends the visitor's address anywhere: only the domain is looked up.
 */
@Injectable()
export class EmailDomainService {
  private readonly cfg: FormProtectionConfig['email'];
  private resolver: DnsResolverLike;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly pending = new Map<string, Promise<DomainStatus>>();

  constructor(config: ConfigService) {
    this.cfg = loadFormProtectionConfig((key) => config.get<string>(key)).email;
    this.resolver = new Resolver({ timeout: this.cfg.dnsTimeoutMs, tries: 1 });
  }

  isDisposable(email: string): boolean {
    if (this.cfg.disposableMode === 'off') return false;
    return isDisposableDomain(this.domainOf(email), this.cfg.extraDisposableDomains);
  }

  async check(email: string): Promise<DomainStatus> {
    if (!this.cfg.dnsCheck) return 'skipped';
    const ascii = domainToASCII(this.domainOf(email));
    if (!ascii) return 'undeliverable'; // not a valid host name at all

    const cached = this.cache.get(ascii);
    if (cached && cached.expires > Date.now()) return cached.status;

    let lookup = this.pending.get(ascii);
    if (!lookup) {
      lookup = this.lookup(ascii).finally(() => this.pending.delete(ascii));
      this.pending.set(ascii, lookup);
    }
    const status = await lookup;
    if (status !== 'unverified') this.remember(ascii, status);
    return status;
  }

  private domainOf(email: string) {
    return email.slice(email.lastIndexOf('@') + 1).trim().toLowerCase();
  }

  private remember(domain: string, status: DomainStatus) {
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const now = Date.now();
      for (const [key, entry] of this.cache) {
        if (entry.expires <= now) this.cache.delete(key);
      }
      if (this.cache.size >= MAX_CACHE_ENTRIES) {
        this.cache.delete(this.cache.keys().next().value as string);
      }
    }
    this.cache.set(domain, {
      status,
      expires: Date.now() + this.cfg.dnsCacheHours * 3_600_000,
    });
  }

  private async lookup(domain: string): Promise<DomainStatus> {
    const deadline = this.cfg.dnsTimeoutMs + 500;
    // A lookup that outlives the deadline keeps running; when it finishes its
    // answer is cached, so the next submission from that domain is not held.
    const actual = this.resolve(domain);
    actual
      .then((status) => {
        if (status !== 'unverified') this.remember(domain, status);
      })
      .catch(() => undefined);
    try {
      return await Promise.race([
        actual,
        new Promise<DomainStatus>((resolve) =>
          setTimeout(() => resolve('unverified'), deadline).unref(),
        ),
      ]);
    } catch {
      return 'unverified';
    }
  }

  private async resolve(domain: string): Promise<DomainStatus> {
    try {
      const records = await this.resolver.resolveMx(domain);
      if (records.length > 0) {
        // RFC 7505 "null MX": the domain says it accepts no mail at all.
        const real = records.filter(
          (record) => record.exchange && record.exchange !== '.',
        );
        return real.length > 0 ? 'ok' : 'undeliverable';
      }
    } catch (error) {
      const code = (error as { code?: string }).code ?? '';
      if (!NO_RECORD_CODES.has(code)) return 'unverified';
      if (code !== 'ENODATA') return 'undeliverable'; // NXDOMAIN: no such domain
    }

    // No MX records: mail may still be delivered to the domain's own address.
    if (!this.cfg.allowAFallback) return 'undeliverable';
    let sawError = false;
    for (const query of [this.resolver.resolve4, this.resolver.resolve6]) {
      try {
        const addresses = await query.call(this.resolver, domain);
        if (addresses.length > 0) return 'ok';
      } catch (error) {
        const code = (error as { code?: string }).code ?? '';
        if (!NO_RECORD_CODES.has(code)) sawError = true;
      }
    }
    return sawError ? 'unverified' : 'undeliverable';
  }
}
