import { computeShares, haversineKm, pickTier, POOL_RADIUS_KM, poolTransitions, type PoolStatus, type Tier } from '@khatasync/shared';
import type { Deps } from '../deps';
import { newId } from '../db/client';
import type { MerchantRow, PoolRow, PoolShareRow, SupplierProductRow, SupplierRow } from '../db/types';
import { bad, notFound, HttpError } from '../http';

const HOUR = 3_600_000;
export const DEFAULT_POOL_HOURS = 48;

const tiersOf = (sp: SupplierProductRow) => JSON.parse(sp.tiers) as Tier[];
const merchant = (deps: Deps, id: string) => deps.db.get<MerchantRow>('SELECT * FROM merchants WHERE id = ?', id)!;
const supplierProduct = (deps: Deps, id: string) => deps.db.get<SupplierProductRow>('SELECT * FROM supplierProducts WHERE id = ?', id);
const sharesOf = (deps: Deps, poolId: string) =>
  deps.db.all<PoolShareRow & { shopName: string; address: string; phone: string | null }>(
    'SELECT ps.*, m.name AS shopName, m.address, m.contactPhone AS phone FROM poolShares ps JOIN merchants m ON m.id = ps.merchantId WHERE poolId = ? ORDER BY ps.qty DESC', poolId);

function getPool(deps: Deps, id: string) {
  const p = deps.db.get<PoolRow>('SELECT * FROM pools WHERE id = ?', id);
  if (!p) throw notFound('Pool not found');
  return p;
}

function assertInSupplierRadius(deps: Deps, sp: SupplierProductRow, m: MerchantRow) {
  const s = deps.db.get<SupplierRow>('SELECT * FROM suppliers WHERE id = ?', sp.supplierId)!;
  if (haversineKm(s, m) > sp.radiusKm) throw bad(`${s.name} does not deliver to your area (${sp.radiusKm} km radius)`);
}

/** Merchant-facing view: whole pool totals, everyone's quantity, and only MY money. */
export function poolView(deps: Deps, pool: PoolRow, me: MerchantRow) {
  const sp = supplierProduct(deps, pool.supplierProductId)!;
  const supplier = deps.db.get<SupplierRow>('SELECT * FROM suppliers WHERE id = ?', sp.supplierId)!;
  const tiers = tiersOf(sp);
  const shares = sharesOf(deps, pool.id);
  const priced = pool.status === 'open'
    ? computeShares({ listPrice: sp.listPrice, tiers, deliveryFee: sp.deliveryFee, shares })
    : null;
  const totalQty = shares.reduce((s, x) => s + x.qty, 0);
  const currentTier = pickTier(tiers, totalQty);
  const next = [...tiers].sort((a, b) => a.minQty - b.minQty).find((t) => t.minQty > totalQty);
  const mineRow = shares.find((s) => s.merchantId === me.id);
  const mine = mineRow
    ? priced
      ? priced.shares.find((s) => s.merchantId === me.id)!
      : { merchantId: me.id, qty: mineRow.qty, goods: mineRow.goods!, delivery: mineRow.delivery!, total: mineRow.total!, savedVsAlone: mineRow.savedVsAlone! }
    : null;
  const creator = merchant(deps, pool.creatorMerchantId);
  return {
    id: pool.id, status: pool.status, closesAt: pool.closesAt, createdAt: pool.createdAt,
    product: { id: sp.id, name: sp.name, category: sp.category, unit: sp.unit, listPrice: sp.listPrice, tiers, deliveryFee: sp.deliveryFee },
    supplier: { id: supplier.id, name: supplier.name },
    creator: { id: creator.id, name: creator.name }, isCreator: creator.id === me.id,
    distanceKm: Math.round(haversineKm(me, creator) * 10) / 10,
    totalQty, currentTier,
    nextTier: next ? { ...next, unitsAway: next.minQty - totalQty } : null,
    participants: shares.map((s) => ({ shopName: s.shopName, qty: s.qty, phone: s.phone, isMe: s.merchantId === me.id })),
    myShare: mine && { qty: mine.qty, goods: mine.goods, delivery: mine.delivery, total: mine.total, savedVsAlone: mine.savedVsAlone, projected: pool.status === 'open' },
  };
}

export function listPoolsForMerchant(deps: Deps, merchantId: string) {
  const me = merchant(deps, merchantId);
  const now = deps.now().getTime();
  const mine = deps.db.all<PoolRow>('SELECT p.* FROM pools p JOIN poolShares s ON s.poolId = p.id WHERE s.merchantId = ?', merchantId);
  const open = deps.db.all<PoolRow & { lat: number; lng: number }>(
    "SELECT p.*, m.lat, m.lng FROM pools p JOIN merchants m ON m.id = p.creatorMerchantId WHERE p.status = 'open' AND p.closesAt > ?", now)
    .filter((p) => haversineKm(me, p) <= POOL_RADIUS_KM);
  const byId = new Map<string, PoolRow>();
  for (const p of [...mine, ...open]) byId.set(p.id, p);
  return [...byId.values()].map((p) => poolView(deps, p, me)).sort((a, b) => b.createdAt - a.createdAt);
}

export function createPool(deps: Deps, merchantId: string, input: { supplierProductId: string; qty: number; closesInHours?: number }) {
  const me = merchant(deps, merchantId);
  const sp = supplierProduct(deps, input.supplierProductId);
  if (!sp) throw bad('Supplier product not found');
  assertInSupplierRadius(deps, sp, me);
  const now = deps.now().getTime();
  const id = newId('pool');
  deps.db.tx(() => {
    deps.db.insert('pools', { id, supplierProductId: sp.id, creatorMerchantId: me.id, status: 'open',
      closesAt: now + (input.closesInHours ?? DEFAULT_POOL_HOURS) * HOUR, createdAt: now, updatedAt: now });
    deps.db.insert('poolShares', { id: newId('ps'), poolId: id, merchantId: me.id, qty: input.qty });
  });
  return poolView(deps, getPool(deps, id), me);
}

export function joinPool(deps: Deps, merchantId: string, poolId: string, qty: number) {
  const me = merchant(deps, merchantId);
  const pool = getPool(deps, poolId);
  if (pool.status !== 'open' || pool.closesAt <= deps.now().getTime()) throw bad('This pool is already closed');
  const creator = merchant(deps, pool.creatorMerchantId);
  if (haversineKm(me, creator) > POOL_RADIUS_KM) throw bad(`Pools are for shops within ${POOL_RADIUS_KM} km of each other`);
  assertInSupplierRadius(deps, supplierProduct(deps, pool.supplierProductId)!, me);
  const existing = deps.db.get<PoolShareRow>('SELECT * FROM poolShares WHERE poolId = ? AND merchantId = ?', poolId, merchantId);
  if (existing) deps.db.run('UPDATE poolShares SET qty = ? WHERE id = ?', qty, existing.id);
  else deps.db.insert('poolShares', { id: newId('ps'), poolId, merchantId, qty });
  deps.db.run('UPDATE pools SET updatedAt = ? WHERE id = ?', deps.now().getTime(), poolId);
  if (!existing) deps.events.emit('pool.joined', poolId, merchantId);
  return poolView(deps, getPool(deps, poolId), me);
}

/** Price every Share at the tier the combined quantity reached and freeze it. */
export function closePool(deps: Deps, poolId: string) {
  const pool = getPool(deps, poolId);
  if (pool.status !== 'open') throw bad('Pool is not open');
  const sp = supplierProduct(deps, pool.supplierProductId)!;
  const shares = sharesOf(deps, poolId);
  const priced = computeShares({ listPrice: sp.listPrice, tiers: tiersOf(sp), deliveryFee: sp.deliveryFee, shares });
  deps.db.tx(() => {
    for (const s of priced.shares) {
      deps.db.run('UPDATE poolShares SET goods=?, delivery=?, total=?, savedVsAlone=? WHERE poolId=? AND merchantId=?',
        s.goods, s.delivery, s.total, s.savedVsAlone, poolId, s.merchantId);
    }
    deps.db.run("UPDATE pools SET status='closed', totalQty=?, discountPct=?, updatedAt=? WHERE id=?",
      priced.totalQty, priced.discountPct, deps.now().getTime(), poolId);
  });
  deps.events.emit('pool.closed', poolId);
  return getPool(deps, poolId);
}

export function closePoolAsMerchant(deps: Deps, merchantId: string, poolId: string) {
  const pool = getPool(deps, poolId);
  if (pool.creatorMerchantId !== merchantId) throw new HttpError(403, 'Only the shop that started this pool can close it');
  closePool(deps, poolId);
  return poolView(deps, getPool(deps, poolId), merchant(deps, merchantId));
}

export function closeDuePools(deps: Deps) {
  const due = deps.db.all<PoolRow>("SELECT * FROM pools WHERE status = 'open' AND closesAt <= ?", deps.now().getTime());
  for (const p of due) closePool(deps, p.id);
  return due.length;
}

// ---- Supplier side ----

export function supplierOrders(deps: Deps, supplierId: string) {
  const pools = deps.db.all<PoolRow & { spName: string; unit: string; listPrice: number; deliveryFee: number; tiers: string }>(
    `SELECT p.*, sp.name AS spName, sp.unit, sp.listPrice, sp.deliveryFee, sp.tiers FROM pools p
     JOIN supplierProducts sp ON sp.id = p.supplierProductId WHERE sp.supplierId = ? ORDER BY p.updatedAt DESC`, supplierId);
  return pools.map((p) => {
    const shares = sharesOf(deps, p.id);
    const totalQty = p.totalQty ?? shares.reduce((s, x) => s + x.qty, 0);
    const discountPct = p.discountPct ?? pickTier(JSON.parse(p.tiers), totalQty).discountPct;
    return {
      id: p.id, status: p.status, closesAt: p.closesAt, updatedAt: p.updatedAt,
      product: { name: p.spName, unit: p.unit, listPrice: p.listPrice },
      totalQty, discountPct,
      gross: Math.round((totalQty * p.listPrice * (100 - discountPct)) / 100),
      deliveryFee: p.deliveryFee,
      drops: shares.map((s) => ({ shopName: s.shopName, address: s.address, phone: s.phone, qty: s.qty })),
      nextStatuses: poolTransitions[p.status as PoolStatus].filter((s) => s !== 'closed'),
    };
  });
}

export function setPoolStatus(deps: Deps, supplierId: string, poolId: string, status: PoolStatus) {
  const pool = deps.db.get<PoolRow & { supplierId: string }>(
    'SELECT p.*, sp.supplierId FROM pools p JOIN supplierProducts sp ON sp.id = p.supplierProductId WHERE p.id = ?', poolId);
  if (!pool || pool.supplierId !== supplierId) throw notFound('Order not found');
  const allowed = poolTransitions[pool.status as PoolStatus];
  if (!allowed.includes(status) || status === 'closed') throw bad(`Cannot move an order from ${pool.status} to ${status}`);
  if (status === 'accepted') {
    const sp = supplierProduct(deps, pool.supplierProductId)!;
    const qty = pool.totalQty ?? sharesOf(deps, poolId).reduce((s, x) => s + x.qty, 0);
    if (sp.stockQty < qty) throw bad(`Only ${sp.stockQty} ${sp.unit} of ${sp.name} in stock; this order needs ${qty}. Update your stock first.`);
  }
  deps.db.tx(() => {
    deps.db.run('UPDATE pools SET status = ?, updatedAt = ? WHERE id = ?', status, deps.now().getTime(), poolId);
    if (status === 'accepted') {
      const qty = pool.totalQty ?? sharesOf(deps, poolId).reduce((s, x) => s + x.qty, 0);
      deps.db.run('UPDATE supplierProducts SET stockQty = stockQty - ? WHERE id = ?', qty, pool.supplierProductId); // reserve
    }
    if (status === 'delivered') receiveStock(deps, pool);
  });
  deps.events.emit('pool.status', poolId, status);
  return supplierOrders(deps, supplierId).find((o) => o.id === poolId)!;
}

function receiveStock(deps: Deps, pool: PoolRow) {
  const sp = supplierProduct(deps, pool.supplierProductId)!;
  for (const s of sharesOf(deps, pool.id)) {
    const product = deps.db.get<{ id: string }>('SELECT id FROM products WHERE merchantId = ? AND lower(name) = lower(?)', s.merchantId, sp.name);
    if (product) {
      deps.db.run('UPDATE products SET stockQty = stockQty + ? WHERE id = ?', s.qty, product.id);
    } else {
      deps.db.insert('products', {
        id: newId('p'), merchantId: s.merchantId, name: sp.name, aliases: '[]', category: sp.category, unit: sp.unit,
        price: Math.ceil((sp.listPrice * 1.2) / 100) * 100, stockQty: s.qty, reorderLevel: 10,
      });
    }
  }
}

export function nearbyMerchants(deps: Deps, merchantId: string) {
  const me = merchant(deps, merchantId);
  const now = deps.now().getTime();
  return deps.db.all<MerchantRow>('SELECT * FROM merchants WHERE id != ?', merchantId)
    .map((m) => ({ m, d: haversineKm(me, m) }))
    .filter(({ d }) => d <= POOL_RADIUS_KM)
    .sort((a, b) => a.d - b.d)
    .map(({ m, d }) => ({
      id: m.id, name: m.name, ownerName: m.ownerName, address: m.address, phone: m.contactPhone, lat: m.lat, lng: m.lng, distanceKm: Math.round(d * 10) / 10,
      categories: deps.db.all<{ category: string }>('SELECT DISTINCT category FROM products WHERE merchantId = ? ORDER BY category', m.id).map((r) => r.category),
      openPools: deps.db.all<{ id: string; name: string; closesAt: number }>(
        `SELECT p.id, sp.name, p.closesAt FROM pools p JOIN supplierProducts sp ON sp.id = p.supplierProductId
         WHERE p.creatorMerchantId = ? AND p.status = 'open' AND p.closesAt > ?`, m.id, now),
    }));
}
