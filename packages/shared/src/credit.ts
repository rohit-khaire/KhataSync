import { rupees } from './money';

export interface CreditEntry {
  amount: number;
  takenAt: Date;
  dueAt: Date;
  settledAt: Date | null;
  /** Unpaid part of this entry; defaults to amount when unsettled. */
  remaining?: number;
}

export interface CreditInput {
  entries: CreditEntry[];
  outstanding: number;
  creditLimit: number;
  threshold: number;
  now: Date;
}

export type CreditBand = 'good' | 'watch' | 'risky';

export interface CreditResult {
  score: number;
  band: CreditBand;
  reasons: string[];
}

const DAY = 86_400_000;
const BASE = 650;
export const SCORE_MIN = 300;
export const SCORE_MAX = 900;
export const DEFAULT_THRESHOLD = 600;

interface Factor { delta: number; reason: string | null; pinned?: boolean }

export function creditScore(input: CreditInput): CreditResult {
  const { entries, outstanding, creditLimit, threshold, now } = input;
  const t = now.getTime();
  const factors: Factor[] = [];

  // On-time ratio over entries with a known outcome: settled, or unsettled and already past due (= late).
  const resolved = entries.filter((e) => e.settledAt || e.dueAt.getTime() < t);
  if (resolved.length > 0) {
    const onTime = resolved.filter((e) => e.settledAt && e.settledAt.getTime() <= e.dueAt.getTime()).length;
    const ratio = onTime / resolved.length;
    const delta = (ratio - 0.5) * 300;
    factors.push({
      delta,
      reason: delta >= 0
        ? `Paid ${Math.round(ratio * 100)}% of udhaar on time`
        : `Only ${Math.round(ratio * 100)}% of udhaar paid on time`,
    });
  }

  // Current overdue: the open entry that is most overdue.
  const overdue = entries
    .filter((e) => !e.settledAt && e.dueAt.getTime() < t)
    .map((e) => ({ e, days: Math.floor((t - e.dueAt.getTime()) / DAY) }));
  if (overdue.length > 0) {
    const maxDays = Math.max(...overdue.map((o) => o.days));
    const overdueAmount = outstandingOverdue(entries, t);
    factors.push({
      delta: -Math.min(200, maxDays * 3),
      reason: `${rupees(overdueAmount)} overdue ${maxDays} days`,
      pinned: true,
    });
  }

  // Utilisation.
  const util = creditLimit > 0 ? outstanding / creditLimit : 0;
  if (util > 0.8) factors.push({ delta: -80, reason: `Using ${Math.round(util * 100)}% of credit limit` });
  else if (util > 0.5) factors.push({ delta: -40, reason: `Using ${Math.round(util * 100)}% of credit limit` });
  else if (util < 0.2) factors.push({ delta: 20, reason: null });

  // Tenure.
  if (entries.length > 0) {
    const first = Math.min(...entries.map((e) => e.takenAt.getTime()));
    const days = (t - first) / DAY;
    const delta = Math.min(60, days / 6);
    factors.push({ delta, reason: days >= 90 ? `Customer for ${Math.round(days / 30)} months` : null });
  }

  // Recent misses: entries whose due date fell in the last 60 days and were (or are) late.
  const recentMisses = entries.filter((e) => {
    const due = e.dueAt.getTime();
    if (due >= t || t - due > 60 * DAY) return false;
    return !e.settledAt || e.settledAt.getTime() > due;
  }).length;
  if (recentMisses > 0) {
    factors.push({
      delta: -Math.min(100, recentMisses * 25),
      reason: `Missed ${recentMisses} due date${recentMisses > 1 ? 's' : ''} in last 60 days`,
    });
  }

  const raw = BASE + factors.reduce((s, f) => s + f.delta, 0);
  const score = Math.round(Math.min(SCORE_MAX, Math.max(SCORE_MIN, raw)));
  const band: CreditBand = score >= 700 ? 'good' : score >= threshold ? 'watch' : 'risky';

  const reasons = factors
    .filter((f): f is Factor & { reason: string } => f.reason !== null)
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || Math.abs(b.delta) - Math.abs(a.delta))
    .map((f) => f.reason);
  if (reasons.length === 0) reasons.push('New customer, no repayment history yet');

  return { score, band, reasons };
}

function outstandingOverdue(entries: CreditEntry[], t: number): number {
  return entries
    .filter((e) => !e.settledAt && e.dueAt.getTime() < t)
    .reduce((s, e) => s + (e.remaining ?? e.amount), 0);
}
