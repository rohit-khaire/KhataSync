/** Allocate a payment across open udhaar entries, oldest first. */
export function allocatePayment(
  open: { id: string; remaining: number }[],
  amount: number,
): { id: string; applied: number }[] {
  if (!(amount > 0)) throw new RangeError('Payment must be more than zero');
  const owed = open.reduce((s, e) => s + e.remaining, 0);
  if (amount > owed) throw new RangeError(`Payment exceeds outstanding balance`);
  const out: { id: string; applied: number }[] = [];
  let left = amount;
  for (const e of open) {
    if (left <= 0) break;
    const applied = Math.min(e.remaining, left);
    if (applied > 0) out.push({ id: e.id, applied });
    left -= applied;
  }
  return out;
}

export const DEFAULT_CREDIT_LIMIT = 500_000; // ₹5,000 in paise
export const DEFAULT_DUE_DAYS = 30;
