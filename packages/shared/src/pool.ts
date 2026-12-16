export interface Tier { minQty: number; discountPct: number }

export function pickTier(tiers: Tier[], totalQty: number): Tier {
  const sorted = [...tiers].sort((a, b) => a.minQty - b.minQty);
  let chosen: Tier = { minQty: 0, discountPct: 0 };
  for (const tier of sorted) if (totalQty >= tier.minQty) chosen = tier;
  return chosen;
}

export interface ShareInput { merchantId: string; qty: number }
export interface ShareResult {
  merchantId: string;
  qty: number;
  goods: number;
  delivery: number;
  total: number;
  savedVsAlone: number;
}
export interface PoolResult {
  totalQty: number;
  discountPct: number;
  gross: number;
  shares: ShareResult[];
}

const goodsCost = (qty: number, listPrice: number, discountPct: number) =>
  Math.round((qty * listPrice * (100 - discountPct)) / 100);

/** All amounts in paise. Delivery split by quantity; rounding remainder goes to the largest share. */
export function computeShares(input: {
  listPrice: number;
  tiers: Tier[];
  deliveryFee: number;
  shares: ShareInput[];
}): PoolResult {
  const { listPrice, tiers, deliveryFee, shares } = input;
  const totalQty = shares.reduce((s, x) => s + x.qty, 0);
  const { discountPct } = pickTier(tiers, totalQty);

  const deliveries = shares.map((s) => (totalQty > 0 ? Math.floor((deliveryFee * s.qty) / totalQty) : 0));
  const remainder = deliveryFee - deliveries.reduce((a, b) => a + b, 0);
  if (shares.length > 0 && remainder !== 0) {
    let largest = 0;
    shares.forEach((s, i) => { if (s.qty > shares[largest].qty) largest = i; });
    deliveries[largest] += remainder;
  }

  const results = shares.map((s, i) => {
    const goods = goodsCost(s.qty, listPrice, discountPct);
    const total = goods + deliveries[i];
    const alone = goodsCost(s.qty, listPrice, pickTier(tiers, s.qty).discountPct) + deliveryFee;
    return { merchantId: s.merchantId, qty: s.qty, goods, delivery: deliveries[i], total, savedVsAlone: alone - total };
  });

  return { totalQty, discountPct, gross: results.reduce((s, r) => s + r.goods, 0), shares: results };
}
