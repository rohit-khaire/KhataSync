import { Router } from 'express';
import { productPatchSchema, productSchema } from '@khatasync/shared';
import type { Deps } from '../deps';
import { h, parse, notFound } from '../http';
import { actorId } from '../auth';
import { newId } from '../db/client';
import type { ProductRow } from '../db/types';
import { listProducts, lowProducts, toProduct } from '../services/inventory';

export function productRoutes(deps: Deps) {
  const { db } = deps;
  const r = Router();
  r.get('/', h((req) => listProducts(db, actorId(req))));
  r.get('/low', h((req) => lowProducts(db, actorId(req))));
  r.post('/', h((req) => {
    const p = parse(productSchema, req.body);
    const id = newId('p');
    db.insert('products', { id, merchantId: actorId(req), ...p, aliases: JSON.stringify(p.aliases) });
    return toProduct(db.get<ProductRow>('SELECT * FROM products WHERE id = ?', id)!);
  }));
  r.patch('/:id', h((req) => {
    const id = String(req.params.id);
    const existing = db.get<ProductRow>('SELECT * FROM products WHERE id = ? AND merchantId = ?', id, actorId(req));
    if (!existing) throw notFound('Product not found');
    const patch = parse(productPatchSchema, req.body);
    const next = { ...existing, ...patch, aliases: patch.aliases ? JSON.stringify(patch.aliases) : existing.aliases };
    db.run('UPDATE products SET name=?, aliases=?, category=?, unit=?, price=?, stockQty=?, reorderLevel=? WHERE id=?',
      next.name, next.aliases, next.category, next.unit, next.price, next.stockQty, next.reorderLevel, id);
    if (patch.stockQty !== undefined) deps.events.emit('stock.changed', actorId(req), [id]);
    return toProduct(db.get<ProductRow>('SELECT * FROM products WHERE id = ?', id)!);
  }));
  r.delete('/:id', h((req) => {
    const id = String(req.params.id);
    if (!db.get('SELECT id FROM products WHERE id = ? AND merchantId = ?', id, actorId(req))) throw notFound('Product not found');
    db.run('DELETE FROM products WHERE id = ?', id); // past bill lines keep their own name and price
    return { ok: true };
  }));
  return r;
}
