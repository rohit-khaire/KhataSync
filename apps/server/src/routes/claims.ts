import { Router } from 'express';
import type { Deps } from '../deps';
import { h } from '../http';
import { actorId } from '../auth';
import { confirmClaim, listClaims, rejectClaim } from '../services/claims';
import type { BillRow, PaymentRow } from '../db/types';

/** Payments customers say they made on Telegram, waiting for the merchant to confirm. */
export function claimRoutes(deps: Deps) {
  const r = Router();
  r.get('/', h((req) => listClaims(deps, actorId(req))));
  r.post('/:id/confirm', h((req) => confirmClaim(deps, actorId(req), String(req.params.id))));
  r.post('/:id/reject', h((req) => rejectClaim(deps, actorId(req), String(req.params.id))));
  return r;
}

/** Bills and payments of every customer (or one), newest first. Walk-in bills without a customer are left out. */
export function transactionRoutes(deps: Deps) {
  const r = Router();
  r.get('/', h((req) => {
    const merchantId = actorId(req);
    const customerId = typeof req.query.customerId === 'string' ? req.query.customerId : null;
    const filter = customerId ? 'AND x.customerId = ?' : '';
    const args = customerId ? [merchantId, customerId] : [merchantId];
    const bills = deps.db.all<BillRow & { customerName: string }>(
      `SELECT x.*, c.name AS customerName FROM bills x JOIN customers c ON c.id = x.customerId
       WHERE x.merchantId = ? ${filter} ORDER BY x.createdAt DESC LIMIT 300`, ...args);
    const payments = deps.db.all<PaymentRow & { customerName: string }>(
      `SELECT x.*, c.name AS customerName FROM payments x JOIN customers c ON c.id = x.customerId
       WHERE x.merchantId = ? ${filter} ORDER BY x.createdAt DESC LIMIT 300`, ...args);
    const linesOf = deps.db.raw.prepare('SELECT name, qty, unitPrice FROM billLines WHERE billId = ?');
    return [
      ...bills.map((b) => ({
        type: 'bill' as const, id: b.id, at: b.createdAt, amount: b.total, customerId: b.customerId, customerName: b.customerName,
        invoiceNo: b.invoiceNo, mode: b.paymentMode, lines: linesOf.all(b.id),
      })),
      ...payments.map((p) => ({
        type: 'payment' as const, id: p.id, at: p.createdAt, amount: p.amount, customerId: p.customerId, customerName: p.customerName,
        receiptNo: p.receiptNo, mode: p.mode, interestPaid: p.interestPaid,
      })),
    ].sort((a, b) => b.at - a.at).slice(0, 300);
  }));
  return r;
}
