import { describe, it, expect } from 'vitest';
import { creditScore } from '../src/credit';

const DAY = 86_400_000;
const now = new Date('2026-11-29T10:00:00+05:30');
const daysAgo = (d: number) => new Date(now.getTime() - d * DAY);

describe('creditScore', () => {
  it('new customer with no history and no balance is 670 (watch)', () => {
    const r = creditScore({ entries: [], outstanding: 0, creditLimit: 500000, threshold: 600, now });
    expect(r.score).toBe(670);
    expect(r.band).toBe('watch');
  });

  it('perfect on-time history over 180 days scores >= 820 and is good', () => {
    const entries = Array.from({ length: 10 }, (_, i) => ({
      amount: 50000,
      takenAt: daysAgo(180 - i * 15),
      dueAt: daysAgo(150 - i * 15),
      settledAt: daysAgo(170 - i * 15),
    }));
    const r = creditScore({ entries, outstanding: 0, creditLimit: 500000, threshold: 600, now });
    expect(r.score).toBeGreaterThanOrEqual(820);
    expect(r.band).toBe('good');
  });

  it('45 days overdue drops below threshold with an overdue reason first', () => {
    const entries = [{ amount: 240000, takenAt: daysAgo(75), dueAt: daysAgo(45), settledAt: null }];
    const r = creditScore({ entries, outstanding: 240000, creditLimit: 500000, threshold: 600, now });
    expect(r.score).toBeLessThan(600);
    expect(r.band).toBe('risky');
    expect(r.reasons[0]).toContain('overdue 45 days');
  });

  it('is clamped to 300..900', () => {
    const bad = Array.from({ length: 8 }, (_, i) => ({
      amount: 100000, takenAt: daysAgo(200 - i), dueAt: daysAgo(170 - i), settledAt: null,
    }));
    const low = creditScore({ entries: bad, outstanding: 800000, creditLimit: 500000, threshold: 600, now });
    expect(low.score).toBe(300);
    const good = Array.from({ length: 40 }, (_, i) => ({
      amount: 1000, takenAt: daysAgo(1000 - i * 20), dueAt: daysAgo(970 - i * 20), settledAt: daysAgo(999 - i * 20),
    }));
    const high = creditScore({ entries: good, outstanding: 0, creditLimit: 500000, threshold: 600, now });
    expect(high.score).toBeLessThanOrEqual(900);
  });
});
