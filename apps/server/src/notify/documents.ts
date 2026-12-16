import { formatRate, rupees } from '@khatasync/shared';
import type { Db } from '../db/client';
import type { BillRow, CustomerRow, MerchantRow, PaymentRow } from '../db/types';
import type { CustomerCredit } from '../services/customers';

const DAY = 86_400_000;
const MODE: Record<string, string> = { cash: 'Cash', upi: 'UPI', udhaar: 'Udhaar (pay later)' };

export const istDate = (t: number) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }).format(t);
const istDateTime = (t: number) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(t);

const qtyText = (q: number) => (Number.isInteger(q) ? String(q) : q.toFixed(2).replace(/0+$/, ''));

const balanceLine = (cr: CustomerCredit) =>
  cr.interestDue > 0
    ? `Kul baaki: ${rupees(cr.totalDue)} (udhaar ${rupees(cr.outstanding)} + interest ${rupees(cr.interestDue)})`
    : `Kul baaki: ${rupees(cr.outstanding)}`;

/** The invoice a customer gets on Telegram after every bill. */
export function invoiceText(db: Db, m: MerchantRow, c: CustomerRow, bill: BillRow, cr: CustomerCredit) {
  const lines = db.all<{ name: string; qty: number; unitPrice: number }>('SELECT name, qty, unitPrice FROM billLines WHERE billId = ?', bill.id);
  const udhaar = bill.paymentMode === 'udhaar';
  return [
    `🧾 ${m.name}`,
    `Invoice #${bill.invoiceNo} · ${istDateTime(bill.createdAt)}`,
    `Customer: ${c.name}`,
    ``,
    ...lines.map((l) => `${qtyText(l.qty)} × ${l.name} @ ${rupees(l.unitPrice)} = ${rupees(Math.round(l.qty * l.unitPrice))}`),
    ``,
    `Total: ${rupees(bill.total)}`,
    `Payment: ${MODE[bill.paymentMode] ?? bill.paymentMode}`,
    ...(udhaar
      ? [
          `📒 Udhaar mein likha gaya. Due date: ${istDate(bill.createdAt + 30 * DAY)}`,
          c.interestRateBps > 0 ? `Due date ke baad ${formatRate(c.interestRateBps)} mahine ka interest lagega.` : '',
          balanceLine(cr),
          `Thoda-thoda bhi de sakte hain: amount bhejiye, jaise 200.`,
        ]
      : [`Dhanyavaad! 🙏`]),
  ].filter((l) => l !== '').join('\n');
}

/** The receipt a customer gets after every payment. */
export function receiptText(m: MerchantRow, c: CustomerRow, p: PaymentRow, cr: CustomerCredit) {
  return [
    `🧾 ${m.name}`,
    `Receipt #${p.receiptNo} · ${istDateTime(p.createdAt)}`,
    `${c.name} se ${rupees(p.amount)} mile (${MODE[p.mode] ?? p.mode}).`,
    p.interestPaid > 0 ? `Isme interest: ${rupees(p.interestPaid)} · udhaar: ${rupees(p.amount - p.interestPaid)}` : '',
    cr.totalDue > 0 ? balanceLine(cr) : `Ab koi baaki nahi 🎉`,
    `Dhanyavaad! 🙏`,
  ].filter(Boolean).join('\n');
}

/** Merchant-side ledger update after an udhaar bill. */
export function udhaarGivenText(c: CustomerRow, bill: BillRow, cr: CustomerCredit, risky: boolean) {
  return [
    `📒 Udhaar: ${c.name} +${rupees(bill.total)} (Invoice #${bill.invoiceNo})`,
    balanceLine(cr),
    risky ? `⚠️ Credit score ${cr.score} (risky). ${cr.reasons[0] ?? ''}`.trim() : `Credit score ${cr.score}`,
  ].join('\n');
}

/** Merchant-side ledger update after a payment. */
export function paymentReceivedText(c: CustomerRow, p: PaymentRow, cr: CustomerCredit) {
  return [
    `💰 ${c.name} ne ${rupees(p.amount)} diye (${MODE[p.mode] ?? p.mode}) · Receipt #${p.receiptNo}`,
    cr.totalDue > 0 ? balanceLine(cr) : `Pura udhaar chuk gaya 🎉`,
  ].join('\n');
}
