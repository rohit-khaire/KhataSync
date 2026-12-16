import { describe, it, expect } from 'vitest';
import { setup, loginAs, SHARMA, GUPTA, BALAJI } from './helpers';
import { closeDuePools } from '../src/services/pools';

describe('merchant stock editing', () => {
  it('adds, edits every field of, and deletes a product', async () => {
    const { app } = setup();
    const agent = await loginAs(app, SHARMA);
    const created = await agent.post('/api/products').send({ name: 'Jaggery', category: 'Staples', unit: 'kg', price: 7000, stockQty: 12, reorderLevel: 4, aliases: ['gud'] });
    expect(created.status).toBe(200);
    const edited = await agent.patch(`/api/products/${created.body.id}`).send({ name: 'Jaggery (Gud)', price: 7500, reorderLevel: 5, unit: 'kg' });
    expect(edited.body).toMatchObject({ name: 'Jaggery (Gud)', price: 7500, reorderLevel: 5, stockQty: 12, aliases: ['gud'] });
    expect((await agent.delete(`/api/products/${created.body.id}`)).status).toBe(200);
    expect((await agent.get('/api/products')).body.some((p: { id: string }) => p.id === created.body.id)).toBe(false);
  });

  it("cannot delete another shop's product", async () => {
    const { app } = setup();
    const agent = await loginAs(app, GUPTA);
    expect((await agent.delete('/api/products/p_sharma_rice')).status).toBe(404);
  });
});

describe('supplier stock editing', () => {
  it('suppliers set their stock; the catalogue shows it', async () => {
    const { app } = setup();
    const balaji = await loginAs(app, BALAJI);
    const res = await balaji.patch('/api/supplier/products/sp_balaji_oil').send({ stockQty: 120 });
    expect(res.body.stockQty).toBe(120);
    const merchant = await loginAs(app, SHARMA);
    const cat = (await merchant.get('/api/supplier-products')).body;
    expect(cat.find((p: { id: string }) => p.id === 'sp_balaji_oil').stockQty).toBe(120);
  });

  it('accepting an order larger than the stock is refused; accepting reserves the stock', async () => {
    const { app, deps, db } = setup();
    closeDuePools(deps); // oil pool: 150 pouches
    const balaji = await loginAs(app, BALAJI);
    await balaji.patch('/api/supplier/products/sp_balaji_oil').send({ stockQty: 100 });
    const refused = await balaji.post('/api/supplier/orders/pool_oil/status').send({ status: 'accepted' });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/100/);
    await balaji.patch('/api/supplier/products/sp_balaji_oil').send({ stockQty: 400 });
    expect((await balaji.post('/api/supplier/orders/pool_oil/status').send({ status: 'accepted' })).status).toBe(200);
    expect(db.get<{ stockQty: number }>("SELECT stockQty FROM supplierProducts WHERE id='sp_balaji_oil'")!.stockQty).toBe(250);
  });

  it('supplier orders show each drop shop phone number', async () => {
    const { app, deps } = setup();
    closeDuePools(deps);
    const balaji = await loginAs(app, BALAJI);
    const oil = (await balaji.get('/api/supplier/orders')).body.find((o: { id: string }) => o.id === 'pool_oil');
    expect(oil.drops.every((d: { phone: string | null }) => typeof d.phone === 'string')).toBe(true);
  });

  it('a product in an active pool cannot be deleted; an unused one can', async () => {
    const { app } = setup();
    const balaji = await loginAs(app, BALAJI);
    expect((await balaji.delete('/api/supplier/products/sp_balaji_parle')).status).toBe(409);
    expect((await balaji.delete('/api/supplier/products/sp_balaji_soap')).status).toBe(200);
  });
});
