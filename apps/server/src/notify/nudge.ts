import { computeShares, haversineKm, POOL_RADIUS_KM, rupees, type Tier } from '@khatasync/shared';
import type { Deps } from '../deps';
import type { MerchantRow, PoolRow, PoolShareRow, ProductRow, SupplierProductRow } from '../db/types';

export interface Nudge { poolId: string; productName: string; shopName: string; qty: number; savings: number; text: string }

/** For a low product: is there an open pool nearby for it? How much would joining save vs ordering alone? */
export function findNudge(deps: Deps, merchantId: string, productId: string): Nudge | null {
  const { db } = deps;
  const me = db.get<MerchantRow>('SELECT * FROM merchants WHERE id = ?', merchantId)!;
  const product = db.get<ProductRow>('SELECT * FROM products WHERE id = ? AND merchantId = ?', productId, merchantId);
  if (!product) return null;
  const candidates = db.all<PoolRow & { spName: string; lat: number; lng: number; shopName: string }>(
    `SELECT p.*, sp.name AS spName, m.lat, m.lng, m.name AS shopName FROM pools p
     JOIN supplierProducts sp ON sp.id = p.supplierProductId JOIN merchants m ON m.id = p.creatorMerchantId
     WHERE p.status = 'open' AND p.closesAt > ? AND lower(sp.name) = lower(?)`, deps.now().getTime(), product.name)
    .filter((p) => haversineKm(me, p) <= POOL_RADIUS_KM);

  let best: Nudge | null = null;
  for (const pool of candidates) {
    const sp = db.get<SupplierProductRow>('SELECT * FROM supplierProducts WHERE id = ?', pool.supplierProductId)!;
    const shares = db.all<PoolShareRow>('SELECT * FROM poolShares WHERE poolId = ?', pool.id).filter((s) => s.merchantId !== merchantId);
    const qty = Math.max(10, Math.ceil(product.reorderLevel * 2 - product.stockQty));
    const priced = computeShares({ listPrice: sp.listPrice, tiers: JSON.parse(sp.tiers) as Tier[], deliveryFee: sp.deliveryFee,
      shares: [...shares, { merchantId, qty }] });
    const mine = priced.shares.find((s) => s.merchantId === merchantId)!;
    if (mine.savedVsAlone <= 0) continue;
    if (!best || mine.savedVsAlone > best.savings) {
      best = { poolId: pool.id, productName: product.name, shopName: pool.shopName, qty, savings: mine.savedVsAlone,
        text: `Join the open ${product.name} pool by ${pool.shopName}: order ${qty} ${product.unit} and save ${rupees(Math.round(mine.savedVsAlone / 100) * 100)} vs ordering alone.` };
    }
  }
  return best;
}
