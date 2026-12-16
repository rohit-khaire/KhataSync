import type { CreditBand } from './credit';

const DAY = 86_400_000;

/** Rates are monthly, in basis points: 150 = 1.5% a month. */
export const MAX_INTEREST_BPS = 500;

export interface InterestEntry {
  remaining: number;
  dueAt: number;
  /** Interest already locked in (at the last payment or rate change). */
  interestAccrued: number;
  /** When the locked amount was last brought up to date; null = never, so accrual starts at dueAt. */
  interestFrom: number | null;
}

/**
 * Total interest an entry has earned up to `now`: simple interest on the unpaid amount,
 * only after the due date, counted in whole days (30 days = one month).
 */
export function accruedInterest(e: InterestEntry, rateBps: number, now: Date): number {
  const from = Math.max(e.interestFrom ?? e.dueAt, e.dueAt);
  const days = Math.floor((now.getTime() - from) / DAY);
  if (days <= 0 || rateBps <= 0 || e.remaining <= 0) return e.interestAccrued;
  return e.interestAccrued + Math.round((e.remaining * rateBps * days) / (10_000 * 30));
}

/** Split a payment across open entries, oldest first; each entry's interest is paid before its principal. */
export function allocateWithInterest(
  open: { id: string; remaining: number; interestDue: number }[],
  amount: number,
): { id: string; interest: number; principal: number }[] {
  if (!(amount > 0)) throw new RangeError('Payment must be more than zero');
  const owed = open.reduce((s, e) => s + e.remaining + e.interestDue, 0);
  if (amount > owed) throw new RangeError('Payment exceeds what is owed, including interest');
  const out: { id: string; interest: number; principal: number }[] = [];
  let left = amount;
  for (const e of open) {
    if (left <= 0) break;
    const interest = Math.min(e.interestDue, left);
    left -= interest;
    const principal = Math.min(e.remaining, left);
    left -= principal;
    if (interest > 0 || principal > 0) out.push({ id: e.id, interest, principal });
  }
  return out;
}

/** Rule-based starting point the merchant can accept or change. Default for everyone is 0%. */
export function suggestInterestRate(input: { score: number; band: CreditBand; hasHistory: boolean }): { rateBps: number; reason: string } {
  const { score, band, hasHistory } = input;
  if (!hasHistory) return { rateBps: 0, reason: 'New customer, no repayment history yet: no interest suggested' };
  if (score >= 750) return { rateBps: 0, reason: `Score ${score}: pays on time, no interest suggested` };
  if (band === 'good') return { rateBps: 100, reason: `Score ${score}: mostly on time, 1% a month after the due date` };
  if (band === 'watch') return { rateBps: 150, reason: `Score ${score}: often late, 1.5% a month after the due date` };
  return { rateBps: 200, reason: `Score ${score}: risky, 2% a month after the due date` };
}

export const formatRate = (bps: number) => `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : bps % 50 === 0 ? 1 : 2)}%`;
