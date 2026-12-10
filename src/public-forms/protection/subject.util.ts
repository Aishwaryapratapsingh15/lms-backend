import { sanitizeHeaderValue } from './text.util';

const MAX_SUBJECT_LENGTH = 150;

/**
 * Subject of the enquiry email to the team:
 *   "<Service/Product>, <Budget> | <Company Name>"
 * A part that is missing is left out with its separator ("Web app | Acme",
 * "Web app, Not sure yet"); with no service or product the form's name
 * stands in. Every part is stripped of line breaks and control characters so
 * a visitor's text cannot add mail headers, and the whole is capped at about
 * 150 characters.
 */
export function buildEnquirySubject(parts: {
  service?: string | null;
  product?: string | null;
  budget?: string | null;
  company?: string | null;
  /** Used when there is no service or product. */
  formName: string;
}): string {
  const clean = (value?: string | null) => sanitizeHeaderValue(value ?? '', 1000);

  const offering =
    [clean(parts.service), clean(parts.product)].filter(Boolean).join(' / ') ||
    clean(parts.formName);
  const budget = clean(parts.budget);
  const company = clean(parts.company);

  let subject = budget ? `${offering}, ${budget}` : offering;
  if (company) subject += ` | ${company}`;
  return sanitizeHeaderValue(subject, MAX_SUBJECT_LENGTH);
}
