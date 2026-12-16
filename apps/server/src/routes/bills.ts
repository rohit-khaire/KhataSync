import { Router } from 'express';
import { billConfirmSchema, paymentConfirmSchema } from '@khatasync/shared';
import type { Deps } from '../deps';
import { h, parse } from '../http';
import { actorId } from '../auth';
import { confirmBill, recordPayment } from '../services/ledger';
import type { BillRow } from '../db/types';

export function billRoutes(deps: Deps) {
  const r = Router();
  r.post('/confirm', h((req) => confirmBill(deps, actorId(req), parse(billConfirmSchema, req.body))));
  r.get('/', h((req) => deps.db.all<BillRow & { customerName: string | null }>(
    `SELECT b.*, c.name AS customerName FROM bills b LEFT JOIN customers c ON c.id = b.customerId
     WHERE b.merchantId = ? ORDER BY b.createdAt DESC LIMIT 50`, actorId(req))));
  return r;
}

export function paymentRoutes(deps: Deps) {
  const r = Router();
  r.post('/confirm', h((req) => recordPayment(deps, actorId(req), parse(paymentConfirmSchema, req.body))));
  return r;
}
