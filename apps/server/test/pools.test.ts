import { describe, it, expect } from 'vitest';
import { computeShares } from '@khatasync/shared';
import { setup, loginAs, SHARMA, GUPTA, PATEL_WHITEFIELD, BALAJI } from './helpers';
import { closeDuePools } from '../src/services/pools';

const ANNAPURNA = '9100000002';
const HEGDE = '9000000007';

describe('nearby merchants', () => {
  it('shows merchants within 5 km with categories only, excluding self and far shops', async () => {
    const { app } = setup();
    const agent = await loginAs(app, SHARMA);
    const res = await agent.get('/api/nearby');
    const names = res.body.map((m: { name: string }) => m.name);
    expect(names).toContain('Gupta General Store');
    expect(names).not.toContain('Patel Stores');
    expect(names).not.toContain('Sharma Kirana Store');
    const gupta = res.body.find((m: { name: string }) => m.name === 'Gupta General Store');
    expect(gupta.categories).toContain('Snacks');
    expect(gupta.distanceKm).toBeLessThan(5);
    expect(JSON.stringify(res.body)).not.toMatch(/stockQty|price/);
    expect(gupta.openPools.map((p: { id: string }) => p.id)).toContain('pool_parle');
  });
});

describe('pools (merchant)', () => {
  it('lists nearby open pools with tier progress', async () => {
    const { app } = setup();
    const agent = await loginAs(app, SHARMA);
    const res = await agent.get('/api/pools');
    const parle = res.body.find((p: { id: string }) => p.id === 'pool_parle');
    expect(parle.totalQty).toBe(370);
    expect(parle.currentTier.discountPct).toBe(5);
    expect(parle.nextTier).toMatchObject({ minQty: 500, discountPct: 10, unitsAway: 130 });
    expect(parle.myShare).toBeNull();
  });

  it('joining shows my projected Share', async () => {
    const { app } = setup();
    const agent = await loginAs(app, SHARMA);
    const res = await agent.post('/api/pools/pool_parle/join').send({ qty: 130 });
    expect(res.status).toBe(200);
    expect(res.body.totalQty).toBe(500);
    expect(res.body.currentTier.discountPct).toBe(10);
    expect(res.body.myShare.qty).toBe(130);
    expect(res.body.myShare.savedVsAlone).toBeGreaterThan(0);
    expect(res.body.participants.find((p: { isMe: boolean }) => p.isMe).shopName).toBe('Sharma Kirana Store');
  });

  it('rejects a merchant farther than 5 km', async () => {
    const { app } = setup();
    const agent = await loginAs(app, PATEL_WHITEFIELD);
    const res = await agent.post('/api/pools/pool_parle/join').send({ qty: 10 });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/5 km/);
  });

  it('rejects joining after the pool closes', async () => {
    const { app } = setup();
    const agent = await loginAs(app, SHARMA);
    const res = await agent.post('/api/pools/pool_oil/join').send({ qty: 10 }); // closesAt in the past
    expect(res.status).toBe(400);
  });

  it('creates a pool that closes in 48 hours by default', async () => {
    const { app, deps } = setup();
    const agent = await loginAs(app, SHARMA);
    const res = await agent.post('/api/pools').send({ supplierProductId: 'sp_balaji_maggi', qty: 100 });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('open');
    expect(res.body.closesAt).toBe(deps.now().getTime() + 48 * 3_600_000);
  });

  it('only the creator can close; closing prices every Share', async () => {
    const { app, db } = setup();
    const sharma = await loginAs(app, SHARMA);
    expect((await sharma.post('/api/pools/pool_parle/close')).status).toBe(403);
    const gupta = await loginAs(app, GUPTA);
    const res = await gupta.post('/api/pools/pool_parle/close');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('closed');
    const expected = computeShares({
      listPrice: 800, deliveryFee: 30000,
      tiers: [{ minQty: 0, discountPct: 0 }, { minQty: 200, discountPct: 5 }, { minQty: 500, discountPct: 10 }],
      shares: [{ merchantId: 'm_gupta', qty: 150 }, { merchantId: 'm_lakshmi', qty: 100 }, { merchantId: 'm_fatima', qty: 120 }],
    });
    const rows = db.all<{ merchantId: string; total: number }>("SELECT merchantId, total FROM poolShares WHERE poolId='pool_parle'");
    for (const s of expected.shares) expect(rows.find((r) => r.merchantId === s.merchantId)!.total).toBe(s.total);
  });

  it('closeDuePools closes expired open pools', () => {
    const { deps, db } = setup();
    closeDuePools(deps);
    expect(db.get<{ status: string }>("SELECT status FROM pools WHERE id='pool_oil'")!.status).toBe('closed');
    expect(db.get<{ status: string }>("SELECT status FROM pools WHERE id='pool_parle'")!.status).toBe('open');
  });

  it('refuses a supplier product outside the supplier delivery radius', async () => {
    const { app } = setup();
    const agent = await loginAs(app, PATEL_WHITEFIELD);
    const res = await agent.post('/api/pools').send({ supplierProductId: 'sp_balaji_maggi', qty: 100 });
    expect(res.status).toBe(400);
  });
});

describe('supplier dashboard', () => {
  it('shows whole orders without per-merchant costs', async () => {
    const { app, deps } = setup();
    closeDuePools(deps);
    const agent = await loginAs(app, BALAJI);
    const res = await agent.get('/api/supplier/orders');
    const oil = res.body.find((o: { id: string }) => o.id === 'pool_oil');
    expect(oil.totalQty).toBe(150);
    expect(oil.discountPct).toBe(9);
    expect(oil.drops).toHaveLength(3);
    expect(oil.drops[0]).toEqual(expect.objectContaining({ shopName: expect.any(String), address: expect.any(String), qty: expect.any(Number) }));
    expect(JSON.stringify(oil.drops)).not.toMatch(/goods|total|delivery|saved/);
    expect(res.body.some((o: { id: string }) => o.id === 'pool_dal')).toBe(false); // Annapurna's product
  });

  it('enforces status transitions and ownership', async () => {
    const { app, deps } = setup();
    closeDuePools(deps);
    const balaji = await loginAs(app, BALAJI);
    expect((await balaji.post('/api/supplier/orders/pool_parle/status').send({ status: 'dispatched' })).status).toBe(400);
    expect((await balaji.post('/api/supplier/orders/pool_oil/status').send({ status: 'accepted' })).status).toBe(200);
    const anna = await loginAs(app, ANNAPURNA);
    expect((await anna.post('/api/supplier/orders/pool_oil/status').send({ status: 'dispatched' })).status).toBe(404);
  });

  it('delivered adds each Share to the merchant inventory, creating the product if missing', async () => {
    const { app, db } = setup();
    const hegde = await loginAs(app, HEGDE); // Hegde sells no Parle-G
    expect((await hegde.post('/api/pools/pool_parle/join').send({ qty: 30 })).status).toBe(200);
    const before = db.get<{ stockQty: number }>("SELECT stockQty FROM products WHERE id='p_gupta_parle'")!.stockQty;
    await (await loginAs(app, GUPTA)).post('/api/pools/pool_parle/close');
    const balaji = await loginAs(app, BALAJI);
    for (const status of ['accepted', 'dispatched', 'delivered']) {
      expect((await balaji.post('/api/supplier/orders/pool_parle/status').send({ status })).status).toBe(200);
    }
    expect(db.get<{ stockQty: number }>("SELECT stockQty FROM products WHERE id='p_gupta_parle'")!.stockQty).toBe(before + 150);
    const created = db.get<{ stockQty: number; price: number }>("SELECT * FROM products WHERE merchantId='m_hegde' AND name='Parle-G 100g'");
    expect(created?.stockQty).toBe(30);
  });

  it('a partial supplier product update keeps radius and tiers', async () => {
    const { app } = setup();
    const agent = await loginAs(app, BALAJI);
    const res = await agent.patch('/api/supplier/products/sp_balaji_parle').send({ deliveryFee: 25000 });
    expect(res.body.radiusKm).toBe(15);
    expect(res.body.tiers).toHaveLength(3);
  });

  it('suppliers can add products with tiers', async () => {
    const { app } = setup();
    const agent = await loginAs(app, BALAJI);
    const res = await agent.post('/api/supplier/products').send({ name: 'Ghee 500ml', category: 'Oil & Ghee', unit: 'jar', listPrice: 28000, tiers: [{ minQty: 0, discountPct: 0 }, { minQty: 40, discountPct: 6 }], deliveryFee: 30000 });
    expect(res.status).toBe(200);
    const list = await agent.get('/api/supplier/products');
    expect(list.body.some((p: { name: string }) => p.name === 'Ghee 500ml')).toBe(true);
  });
});
