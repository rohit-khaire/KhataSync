import { describe, it, expect } from 'vitest';
import { setup, loginAs, SHARMA } from './helpers';
import type { Bot, BotMessage } from '../src/integrations/telegram';
import { notify } from '../src/notify';
import { runDuesReminders, runLowStockCheck, runSummary } from '../src/notify/jobs';
import { findNudge } from '../src/notify/nudge';
import { handleCustomerUpdate, handleMerchantUpdate } from '../src/notify/bots';
import type { Llm } from '../src/integrations/groq';

function fakeBot(fail = false) {
  const sent: { chatId: string; msg: BotMessage }[] = [];
  const bot: Bot = {
    async send(chatId, msg) { if (fail) throw new Error('telegram down'); sent.push({ chatId, msg }); },
    start() {}, stop() {},
  };
  return { bot, sent };
}

const ramesh = (db: ReturnType<typeof setup>['db']) => db.get<{ id: string; telegramLinkToken: string }>("SELECT * FROM customers WHERE name='Ramesh Yadav'")!;

describe('notify', () => {
  it('logs without sending when the recipient has not linked Telegram', async () => {
    const { deps } = setup();
    const row = await notify(deps, { audience: 'merchant', merchantId: 'm_sharma', kind: 'test', text: 'hi' });
    expect(row?.status).toBe('logged');
  });

  it('sends and marks sent when linked', async () => {
    const { bot, sent } = fakeBot();
    const { deps, db } = setup({ bots: { merchant: bot, customer: null } });
    db.run("UPDATE merchants SET telegramChatId='42' WHERE id='m_sharma'");
    const row = await notify(deps, { audience: 'merchant', merchantId: 'm_sharma', kind: 'test', text: 'hi' });
    expect(row?.status).toBe('sent');
    expect(sent[0]).toMatchObject({ chatId: '42', msg: { text: 'hi' } });
  });

  it('marks failed and still resolves when Telegram throws', async () => {
    const { bot } = fakeBot(true);
    const { deps, db } = setup({ bots: { merchant: bot, customer: null } });
    db.run("UPDATE merchants SET telegramChatId='42' WHERE id='m_sharma'");
    const row = await notify(deps, { audience: 'merchant', merchantId: 'm_sharma', kind: 'test', text: 'hi' });
    expect(row?.status).toBe('failed');
  });

  it('skips duplicates with the same dedupe key', async () => {
    const { deps, db } = setup();
    await notify(deps, { audience: 'merchant', merchantId: 'm_sharma', kind: 'x', text: 'a', dedupeKey: 'k1' });
    const second = await notify(deps, { audience: 'merchant', merchantId: 'm_sharma', kind: 'x', text: 'a', dedupeKey: 'k1' });
    expect(second).toBeNull();
    expect(db.get<{ n: number }>("SELECT COUNT(*) n FROM notifications WHERE dedupeKey='k1'")!.n).toBe(1);
  });
});

describe('jobs', () => {
  it('low-stock alerts once per product per day, with a pool nudge', async () => {
    const { deps, db } = setup();
    await runLowStockCheck(deps, 'm_sharma');
    await runLowStockCheck(deps, 'm_sharma');
    const rows = db.all<{ text: string }>("SELECT text FROM notifications WHERE kind='low_stock' AND merchantId='m_sharma'");
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.text.includes('Parle-G'))!.text).toMatch(/pool/i);
  });

  it('dues reminder includes the UPI link and amount', async () => {
    const { bot, sent } = fakeBot();
    const { deps, db } = setup({ bots: { merchant: null, customer: bot } });
    const r = ramesh(db);
    db.run("UPDATE customers SET telegramChatId='77' WHERE id=?", r.id);
    const n = await runDuesReminders(deps, 'm_sharma');
    expect(n).toBeGreaterThan(0);
    const msg = sent.find((s) => s.chatId === '77')!.msg;
    expect(msg.text).toContain('upi://pay?pa=sharmakirana%40demo');
    expect(msg.text).toContain('₹5,691');
    expect(msg.photo).toBeInstanceOf(Buffer);
  });

  it('dues reminders can be scoped to one customer', async () => {
    const { deps, db } = setup();
    const r = ramesh(db);
    const n = await runDuesReminders(deps, 'm_sharma', r.id);
    expect(n).toBe(1);
    expect(db.all<{ customerId: string }>("SELECT customerId FROM notifications WHERE kind='dues_reminder'").map((x) => x.customerId)).toEqual([r.id]);
  });

  it('a hung Telegram send is marked failed after the timeout', async () => {
    const hung: Bot = { send: () => new Promise(() => {}), start() {}, stop() {} };
    const { deps, db } = setup({ bots: { merchant: hung, customer: null } });
    db.run("UPDATE merchants SET telegramChatId='42' WHERE id='m_sharma'");
    const row = await notify(deps, { audience: 'merchant', merchantId: 'm_sharma', kind: 'test', text: 'hi' }, { timeoutMs: 50 });
    expect(row?.status).toBe('failed');
  });

  it('weekly summary uses the model and falls back to a template', async () => {
    const llm: Llm = async () => ({ content: 'Is hafte badhiya sale hui!', toolCalls: [] });
    const a = setup({ ai: { llm, stt: { primary: async () => '', fallback: async () => '' }, tts: async () => Buffer.from('') } });
    await runSummary(a.deps, 'weekly', 'm_sharma');
    expect(a.db.get<{ text: string }>("SELECT text FROM notifications WHERE kind='weekly_summary'")!.text).toContain('badhiya');

    const broken: Llm = async () => { throw new Error('down'); };
    const b = setup({ ai: { llm: broken, stt: { primary: async () => '', fallback: async () => '' }, tts: async () => Buffer.from('') } });
    await runSummary(b.deps, 'weekly', 'm_sharma');
    expect(b.db.get<{ text: string }>("SELECT text FROM notifications WHERE kind='weekly_summary'")!.text).toMatch(/Sales ₹/);
  });
});

describe('nudge', () => {
  it('suggests joining the nearby Parle-G pool with savings', () => {
    const { deps } = setup();
    const n = findNudge(deps, 'm_sharma', 'p_sharma_parle');
    expect(n?.poolId).toBe('pool_parle');
    expect(n!.savings).toBeGreaterThan(0);
    expect(n!.text).toContain('Gupta General Store');
  });
  it('returns null when no pool sells it', () => {
    const { deps } = setup();
    expect(findNudge(deps, 'm_sharma', 'p_sharma_haldi')).toBeNull();
  });
});

describe('bots', () => {
  it('/start c_<token> links a customer and /balance replies with dues', async () => {
    const { bot, sent } = fakeBot();
    const { deps, db } = setup({ bots: { merchant: null, customer: bot } });
    const r = ramesh(db);
    await handleCustomerUpdate(deps, { chatId: '501', text: `/start c_${r.telegramLinkToken}`, firstName: 'Ramesh' });
    expect(db.get<{ telegramChatId: string }>('SELECT telegramChatId FROM customers WHERE id=?', r.id)!.telegramChatId).toBe('501');
    await handleCustomerUpdate(deps, { chatId: '501', text: '/balance', firstName: 'Ramesh' });
    expect(sent.at(-1)!.msg.text).toContain('Sharma Kirana Store');
    expect(sent.at(-1)!.msg.text).toContain('₹5,691');
  });

  it('/start m_<token> links a merchant; /lowstock lists items', async () => {
    const { bot, sent } = fakeBot();
    const { deps, db } = setup({ bots: { merchant: bot, customer: null } });
    const tok = db.get<{ telegramLinkToken: string }>("SELECT telegramLinkToken FROM merchants WHERE id='m_sharma'")!.telegramLinkToken;
    await handleMerchantUpdate(deps, { chatId: '900', text: `/start m_${tok}`, firstName: 'Rajesh' });
    await handleMerchantUpdate(deps, { chatId: '900', text: '/lowstock', firstName: 'Rajesh' });
    expect(sent.at(-1)!.msg.text).toContain('Toor Dal');
  });

  it('ignores an unknown link token politely', async () => {
    const { bot, sent } = fakeBot();
    const { deps } = setup({ bots: { merchant: null, customer: bot } });
    await handleCustomerUpdate(deps, { chatId: '1', text: '/start c_nope', firstName: 'X' });
    expect(sent[0].msg.text).toMatch(/link/i);
  });
});

describe('event wiring and routes', () => {
  it('a risky udhaar bill notifies the merchant', async () => {
    const { app, db } = setup();
    const agent = await loginAs(app, SHARMA);
    const r = ramesh(db);
    await agent.post('/api/bills/confirm').send({ customerId: r.id, lines: [{ productId: 'p_sharma_sugar', qty: 1 }], paymentMode: 'udhaar' });
    await new Promise((res) => setTimeout(res, 10));
    expect(db.get<{ text: string }>("SELECT text FROM notifications WHERE kind='risky_udhaar'")!.text).toContain('Ramesh Yadav');
  });

  it('Send now runs a job for the logged-in merchant and the feed shows it', async () => {
    const { app } = setup();
    const agent = await loginAs(app, SHARMA);
    const run = await agent.post('/api/notifications/run/dues');
    expect(run.status).toBe(200);
    expect(run.body.count).toBeGreaterThan(0);
    const feed = await agent.get('/api/notifications');
    expect(feed.body.some((n: { kind: string }) => n.kind === 'dues_reminder')).toBe(true);
  });

  it('home shows today, low stock with nudges, and risky customers', async () => {
    const { app } = setup();
    const agent = await loginAs(app, SHARMA);
    const res = await agent.get('/api/home');
    expect(res.status).toBe(200);
    expect(res.body.lowStock.find((p: { id: string }) => p.id === 'p_sharma_parle').nudge.poolId).toBe('pool_parle');
    expect(res.body.riskyCustomers.map((c: { name: string }) => c.name)).toContain('Ramesh Yadav');
    expect(res.body.today).toHaveProperty('sales');
  });
});
