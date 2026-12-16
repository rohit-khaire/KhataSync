import { describe, it, expect } from 'vitest';
import { accruedInterest, allocateWithInterest, suggestInterestRate, MAX_INTEREST_BPS } from '../src/interest';

const DAY = 86_400_000;
const due = new Date('2026-11-01T00:00:00Z').getTime();

describe('accruedInterest', () => {
  const entry = { remaining: 100_000, dueAt: due, interestAccrued: 0, interestFrom: null };

  it('is zero before the due date', () => {
    expect(accruedInterest(entry, 200, new Date(due - 5 * DAY))).toBe(0);
  });
  it('is zero at a zero rate', () => {
    expect(accruedInterest(entry, 0, new Date(due + 60 * DAY))).toBe(0);
  });
  it('accrues simple monthly interest on the unpaid amount after the due date, by whole days', () => {
    // ₹1,000 at 2% a month for 15 days = ₹10
    expect(accruedInterest(entry, 200, new Date(due + 15 * DAY + 3_600_000))).toBe(1_000);
  });
  it('adds new accrual from interestFrom on top of what was already locked in', () => {
    const locked = { remaining: 50_000, dueAt: due, interestAccrued: 1_000, interestFrom: due + 15 * DAY };
    // ₹500 at 2% for 30 more days = ₹10, plus ₹10 locked
    expect(accruedInterest(locked, 200, new Date(due + 45 * DAY))).toBe(2_000);
  });
  it('accrues nothing on a fully repaid entry', () => {
    expect(accruedInterest({ ...entry, remaining: 0, interestAccrued: 700 }, 200, new Date(due + 90 * DAY))).toBe(700);
  });
});

describe('allocateWithInterest', () => {
  it('pays each entry interest first, then principal, oldest entry first', () => {
    const open = [{ id: 'a', remaining: 50_000, interestDue: 1_000 }, { id: 'b', remaining: 30_000, interestDue: 0 }];
    expect(allocateWithInterest(open, 60_000)).toEqual([
      { id: 'a', interest: 1_000, principal: 50_000 },
      { id: 'b', interest: 0, principal: 9_000 },
    ]);
  });
  it('lets a part payment cover only interest', () => {
    expect(allocateWithInterest([{ id: 'a', remaining: 50_000, interestDue: 1_000 }], 400))
      .toEqual([{ id: 'a', interest: 400, principal: 0 }]);
  });
  it('rejects paying more than principal plus interest', () => {
    expect(() => allocateWithInterest([{ id: 'a', remaining: 500, interestDue: 10 }], 511)).toThrow(RangeError);
  });
  it('rejects non-positive amounts', () => {
    expect(() => allocateWithInterest([{ id: 'a', remaining: 500, interestDue: 0 }], 0)).toThrow(RangeError);
  });
});

describe('suggestInterestRate', () => {
  it('suggests nothing for a customer with no repayment history', () => {
    expect(suggestInterestRate({ score: 650, band: 'watch', hasHistory: false }).rateBps).toBe(0);
  });
  it('suggests 0% for excellent payers', () => {
    expect(suggestInterestRate({ score: 780, band: 'good', hasHistory: true }).rateBps).toBe(0);
  });
  it('suggests 1% for good, 1.5% for watch and 2% for risky', () => {
    expect(suggestInterestRate({ score: 720, band: 'good', hasHistory: true }).rateBps).toBe(100);
    expect(suggestInterestRate({ score: 640, band: 'watch', hasHistory: true }).rateBps).toBe(150);
    expect(suggestInterestRate({ score: 420, band: 'risky', hasHistory: true }).rateBps).toBe(200);
  });
  it('gives a reason and never exceeds the cap', () => {
    const s = suggestInterestRate({ score: 310, band: 'risky', hasHistory: true });
    expect(s.reason).toMatch(/score 310/i);
    expect(s.rateBps).toBeLessThanOrEqual(MAX_INTEREST_BPS);
  });
});
