import { Router } from 'express';
import { customerPatchSchema, customerSchema, DEFAULT_CREDIT_LIMIT, suggestInterestRate } from '@khatasync/shared';
import type { Deps } from '../deps';
import { h, parse } from '../http';
import { actorId } from '../auth';
import { newId, newToken } from '../db/client';
import type { CustomerRow, PaymentRow, UdhaarRow, BillRow } from '../db/types';
import { customerCredit, customerTelegramLink, listCustomers, lockInterest, merchantOf, openEntries } from '../services/customers';
import { listClaims } from '../services/claims';
import { customerDetail } from '../services/ledger';

export function customerRoutes(deps: Deps) {
  const { db } = deps;
  const r = Router();
  r.get('/', h((req) => listCustomers(db, actorId(req), deps.now())));

  r.get('/:id', h((req) => {
    const c = customerDetail(deps, actorId(req), String(req.params.id));
    const now = deps.now();
    const { outstanding, interestDue, totalDue, ...credit } = customerCredit(db, c, merchantOf(db, c.merchantId).scoreThreshold, now);
    const dueById = new Map(openEntries(db, c, now).map((e) => [e.id, e.interestDue]));
    const entries = db.all<UdhaarRow>('SELECT * FROM udhaarEntries WHERE customerId = ? ORDER BY takenAt DESC', c.id)
      .map((e) => ({ ...e, interestDue: dueById.get(e.id) ?? 0 }));
    const payments = db.all<PaymentRow>('SELECT * FROM payments WHERE customerId = ? ORDER BY createdAt DESC', c.id);
    const bills = db.all<BillRow>('SELECT * FROM bills WHERE customerId = ? ORDER BY createdAt DESC LIMIT 30', c.id);
    const totals = db.get<{ spend: number | null; n: number; last: number | null }>(
      'SELECT SUM(total) AS spend, COUNT(*) AS n, MAX(createdAt) AS last FROM bills WHERE customerId = ?', c.id)!;
    const paid = db.get<{ sum: number | null; last: number | null }>('SELECT SUM(amount) AS sum, MAX(createdAt) AS last FROM payments WHERE customerId = ?', c.id)!;
    const udhaarTaken = entries.reduce((s, e) => s + e.amount, 0);
    return {
      id: c.id, name: c.name, phone: c.phone, address: c.address, creditLimit: c.creditLimit, createdAt: c.createdAt,
      telegramLinked: !!c.telegramChatId, telegramLink: customerTelegramLink(c),
      outstanding, totalDue, credit, entries, payments, bills,
      interest: {
        rateBps: c.interestRateBps, due: interestDue,
        suggestion: suggestInterestRate({ score: credit.score, band: credit.band, hasHistory: entries.some((e) => e.settledAt || e.dueAt < now.getTime()) }),
      },
      stats: {
        lifetimeSpend: totals.spend ?? 0, billCount: totals.n, udhaarTaken, repaid: paid.sum ?? 0,
        lastBillAt: totals.last, lastPaymentAt: paid.last,
      },
      claims: listClaims(deps, c.merchantId).filter((x) => x.customerId === c.id),
    };
  }));

  r.post('/', h((req) => {
    const body = parse(customerSchema, req.body);
    const id = newId('c');
    db.insert('customers', { id, merchantId: actorId(req), name: body.name, phone: body.phone ?? null, address: body.address || null,
      creditLimit: body.creditLimit ?? DEFAULT_CREDIT_LIMIT, interestRateBps: body.interestRateBps ?? 0,
      telegramLinkToken: newToken(), createdAt: deps.now().getTime() });
    return db.get<CustomerRow>('SELECT * FROM customers WHERE id = ?', id);
  }));

  r.patch('/:id', h((req) => {
    const c = customerDetail(deps, actorId(req), String(req.params.id));
    const body = parse(customerPatchSchema, req.body);
    const orClear = (v: string | null | undefined, old: string | null) => (v === undefined ? old : v || null);
    db.tx(() => {
      // A new rate applies from now on: interest earned so far is locked in at the old rate first.
      if (body.interestRateBps !== undefined && body.interestRateBps !== c.interestRateBps) lockInterest(db, c, deps.now());
      db.run('UPDATE customers SET name=?, phone=?, address=?, creditLimit=?, interestRateBps=? WHERE id=?',
        body.name ?? c.name, orClear(body.phone, c.phone), orClear(body.address, c.address),
        body.creditLimit ?? c.creditLimit, body.interestRateBps ?? c.interestRateBps, c.id);
    });
    return db.get<CustomerRow>('SELECT * FROM customers WHERE id = ?', c.id);
  }));
  return r;
}
