import { describe, it, expect } from 'vitest';
import { setup, loginAs, SHARMA } from './helpers';

async function sharma() {
  const ctx = setup();
  const agent = await loginAs(ctx.app, SHARMA);
  return { ...ctx, agent };
}

const customerByName = async (agent: Awaited<ReturnType<typeof sharma>>['agent'], name: string) => {
  const res = await agent.get('/api/customers');
  return res.body.find((c: { name: string }) => c.name === name);
};

describe('customers', () => {
  it('lists customers riskiest first with a credit summary', async () => {
    const { agent } = await sharma();
    const res = await agent.get('/api/customers');
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(14);
    const scores = res.body.map((c: { credit: { score: number } }) => c.credit.score);
    expect(scores).toEqual([...scores].sort((a, b) => a - b));
    const ramesh = res.body.find((c: { name: string }) => c.name === 'Ramesh Yadav');
    expect(ramesh.credit.band).toBe('risky');
    expect(ramesh.outstanding).toBeGreaterThan(0);
  });

  it('customer detail includes ledger, payments and a telegram deep link', async () => {
    const { agent } = await sharma();
    const anita = await customerByName(agent, 'Anita Desai');
    const res = await agent.get(`/api/customers/${anita.id}`);
    expect(res.body.entries.length).toBeGreaterThan(0);
    expect(res.body.payments.length).toBeGreaterThan(0);
    expect(res.body.telegramLink).toMatch(/^https:\/\/t\.me\/khatasync_customer_bot\?start=c_/);
  });

  it('creates a customer with the default credit limit', async () => {
    const { agent } = await sharma();
    const res = await agent.post('/api/customers').send({ name: 'Naya Grahak', phone: '9999988888' });
    expect(res.status).toBe(200);
    expect(res.body.creditLimit).toBe(500000);
  });
});

describe('bills', () => {
  it('requires a customer for udhaar bills', async () => {
    const { agent } = await sharma();
    const res = await agent.post('/api/bills/confirm').send({ lines: [{ productId: 'p_sharma_rice', qty: 1 }], paymentMode: 'udhaar' });
    expect(res.status).toBe(400);
  });

  it('confirming a bill decrements stock and totals at current price', async () => {
    const { agent, db } = await sharma();
    const res = await agent.post('/api/bills/confirm').send({ lines: [{ productId: 'p_sharma_rice', qty: 2 }], paymentMode: 'cash' });
    expect(res.status).toBe(200);
    expect(res.body.bill.total).toBe(12400);
    expect(db.get<{ stockQty: number }>("SELECT stockQty FROM products WHERE id='p_sharma_rice'")!.stockQty).toBe(53);
  });

  it('rejects quantity beyond stock with 409 naming the product, leaving stock unchanged', async () => {
    const { agent, db } = await sharma();
    const res = await agent.post('/api/bills/confirm').send({ lines: [{ productId: 'p_sharma_rice', qty: 1 }, { productId: 'p_sharma_oil', qty: 10 }], paymentMode: 'cash' });
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('Sunflower Oil');
    expect(db.get<{ stockQty: number }>("SELECT stockQty FROM products WHERE id='p_sharma_rice'")!.stockQty).toBe(55);
  });

  it("rejects another merchant's product", async () => {
    const { agent } = await sharma();
    const res = await agent.post('/api/bills/confirm').send({ lines: [{ productId: 'p_gupta_rice', qty: 1 }], paymentMode: 'cash' });
    expect(res.status).toBe(400);
  });

  it('udhaar for a risky customer succeeds with a warning and emits udhaar.risky', async () => {
    const { agent, deps } = await sharma();
    const ramesh = await customerByName(agent, 'Ramesh Yadav');
    const seen: string[] = [];
    deps.events.on('udhaar.risky', (_m, c) => seen.push(c));
    const res = await agent.post('/api/bills/confirm').send({ customerId: ramesh.id, lines: [{ productId: 'p_sharma_sugar', qty: 1 }], paymentMode: 'udhaar' });
    expect(res.status).toBe(200);
    expect(res.body.warning.band).toBe('risky');
    expect(res.body.warning.reasons[0]).toMatch(/overdue/);
    expect(seen).toEqual([ramesh.id]);
    const detail = await agent.get(`/api/customers/${ramesh.id}`);
    expect(detail.body.outstanding).toBe(ramesh.outstanding + 4600);
  });
});

describe('payments', () => {
  it('applies to oldest udhaar first', async () => {
    const { agent } = await sharma();
    const ramesh = await customerByName(agent, 'Ramesh Yadav');
    const before = (await agent.get(`/api/customers/${ramesh.id}`)).body;
    const open = before.entries.filter((e: { remaining: number }) => e.remaining > 0)
      .sort((a: { takenAt: number }, b: { takenAt: number }) => a.takenAt - b.takenAt);
    const amount = open[0].remaining + 100;
    const res = await agent.post('/api/payments/confirm').send({ customerId: ramesh.id, amount, mode: 'upi' });
    expect(res.status).toBe(200);
    const after = (await agent.get(`/api/customers/${ramesh.id}`)).body;
    const e0 = after.entries.find((e: { id: string }) => e.id === open[0].id);
    const e1 = after.entries.find((e: { id: string }) => e.id === open[1].id);
    expect(e0.remaining).toBe(0);
    expect(e0.settledAt).not.toBeNull();
    expect(e1.remaining).toBe(open[1].remaining - 100);
    expect(after.outstanding).toBe(before.outstanding - amount);
  });

  it('rejects paying more than outstanding', async () => {
    const { agent } = await sharma();
    const ramesh = await customerByName(agent, 'Ramesh Yadav');
    const res = await agent.post('/api/payments/confirm').send({ customerId: ramesh.id, amount: ramesh.outstanding + 1, mode: 'cash' });
    expect(res.status).toBe(400);
  });
});

describe('products', () => {
  it('lists low stock items', async () => {
    const { agent } = await sharma();
    const res = await agent.get('/api/products/low');
    expect(res.body.map((p: { id: string }) => p.id).sort()).toEqual(['p_sharma_dal', 'p_sharma_oil', 'p_sharma_parle']);
  });

  it('a stock-only update keeps the product aliases', async () => {
    const { agent } = await sharma();
    const res = await agent.patch('/api/products/p_sharma_rice').send({ stockQty: 99 });
    expect(res.body.aliases).toContain('chawal');
  });

  it('updates a product', async () => {
    const { agent } = await sharma();
    const res = await agent.patch('/api/products/p_sharma_rice').send({ stockQty: 80 });
    expect(res.body.stockQty).toBe(80);
  });
});
