import { describe, it, expect } from 'vitest';
import { setup, loginAs, SHARMA, GUPTA } from './helpers';
import type { Bot, BotMessage } from '../src/integrations/telegram';
import { handleCustomerUpdate, handleMerchantUpdate } from '../src/notify/bots';
import { runDuesReminders } from '../src/notify/jobs';
import { SEED_NOW } from '../src/seed';

const DAY = 86_400_000;
const settle = () => new Promise((r) => setTimeout(r, 20));

function fakeBots() {
  const merchant: { chatId: string; msg: BotMessage }[] = [];
  const customer: { chatId: string; msg: BotMessage }[] = [];
  const mk = (into: typeof merchant): Bot => ({ async send(chatId, msg) { into.push({ chatId, msg }); }, start() {}, stop() {} });
  return { bots: { merchant: mk(merchant), customer: mk(customer) }, merchant, customer };
}

/** Sharma logged in, Sharma's Telegram linked as chat 42, and `name` linked as chat 77. */
async function linked(name: string, overrides = {}) {
  const fb = fakeBots();
  const ctx = setup({ bots: fb.bots, ...overrides });
  ctx.db.run("UPDATE merchants SET telegramChatId='42' WHERE id='m_sharma'");
  const c = ctx.db.get<{ id: string }>('SELECT id FROM customers WHERE name = ?', name)!;
  ctx.db.run("UPDATE customers SET telegramChatId='77' WHERE id=?", c.id);
  const agent = await loginAs(ctx.app, SHARMA);
  return { ...ctx, ...fb, agent, cid: c.id };
}

const dataButtons = (m: BotMessage) => (m.buttons ?? []).flat().map((b) => ('data' in b ? b.data : undefined)).filter(Boolean) as string[];

describe('interest', () => {
  it('everyone defaults to 0%; detail shows a score-based suggestion', async () => {
    const { agent, cid } = await linked('Ramesh Yadav');
    const res = await agent.get(`/api/customers/${cid}`);
    expect(res.body.interest.rateBps).toBe(0);
    expect(res.body.interest.due).toBe(0);
    expect(res.body.interest.suggestion.rateBps).toBe(200);
    expect(res.body.interest.suggestion.reason).toMatch(/risky/);
    expect(res.body.totalDue).toBe(res.body.outstanding);
  });

  it('a customer with a rate accrues interest on overdue udhaar, included in the total due', async () => {
    const { agent, cid } = await linked('Suresh Gowda');
    const res = await agent.get(`/api/customers/${cid}`);
    expect(res.body.interest.rateBps).toBe(200);
    expect(res.body.interest.due).toBeGreaterThan(0);
    expect(res.body.totalDue).toBe(res.body.outstanding + res.body.interest.due);
  });

  it('changing the rate never charges interest backwards: it applies from the change on', async () => {
    let t = SEED_NOW.getTime();
    const { agent, cid } = await linked('Ramesh Yadav', { now: () => new Date(t) });
    expect((await agent.patch(`/api/customers/${cid}`).send({ interestRateBps: 200 })).status).toBe(200);
    const now = (await agent.get(`/api/customers/${cid}`)).body;
    expect(now.interest.due).toBe(0);
    // 30 days on, interest is 2% of what is unpaid, all of which is past due by then.
    t += 30 * DAY;
    const later = (await agent.get(`/api/customers/${cid}`)).body;
    expect(later.interest.due).toBeGreaterThan(Math.round(now.outstanding * 0.02) - 5_000);
    expect(later.interest.due).toBeLessThanOrEqual(Math.round(now.outstanding * 0.02));
  });

  it('rejects a rate above 5% a month', async () => {
    const { agent, cid } = await linked('Ramesh Yadav');
    expect((await agent.patch(`/api/customers/${cid}`).send({ interestRateBps: 900 })).status).toBe(400);
  });

  it('a payment settles interest before principal and can be up to the total due', async () => {
    const { agent, cid } = await linked('Suresh Gowda');
    const before = (await agent.get(`/api/customers/${cid}`)).body;
    const res = await agent.post('/api/payments/confirm').send({ customerId: cid, amount: before.totalDue, mode: 'cash' });
    expect(res.status).toBe(200);
    expect(res.body.payment.interestPaid).toBe(before.interest.due);
    const after = (await agent.get(`/api/customers/${cid}`)).body;
    expect(after.outstanding).toBe(0);
    expect(after.interest.due).toBe(0);
  });

  it('rejects paying more than the total due', async () => {
    const { agent, cid } = await linked('Suresh Gowda');
    const before = (await agent.get(`/api/customers/${cid}`)).body;
    expect((await agent.post('/api/payments/confirm').send({ customerId: cid, amount: before.totalDue + 1, mode: 'cash' })).status).toBe(400);
  });
});

describe('invoices and udhaar updates', () => {
  it('an udhaar bill numbers the invoice, sends it to the customer and tells the merchant', async () => {
    const { agent, cid, merchant, customer, db } = await linked('Anita Desai');
    const maxNo = db.get<{ n: number }>("SELECT MAX(invoiceNo) n FROM bills WHERE merchantId='m_sharma'")!.n;
    const res = await agent.post('/api/bills/confirm').send({ customerId: cid, lines: [{ productId: 'p_sharma_sugar', qty: 2 }], paymentMode: 'udhaar' });
    expect(res.body.bill.invoiceNo).toBe(maxNo + 1);
    await settle();
    const inv = customer.find((m) => m.chatId === '77')!;
    expect(inv.msg.text).toContain(`Invoice #${maxNo + 1}`);
    expect(inv.msg.text).toContain('Sugar');
    expect(inv.msg.text).toMatch(/udhaar/i);
    expect(inv.msg.text).toMatch(/Due/);
    const upd = merchant.find((m) => m.chatId === '42' && /Anita/.test(m.msg.text))!;
    expect(upd.msg.text).toContain('₹92');
  });

  it('a cash bill with a customer still sends the invoice, but no udhaar update', async () => {
    const { agent, cid, merchant, customer } = await linked('Anita Desai');
    await agent.post('/api/bills/confirm').send({ customerId: cid, lines: [{ productId: 'p_sharma_salt', qty: 1 }], paymentMode: 'cash' });
    await settle();
    expect(customer.some((m) => /Invoice #/.test(m.msg.text) && /Cash/i.test(m.msg.text))).toBe(true);
    expect(merchant.some((m) => /Anita/.test(m.msg.text))).toBe(false);
  });

  it('a payment sends a numbered receipt to the customer and an udhaar update to the merchant', async () => {
    const { agent, cid, merchant, customer } = await linked('Ramesh Yadav');
    const res = await agent.post('/api/payments/confirm').send({ customerId: cid, amount: 30000, mode: 'upi' });
    expect(res.body.payment.receiptNo).toBeGreaterThan(0);
    await settle();
    expect(customer.some((m) => m.msg.text.includes(`Receipt #${res.body.payment.receiptNo}`) && m.msg.text.includes('₹300'))).toBe(true);
    expect(merchant.some((m) => /Ramesh/.test(m.msg.text) && m.msg.text.includes('₹300'))).toBe(true);
  });
});

describe('customer chooses how much to repay on Telegram', () => {
  it('the dues reminder offers "paid in full" and "pay a smaller amount" buttons', async () => {
    const { deps, cid, customer } = await linked('Ramesh Yadav');
    await runDuesReminders(deps, 'm_sharma', cid);
    const data = dataButtons(customer[0].msg);
    expect(data.some((d) => d.startsWith(`paid:${cid}:`))).toBe(true);
    expect(data).toContain(`amt:${cid}`);
  });

  it('sending an amount returns a UPI QR for exactly that amount', async () => {
    const { deps, cid, customer } = await linked('Ramesh Yadav');
    await handleCustomerUpdate(deps, { chatId: '77', text: '300', firstName: 'Ramesh' });
    const m = customer.at(-1)!.msg;
    expect(m.photo).toBeInstanceOf(Buffer);
    expect(m.text).toContain('am=300.00');
    expect(dataButtons(m)).toEqual([`paid:${cid}:30000`]);
  });

  it('refuses more than the customer owes', async () => {
    const { deps, customer } = await linked('Anita Desai');
    await handleCustomerUpdate(deps, { chatId: '77', text: '/pay 999999', firstName: 'Anita' });
    expect(customer.at(-1)!.msg.photo).toBeUndefined();
    expect(customer.at(-1)!.msg.text).toMatch(/zyada|more/i);
  });

  it('"I paid" creates a claim the merchant confirms from Telegram, which records the payment', async () => {
    const { deps, db, cid, merchant, customer } = await linked('Ramesh Yadav');
    await handleCustomerUpdate(deps, { chatId: '77', text: '', firstName: 'Ramesh', callbackData: `paid:${cid}:30000`, callbackId: 'q1' });
    const claim = db.get<{ id: string; status: string }>('SELECT * FROM paymentClaims WHERE customerId = ?', cid)!;
    expect(claim.status).toBe('pending');
    const ask = merchant.find((m) => m.chatId === '42')!;
    expect(dataButtons(ask.msg)).toEqual([`cok:${claim.id}`, `cno:${claim.id}`]);

    await handleMerchantUpdate(deps, { chatId: '42', text: '', firstName: 'Rajesh', callbackData: `cok:${claim.id}`, callbackId: 'q2' });
    const after = db.get<{ status: string; paymentId: string }>('SELECT * FROM paymentClaims WHERE id = ?', claim.id)!;
    expect(after.status).toBe('confirmed');
    expect(db.get<{ amount: number; mode: string }>('SELECT * FROM payments WHERE id = ?', after.paymentId)).toMatchObject({ amount: 30000, mode: 'upi' });
    await settle();
    expect(customer.some((m) => /Receipt #/.test(m.msg.text))).toBe(true);
  });

  it('pressing "I paid" twice does not create two claims', async () => {
    const { deps, db, cid } = await linked('Ramesh Yadav');
    for (const q of ['q1', 'q2']) await handleCustomerUpdate(deps, { chatId: '77', text: '', firstName: 'R', callbackData: `paid:${cid}:30000`, callbackId: q });
    expect(db.get<{ n: number }>('SELECT COUNT(*) n FROM paymentClaims WHERE customerId = ?', cid)!.n).toBe(1);
  });

  it("another shop's chat cannot confirm the claim, and a stranger cannot claim for the customer", async () => {
    const { deps, db, cid } = await linked('Ramesh Yadav');
    await handleCustomerUpdate(deps, { chatId: '999', text: '', firstName: 'X', callbackData: `paid:${cid}:30000`, callbackId: 'q0' });
    expect(db.get<{ n: number }>('SELECT COUNT(*) n FROM paymentClaims')!.n).toBe(0);
    await handleCustomerUpdate(deps, { chatId: '77', text: '', firstName: 'R', callbackData: `paid:${cid}:30000`, callbackId: 'q1' });
    const claim = db.get<{ id: string }>('SELECT id FROM paymentClaims')!;
    db.run("UPDATE merchants SET telegramChatId='55' WHERE id='m_gupta'");
    await handleMerchantUpdate(deps, { chatId: '55', text: '', firstName: 'S', callbackData: `cok:${claim.id}`, callbackId: 'q2' });
    expect(db.get<{ status: string }>('SELECT status FROM paymentClaims WHERE id = ?', claim.id)!.status).toBe('pending');
  });

  it('the merchant can confirm or reject claims in the app too', async () => {
    const { deps, db, cid, agent, customer } = await linked('Ramesh Yadav');
    await handleCustomerUpdate(deps, { chatId: '77', text: '', firstName: 'R', callbackData: `paid:${cid}:20000`, callbackId: 'q1' });
    const list = await agent.get('/api/claims');
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ customerName: 'Ramesh Yadav', amount: 20000 });
    expect((await agent.post(`/api/claims/${list.body[0].id}/reject`)).status).toBe(200);
    expect(db.get<{ status: string }>('SELECT status FROM paymentClaims')!.status).toBe('rejected');
    await settle();
    expect(customer.at(-1)!.msg.text).toMatch(/nahi mila|not received/i);
    expect((await agent.get('/api/claims')).body).toHaveLength(0);
  });
});

describe('transactions and customer details', () => {
  it('lists bills and payments of all customers, newest first, filterable by customer', async () => {
    const { agent, cid } = await linked('Anita Desai');
    const all = (await agent.get('/api/transactions')).body;
    expect(all.some((t: { type: string }) => t.type === 'bill')).toBe(true);
    expect(all.some((t: { type: string }) => t.type === 'payment')).toBe(true);
    expect(new Set(all.map((t: { customerName: string | null }) => t.customerName)).size).toBeGreaterThan(3);
    const ats = all.map((t: { at: number }) => t.at);
    expect(ats).toEqual([...ats].sort((a, b) => b - a));
    const mine = (await agent.get(`/api/transactions?customerId=${cid}`)).body;
    expect(mine.every((t: { customerId: string }) => t.customerId === cid)).toBe(true);
    const bill = mine.find((t: { type: string }) => t.type === 'bill');
    expect(bill.invoiceNo).toBeGreaterThan(0);
    expect(bill.lines.length).toBeGreaterThan(0);
  });

  it('customer detail carries the full profile and lifetime stats', async () => {
    const { agent, cid } = await linked('Anita Desai');
    const c = (await agent.get(`/api/customers/${cid}`)).body;
    expect(c.phone).toBe('9811000002');
    expect(c.address).toEqual(expect.any(String));
    expect(c.stats.lifetimeSpend).toBeGreaterThan(0);
    expect(c.stats.billCount).toBeGreaterThan(0);
    expect(c.stats.udhaarTaken).toBeGreaterThan(0);
    expect(c.stats.repaid).toBeGreaterThan(0);
    expect(c.stats.lastPaymentAt).toEqual(expect.any(Number));
  });

  it('edits phone and address, and an empty phone clears it', async () => {
    const { agent, cid } = await linked('Anita Desai');
    expect((await agent.patch(`/api/customers/${cid}`).send({ address: '5th Cross' })).body.address).toBe('5th Cross');
    expect((await agent.patch(`/api/customers/${cid}`).send({ phone: '' })).body.phone).toBeNull();
    expect((await agent.patch(`/api/customers/${cid}`).send({ phone: '12345' })).status).toBe(400);
  });
});

describe('merchant contact numbers', () => {
  it('a merchant saves a contact number, normalised', async () => {
    const { agent, db } = await linked('Anita Desai');
    expect((await agent.patch('/api/me/settings').send({ contactPhone: '+91 98450-12345' })).status).toBe(200);
    expect(db.get<{ contactPhone: string }>("SELECT contactPhone FROM merchants WHERE id='m_sharma'")!.contactPhone).toBe('9845012345');
    expect((await agent.get('/api/auth/me')).body.contactPhone).toBe('9845012345');
  });

  it('nearby shops and pool participants show the contact number', async () => {
    const { agent } = await linked('Anita Desai');
    const nearby = (await agent.get('/api/nearby')).body;
    expect(nearby.find((m: { name: string }) => m.name === 'Gupta General Store').phone).toBe(GUPTA);
    const pools = (await agent.get('/api/pools')).body;
    const parle = pools.find((p: { id: string }) => p.id === 'pool_parle');
    expect(parle.participants.find((p: { shopName: string }) => p.shopName === 'Gupta General Store').phone).toBe(GUPTA);
  });
});
