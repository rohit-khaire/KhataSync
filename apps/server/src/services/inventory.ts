import type { Db } from '../db/client';
import type { ProductRow } from '../db/types';

export const toProduct = (p: ProductRow) => ({ ...p, aliases: JSON.parse(p.aliases) as string[], low: p.stockQty <= p.reorderLevel });

export const listProducts = (db: Db, merchantId: string) =>
  db.all<ProductRow>('SELECT * FROM products WHERE merchantId = ? ORDER BY category, name', merchantId).map(toProduct);

export const lowProducts = (db: Db, merchantId: string) =>
  db.all<ProductRow>('SELECT * FROM products WHERE merchantId = ? AND stockQty <= reorderLevel ORDER BY stockQty / MAX(reorderLevel, 1)', merchantId).map(toProduct);
