import { accruedInterest, creditScore, type CreditResult } from '@khatasync/shared';
import type { Db } from '../db/client';
import type { CustomerRow, MerchantRow, UdhaarRow } from '../db/types';
import { env } from '../env';

export interface CustomerCredit extends CreditResult {
  /** Unpaid udhaar principal. Credit score and credit limit use this. */
  outstanding: number;
  /** Interest earned and not yet paid. */
  interestDue: number;
  /** What the customer owes in all: outstanding + interestDue. */
  totalDue: number;
}

/** Open entries with their interest brought up to `now` at the customer's current rate. */
export function openEntries(db: Db, customer: CustomerRow, now: Date) {
  return db.all<UdhaarRow>('SELECT * FROM udhaarEntries WHERE customerId = ? AND remaining > 0 ORDER BY takenAt ASC', customer.id)
    .map((e) => {
      const accrued = accruedInterest(e, customer.interestRateBps, now);
      return { ...e, accrued, interestDue: accrued - e.interestPaid };
    });
}

/** Lock interest earned so far into each open entry, so a later rate change or payment never re-prices the past. */
export function lockInterest(db: Db, customer: CustomerRow, now: Date) {
  for (const e of openEntries(db, customer, now)) {
    db.run('UPDATE udhaarEntries SET interestAccrued = ?, interestFrom = ? WHERE id = ?', e.accrued, now.getTime(), e.id);
  }
}

export function customerCredit(db: Db, customer: CustomerRow, threshold: number, now: Date): CustomerCredit {
  const entries = db.all<UdhaarRow>('SELECT * FROM udhaarEntries WHERE customerId = ?', customer.id);
  const outstanding = entries.reduce((s, e) => s + e.remaining, 0);
  const interestDue = openEntries(db, customer, now).reduce((s, e) => s + e.interestDue, 0);
  const credit = creditScore({
    entries: entries.map((e) => ({
      amount: e.amount, remaining: e.remaining, takenAt: new Date(e.takenAt), dueAt: new Date(e.dueAt),
      settledAt: e.settledAt ? new Date(e.settledAt) : null,
    })),
    outstanding, creditLimit: customer.creditLimit, threshold, now,
  });
  return { ...credit, outstanding, interestDue, totalDue: outstanding + interestDue };
}

export const merchantOf = (db: Db, merchantId: string) =>
  db.get<MerchantRow>('SELECT * FROM merchants WHERE id = ?', merchantId)!;

export const customerTelegramLink = (c: CustomerRow) =>
  `https://t.me/${env.customerBotUsername}?start=c_${c.telegramLinkToken}`;

export function getCustomerCredit(db: Db, customerId: string, now: Date): CustomerCredit | null {
  const c = db.get<CustomerRow>('SELECT * FROM customers WHERE id = ?', customerId);
  if (!c) return null;
  return customerCredit(db, c, merchantOf(db, c.merchantId).scoreThreshold, now);
}

export function listCustomers(db: Db, merchantId: string, now: Date) {
  const m = merchantOf(db, merchantId);
  return db.all<CustomerRow>('SELECT * FROM customers WHERE merchantId = ?', merchantId)
    .map((c) => {
      const { outstanding, interestDue, totalDue, ...credit } = customerCredit(db, c, m.scoreThreshold, now);
      const last = db.get<{ at: number | null }>(
        'SELECT MAX(at) AS at FROM (SELECT MAX(createdAt) AS at FROM bills WHERE customerId = ? UNION ALL SELECT MAX(createdAt) FROM payments WHERE customerId = ?)', c.id, c.id);
      return { id: c.id, name: c.name, phone: c.phone, address: c.address, creditLimit: c.creditLimit, telegramLinked: !!c.telegramChatId,
        interestRateBps: c.interestRateBps, outstanding, interestDue, totalDue, lastActivityAt: last?.at ?? null, credit };
    })
    .sort((a, b) => a.credit.score - b.credit.score);
}
