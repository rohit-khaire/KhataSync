import type { Deps } from '../deps';
import type { PoolShareRow } from '../db/types';
import { listCustomers } from '../services/customers';
import { lowProducts } from '../services/inventory';

export interface PeriodStats {
  from: number; to: number;
  sales: number; bills: number; udhaarGiven: number; collected: number;
  topItems: { name: string; qty: number; amount: number }[];
  riskyCustomers: { name: string; outstanding: number; score: number }[];
  totalOutstanding: number; lowStock: string[]; poolSavings: number;
  previousSales: number;
}

export function periodStats(deps: Deps, merchantId: string, from: number, to: number): PeriodStats {
  const { db } = deps;
  const s = db.get<{ sales: number; bills: number; udhaar: number }>(
    `SELECT COALESCE(SUM(total),0) sales, COUNT(*) bills, COALESCE(SUM(CASE WHEN paymentMode='udhaar' THEN total ELSE 0 END),0) udhaar
     FROM bills WHERE merchantId = ? AND createdAt >= ? AND createdAt < ?`, merchantId, from, to)!;
  const prev = db.get<{ sales: number }>('SELECT COALESCE(SUM(total),0) sales FROM bills WHERE merchantId = ? AND createdAt >= ? AND createdAt < ?',
    merchantId, from - (to - from), from)!;
  const collected = db.get<{ v: number }>('SELECT COALESCE(SUM(amount),0) v FROM payments WHERE merchantId = ? AND createdAt >= ? AND createdAt < ?', merchantId, from, to)!.v;
  const topItems = db.all<{ name: string; qty: number; amount: number }>(
    `SELECT bl.name, SUM(bl.qty) qty, SUM(bl.qty * bl.unitPrice) amount FROM billLines bl JOIN bills b ON b.id = bl.billId
     WHERE b.merchantId = ? AND b.createdAt >= ? AND b.createdAt < ? GROUP BY bl.name ORDER BY amount DESC LIMIT 3`, merchantId, from, to);
  const customers = listCustomers(db, merchantId, deps.now());
  const poolSavings = db.all<PoolShareRow>(
    `SELECT ps.* FROM poolShares ps JOIN pools p ON p.id = ps.poolId WHERE ps.merchantId = ? AND p.status != 'open' AND p.status != 'cancelled' AND p.updatedAt >= ?`,
    merchantId, from).reduce((sum, r) => sum + (r.savedVsAlone ?? 0), 0);
  return {
    from, to, sales: s.sales, bills: s.bills, udhaarGiven: s.udhaar, collected, topItems,
    riskyCustomers: customers.filter((c) => c.credit.band === 'risky').map((c) => ({ name: c.name, outstanding: c.outstanding, score: c.credit.score })),
    totalOutstanding: customers.reduce((sum, c) => sum + c.outstanding, 0),
    lowStock: lowProducts(db, merchantId).map((p) => p.name),
    poolSavings, previousSales: prev.sales,
  };
}

/** Start of today in IST, as epoch ms. */
export function istStartOfDay(now: Date): number {
  const ist = new Date(now.getTime() + 5.5 * 3_600_000);
  ist.setUTCHours(0, 0, 0, 0);
  return ist.getTime() - 5.5 * 3_600_000;
}
