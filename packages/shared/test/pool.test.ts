import { describe, it, expect } from 'vitest';
import { pickTier, computeShares } from '../src/pool';

const tiers = [{ minQty: 0, discountPct: 0 }, { minQty: 50, discountPct: 5 }, { minQty: 100, discountPct: 10 }];

describe('pickTier', () => {
  it('picks the highest tier reached', () => {
    expect(pickTier(tiers, 120).discountPct).toBe(10);
    expect(pickTier(tiers, 50).discountPct).toBe(5);
    expect(pickTier(tiers, 10).discountPct).toBe(0);
  });
});

describe('computeShares', () => {
  const r = computeShares({
    listPrice: 1000, tiers, deliveryFee: 30000,
    shares: [{ merchantId: 'a', qty: 70 }, { merchantId: 'b', qty: 50 }],
  });

  it('applies combined tier to everyone', () => {
    expect(r.totalQty).toBe(120);
    expect(r.discountPct).toBe(10);
    expect(r.shares[0].goods).toBe(63000);
    expect(r.shares[1].goods).toBe(45000);
  });

  it('splits delivery by quantity', () => {
    expect(r.shares[0].delivery).toBe(17500);
    expect(r.shares[1].delivery).toBe(12500);
  });

  it('delivery parts always sum exactly to the fee, remainder to largest share', () => {
    const odd = computeShares({ listPrice: 100, tiers, deliveryFee: 10000, shares: [
      { merchantId: 'a', qty: 1 }, { merchantId: 'b', qty: 1 }, { merchantId: 'c', qty: 2 } ] });
    // 10000 * 1/4 = 2500, 2500, 5000: clean. Use 3 equal for remainder.
    const thirds = computeShares({ listPrice: 100, tiers, deliveryFee: 10000, shares: [
      { merchantId: 'a', qty: 1 }, { merchantId: 'b', qty: 2 }, { merchantId: 'c', qty: 3 } ] });
    expect(odd.shares.reduce((s, x) => s + x.delivery, 0)).toBe(10000);
    expect(thirds.shares.reduce((s, x) => s + x.delivery, 0)).toBe(10000);
    expect(thirds.shares[2].delivery).toBe(5001);
  });

  it('reports savings versus ordering alone', () => {
    // alone: 70 units at tier 5% = 66500 + full delivery 30000 = 96500; pooled 63000+17500 = 80500
    expect(r.shares[0].savedVsAlone).toBe(16000);
    expect(r.gross).toBe(108000);
  });
});
