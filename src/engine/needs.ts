export interface Needs {
  /** 100 = full, 0 = starving */
  hunger: number;
  /** 100 = rested, 0 = exhausted */
  energy: number;
  /** 100 = entertained, 0 = bored */
  fun: number;
}

export type NeedKey = keyof Needs;

export const FULL_NEEDS: Needs = { hunger: 100, energy: 100, fun: 100 };

/** Points lost per hour at needsRate = 1. Energy is regained while asleep. */
export const RATES_PER_HOUR = { hunger: 10, energy: 8, fun: 14, sleepRecovery: 45 } as const;

/** Offline decay is capped so a pet left over a weekend isn't miserable. */
export const OFFLINE_CAP_HOURS = 12;
export const OFFLINE_FLOOR = 20;

export const LOW_THRESHOLD = 25;

const clamp = (v: number) => Math.min(100, Math.max(0, v));

export function decayNeeds(n: Needs, hours: number, sleeping: boolean, rate = 1): Needs {
  const h = Math.max(0, hours) * rate;
  return {
    hunger: clamp(n.hunger - RATES_PER_HOUR.hunger * h),
    energy: clamp(sleeping ? n.energy + RATES_PER_HOUR.sleepRecovery * h : n.energy - RATES_PER_HOUR.energy * h),
    fun: clamp(n.fun - RATES_PER_HOUR.fun * (sleeping ? h * 0.25 : h)),
  };
}

export function applyOfflineDecay(n: Needs, elapsedMs: number, rate = 1): Needs {
  const hours = Math.min(OFFLINE_CAP_HOURS, Math.max(0, elapsedMs) / 3_600_000);
  const d = decayNeeds(n, hours, false, rate);
  const floor = (before: number, after: number) => (after < OFFLINE_FLOOR ? Math.min(before, OFFLINE_FLOOR) : after);
  return { hunger: floor(n.hunger, d.hunger), energy: floor(n.energy, d.energy), fun: floor(n.fun, d.fun) };
}

/** 0..100 overall happiness. Hunger matters most. */
export function mood(n: Needs): number {
  return n.hunger * 0.4 + n.energy * 0.25 + n.fun * 0.35;
}

export function moodLabel(n: Needs): 'happy' | 'ok' | 'sad' {
  const m = mood(n);
  if (m >= 65) return 'happy';
  if (m >= 35) return 'ok';
  return 'sad';
}

/** The most urgent need below the low threshold, if any. */
export function lowestNeed(n: Needs): NeedKey | null {
  let worst: NeedKey | null = null;
  for (const k of ['hunger', 'energy', 'fun'] as NeedKey[]) {
    if (n[k] < LOW_THRESHOLD && (worst === null || n[k] < n[worst])) worst = k;
  }
  return worst;
}

export function feedNeeds(n: Needs): Needs {
  return { ...n, hunger: clamp(n.hunger + 35), fun: clamp(n.fun + 5) };
}

export function playNeeds(n: Needs): Needs {
  return { ...n, fun: clamp(n.fun + 30), energy: clamp(n.energy - 4), hunger: clamp(n.hunger - 2) };
}

export function petNeeds(n: Needs): Needs {
  return { ...n, fun: clamp(n.fun + 6) };
}

export function sanitizeNeeds(raw: unknown): Needs {
  const r = (raw ?? {}) as Partial<Needs>;
  const v = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? clamp(x) : 100);
  return { hunger: v(r.hunger), energy: v(r.energy), fun: v(r.fun) };
}
