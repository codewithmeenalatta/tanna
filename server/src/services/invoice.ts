import PDFDocument from 'pdfkit';
import { env } from '../config/env';
import type { IOrder } from '../models/Order';

/**
 * GST on apparel since 22 September 2025: 5% when a piece sells for up to Rs 2,500 before tax,
 * 18% above that. Shop prices include GST, so Rs 2,625 (Rs 2,500 plus 5%) is the last 5% price.
 */
export function gstRate(unitPrice: number): number {
  return unitPrice <= 2625 ? 5 : 18;
}

/** All amounts in paise. */
export interface TaxLine {
  description: string;
  qty: number;
  unitPrice: number;
  rate: number;
  amount: number;
  taxable: number;
  tax: number;
}

export interface GstBreakup {
  lines: TaxLine[];
  /** Same state as the seller: CGST + SGST. Otherwise IGST. */
  intraState: boolean;
  rates: { rate: number; taxable: number; tax: number }[];
  taxable: number;
  tax: number;
  total: number;
}

const sum = (lines: TaxLine[], key: 'taxable' | 'tax' | 'amount') => lines.reduce((n, l) => n + l[key], 0);
const sameState = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function taxLine(description: string, qty: number, unitPrice: number, rate: number): TaxLine {
  const amount = unitPrice * qty;
  const taxable = Math.round((amount * 100) / (100 + rate));
  return { description, qty, unitPrice, rate, amount, taxable, tax: amount - taxable };
}

// shortcut: order.discount is always 0 today; spread it over the lines before tax once discounts exist.
export function gstBreakup(order: Pick<IOrder, 'items' | 'shipping' | 'address'>, sellerState = env.seller.state): GstBreakup {
  const lines = order.items.map((item) => taxLine(`${item.name} (size ${item.size})`, item.qty, item.unitPrice * 100, gstRate(item.unitPrice)));
  if (order.shipping > 0) {
    // Delivery is part of a composite supply: it takes the rate of the main item, the highest here.
    lines.push(taxLine('Shipping', 1, order.shipping * 100, Math.max(...lines.map((l) => l.rate))));
  }
  const rates = [...new Set(lines.map((l) => l.rate))]
    .sort((a, b) => a - b)
    .map((rate) => {
      const group = lines.filter((l) => l.rate === rate);
      return { rate, taxable: sum(group, 'taxable'), tax: sum(group, 'tax') };
    });
  return {
    lines,
    intraState: sameState(order.address.state, sellerState),
    rates,
    taxable: sum(lines, 'taxable'),
    tax: sum(lines, 'tax'),
    total: sum(lines, 'amount'),
  };
}

const money = (paise: number) => (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (d: Date) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const PAYMENT_NAMES: Record<string, string> = { cod: 'Cash on delivery', upi: 'UPI', card: 'Card' };

const INK = '#1d1b18';
const MUTED = '#6b645b';
const LINE = '#d9d2c7';
const LEFT = 48;
const RIGHT = 547; // A4 is 595 pt wide

// Item, Qty, Unit price, Taxable value, GST, Tax, Amount.
const COLUMNS: { title: string; width: number; align: 'left' | 'right' }[] = [
  { title: 'Item', width: 170, align: 'left' },
  { title: 'Qty', width: 28, align: 'right' },
  { title: 'Unit price', width: 62, align: 'right' },
  { title: 'Taxable value', width: 70, align: 'right' },
  { title: 'GST', width: 36, align: 'right' },
  { title: 'Tax', width: 60, align: 'right' },
  { title: 'Amount', width: 73, align: 'right' },
];

/** The GST tax invoice for a confirmed order, as a PDF. */
export function invoicePdf(order: IOrder): Promise<Buffer> {
  const gst = gstBreakup(order);
  const doc = new PDFDocument({ size: 'A4', margin: LEFT, info: { Title: `Tax invoice ${order.number}`, Author: 'Taana' } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const confirmedAt = order.timeline.find((e) => e.status === 'confirmed')?.at ?? order.createdAt;
  const rule = (y: number) => doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.6).strokeColor(LINE).stroke();

  // Seller and invoice details.
  doc.font('Helvetica-Bold').fontSize(20).fillColor(INK).text('Taana', LEFT, LEFT);
  const seller = [env.seller.address, `State: ${env.seller.state}`, env.seller.gstin ? `GSTIN: ${env.seller.gstin}` : ''].filter(Boolean);
  doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(seller.join('\n'), LEFT, 74, { width: 250, lineGap: 2 });
  doc.font('Helvetica-Bold').fontSize(15).fillColor(INK).text('Tax Invoice', 330, LEFT, { width: RIGHT - 330, align: 'right' });
  const details: [string, string][] = [
    // shortcut: the invoice number is the order number (unique, not consecutive); add a yearly counter if your accountant needs one.
    ['Invoice no.', `INV-${order.number}`],
    ['Invoice date', day(confirmedAt)],
    ['Order no.', order.number],
    ['Order date', day(order.createdAt)],
    ['Place of supply', order.address.state],
  ];
  details.forEach(([label, value], i) => {
    const y = 74 + i * 14;
    doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(label, 330, y, { width: 90 });
    doc.font('Helvetica').fillColor(INK).text(value, 420, y, { width: RIGHT - 420, align: 'right' });
  });

  // Bill to / ship to.
  let y = 160;
  rule(y);
  const a = order.address;
  doc.font('Helvetica-Bold').fontSize(9).fillColor(MUTED).text('Bill to / Ship to', LEFT, y + 12);
  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor(INK)
    .text([a.fullName, a.line1, a.line2, `${a.city}, ${a.state} ${a.pincode}`, `Phone: ${a.phone}`].filter(Boolean).join('\n'), LEFT, y + 26, {
      width: 260,
      lineGap: 2,
    });
  const p = order.payment;
  const payment = [
    `${PAYMENT_NAMES[p.method] ?? p.method}, ${p.status === 'paid' ? 'paid' : p.status}`,
    p.method !== 'cod' && p.reference ? `Payment ID: ${p.reference}` : '',
  ].filter(Boolean);
  doc.font('Helvetica-Bold').fontSize(9).fillColor(MUTED).text('Payment', 330, y + 12);
  doc.font('Helvetica').fontSize(10).fillColor(INK).text(payment.join('\n'), 330, y + 26, { width: RIGHT - 330, lineGap: 2 });

  // Items.
  y = Math.max(doc.y, 250) + 30;
  const row = (cells: string[], bold = false) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor(bold ? MUTED : INK);
    const height = Math.max(...cells.map((c, i) => doc.heightOfString(c, { width: COLUMNS[i].width - 6 })));
    if (y + height > 760) {
      doc.addPage();
      y = LEFT;
    }
    let x = LEFT;
    cells.forEach((cell, i) => {
      doc.text(cell, x + (COLUMNS[i].align === 'left' ? 0 : 6), y, { width: COLUMNS[i].width - 6, align: COLUMNS[i].align });
      x += COLUMNS[i].width;
    });
    y += height + 8;
    rule(y - 4);
  };
  doc.font('Helvetica').fontSize(8).fillColor(MUTED).text('Amounts in Indian rupees (Rs.). Prices include GST.', LEFT, y - 14);
  row(
    COLUMNS.map((c) => c.title),
    true,
  );
  for (const l of gst.lines) {
    row([l.description, String(l.qty), money(l.unitPrice), money(l.taxable), `${l.rate}%`, money(l.tax), money(l.amount)]);
  }

  // GST summary.
  y += 6;
  const total = (label: string, value: string, bold = false) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 11 : 9.5).fillColor(INK);
    doc.text(label, 300, y, { width: 160 });
    doc.text(value, 460, y, { width: RIGHT - 460, align: 'right' });
    y += bold ? 18 : 15;
  };
  total('Taxable value', money(gst.taxable));
  for (const r of gst.rates) {
    if (gst.intraState) {
      const cgst = Math.round(r.tax / 2);
      total(`CGST ${r.rate / 2}% on ${money(r.taxable)}`, money(cgst));
      total(`SGST ${r.rate / 2}% on ${money(r.taxable)}`, money(r.tax - cgst));
    } else {
      total(`IGST ${r.rate}% on ${money(r.taxable)}`, money(r.tax));
    }
  }
  doc.moveTo(300, y).lineTo(RIGHT, y).lineWidth(0.6).strokeColor(LINE).stroke();
  y += 6;
  total('Total', `Rs. ${money(gst.total)}`, true);

  doc
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor(MUTED)
    .text('This is a computer-generated invoice and needs no signature. Thank you for shopping with Taana.', LEFT, Math.max(y + 24, 700), {
      width: RIGHT - LEFT,
    });
  doc.end();
  return done;
}
