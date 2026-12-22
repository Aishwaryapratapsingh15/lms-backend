import { describe, expect, it } from '@jest/globals';
import {
  amountInWords,
  computeQuotation,
  formatInr,
  initialsOf,
  isInterState,
} from '../quotation-calc';

const imac = { name: 'Apple iMac 24"', quantity: 2, rate: 132991, gstRate: 18 };

describe('computeQuotation', () => {
  it('splits GST into CGST + SGST within the same state', () => {
    const t = computeQuotation([imac], false);
    expect(t.items[0]).toMatchObject({ amount: 265982, cgst: 23938.38, sgst: 23938.38, igst: 0, total: 313858.76 });
    expect(t).toMatchObject({ subtotal: 265982, taxTotal: 47876.76, grandTotal: 313858.76 });
  });

  it('charges IGST across states', () => {
    const t = computeQuotation([imac], true);
    expect(t.items[0]).toMatchObject({ cgst: 0, sgst: 0, igst: 47876.76, total: 313858.76 });
  });

  it('rounds per item in paise and adds up exactly', () => {
    const t = computeQuotation(
      [
        { name: 'A', quantity: 1.5, rate: 4999.99, gstRate: 18 },
        { name: 'B', quantity: 3, rate: 0.1, gstRate: 5 },
      ],
      false,
    );
    expect(t.items[0].amount).toBe(7499.99);
    expect(t.subtotal).toBe(7500.29);
    expect(t.grandTotal).toBe(Math.round((t.subtotal + t.taxTotal) * 100) / 100);
  });

  it('trims text and drops empty optional fields', () => {
    const t = computeQuotation([{ ...imac, name: '  X ', description: '  ', hsn: '' }], false);
    expect(t.items[0]).toMatchObject({ name: 'X', description: null, hsn: null });
  });
});

describe('helpers', () => {
  it('decides inter-state from GST state codes', () => {
    expect(isInterState('07', '07')).toBe(false);
    expect(isInterState('07', '06')).toBe(true);
    expect(isInterState('', '06')).toBe(false);
    expect(isInterState('07', null)).toBe(false);
  });

  it('formats rupees the Indian way', () => {
    expect(formatInr(313858.76)).toBe('₹3,13,858.76');
    expect(formatInr('5')).toBe('₹5.00');
  });

  it('writes amounts in Indian words', () => {
    expect(amountInWords(313858.76)).toBe(
      'Indian Rupees Three Lakh Thirteen Thousand Eight Hundred Fifty Eight and Seventy Six Paise Only',
    );
    expect(amountInWords(12_00_00_000)).toBe('Indian Rupees Twelve Crore Only');
    expect(amountInWords(0)).toBe('Indian Rupees Zero Only');
  });

  it('builds initials for the quotation number', () => {
    expect(initialsOf('Sameer Parashar')).toBe('SP');
    expect(initialsOf('abhimanyu')).toBe('A');
    expect(initialsOf('')).toBe('XX');
  });
});
