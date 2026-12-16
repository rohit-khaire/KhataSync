import { Router } from 'express';
import { createPoolSchema, joinPoolSchema, poolStatusSchema, supplierProductPatchSchema, supplierProductSchema } from '@khatasync/shared';
import type { Deps } from '../deps';
import { h, parse, notFound, conflict } from '../http';
import { actorId } from '../auth';
import { newId } from '../db/client';
import type { SupplierProductRow, SupplierRow } from '../db/types';
import { closePoolAsMerchant, createPool, joinPool, listPoolsForMerchant, nearbyMerchants, setPoolStatus, supplierOrders } from '../services/pools';

const spView = (p: SupplierProductRow & { supplierName?: string }) => ({ ...p, tiers: JSON.parse(p.tiers) });

export function merchantPoolRoutes(deps: Deps) {
  const r = Router();
  r.get('/', h((req) => listPoolsForMerchant(deps, actorId(req))));
  r.post('/', h((req) => createPool(deps, actorId(req), parse(createPoolSchema, req.body))));
  r.post('/:id/join', h((req) => joinPool(deps, actorId(req), String(req.params.id), parse(joinPoolSchema, req.body).qty)));
  r.post('/:id/close', h((req) => closePoolAsMerchant(deps, actorId(req), String(req.params.id))));
  return r;
}

export function nearbyRoutes(deps: Deps) {
  const r = Router();
  r.get('/', h((req) => nearbyMerchants(deps, actorId(req))));
  return r;
}

/** Supplier catalogue as merchants see it. */
export function catalogueRoutes(deps: Deps) {
  const r = Router();
  r.get('/', h(() => deps.db.all<SupplierProductRow & { supplierName: string }>(
    'SELECT sp.*, s.name AS supplierName FROM supplierProducts sp JOIN suppliers s ON s.id = sp.supplierId ORDER BY sp.category, sp.name').map(spView)));
  return r;
}

export function supplierRoutes(deps: Deps) {
  const r = Router();
  r.get('/orders', h((req) => supplierOrders(deps, actorId(req))));
  r.post('/orders/:id/status', h((req) => setPoolStatus(deps, actorId(req), String(req.params.id), parse(poolStatusSchema, req.body).status)));
  r.get('/products', h((req) => deps.db.all<SupplierProductRow>('SELECT * FROM supplierProducts WHERE supplierId = ? ORDER BY category, name', actorId(req)).map(spView)));
  r.post('/products', h((req) => {
    const body = parse(supplierProductSchema, req.body);
    const id = newId('sp');
    deps.db.insert('supplierProducts', { id, supplierId: actorId(req), ...body, tiers: JSON.stringify(body.tiers) });
    return spView(deps.db.get<SupplierProductRow>('SELECT * FROM supplierProducts WHERE id = ?', id)!);
  }));
  r.patch('/products/:id', h((req) => {
    const existing = deps.db.get<SupplierProductRow>('SELECT * FROM supplierProducts WHERE id = ? AND supplierId = ?', String(req.params.id), actorId(req));
    if (!existing) throw notFound('Product not found');
    const body = parse(supplierProductPatchSchema, req.body);
    const next = { ...existing, ...body, tiers: body.tiers ? JSON.stringify(body.tiers) : existing.tiers };
    deps.db.run('UPDATE supplierProducts SET name=?, category=?, unit=?, listPrice=?, tiers=?, deliveryFee=?, radiusKm=?, stockQty=? WHERE id=?',
      next.name, next.category, next.unit, next.listPrice, next.tiers, next.deliveryFee, next.radiusKm, next.stockQty, existing.id);
    return spView(deps.db.get<SupplierProductRow>('SELECT * FROM supplierProducts WHERE id = ?', existing.id)!);
  }));
  r.delete('/products/:id', h((req) => {
    const id = String(req.params.id);
    if (!deps.db.get('SELECT id FROM supplierProducts WHERE id = ? AND supplierId = ?', id, actorId(req))) throw notFound('Product not found');
    if (deps.db.get('SELECT id FROM pools WHERE supplierProductId = ?', id)) throw conflict('This product has pooled orders. Set its stock to 0 instead of deleting it.');
    deps.db.run('DELETE FROM supplierProducts WHERE id = ?', id);
    return { ok: true };
  }));
  r.get('/me', h((req) => deps.db.get<SupplierRow>('SELECT * FROM suppliers WHERE id = ?', actorId(req))));
  return r;
}
