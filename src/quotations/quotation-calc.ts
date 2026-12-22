// Pure money maths for quotations. Everything is worked out in paise
// (integers) so totals never drift from floating-point rounding.

export type QuotationItemInput = {
  name: string;
  description?: string | null;
  hsn?: string | null;
  quantity: number;
  rate: number;
  gstRate: number;
};

export type QuotationItemComputed = {
  name: string;
  description: string | null;
  hsn: string | null;
  quantity: number;
  rate: number;
  gstRate: number;
  amount: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
};

export type QuotationTotals = {
  items: QuotationItemComputed[];
  subtotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  taxTotal: number;
  grandTotal: number;
};

const toPaise = (rupees: number) => Math.round(rupees * 100);
const toRupees = (paise: number) => paise / 100;

export function computeQuotation(
  items: QuotationItemInput[],
  interState: boolean,
): QuotationTotals {
  let subtotal = 0;
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  const computed = items.map((item) => {
    const amount = Math.round(item.quantity * toPaise(item.rate));
    let itemCgst = 0;
    let itemSgst = 0;
    let itemIgst = 0;
    if (interState) {
      itemIgst = Math.round((amount * item.gstRate) / 100);
    } else {
      itemCgst = Math.round((amount * item.gstRate) / 200);
      itemSgst = itemCgst;
    }
    subtotal += amount;
    cgst += itemCgst;
    sgst += itemSgst;
    igst += itemIgst;
    return {
      name: item.name.trim(),
      description: item.description?.trim() || null,
      hsn: item.hsn?.trim() || null,
      quantity: item.quantity,
      rate: item.rate,
      gstRate: item.gstRate,
      amount: toRupees(amount),
      cgst: toRupees(itemCgst),
      sgst: toRupees(itemSgst),
      igst: toRupees(itemIgst),
      total: toRupees(amount + itemCgst + itemSgst + itemIgst),
    };
  });
  const taxTotal = cgst + sgst + igst;
  return {
    items: computed,
    subtotal: toRupees(subtotal),
    cgst: toRupees(cgst),
    sgst: toRupees(sgst),
    igst: toRupees(igst),
    taxTotal: toRupees(taxTotal),
    grandTotal: toRupees(subtotal + taxTotal),
  };
}

/** Intra-state when both codes are known and equal, or when the seller's code is not set yet. */
export function isInterState(
  companyStateCode: string | null | undefined,
  placeOfSupplyCode: string | null | undefined,
): boolean {
  if (!companyStateCode || !placeOfSupplyCode) return false;
  return companyStateCode !== placeOfSupplyCode;
}

/** "₹3,13,858.76" */
export function formatInr(value: number | string): string {
  return `₹${Number(value).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function belowHundred(n: number): string {
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
}

function belowThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  return [hundreds ? `${ONES[hundreds]} Hundred` : '', rest ? belowHundred(rest) : '']
    .filter(Boolean)
    .join(' ');
}

/** Indian numbering: 313858 → "Three Lakh Thirteen Thousand Eight Hundred Fifty Eight". */
function integerInWords(n: number): string {
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  const lakh = Math.floor((n % 10_000_000) / 100_000);
  const thousand = Math.floor((n % 100_000) / 1000);
  const rest = n % 1000;
  if (crore) parts.push(`${integerInWords(crore)} Crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  if (rest) parts.push(belowThousand(rest));
  return parts.join(' ');
}

/** "Indian Rupees Three Lakh … and Seventy Six Paise Only" */
export function amountInWords(value: number | string): string {
  const paiseTotal = Math.round(Number(value) * 100);
  const rupees = Math.floor(paiseTotal / 100);
  const paise = paiseTotal % 100;
  return `Indian Rupees ${integerInWords(rupees)}${paise ? ` and ${belowHundred(paise)} Paise` : ''} Only`;
}

/** "Sameer Parashar" → "SP"; used in the quotation number. */
export function initialsOf(name: string | null | undefined): string {
  const letters = String(name ?? '')
    .trim()
    .split(/\s+/)
    .map((part) => part.replace(/[^A-Za-z]/g, '').charAt(0).toUpperCase())
    .filter(Boolean)
    .slice(0, 2)
    .join('');
  return letters || 'XX';
}
