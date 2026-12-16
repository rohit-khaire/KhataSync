import { allocateWithInterest, DEFAULT_DUE_DAYS, type BillConfirm, type PaymentConfirm } from '@khatasync/shared';
import type { Deps } from '../deps';
import { newId } from '../db/client';
import type { Db } from '../db/client';
import type { CustomerRow, ProductRow } from '../db/types';
import { bad, conflict, notFound } from '../http';
import { customerCredit, lockInterest, merchantOf, openEntries } from './customers';

const DAY = 86_400_000;

/** Next invoice / receipt number for a shop. Call inside the writing transaction. */
const nextNo = (db: Db, table: 'bills' | 'payments', col: 'invoiceNo' | 'receiptNo', merchantId: string) =>
  (db.get<{ n: number | null }>(`SELECT MAX(${col}) AS n FROM ${table} WHERE merchantId = ?`, merchantId)!.n ?? 0) + 1;

function ownCustomer(deps: Deps, merchantId: string, customerId: string) {
  const c = deps.db.get<CustomerRow>('SELECT * FROM customers WHERE id = ? AND merchantId = ?', customerId, merchantId);
  if (!c) throw bad('Customer not found for this shop');
  return c;
}

export function confirmBill(deps: Deps, merchantId: string, input: BillConfirm) {
  const { db } = deps;
  const now = deps.now().getTime();
  if (input.paymentMode === 'udhaar' && !input.customerId) throw bad('Udhaar needs a customer');
  const customer = input.customerId ? ownCustomer(deps, merchantId, input.customerId) : null;

  // Merge duplicate lines, validate ownership and stock before writing anything.
  const qtyById = new Map<string, number>();
  for (const l of input.lines) qtyById.set(l.productId, (qtyById.get(l.productId) ?? 0) + l.qty);
  const lines = [...qtyById].map(([productId, qty]) => {
    const p = db.get<ProductRow>('SELECT * FROM products WHERE id = ? AND merchantId = ?', productId, merchantId);
    if (!p) throw bad(`Product ${productId} is not in your stock list`);
    if (qty > p.stockQty) throw conflict(`Only ${p.stockQty} ${p.unit} of ${p.name} left`, { productId, available: p.stockQty });
    return { p, qty };
  });
  const total = lines.reduce((s, l) => s + Math.round(l.p.price * l.qty), 0);

  const bill = db.tx(() => {
    const billId = newId('b');
    const invoiceNo = nextNo(db, 'bills', 'invoiceNo', merchantId);
    db.insert('bills', { id: billId, merchantId, customerId: customer?.id ?? null, total, paymentMode: input.paymentMode, createdAt: now, invoiceNo });
    for (const { p, qty } of lines) {
      db.insert('billLines', { id: newId('bl'), billId, productId: p.id, name: p.name, qty, unitPrice: p.price });
      db.run('UPDATE products SET stockQty = stockQty - ? WHERE id = ?', qty, p.id);
    }
    if (input.paymentMode === 'udhaar') {
      db.insert('udhaarEntries', { id: newId('u'), merchantId, customerId: customer!.id, billId, amount: total, remaining: total, takenAt: now, dueAt: now + DEFAULT_DUE_DAYS * DAY });
    }
    return { id: billId, invoiceNo, total, paymentMode: input.paymentMode, customerId: customer?.id ?? null, createdAt: now,
      lines: lines.map(({ p, qty }) => ({ productId: p.id, name: p.name, qty, unitPrice: p.price })) };
  });

  let warning: ReturnType<typeof customerCredit> | undefined;
  if (customer && input.paymentMode === 'udhaar') {
    const credit = customerCredit(db, customer, merchantOf(db, merchantId).scoreThreshold, deps.now());
    if (credit.band === 'risky') {
      warning = credit;
      deps.events.emit('udhaar.risky', merchantId, customer.id, total);
    }
  }
  deps.events.emit('bill.confirmed', merchantId, bill.id);
  deps.events.emit('stock.changed', merchantId, lines.map((l) => l.p.id));
  return { bill, warning };
}

export function recordPayment(deps: Deps, merchantId: string, input: PaymentConfirm) {
  const { db } = deps;
  const customer = ownCustomer(deps, merchantId, input.customerId);
  const at = deps.now();
  let allocation;
  try {
    allocation = allocateWithInterest(openEntries(db, customer, at), input.amount);
  } catch (e) {
    if (e instanceof RangeError) throw bad(e.message);
    throw e;
  }
  const now = at.getTime();
  const interestPaid = allocation.reduce((s, a) => s + a.interest, 0);
  const payment = db.tx(() => {
    const id = newId('pay');
    const receiptNo = nextNo(db, 'payments', 'receiptNo', merchantId);
    db.insert('payments', { id, merchantId, customerId: customer.id, amount: input.amount, mode: input.mode, createdAt: now, receiptNo, interestPaid });
    lockInterest(db, customer, at);
    for (const a of allocation) {
      db.run(`UPDATE udhaarEntries SET remaining = remaining - ?, interestPaid = interestPaid + ?,
              settledAt = CASE WHEN remaining - ? = 0 THEN ? ELSE settledAt END WHERE id = ?`,
        a.principal, a.interest, a.principal, now, a.id);
    }
    return { id, receiptNo, amount: input.amount, interestPaid, mode: input.mode, createdAt: now };
  });
  deps.events.emit('payment.received', merchantId, customer.id, input.amount, payment.id);
  return { payment, credit: customerCredit(db, customer, merchantOf(db, merchantId).scoreThreshold, deps.now()) };
}

export function customerDetail(deps: Deps, merchantId: string, customerId: string) {
  const c = deps.db.get<CustomerRow>('SELECT * FROM customers WHERE id = ? AND merchantId = ?', customerId, merchantId);
  if (!c) throw notFound('Customer not found');
  return c;
}
