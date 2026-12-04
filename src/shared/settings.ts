export type CursorMode = 'off' | 'sometimes' | 'always';

export interface PetConfig {
  id: string;
  name: string;
  skin: string;
}

export interface ReminderConfig {
  enabled: boolean;
  intervalMin: number;
}

export interface Settings {
  pets: PetConfig[];
  /** Multiplier applied on top of the skin's own scale. */
  size: number;
  /** Movement speed multiplier. */
  speed: number;
  cursorMode: CursorMode;
  sitOnWindows: boolean;
  needsEnabled: boolean;
  /** How fast hunger/energy/fun drain (1 = normal). */
  needsRate: number;
  reminders: {
    break: ReminderConfig;
    water: ReminderConfig;
    pomodoroWorkMin: number;
    pomodoroBreakMin: number;
    notifications: boolean;
  };
  monitor: number;
  autostart: boolean;
}

export const DEFAULT_SKIN = 'chibi-me';

export const DEFAULT_SETTINGS: Settings = {
  pets: [{ id: 'pet-1', name: 'Mini Me', skin: DEFAULT_SKIN }],
  size: 1,
  speed: 1,
  cursorMode: 'sometimes',
  sitOnWindows: true,
  needsEnabled: true,
  needsRate: 1,
  reminders: {
    break: { enabled: false, intervalMin: 50 },
    water: { enabled: false, intervalMin: 60 },
    pomodoroWorkMin: 25,
    pomodoroBreakMin: 5,
    notifications: true,
  },
  monitor: 0,
  autostart: false,
};

export const MAX_PETS = 8;

const clamp = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.min(max, Math.max(min, n));
};

const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);

const str = (v: unknown, fallback: string, maxLen = 40): string =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, maxLen) : fallback;

function normalizeReminder(raw: unknown, def: ReminderConfig): ReminderConfig {
  const r = (raw ?? {}) as Partial<ReminderConfig>;
  return { enabled: bool(r.enabled, def.enabled), intervalMin: Math.round(clamp(r.intervalMin, 1, 600, def.intervalMin)) };
}

/** Merge arbitrary (possibly old or corrupted) data with defaults and clamp every value. */
export function normalizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;

  const seen = new Set<string>();
  const pets: PetConfig[] = [];
  if (Array.isArray(r.pets)) {
    for (const p of r.pets as Partial<PetConfig>[]) {
      if (!p || typeof p !== 'object') continue;
      const id = str(p.id, '', 64);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      pets.push({ id, name: str(p.name, 'Pet'), skin: str(p.skin, DEFAULT_SKIN, 64) });
      if (pets.length >= MAX_PETS) break;
    }
  }

  const rem = (r.reminders ?? {}) as Record<string, unknown>;
  const cursorMode = r.cursorMode === 'off' || r.cursorMode === 'always' || r.cursorMode === 'sometimes' ? r.cursorMode : d.cursorMode;

  return {
    pets: pets.length ? pets : structuredClone(d.pets),
    size: clamp(r.size, 0.5, 3, d.size),
    speed: clamp(r.speed, 0.25, 3, d.speed),
    cursorMode,
    sitOnWindows: bool(r.sitOnWindows, d.sitOnWindows),
    needsEnabled: bool(r.needsEnabled, d.needsEnabled),
    needsRate: clamp(r.needsRate, 0.1, 10, d.needsRate),
    reminders: {
      break: normalizeReminder(rem.break, d.reminders.break),
      water: normalizeReminder(rem.water, d.reminders.water),
      pomodoroWorkMin: Math.round(clamp(rem.pomodoroWorkMin, 1, 180, d.reminders.pomodoroWorkMin)),
      pomodoroBreakMin: Math.round(clamp(rem.pomodoroBreakMin, 1, 60, d.reminders.pomodoroBreakMin)),
      notifications: bool(rem.notifications, d.reminders.notifications),
    },
    monitor: Math.round(clamp(r.monitor, 0, 16, d.monitor)),
    autostart: bool(r.autostart, d.autostart),
  };
}

export function newPetId(existing: PetConfig[]): string {
  let i = existing.length + 1;
  const ids = new Set(existing.map((p) => p.id));
  while (ids.has(`pet-${i}`)) i++;
  return `pet-${i}`;
}
