/**
 * Temporary-email providers, checked locally against the `disposable-email-domains`
 * package (a maintained, MIT-licensed list of ~120k domains; refresh it with
 * `npm update disposable-email-domains`). Nothing is sent to a third party.
 * Domains can be added without a release through FORM_DISPOSABLE_EMAIL_EXTRA.
 */
let exact: Set<string> | null = null;
let wildcard: string[] | null = null;

function load() {
  if (exact && wildcard) return { exact, wildcard };
  // Required lazily so the 2 MB list is only read when a form is submitted.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const domains = require('disposable-email-domains') as string[];
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const wildcards = require('disposable-email-domains/wildcard.json') as string[];
  exact = new Set(domains);
  wildcard = wildcards;
  return { exact, wildcard };
}

export function isDisposableDomain(
  domain: string,
  extra: readonly string[] = [],
): boolean {
  const host = domain.trim().toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  const lists = load();

  // The domain itself or any parent domain: "x.mailinator.com" is blocked
  // when "mailinator.com" is.
  const labels = host.split('.');
  for (let i = 0; i < labels.length - 1; i += 1) {
    const candidate = labels.slice(i).join('.');
    if (lists.exact.has(candidate)) return true;
    if (extra.includes(candidate)) return true;
  }
  return lists.wildcard.some((base) => host === base || host.endsWith(`.${base}`));
}
