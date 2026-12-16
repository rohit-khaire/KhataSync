import { describe, it, expect } from 'vitest';
import { haversineKm, withinKm } from '../src/geo';

const indiranagar = { lat: 12.9719, lng: 77.6412 };
const koramangala = { lat: 12.9352, lng: 77.6245 };

describe('geo', () => {
  it('Indiranagar to Koramangala is about 4-6 km', () => {
    const d = haversineKm(indiranagar, koramangala);
    expect(d).toBeGreaterThan(4);
    expect(d).toBeLessThan(6);
  });
  it('withinKm respects radius', () => {
    expect(withinKm(indiranagar, koramangala, 5)).toBe(true);
    expect(withinKm(indiranagar, koramangala, 3)).toBe(false);
  });
});
