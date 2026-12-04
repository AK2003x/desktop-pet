import { describe, expect, it } from 'vitest';
import {
  OFFLINE_CAP_HOURS,
  OFFLINE_FLOOR,
  RATES_PER_HOUR,
  applyOfflineDecay,
  decayNeeds,
  feedNeeds,
  lowestNeed,
  moodLabel,
  sanitizeNeeds,
} from './needs';

const full = { hunger: 100, energy: 100, fun: 100 };

describe('needs', () => {
  it('decays over time', () => {
    const n = decayNeeds(full, 1, false);
    expect(n.hunger).toBe(100 - RATES_PER_HOUR.hunger);
    expect(n.energy).toBe(100 - RATES_PER_HOUR.energy);
    expect(n.fun).toBe(100 - RATES_PER_HOUR.fun);
  });

  it('recovers energy while sleeping', () => {
    const n = decayNeeds({ ...full, energy: 10 }, 1, true);
    expect(n.energy).toBe(10 + RATES_PER_HOUR.sleepRecovery);
  });

  it('respects the rate multiplier and clamps', () => {
    expect(decayNeeds(full, 100, false, 2).hunger).toBe(0);
    expect(decayNeeds(full, 1, false, 0.5).hunger).toBe(100 - RATES_PER_HOUR.hunger / 2);
  });

  it('caps offline decay and never drops below the floor', () => {
    const week = 7 * 24 * 3_600_000;
    const n = applyOfflineDecay(full, week);
    const capped = decayNeeds(full, OFFLINE_CAP_HOURS, false);
    expect(n.hunger).toBe(Math.max(OFFLINE_FLOOR, capped.hunger));
    expect(n.fun).toBeGreaterThanOrEqual(OFFLINE_FLOOR);
    const low = applyOfflineDecay({ hunger: 5, energy: 5, fun: 5 }, week);
    expect(low).toEqual({ hunger: 5, energy: 5, fun: 5 });
  });

  it('reports mood and lowest need', () => {
    expect(moodLabel(full)).toBe('happy');
    expect(moodLabel({ hunger: 10, energy: 10, fun: 10 })).toBe('sad');
    expect(lowestNeed(full)).toBeNull();
    expect(lowestNeed({ hunger: 20, energy: 10, fun: 50 })).toBe('energy');
  });

  it('feeding caps at 100', () => {
    expect(feedNeeds(full).hunger).toBe(100);
  });

  it('sanitizes stored data', () => {
    expect(sanitizeNeeds({ hunger: 'x', energy: 500, fun: -3 })).toEqual({ hunger: 100, energy: 100, fun: 0 });
    expect(sanitizeNeeds(null)).toEqual(full);
  });
});
