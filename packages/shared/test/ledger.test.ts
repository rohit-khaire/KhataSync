import { describe, it, expect } from 'vitest';
import { allocatePayment } from '../src/ledger';
import { rupees } from '../src/money';

describe('allocatePayment', () => {
  it('applies to oldest entries first', () => {
    expect(allocatePayment([{ id: 'a', remaining: 500 }, { id: 'b', remaining: 500 }], 700))
      .toEqual([{ id: 'a', applied: 500 }, { id: 'b', applied: 200 }]);
  });
  it('throws RangeError when paying more than owed', () => {
    expect(() => allocatePayment([{ id: 'a', remaining: 500 }, { id: 'b', remaining: 500 }], 1200)).toThrow(RangeError);
  });
  it('rejects non-positive amounts', () => {
    expect(() => allocatePayment([{ id: 'a', remaining: 500 }], 0)).toThrow(RangeError);
  });
});

describe('rupees', () => {
  it('formats paise as Indian rupees', () => {
    expect(rupees(123450)).toBe('₹1,234.50');
    expect(rupees(12345600)).toBe('₹1,23,456');
  });
});
