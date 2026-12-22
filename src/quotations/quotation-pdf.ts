import { join } from 'path';
import PDFDocument from 'pdfkit';
import {
  amountInWords,
  formatInr,
  QuotationItemComputed,
} from './quotation-calc';

// Renders a quotation as an A4 PDF. Layout follows the agreed template:
// title + meta, "Quotation From" / "Quotation For" boxes, supply line, items
// table (description shown full width under each item), totals, amount in
// words, notes / terms / bank details, signature, and a footer on every page.

export type QuotationPdfInput = {
  number: string;
  quotationDate: Date;
  validUntil: Date;
  createdByName: string | null;
  clientName: string;
  clientAddress: string | null;
  clientGstin: string | null;
  countryOfSupply: string;
  placeOfSupply: string;
  placeOfSupplyCode: string | null;
  interState: boolean;
  items: QuotationItemComputed[];
  subtotal: number;
  taxTotal: number;
  grandTotal: number;
  notes: string | null;
  terms: string | null;
  company: {
    name: string;
    address: string;
    gstin: string | null;
    pan: string | null;
    email: string | null;
    phone: string | null;
    bankDetails: string | null;
  };
};

const FONT_DIR = join(__dirname, 'assets');
const NAVY = '#012060';
const CYAN = '#01B0F1';
const INK = '#0F172A';
const MUTED = '#64748B';
const SOFT = '#EEF3FB';
const LINE = '#DBE3EF';

const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = 40;
const CONTENT_W = PAGE.width - MARGIN * 2;
const FOOTER_H = 58;
const BOTTOM = PAGE.height - FOOTER_H - 10;

// The EICE mark (same artwork as the web app's icon), in a 265 x 305 box.
const MARK_PATHS: Array<[string, string]> = [
  ['M237.191 168.087L264.336 181.516V228.77L132.168 305.006L0 228.77V167.102L62.5264 197.535L132.168 237.131L205.501 194.828V152.534L237.191 168.087Z', NAVY],
  ['M264.337 76.2256V154.743L205.502 125.637V110.158L132.169 67.8643L58.8359 110.158V169.065L0.000976562 140.43V76.2256L132.169 0L264.337 76.2256Z', NAVY],
  ['M132.171 237.215V150.904L58.621 110.237V195.726L132.171 237.215Z', CYAN],
];

const dateFmt = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});
const formatDate = (d: Date) => dateFmt.format(d);
const formatQty = (n: number) =>
  n.toLocaleString('en-IN', { maximumFractionDigits: 3 });
const formatPct = (n: number) =>
  `${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`;

type Column = {
  key: string;
  label: string;
  width: number;
  align: 'left' | 'right' | 'center';
};

export function renderQuotationPdf(q: QuotationPdfInput): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: MARGIN, bottom: FOOTER_H, left: MARGIN, right: MARGIN },
    bufferPages: true,
    info: {
      Title: `Quotation ${q.number}`,
      Author: q.company.name || 'EICE',
      Subject: `Quotation for ${q.clientName}`,
    },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  doc.registerFont('R', join(FONT_DIR, 'Poppins-Regular.ttf'));
  doc.registerFont('M', join(FONT_DIR, 'Poppins-Medium.ttf'));
  doc.registerFont('SB', join(FONT_DIR, 'Poppins-SemiBold.ttf'));

  let y = MARGIN;
  const x0 = MARGIN;
  const right = x0 + CONTENT_W;

  const newPage = () => {
    doc.addPage();
    y = MARGIN;
  };
  const ensure = (height: number, onBreak?: () => void) => {
    if (y + height > BOTTOM) {
      newPage();
      onBreak?.();
    }
  };
  const textHeight = (text: string, font: string, size: number, width: number) =>
    doc.font(font).fontSize(size).heightOfString(text || ' ', { width });

  // ---- Header: title, meta, brand ------------------------------------------
  const markH = 46;
  const markW = (265 / 305) * markH;
  doc.save();
  doc.translate(right - markW, y).scale(markH / 305);
  for (const [d, color] of MARK_PATHS) doc.path(d).fill(color);
  doc.restore();
  const brand = q.company.name || 'EICE';
  doc.font('SB').fontSize(11).fillColor(NAVY)
    .text(brand, x0, y + 10, { width: CONTENT_W - markW - 10, align: 'right' });

  doc.font('SB').fontSize(26).fillColor(NAVY).text('Quotation', x0, y - 4);
  y += 44;
  const meta: Array<[string, string]> = [
    ['Quotation No #', q.number],
    ['Quotation Date', formatDate(q.quotationDate)],
    ['Valid Till Date', formatDate(q.validUntil)],
  ];
  if (q.createdByName) meta.push(['Created By', q.createdByName]);
  for (const [label, value] of meta) {
    doc.font('R').fontSize(9.5).fillColor(MUTED).text(label, x0, y, { width: 100 });
    doc.font('M').fontSize(9.5).fillColor(INK).text(value, x0 + 105, y, { width: 220 });
    y += 17;
  }
  y += 12;

  // ---- From / For boxes ------------------------------------------------------
  const gap = 12;
  const boxW = (CONTENT_W - gap) / 2;
  const pad = 12;
  const innerW = boxW - pad * 2;
  type Line = { label?: string; text: string; font?: string };
  const fromLines: Line[] = [
    { text: q.company.name || 'Company name not set', font: 'SB' },
    ...(q.company.address ? [{ text: q.company.address }] : []),
    ...(q.company.gstin ? [{ label: 'GSTIN: ', text: q.company.gstin }] : []),
    ...(q.company.pan ? [{ label: 'PAN: ', text: q.company.pan }] : []),
    ...(q.company.email ? [{ label: 'Email: ', text: q.company.email }] : []),
    ...(q.company.phone ? [{ label: 'Phone: ', text: q.company.phone }] : []),
  ];
  const forLines: Line[] = [
    { text: q.clientName, font: 'SB' },
    ...(q.clientAddress ? [{ text: q.clientAddress }] : []),
    ...(q.clientGstin ? [{ label: 'GSTIN: ', text: q.clientGstin }] : []),
  ];
  const linesHeight = (lines: Line[]) =>
    lines.reduce(
      (h, l) => h + textHeight(`${l.label ?? ''}${l.text}`, l.font ?? 'R', 9.5, innerW) + 2,
      0,
    );
  const boxH = 22 + pad * 2 + Math.max(linesHeight(fromLines), linesHeight(forLines));
  const drawBox = (bx: number, title: string, lines: Line[]) => {
    doc.roundedRect(bx, y, boxW, boxH, 6).fill(SOFT);
    let ly = y + pad;
    doc.font('SB').fontSize(13).fillColor(NAVY).text(title, bx + pad, ly, { width: innerW });
    ly += 22;
    for (const l of lines) {
      const h = textHeight(`${l.label ?? ''}${l.text}`, l.font ?? 'R', 9.5, innerW);
      if (l.label) {
        doc.font('SB').fontSize(9.5).fillColor(INK)
          .text(l.label, bx + pad, ly, { width: innerW, continued: true });
        doc.font('R').text(l.text);
      } else {
        doc.font(l.font ?? 'R').fontSize(9.5).fillColor(INK).text(l.text, bx + pad, ly, { width: innerW });
      }
      ly += h + 2;
    }
  };
  ensure(boxH);
  drawBox(x0, 'Quotation From', fromLines);
  drawBox(x0 + boxW + gap, 'Quotation For', forLines);
  y += boxH + 14;

  // ---- Supply line -----------------------------------------------------------
  const supply = (label: string, value: string, sx: number) => {
    doc.font('SB').fontSize(9.5).fillColor(INK).text(label, sx, y, { width: boxW, continued: true });
    doc.font('R').text(value);
  };
  supply('Country of Supply: ', q.countryOfSupply || 'India', x0);
  supply(
    'Place of Supply: ',
    `${q.placeOfSupply}${q.placeOfSupplyCode ? ` (${q.placeOfSupplyCode})` : ''}`,
    x0 + boxW + gap,
  );
  y += 22;

  // ---- Items table -----------------------------------------------------------
  const taxCols: Column[] = q.interState
    ? [{ key: 'igst', label: 'IGST', width: 70, align: 'right' }]
    : [
        { key: 'cgst', label: 'CGST', width: 56, align: 'right' },
        { key: 'sgst', label: 'SGST', width: 56, align: 'right' },
      ];
  const fixed: Column[] = [
    { key: 'gst', label: 'GST', width: 34, align: 'center' },
    { key: 'qty', label: 'Qty', width: 34, align: 'center' },
    { key: 'rate', label: 'Rate', width: 62, align: 'right' },
    { key: 'amount', label: 'Amount', width: 68, align: 'right' },
    ...taxCols,
    { key: 'total', label: 'Total', width: 70, align: 'right' },
  ];
  const noW = 20;
  const itemW = CONTENT_W - noW - fixed.reduce((s, c) => s + c.width, 0);
  const columns: Column[] = [
    { key: 'no', label: '#', width: noW, align: 'left' },
    { key: 'item', label: 'Item', width: itemW, align: 'left' },
    ...fixed,
  ];
  const cellPad = 5;
  const headerH = 24;

  const drawHeader = () => {
    doc.save();
    doc.roundedRect(x0, y, CONTENT_W, headerH, 4).fill(NAVY);
    doc.restore();
    let cx = x0;
    for (const c of columns) {
      doc.font('M').fontSize(8.5).fillColor('#FFFFFF')
        .text(c.label, cx + cellPad, y + 7.5, { width: c.width - cellPad * 2, align: c.align, lineBreak: false });
      cx += c.width;
    }
    y += headerH;
  };

  ensure(headerH + 40);
  drawHeader();

  q.items.forEach((item, index) => {
    const values: Record<string, string> = {
      no: `${index + 1}.`,
      gst: formatPct(item.gstRate),
      qty: formatQty(item.quantity),
      rate: formatInr(item.rate),
      amount: formatInr(item.amount),
      cgst: formatInr(item.cgst),
      sgst: formatInr(item.sgst),
      igst: formatInr(item.igst),
      total: formatInr(item.total),
    };
    const nameW = itemW - cellPad * 2;
    const nameH = textHeight(item.name, 'M', 8.5, nameW);
    const hsnH = item.hsn ? textHeight(`HSN/SAC: ${item.hsn}`, 'R', 7.5, nameW) : 0;
    const rowH = Math.max(nameH + hsnH, 11) + 12;
    ensure(rowH, drawHeader);

    const rowTop = y;
    let cx = x0;
    for (const c of columns) {
      if (c.key === 'item') {
        doc.font('M').fontSize(8.5).fillColor(INK).text(item.name, cx + cellPad, rowTop + 6, { width: nameW });
        if (item.hsn) {
          doc.font('R').fontSize(7.5).fillColor(MUTED)
            .text(`HSN/SAC: ${item.hsn}`, cx + cellPad, rowTop + 6 + nameH, { width: nameW });
        }
      } else {
        doc.font('R').fontSize(8.5).fillColor(INK)
          .text(values[c.key], cx + 2, rowTop + 6, { width: c.width - 4 - (c.align === 'right' ? cellPad - 2 : 0), align: c.align, lineBreak: false });
      }
      cx += c.width;
    }
    y = rowTop + rowH;

    // Description: full table width (minus the # column), line by line so a
    // long spec list can flow onto the next page cleanly.
    if (item.description) {
      const descX = x0 + noW + cellPad;
      const descW = CONTENT_W - noW - cellPad * 2;
      const lines = item.description.split(/\r?\n/);
      y -= 4;
      for (const raw of lines) {
        const line = raw.replace(/\s+$/, '');
        const bullet = /^\s*[-•*]\s+/.test(line);
        const text = bullet ? line.replace(/^\s*[-•*]\s+/, '') : line;
        const indent = bullet ? 10 : 0;
        const h = textHeight(text || ' ', 'R', 8, descW - indent);
        ensure(h, drawHeader);
        if (bullet) doc.font('R').fontSize(8).fillColor(CYAN).text('•', descX, y, { lineBreak: false });
        doc.font('R').fontSize(8).fillColor(MUTED).text(text || ' ', descX + indent, y, { width: descW - indent });
        y += h;
      }
      y += 8;
    }
    doc.moveTo(x0, y).lineTo(right, y).lineWidth(0.6).strokeColor(LINE).stroke();
  });
  y += 14;

  // ---- Totals ------------------------------------------------------------------
  const sum = (key: 'cgst' | 'sgst' | 'igst') =>
    q.items.reduce((s, item) => s + item[key], 0);
  const totalRows: Array<[string, string]> = [['Sub Total', formatInr(q.subtotal)]];
  if (q.interState) totalRows.push(['IGST', formatInr(sum('igst'))]);
  else totalRows.push(['CGST', formatInr(sum('cgst'))], ['SGST', formatInr(sum('sgst'))]);
  const totalsW = 230;
  const totalsX = right - totalsW;
  const totalsH = totalRows.length * 18 + 30;
  ensure(totalsH);
  const totalsTop = y;

  doc.font('R').fontSize(8).fillColor(MUTED).text('Total in words', x0, totalsTop, { width: totalsX - x0 - 20 });
  doc.font('M').fontSize(9).fillColor(INK)
    .text(amountInWords(q.grandTotal), x0, totalsTop + 12, { width: totalsX - x0 - 20 });

  for (const [label, value] of totalRows) {
    doc.font('R').fontSize(9).fillColor(MUTED).text(label, totalsX + 10, y, { width: 100 });
    doc.font('M').fontSize(9).fillColor(INK).text(value, totalsX + 100, y, { width: totalsW - 110, align: 'right' });
    y += 18;
  }
  y += 2;
  doc.roundedRect(totalsX, y, totalsW, 26, 4).fill(NAVY);
  doc.font('SB').fontSize(10.5).fillColor('#FFFFFF').text('Grand Total', totalsX + 10, y + 7, { width: 100 });
  doc.text(formatInr(q.grandTotal), totalsX + 100, y + 7, { width: totalsW - 110, align: 'right' });
  y += 26 + 22;

  // ---- Notes, terms, bank details -------------------------------------------------
  const section = (title: string, body: string | null) => {
    if (!body?.trim()) return;
    const bodyH = textHeight(body.trim(), 'R', 8.5, CONTENT_W);
    ensure(Math.min(bodyH, 120) + 22);
    doc.font('SB').fontSize(10.5).fillColor(NAVY).text(title, x0, y, { width: CONTENT_W });
    y += 17;
    doc.font('R').fontSize(8.5).fillColor(INK).text(body.trim(), x0, y, { width: CONTENT_W });
    y = doc.y + 14;
  };
  section('Notes', q.notes);
  section('Terms & Conditions', q.terms);

  // ---- Bank details (left) and signature (right), kept together ---------------
  const bank = q.company.bankDetails?.trim() ?? '';
  const signW = 200;
  const bankW = CONTENT_W - signW - 24;
  const bankH = bank ? 17 + textHeight(bank, 'R', 8.5, bankW) : 0;
  ensure(Math.max(bankH, 64) + 6);
  y += 4;
  const blockTop = y;
  if (bank) {
    doc.font('SB').fontSize(10.5).fillColor(NAVY).text('Bank Details', x0, blockTop, { width: bankW });
    doc.font('R').fontSize(8.5).fillColor(INK).text(bank, x0, blockTop + 17, { width: bankW });
  }
  doc.font('M').fontSize(9.5).fillColor(INK)
    .text(`For ${q.company.name || 'the company'}`, right - signW, blockTop, { width: signW, align: 'right' });
  const signLineY = blockTop + 46;
  doc.moveTo(right - 150, signLineY).lineTo(right, signLineY).lineWidth(0.6).strokeColor(LINE).stroke();
  doc.font('R').fontSize(8.5).fillColor(MUTED)
    .text('Authorised Signatory', right - signW, signLineY + 4, { width: signW, align: 'right' });
  y = Math.max(blockTop + bankH, signLineY + 18);

  // ---- Footer on every page ---------------------------------------------------------
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // writing inside the margin must not add a page
    const fy = PAGE.height - FOOTER_H + 6;
    doc.moveTo(x0, fy).lineTo(right, fy).dash(3, { space: 3 }).lineWidth(0.6).strokeColor('#94A3B8').stroke().undash();
    const cells: Array<[string, string, number, number]> = [
      ['Quotation No', q.number, x0, 120],
      ['Quotation Date', formatDate(q.quotationDate), x0 + 130, 100],
      ['Quotation For', q.clientName, x0 + 240, 190],
    ];
    for (const [label, value, fx, fw] of cells) {
      doc.font('R').fontSize(7).fillColor(MUTED).text(label, fx, fy + 9, { width: fw, lineBreak: false });
      doc.font('M').fontSize(8.5).fillColor(INK).text(value, fx, fy + 19, { width: fw, lineBreak: false, ellipsis: true });
    }
    doc.font('R').fontSize(8.5).fillColor(INK)
      .text(`Page ${i - range.start + 1} of ${range.count}`, right - 100, fy + 15, { width: 100, align: 'right', lineBreak: false });
    doc.page.margins.bottom = bottomMargin;
  }

  doc.end();
  return done;
}
