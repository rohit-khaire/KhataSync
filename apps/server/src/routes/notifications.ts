import { Router } from 'express';
import { merchantSettingsSchema, notificationJobs } from '@khatasync/shared';
import type { Deps } from '../deps';
import { h, parse, bad } from '../http';
import { actorId } from '../auth';
import type { MerchantRow, NotificationRow } from '../db/types';
import { runDuesReminders, runLowStockCheck, runSummary } from '../notify/jobs';
import { closeDuePools } from '../services/pools';
import { env } from '../env';
import { lowProducts } from '../services/inventory';
import { listCustomers } from '../services/customers';
import { listClaims } from '../services/claims';
import { listReminders } from '../services/reminders';
import { findNudge } from '../notify/nudge';
import { periodStats, istStartOfDay } from '../notify/stats';

export function notificationRoutes(deps: Deps) {
  const r = Router();
  r.get('/', h((req) => deps.db.all<NotificationRow & { customerName: string | null }>(
    `SELECT n.*, c.name AS customerName FROM notifications n LEFT JOIN customers c ON c.id = n.customerId
     WHERE n.merchantId = ? ORDER BY n.createdAt DESC LIMIT 100`, actorId(req))));

  r.post('/run/:job', h(async (req) => {
    const job = String(req.params.job);
    if (!(notificationJobs as readonly string[]).includes(job)) throw bad(`Unknown job ${job}`);
    const id = actorId(req);
    const count =
      job === 'dues' ? await runDuesReminders(deps, id, typeof req.body?.customerId === 'string' ? req.body.customerId : undefined) :
      job === 'lowstock' ? await runLowStockCheck(deps, id) :
      job === 'weekly' ? await runSummary(deps, 'weekly', id) :
      job === 'monthly' ? await runSummary(deps, 'monthly', id) :
      closeDuePools(deps);
    return { job, count };
  }));
  return r;
}


export function meRoutes(deps: Deps) {
  const r = Router();
  r.get('/telegram', h((req) => {
    const m = deps.db.get<MerchantRow>('SELECT * FROM merchants WHERE id = ?', actorId(req))!;
    return { linked: !!m.telegramChatId, link: `https://t.me/${env.merchantBotUsername}?start=m_${m.telegramLinkToken}`, bot: env.merchantBotUsername };
  }));
  r.patch('/settings', h((req) => {
    const body = parse(merchantSettingsSchema, req.body);
    const m = deps.db.get<MerchantRow>('SELECT * FROM merchants WHERE id = ?', actorId(req))!;
    deps.db.run('UPDATE merchants SET upiId = ?, scoreThreshold = ?, contactPhone = ? WHERE id = ?',
      body.upiId ?? m.upiId, body.scoreThreshold ?? m.scoreThreshold, body.contactPhone ?? m.contactPhone, m.id);
    return { ok: true };
  }));
  return r;
}

export function homeRoutes(deps: Deps) {
  const r = Router();
  r.get('/', h((req) => {
    const id = actorId(req);
    const now = deps.now().getTime();
    const today = periodStats(deps, id, istStartOfDay(deps.now()), now);
    const week = periodStats(deps, id, now - 7 * 86_400_000, now);
    const daily = deps.db.all<{ day: string; sales: number }>(
      `SELECT strftime('%Y-%m-%d', createdAt / 1000 + 19800, 'unixepoch') AS day, SUM(total) AS sales FROM bills
       WHERE merchantId = ? AND createdAt >= ? GROUP BY day ORDER BY day`, id, now - 14 * 86_400_000);
    const customers = listCustomers(deps.db, id, deps.now());
    return {
      today: { sales: today.sales, bills: today.bills, udhaarGiven: today.udhaarGiven, collected: today.collected },
      week: { sales: week.sales, previousSales: week.previousSales, topItems: week.topItems, poolSavings: week.poolSavings },
      daily,
      totalOutstanding: customers.reduce((s, c) => s + c.totalDue, 0),
      lowStock: lowProducts(deps.db, id).map((p) => ({ ...p, nudge: findNudge(deps, id, p.id) })),
      riskyCustomers: customers.filter((c) => c.credit.band === 'risky').slice(0, 5),
      pendingClaims: listClaims(deps, id),
      pendingReminders: listReminders(deps, id, 'pending'),
    };
  }));
  return r;
}
