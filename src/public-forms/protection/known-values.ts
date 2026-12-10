/**
 * Values the website sends for fields that are choices, not free text. A value
 * outside the list is rejected with 400. Keep these in step with the website:
 * src/content/contact.ts (`budgets`) and src/components/Contact/ContactForm.tsx
 * (`budgetRanges`). Written with escapes so the file stays plain ASCII:
 * ₹ is the rupee sign, – an en dash.
 */
export const KNOWN_BUDGETS = [
  // Home page, contact page, Talk to an Expert: annual budget chips.
  'Under ₹2 L / yr',
  '₹2–10 L / yr',
  '₹10–30 L / yr',
  'Above ₹30 L / yr',
  'Under $5K / yr',
  '$5–15K / yr',
  '$15–50K / yr',
  'Above $50K / yr',
  // "Tell us about your requirements" (ContactForm): project budget select.
  'Under ₹5 Lakh',
  '₹5 – 20 Lakh',
  '₹20 – 50 Lakh',
  '₹50 Lakh – 1 Crore',
  'Above ₹1 Crore',
  'Under $10k',
  '$10k – $25k',
  '$25k – $50k',
  '$50k – $100k',
  'Above $100k',
  // Offered by every budget control.
  'Not sure yet',
] as const;
