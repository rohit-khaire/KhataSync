import type { Deps } from '../deps';
import type { PoolShareRow, UdhaarRow } from '../db/types';
import { bad } from '../http';
import { istStartOfDay } from '../notify/stats';
import { listCustomers } from './customers';
import { lowProducts } from './inventory';

const DAY = 86_400_000;
const IST = 19_800_000; // +05:30

export const PERIODS = ['today', 'yesterday', 'last_7_days', 'previous_7_days', 'this_week', 'this_month', 'last_month', 'last_30_days', 'last_90_days', 'this_year'] as const;
export type PeriodKey = (typeof PERIODS)[number];

const LABEL: Record<PeriodKey, string> = {
  today: 'Today', yesterday: 'Yesterday', last_7_days: 'Last 7 days', previous_7_days: 'The 7 days before that', this_week: 'This week',
  this_month: 'This month', last_month: 'Last month', last_30_days: 'Last 30 days', last_90_days: 'Last 90 days', this_year: 'This year',
};

export interface Period { from: number; to: number; days: number; label: string }

/** yyyy-mm-dd of an instant, in India time. */
export const istDate = (t: number) => new Date(t + IST).toISOString().slice(0, 10);
const istMidnight = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`) - IST;

/** Turn a named period or a from/to pair of IST dates (inclusive) into [from, to) epoch ms. */
export function resolvePeriod(input: { period?: string; from?: string; to?: string }, now: Date): Period {
  const t = now.getTime();
  const sod = istStartOfDay(now);
  if (input.from || input.to) {
    if (!input.from || !input.to || !/^\d{4}-\d{2}-\d{2}$/.test(input.from) || !/^\d{4}-\d{2}-\d{2}$/.test(input.to)) throw bad('Give both from and to as YYYY-MM-DD');
    const from = istMidnight(input.from);
    const to = istMidnight(input.to) + DAY;
    const days = Math.round((to - from) / DAY);
    if (days < 1) throw bad('The start date must be on or before the end date');
    if (days > 366) throw bad('Pick a range of at most one year');
    return { from, to, days, label: `${input.from} to ${input.to}` };
  }
  const key = (PERIODS as readonly string[]).includes(input.period ?? '') ? (input.period as PeriodKey) : 'last_30_days';
  const ist = new Date(t + IST);
  const firstOfMonth = (y: number, m: number) => Date.UTC(y, m, 1) - IST;
  let from: number; let to = t;
  switch (key) {
    case 'today': from = sod; break;
    case 'yesterday': from = sod - DAY; to = sod; break;
    case 'last_7_days': from = sod - 6 * DAY; break;
    case 'previous_7_days': from = sod - 13 * DAY; to = sod - 6 * DAY; break;
    case 'this_week': from = sod - ((ist.getUTCDay() + 6) % 7) * DAY; break;
    case 'this_month': from = firstOfMonth(ist.getUTCFullYear(), ist.getUTCMonth()); break;
    case 'last_month': from = firstOfMonth(ist.getUTCFullYear(), ist.getUTCMonth() - 1); to = firstOfMonth(ist.getUTCFullYear(), ist.getUTCMonth()); break;
    case 'last_90_days': from = sod - 89 * DAY; break;
    case 'this_year': from = Date.UTC(ist.getUTCFullYear(), 0, 1) - IST; break;
    default: from = sod - 29 * DAY;
  }
  return { from, to, days: Math.ceil((to - from) / DAY), label: LABEL[key] };
}

const AGE_BUCKETS = ['Not due yet', '1–30 days late', '31–60 days late', '61–90 days late', 'Over 90 days late'] as const;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function analytics(deps: Deps, merchantId: string, p: Period) {
  const { db } = deps;
  const now = deps.now();
  const range = [merchantId, p.from, p.to] as const;
  const dayExpr = `strftime('%Y-%m-%d', createdAt / 1000 + 19800, 'unixepoch')`;

  const totals = db.get<{ sales: number; bills: number; udhaar: number; active: number }>(
    `SELECT COALESCE(SUM(total),0) sales, COUNT(*) bills, COALESCE(SUM(CASE WHEN paymentMode='udhaar' THEN total END),0) udhaar,
            COUNT(DISTINCT customerId) active FROM bills WHERE merchantId = ? AND createdAt >= ? AND createdAt < ?`, ...range)!;
  const pays = db.get<{ collected: number; interest: number }>(
    'SELECT COALESCE(SUM(amount),0) collected, COALESCE(SUM(interestPaid),0) interest FROM payments WHERE merchantId = ? AND createdAt >= ? AND createdAt < ?', ...range)!;
  const prevSales = db.get<{ v: number }>('SELECT COALESCE(SUM(total),0) v FROM bills WHERE merchantId = ? AND createdAt >= ? AND createdAt < ?',
    merchantId, p.from - (p.to - p.from), p.from)!.v;
  const newCustomers = db.get<{ n: number }>('SELECT COUNT(*) n FROM customers WHERE merchantId = ? AND createdAt >= ? AND createdAt < ?', ...range)!.n;

  // Daily series, zero-filled, split by how the bill was paid; plus udhaar collected that day.
  const byDay = new Map(db.all<{ day: string; cash: number; upi: number; udhaar: number; bills: number }>(
    `SELECT ${dayExpr} day, SUM(CASE WHEN paymentMode='cash' THEN total ELSE 0 END) cash, SUM(CASE WHEN paymentMode='upi' THEN total ELSE 0 END) upi,
            SUM(CASE WHEN paymentMode='udhaar' THEN total ELSE 0 END) udhaar, COUNT(*) bills
     FROM bills WHERE merchantId = ? AND createdAt >= ? AND createdAt < ? GROUP BY day`, ...range).map((r) => [r.day, r]));
  const collectedByDay = new Map(db.all<{ day: string; v: number }>(
    `SELECT ${dayExpr} day, SUM(amount) v FROM payments WHERE merchantId = ? AND createdAt >= ? AND createdAt < ? GROUP BY day`, ...range).map((r) => [r.day, r.v]));
  const daily: { day: string; cash: number; upi: number; udhaar: number; bills: number; collected: number }[] = [];
  for (let t = p.from; t < p.to && daily.length < 400; t += DAY) {
    const day = istDate(t);
    const r = byDay.get(day);
    daily.push({ day, cash: r?.cash ?? 0, upi: r?.upi ?? 0, udhaar: r?.udhaar ?? 0, bills: r?.bills ?? 0, collected: collectedByDay.get(day) ?? 0 });
  }
  const weekly: { weekOf: string; udhaarGiven: number; collected: number }[] = [];
  for (let i = 0; i < daily.length; i += 7) {
    const chunk = daily.slice(i, i + 7);
    weekly.push({ weekOf: chunk[0].day, udhaarGiven: chunk.reduce((s, d) => s + d.udhaar, 0), collected: chunk.reduce((s, d) => s + d.collected, 0) });
  }

  const wd = new Map(db.all<{ w: string; sales: number; bills: number }>(
    `SELECT strftime('%w', createdAt / 1000 + 19800, 'unixepoch') w, SUM(total) sales, COUNT(*) bills FROM bills
     WHERE merchantId = ? AND createdAt >= ? AND createdAt < ? GROUP BY w`, ...range).map((r) => [Number(r.w), r]));
  const weekday = [1, 2, 3, 4, 5, 6, 0].map((w) => ({ day: WEEKDAYS[w], sales: wd.get(w)?.sales ?? 0, bills: wd.get(w)?.bills ?? 0 }));
  const hr = new Map(db.all<{ h: string; sales: number; bills: number }>(
    `SELECT strftime('%H', createdAt / 1000 + 19800, 'unixepoch') h, SUM(total) sales, COUNT(*) bills FROM bills
     WHERE merchantId = ? AND createdAt >= ? AND createdAt < ? GROUP BY h`, ...range).map((r) => [Number(r.h), r]));
  const hourly = Array.from({ length: 24 }, (_, h) => ({ hour: h, sales: hr.get(h)?.sales ?? 0, bills: hr.get(h)?.bills ?? 0 }));

  const lineRange = 'b.merchantId = ? AND b.createdAt >= ? AND b.createdAt < ?';
  const topProducts = db.all<{ name: string; qty: number; amount: number }>(
    `SELECT bl.name, SUM(bl.qty) qty, SUM(ROUND(bl.qty * bl.unitPrice)) amount FROM billLines bl JOIN bills b ON b.id = bl.billId
     WHERE ${lineRange} GROUP BY bl.name ORDER BY amount DESC LIMIT 10`, ...range);
  const categories = db.all<{ category: string; amount: number }>(
    `SELECT COALESCE(p.category, 'Other') category, SUM(ROUND(bl.qty * bl.unitPrice)) amount FROM billLines bl JOIN bills b ON b.id = bl.billId
     LEFT JOIN products p ON p.id = bl.productId WHERE ${lineRange} GROUP BY category ORDER BY amount DESC`, ...range);

  // Credit side is a snapshot as of now, not limited to the range.
  const customers = listCustomers(db, merchantId, now);
  const open = db.all<UdhaarRow>('SELECT * FROM udhaarEntries WHERE merchantId = ? AND remaining > 0', merchantId);
  const ageing = AGE_BUCKETS.map((bucket) => ({ bucket, amount: 0, entries: 0 }));
  for (const e of open) {
    const late = Math.floor((now.getTime() - e.dueAt) / DAY);
    const i = late <= 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : late <= 90 ? 3 : 4;
    ageing[i].amount += e.remaining;
    ageing[i].entries++;
  }
  const oldestLate = new Map<string, number>();
  for (const e of open) if (e.dueAt < now.getTime()) oldestLate.set(e.customerId, Math.max(oldestLate.get(e.customerId) ?? 0, Math.floor((now.getTime() - e.dueAt) / DAY)));
  const bands = { good: 0, watch: 0, risky: 0 };
  for (const c of customers) bands[c.credit.band]++;
  const outstanding = customers.reduce((s, c) => s + c.outstanding, 0);
  const interestDue = customers.reduce((s, c) => s + c.interestDue, 0);

  const products = db.all<{ price: number; stockQty: number }>('SELECT price, stockQty FROM products WHERE merchantId = ?', merchantId);
  const low = lowProducts(db, merchantId);
  const poolSavings = db.all<PoolShareRow>(
    `SELECT ps.* FROM poolShares ps JOIN pools p ON p.id = ps.poolId WHERE ps.merchantId = ? AND p.status NOT IN ('open','cancelled') AND p.updatedAt >= ? AND p.updatedAt < ?`,
    ...range).reduce((s, r) => s + (r.savedVsAlone ?? 0), 0);

  return {
    range: { ...p, generatedAt: now.getTime() },
    kpis: {
      sales: totals.sales, bills: totals.bills, avgBill: totals.bills ? Math.round(totals.sales / totals.bills) : 0,
      prevSales, salesChangePct: prevSales ? Math.round(((totals.sales - prevSales) / prevSales) * 100) : null,
      udhaarGiven: totals.udhaar, collected: pays.collected, interestCollected: pays.interest,
      collectionRatePct: totals.udhaar ? Math.round((pays.collected / totals.udhaar) * 100) : null,
      outstanding, interestDue, totalDue: outstanding + interestDue,
      activeCustomers: totals.active, newCustomers, customers: customers.length,
      stockValue: products.reduce((s, x) => s + Math.round(x.price * x.stockQty), 0), lowStockCount: low.length, poolSavings,
    },
    daily, weekly, weekday, hourly, topProducts, categories, ageing, bands,
    topDebtors: customers.filter((c) => c.totalDue > 0).sort((a, b) => b.totalDue - a.totalDue).slice(0, 10).map((c) => ({
      id: c.id, name: c.name, phone: c.phone, totalDue: c.totalDue, interestDue: c.interestDue, score: c.credit.score, band: c.credit.band,
      oldestLateDays: oldestLate.get(c.id) ?? 0,
    })),
    customers: customers.map((c) => ({ id: c.id, name: c.name, phone: c.phone, address: c.address, score: c.credit.score, band: c.credit.band,
      outstanding: c.outstanding, interestDue: c.interestDue, totalDue: c.totalDue, interestRateBps: c.interestRateBps, creditLimit: c.creditLimit })),
    lowStock: low.map((x) => ({ name: x.name, stockQty: x.stockQty, unit: x.unit, reorderLevel: x.reorderLevel })),
  };
}

export type Analytics = ReturnType<typeof analytics>;
