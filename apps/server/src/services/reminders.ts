import QRCode from 'qrcode';
import { rupees, type ReminderFilter, type VoiceLang } from '@khatasync/shared';
import type { Deps } from '../deps';
import { newId } from '../db/client';
import type { CustomerRow, MerchantRow, NotificationRow, ReminderDraftRow, UdhaarRow } from '../db/types';
import { bad, notFound } from '../http';
import { notify } from '../notify';
import { getCustomerCredit } from './customers';

const DAY = 86_400_000;

export const upiLink = (m: MerchantRow, amountPaise: number) =>
  `upi://pay?pa=${encodeURIComponent(m.upiId)}&pn=${encodeURIComponent(m.name)}&am=${(amountPaise / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent('Udhaar payment')}`;

export interface ReminderDetails {
  totalDue: number;
  interestDue: number;
  overdueAmount: number;
  oldestLateDays: number;
  dueSoon: boolean;
  link: string;
}

/** Compute live due/overdue details for one customer, or null if nothing is owed. */
export function customerDueSummary(deps: Deps, m: MerchantRow, c: CustomerRow): ReminderDetails | null {
  const now = deps.now();
  const t = now.getTime();
  const open = deps.db.all<UdhaarRow>('SELECT * FROM udhaarEntries WHERE customerId = ? AND remaining > 0', c.id);
  if (!open.length) return null;
  const cr = getCustomerCredit(deps.db, c.id, now);
  if (!cr || cr.totalDue <= 0) return null;
  const overdue = open.filter((e) => e.dueAt < t);
  const overdueAmount = overdue.reduce((s, e) => s + e.remaining, 0);
  const oldestLateDays = overdue.length ? Math.floor((t - Math.min(...overdue.map((e) => e.dueAt))) / DAY) : 0;
  const dueSoon = open.some((e) => e.dueAt <= t + 3 * DAY);
  return {
    totalDue: cr.totalDue,
    interestDue: cr.interestDue,
    overdueAmount,
    oldestLateDays,
    dueSoon,
    link: upiLink(m, cr.totalDue),
  };
}

/** Build a localized, polite payment reminder message in English, Hindi, Marathi, or Hinglish. */
export function buildReminderMessage(opts: {
  merchant: MerchantRow;
  customer: CustomerRow;
  summary: ReminderDetails;
  lang?: VoiceLang;
  customNote?: string;
}): string {
  const { merchant: m, customer: c, summary: s, lang = 'hinglish', customNote } = opts;
  const first = c.name.split(' ')[0];
  const note = customNote?.trim() ? `\n${customNote.trim()}` : '';

  if (lang === 'en') {
    return [
      `🙏 Hello ${first},`,
      `Your udhaar balance at ${m.name} is ${rupees(s.totalDue)}.`,
      s.interestDue > 0 ? `(Includes ${rupees(s.interestDue)} interest.)` : null,
      s.overdueAmount > 0
        ? `⚠️ ${rupees(s.overdueAmount)} is overdue by ${s.oldestLateDays} day${s.oldestLateDays === 1 ? '' : 's'}.`
        : s.dueSoon ? `📅 Payment is due within the next 3 days.` : null,
      customNote?.trim() ? `📝 ${customNote.trim()}` : null,
      ``,
      `Pay via UPI (scan QR) — UPI ID: ${m.upiId}`,
      s.link,
      ``,
      `Want to pay a smaller amount? Tap "Kam amount" below or reply with an amount like 500.`,
      `Send /balance to check your balance.`,
    ].filter((l): l is string => l !== null).join('\n');
  }

  if (lang === 'hi') {
    return [
      `🙏 नमस्ते ${first} जी,`,
      `${m.name} में आपका ${rupees(s.totalDue)} उधार बाकी है।`,
      s.interestDue > 0 ? `(इसमें ${rupees(s.interestDue)} ब्याज शामिल है।)` : null,
      s.overdueAmount > 0
        ? `⚠️ ${rupees(s.overdueAmount)} की तारीख़ ${s.oldestLateDays} दिन पहले निकल चुकी है।`
        : s.dueSoon ? `📅 अगले 3 दिनों में भुगतान की तारीख़ है।` : null,
      customNote?.trim() ? `📝 ${customNote.trim()}` : null,
      ``,
      `UPI से भुगतान करें (QR स्कैन करें) — UPI ID: ${m.upiId}`,
      s.link,
      ``,
      `पूरा नहीं दे सकते? नीचे बटन दबाएँ या सिर्फ़ राशि भेजें, जैसे 500।`,
      `बाकी देखने के लिए /balance भेजें।`,
    ].filter((l): l is string => l !== null).join('\n');
  }

  if (lang === 'mr') {
    return [
      `🙏 नमस्कार ${first} जी,`,
      `${m.name} मध्ये तुमची ${rupees(s.totalDue)} उधारी बाकी आहे.`,
      s.interestDue > 0 ? `(यामध्ये ${rupees(s.interestDue)} व्याज समाविष्ट आहे.)` : null,
      s.overdueAmount > 0
        ? `⚠️ ${rupees(s.overdueAmount)} ची मुदत ${s.oldestLateDays} दिवसांपूर्वी संपली आहे.`
        : s.dueSoon ? `📅 पुढील 3 दिवसांत देय तारीख आहे.` : null,
      customNote?.trim() ? `📝 ${customNote.trim()}` : null,
      ``,
      `UPI द्वारे भरा (QR स्कॅन करा) — UPI ID: ${m.upiId}`,
      s.link,
      ``,
      `पूर्ण रक्कम देऊ शकत नसाल तर फक्त रक्कम पाठवा, जसे की 500.`,
      `बाकी पाहण्यासाठी /balance पाठवा.`,
    ].filter((l): l is string => l !== null).join('\n');
  }

  // Default: Hinglish
  return [
    `🙏 Namaste ${first} ji,`,
    `${m.name} mein aapka ${rupees(s.totalDue)} udhaar baaki hai.`,
    s.interestDue > 0 ? `(Isme ${rupees(s.interestDue)} interest shaamil hai.)` : null,
    s.overdueAmount > 0
      ? `⚠️ ${rupees(s.overdueAmount)} ki due date ${s.oldestLateDays} din pehle nikal chuki hai.`
      : s.dueSoon ? `📅 Agle 3 din mein due hai.` : null,
    note ? note.trim() : null,
    ``,
    `UPI se pay karein (QR scan karein) — UPI ID: ${m.upiId}`,
    s.link,
    ``,
    `Pura nahi de sakte? Neeche "Kam amount" dabaiye ya sirf amount bhejiye, jaise 500.`,
    `Balance dekhne ke liye /balance bhejein.`,
  ].filter((l): l is string => l !== null).join('\n');
}

export function reminderButtons(customerId: string, totalDue: number) {
  return [
    [{ text: `✅ Pura ${rupees(totalDue)} de diya`, data: `paid:${customerId}:${totalDue}` }],
    [{ text: '✏️ Kam amount dena hai', data: `amt:${customerId}` }],
  ];
}

export interface ReminderDraftView extends ReminderDraftRow {
  customerName: string;
  phone: string | null;
  telegramLinked: boolean;
}

const selectDraftView = (deps: Deps, id: string) =>
  deps.db.get<ReminderDraftView>(
    `SELECT r.*, c.name AS customerName, c.phone AS phone, (c.telegramChatId IS NOT NULL) AS telegramLinked
     FROM reminderDrafts r JOIN customers c ON c.id = r.customerId WHERE r.id = ?`, id,
  );

function normalizeView(row: ReminderDraftView): ReminderDraftView {
  return { ...row, telegramLinked: Boolean(row.telegramLinked) };
}

export function listReminders(
  deps: Deps,
  merchantId: string,
  status: 'pending' | 'approved' | 'rejected' | 'all' = 'pending',
  sessionId?: string,
): ReminderDraftView[] {
  const clauses = ['r.merchantId = ?'];
  const params: (string | number)[] = [merchantId];
  if (status !== 'all') { clauses.push('r.status = ?'); params.push(status); }
  if (sessionId) { clauses.push('(r.sessionId = ? OR r.sessionId IS NULL)'); params.push(sessionId); }
  const rows = deps.db.all<ReminderDraftView>(
    `SELECT r.*, c.name AS customerName, c.phone AS phone, (c.telegramChatId IS NOT NULL) AS telegramLinked
     FROM reminderDrafts r JOIN customers c ON c.id = r.customerId
     WHERE ${clauses.join(' AND ')} ORDER BY r.createdAt DESC LIMIT 50`,
    ...params,
  );
  return rows.map(normalizeView);
}

/**
 * Prepare payment reminder draft(s) without sending anything.
 * Merchant must explicitly approve before Telegram / notification delivery occurs.
 */
export function prepareReminders(
  deps: Deps,
  merchantId: string,
  opts: { customerId?: string; lang?: VoiceLang; filter?: ReminderFilter; customNote?: string; sessionId?: string } = {},
): ReminderDraftView[] {
  const { db } = deps;
  const m = db.get<MerchantRow>('SELECT * FROM merchants WHERE id = ?', merchantId);
  if (!m) throw notFound('Merchant not found');

  const lang = opts.lang ?? 'hinglish';
  const filter = opts.filter ?? 'due';
  const customers = opts.customerId
    ? db.all<CustomerRow>('SELECT * FROM customers WHERE merchantId = ? AND id = ?', merchantId, opts.customerId)
    : db.all<CustomerRow>('SELECT * FROM customers WHERE merchantId = ?', merchantId);

  if (opts.customerId && !customers.length) throw notFound('Customer not found');

  const prepared: ReminderDraftView[] = [];
  const nowMs = deps.now().getTime();

  for (const c of customers) {
    const summary = customerDueSummary(deps, m, c);
    if (!summary) {
      if (opts.customerId) throw bad(`${c.name} has no unpaid udhaar right now.`);
      continue;
    }
    if (!opts.customerId) {
      if (filter === 'overdue' && summary.overdueAmount <= 0) continue;
      if (filter === 'due' && !summary.dueSoon && summary.overdueAmount <= 0) continue;
    }

    const message = buildReminderMessage({ merchant: m, customer: c, summary, lang, customNote: opts.customNote });
    const existing = db.get<ReminderDraftRow>(
      "SELECT * FROM reminderDrafts WHERE merchantId = ? AND customerId = ? AND status = 'pending'",
      merchantId, c.id,
    );

    if (existing) {
      db.run(
        `UPDATE reminderDrafts SET sessionId = COALESCE(?, sessionId), lang = ?, totalDue = ?, interestDue = ?,
         overdueAmount = ?, oldestLateDays = ?, message = ?, upiLink = ?, createdAt = ? WHERE id = ?`,
        opts.sessionId ?? null, lang, summary.totalDue, summary.interestDue,
        summary.overdueAmount, summary.oldestLateDays, message, summary.link, nowMs, existing.id,
      );
      prepared.push(normalizeView(selectDraftView(deps, existing.id)!));
    } else {
      const id = newId('rem');
      db.insert('reminderDrafts', {
        id, merchantId, customerId: c.id, sessionId: opts.sessionId ?? null, lang,
        totalDue: summary.totalDue, interestDue: summary.interestDue,
        overdueAmount: summary.overdueAmount, oldestLateDays: summary.oldestLateDays,
        message, upiLink: summary.link, status: 'pending', createdAt: nowMs,
      });
      prepared.push(normalizeView(selectDraftView(deps, id)!));
    }
  }

  return prepared;
}

function pendingDraft(deps: Deps, merchantId: string, id: string): ReminderDraftRow {
  const row = deps.db.get<ReminderDraftRow>('SELECT * FROM reminderDrafts WHERE id = ? AND merchantId = ?', id, merchantId);
  if (!row) throw notFound('Prepared reminder not found');
  if (row.status !== 'pending') throw bad(`Reminder was already ${row.status}`);
  return row;
}

export function updateReminder(deps: Deps, merchantId: string, id: string, message: string): ReminderDraftView {
  const row = pendingDraft(deps, merchantId, id);
  deps.db.run('UPDATE reminderDrafts SET message = ? WHERE id = ?', message.trim(), row.id);
  return normalizeView(selectDraftView(deps, row.id)!);
}

export async function approveReminder(
  deps: Deps,
  merchantId: string,
  id: string,
): Promise<{ reminder: ReminderDraftView; notification: NotificationRow | null }> {
  const row = pendingDraft(deps, merchantId, id);
  const photo = await QRCode.toBuffer(row.upiLink, { width: 360, margin: 2 });
  const notification = await notify(deps, {
    audience: 'customer',
    merchantId,
    customerId: row.customerId,
    kind: 'dues_reminder',
    text: row.message,
    photo,
    buttons: reminderButtons(row.customerId, row.totalDue),
  });
  deps.db.run(
    "UPDATE reminderDrafts SET status = 'approved', resolvedAt = ?, notificationId = ? WHERE id = ?",
    deps.now().getTime(), notification?.id ?? null, row.id,
  );
  return { reminder: normalizeView(selectDraftView(deps, row.id)!), notification };
}

export async function approveRemindersBatch(deps: Deps, merchantId: string, ids: string[]) {
  const results: { id: string; status: 'approved' | 'error'; delivery?: string; error?: string }[] = [];
  let approvedCount = 0;
  for (const id of ids) {
    try {
      const { notification } = await approveReminder(deps, merchantId, id);
      approvedCount++;
      results.push({ id, status: 'approved', delivery: notification?.status ?? 'logged' });
    } catch (e) {
      results.push({ id, status: 'error', error: (e as Error).message });
    }
  }
  return { approvedCount, results };
}

export function rejectReminder(deps: Deps, merchantId: string, id: string): ReminderDraftView {
  const row = pendingDraft(deps, merchantId, id);
  deps.db.run("UPDATE reminderDrafts SET status = 'rejected', resolvedAt = ? WHERE id = ?", deps.now().getTime(), row.id);
  return normalizeView(selectDraftView(deps, row.id)!);
}
