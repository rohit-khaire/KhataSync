import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { setup, loginAs, SHARMA, GUPTA } from './helpers';
import { resolvePeriod } from '../src/services/analytics';
import { SEED_NOW } from '../src/seed';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const binary = (res: any, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe('resolvePeriod', () => {
  it('this_month starts at midnight IST on the 1st', () => {
    const p = resolvePeriod({ period: 'this_month' }, SEED_NOW);
    expect(new Date(p.from).toISOString()).toBe('2026-10-31T18:30:00.000Z');
    expect(p.to).toBe(SEED_NOW.getTime());
  });
  it('custom dates are whole IST days, inclusive', () => {
    const p = resolvePeriod({ from: '2026-11-01', to: '2026-11-07' }, SEED_NOW);
    expect(p.days).toBe(7);
  });
  it('rejects a reversed or over-a-year range', () => {
    expect(() => resolvePeriod({ from: '2026-11-07', to: '2026-11-01' }, SEED_NOW)).toThrow();
    expect(() => resolvePeriod({ from: '2024-01-01', to: '2026-11-01' }, SEED_NOW)).toThrow();
  });
});

describe('analytics dashboard', () => {
  it('KPIs agree with the daily series and the ledger, for this shop only', async () => {
    const { app, db } = setup();
    const agent = await loginAs(app, SHARMA);
    const a = (await agent.get('/api/analytics?period=last_30_days')).body;
    expect(a.daily).toHaveLength(30);
    const fromDaily = a.daily.reduce((s: number, d: { cash: number; upi: number; udhaar: number }) => s + d.cash + d.upi + d.udhaar, 0);
    expect(a.kpis.sales).toBe(fromDaily);
    const sql = db.get<{ v: number }>("SELECT SUM(total) v FROM bills WHERE merchantId='m_sharma' AND createdAt >= ? AND createdAt < ?", a.range.from, a.range.to)!.v;
    expect(a.kpis.sales).toBe(sql);
    expect(a.kpis.avgBill).toBe(Math.round(a.kpis.sales / a.kpis.bills));
    const gupta = (await (await loginAs(app, GUPTA)).get('/api/analytics?period=last_30_days')).body;
    expect(gupta.kpis.sales).not.toBe(a.kpis.sales);
  });

  it('has weekday, hour, product, category, ageing, band and debtor breakdowns that add up', async () => {
    const { app } = setup();
    const agent = await loginAs(app, SHARMA);
    const a = (await agent.get('/api/analytics?period=last_30_days')).body;
    expect(a.weekday).toHaveLength(7);
    expect(a.hourly).toHaveLength(24);
    const amounts = a.topProducts.map((p: { amount: number }) => p.amount);
    expect(amounts).toEqual([...amounts].sort((x, y) => y - x));
    expect(a.topProducts.length).toBeLessThanOrEqual(10);
    expect(a.categories.reduce((s: number, c: { amount: number }) => s + c.amount, 0)).toBe(a.kpis.sales);
    expect(a.ageing.reduce((s: number, b: { amount: number }) => s + b.amount, 0)).toBe(a.kpis.outstanding);
    expect(a.bands.good + a.bands.watch + a.bands.risky).toBe(14);
    const dues = a.topDebtors.map((d: { totalDue: number }) => d.totalDue);
    expect(dues).toEqual([...dues].sort((x, y) => y - x));
  });

  it('accepts custom dates and rejects bad ranges', async () => {
    const { app } = setup();
    const agent = await loginAs(app, SHARMA);
    const ok = await agent.get('/api/analytics?from=2026-11-01&to=2026-11-07');
    expect(ok.body.daily).toHaveLength(7);
    expect((await agent.get('/api/analytics?from=2026-11-07&to=2026-11-01')).status).toBe(400);
  });
});

describe('exports', () => {
  it('Excel has one sheet per section, with the sales total on the summary', async () => {
    const { app } = setup();
    const agent = await loginAs(app, SHARMA);
    const a = (await agent.get('/api/analytics?period=last_7_days')).body;
    const res = await agent.get('/api/analytics/export?format=xlsx&period=last_7_days').buffer(true).parse(binary);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toMatch(/attachment; filename=".+\.xlsx"/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    expect(wb.worksheets.map((w) => w.name)).toEqual(expect.arrayContaining(['Summary', 'Daily sales', 'Top products', 'Customers', 'Udhaar ageing', 'Transactions']));
    const summary = wb.getWorksheet('Summary')!;
    const values: unknown[] = [];
    summary.eachRow((r) => values.push(...(r.values as unknown[])));
    expect(values).toContain(a.kpis.sales / 100);
  });

  it('PDF is a real PDF', async () => {
    const { app } = setup();
    const agent = await loginAs(app, SHARMA);
    const res = await agent.get('/api/analytics/export?format=pdf&period=last_7_days').buffer(true).parse(binary);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('CSV lists daily sales by payment mode', async () => {
    const { app } = setup();
    const agent = await loginAs(app, SHARMA);
    const res = await agent.get('/api/analytics/export?format=csv&period=last_7_days');
    expect(res.headers['content-type']).toContain('text/csv');
    const lines = res.text.trim().split('\n');
    expect(lines[0]).toBe('Date,Cash (Rs),UPI (Rs),Udhaar (Rs),Total (Rs),Bills');
    expect(lines).toHaveLength(8);
  });

  it('rejects an unknown format', async () => {
    const { app } = setup();
    const agent = await loginAs(app, SHARMA);
    expect((await agent.get('/api/analytics/export?format=docx')).status).toBe(400);
  });
});
