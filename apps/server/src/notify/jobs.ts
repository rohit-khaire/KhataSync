import QRCode from 'qrcode';
import { rupees } from '@khatasync/shared';
import type { Deps } from '../deps';
import type { CustomerRow, MerchantRow } from '../db/types';
import { notify, istDay } from './index';
import { findNudge } from './nudge';
import { periodStats, type PeriodStats } from './stats';
import { lowProducts } from '../services/inventory';
import { buildReminderMessage, customerDueSummary, reminderButtons, upiLink } from '../services/reminders';

const DAY = 86_400_000;

export { upiLink };

const merchantsFor = (deps: Deps, merchantId?: string) =>
  merchantId
    ? deps.db.all<MerchantRow>('SELECT * FROM merchants WHERE id = ?', merchantId)
    : deps.db.all<MerchantRow>('SELECT * FROM merchants');

/** Daily: remind customers with overdue or due-within-3-days udhaar. Returns how many reminders were created. */
export async function runDuesReminders(deps: Deps, merchantId?: string, customerId?: string): Promise<number> {
  const now = deps.now();
  let count = 0;
  for (const m of merchantsFor(deps, merchantId)) {
    const customers = customerId
      ? deps.db.all<CustomerRow>('SELECT * FROM customers WHERE merchantId = ? AND id = ?', m.id, customerId)
      : deps.db.all<CustomerRow>('SELECT * FROM customers WHERE merchantId = ?', m.id);
    for (const c of customers) {
      const summary = customerDueSummary(deps, m, c);
      if (!summary || (!summary.dueSoon && summary.overdueAmount <= 0)) continue;
      const text = buildReminderMessage({ merchant: m, customer: c, summary, lang: 'hinglish' });
      const photo = await QRCode.toBuffer(summary.link, { width: 360, margin: 2 });
      const row = await notify(deps, {
        audience: 'customer', merchantId: m.id, customerId: c.id, kind: 'dues_reminder', text, photo,
        buttons: reminderButtons(c.id, summary.totalDue),
        dedupeKey: `dues:${c.id}:${istDay(now)}`,
      });
      if (row) count++;
    }
  }
  return count;
}

/** Alert merchants about items at or below reorder level, once per item per day, with a pool nudge when one fits. */
export async function runLowStockCheck(deps: Deps, merchantId?: string, productIds?: string[]): Promise<number> {
  let count = 0;
  for (const m of merchantsFor(deps, merchantId)) {
    for (const p of lowProducts(deps.db, m.id)) {
      if (productIds && !productIds.includes(p.id)) continue;
      const nudge = findNudge(deps, m.id, p.id);
      const text = [`📦 Stock kam hai: ${p.name} — sirf ${p.stockQty} ${p.unit} bacha (reorder level ${p.reorderLevel}).`,
        nudge ? `💡 ${nudge.text}` : `Supplier se order karne ka time hai.`].join('\n');
      const row = await notify(deps, { audience: 'merchant', merchantId: m.id, kind: 'low_stock', text, dedupeKey: `low:${p.id}:${istDay(deps.now())}` });
      if (row) count++;
    }
  }
  return count;
}

function templateSummary(label: string, m: MerchantRow, s: PeriodStats) {
  const change = s.previousSales ? Math.round(((s.sales - s.previousSales) / s.previousSales) * 100) : 0;
  return [
    `📊 ${m.name} — ${label} report`,
    `Sales ${rupees(s.sales)} (${s.bills} bills, ${change >= 0 ? '+' : ''}${change}% vs pichla period)`,
    `Udhaar diya ${rupees(s.udhaarGiven)} · Wapas aaya ${rupees(s.collected)} · Kul baaki ${rupees(s.totalOutstanding)}`,
    s.topItems.length ? `Top items: ${s.topItems.map((i) => i.name).join(', ')}` : '',
    s.riskyCustomers.length ? `⚠️ Risky: ${s.riskyCustomers.map((c) => `${c.name} (${rupees(c.outstanding)})`).join(', ')}` : '',
    s.lowStock.length ? `📦 Kam stock: ${s.lowStock.join(', ')}` : '',
    s.poolSavings ? `🤝 Pool se bachat: ${rupees(s.poolSavings)}` : '',
  ].filter(Boolean).join('\n');
}

/** Weekly / monthly AI summary for one merchant or all. Groq writes it; a template is used if Groq fails. */
export async function runSummary(deps: Deps, period: 'weekly' | 'monthly', merchantId?: string): Promise<number> {
  const to = deps.now().getTime();
  const from = to - (period === 'weekly' ? 7 : 30) * DAY;
  const label = period === 'weekly' ? 'Weekly' : 'Monthly';
  let count = 0;
  for (const m of merchantsFor(deps, merchantId)) {
    const s = periodStats(deps, m.id, from, to);
    const facts = templateSummary(label, m, s);
    let text = facts;
    try {
      const turn = await deps.ai.llm([
        { role: 'system', content: 'You are a friendly business advisor for a small Indian kirana shop. Write in Hinglish (Roman script). Use ONLY the numbers given; never invent numbers. Keep it under 900 characters, use a few emojis, short lines, no markdown symbols like ** or #.' },
        { role: 'user', content: `Write the ${label.toLowerCase()} report for ${m.ownerName} (${m.name}). Start with a one-line headline, then the key numbers, then exactly 2 practical suggestions (e.g. who to remind about udhaar, what to restock, whether to join a pool).\n\nFacts:\n${facts}` },
      ]);
      if (turn.content?.trim()) text = turn.content.trim();
    } catch (e) {
      console.warn(`[summary] model failed, using template: ${(e as Error).message}`);
    }
    await notify(deps, { audience: 'merchant', merchantId: m.id, kind: `${period}_summary`, text });
    count++;
  }
  return count;
}

/** A UPI QR for exactly `amount`, with an "I've paid" button that becomes a Payment Claim. */
export async function payQrMessage(m: MerchantRow, c: CustomerRow, amount: number) {
  const link = upiLink(m, amount);
  return {
    text: [`${m.name} ko ${rupees(amount)} bhejne ke liye QR scan karein.`, `UPI ID: ${m.upiId}`, link, ``, `Pay karne ke baad neeche button dabaiye.`].join('\n'),
    photo: await QRCode.toBuffer(link, { width: 360, margin: 2 }),
    buttons: [[{ text: `✅ Maine ${rupees(amount)} pay kar diye`, data: `paid:${c.id}:${amount}` }]],
  };
}
