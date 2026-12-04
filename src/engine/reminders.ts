import type { ReminderConfig } from '../shared/settings';

export type ReminderKind = 'break' | 'water' | 'pomodoro-work' | 'pomodoro-break';

export interface ReminderEvent {
  kind: ReminderKind;
  title: string;
  body: string;
  bubble: string;
}

export interface ReminderSettings {
  break: ReminderConfig;
  water: ReminderConfig;
  pomodoroWorkMin: number;
  pomodoroBreakMin: number;
}

type Periodic = 'break' | 'water';
const MIN = 60_000;

export class ReminderScheduler {
  private cfg: ReminderSettings | null = null;
  private next: Record<Periodic, number | null> = { break: null, water: null };
  pomodoro: { phase: 'work' | 'break'; endsAt: number } | null = null;

  configure(cfg: ReminderSettings, now: number): void {
    for (const k of ['break', 'water'] as Periodic[]) {
      const c = cfg[k];
      const prev = this.cfg?.[k];
      if (!c.enabled) this.next[k] = null;
      else if (!prev || !prev.enabled || prev.intervalMin !== c.intervalMin || this.next[k] === null)
        this.next[k] = now + c.intervalMin * MIN;
    }
    this.cfg = structuredClone(cfg);
  }

  nextDue(kind: Periodic): number | null {
    return this.next[kind];
  }

  get pomodoroRunning(): boolean {
    return this.pomodoro !== null;
  }

  startPomodoro(now: number): void {
    const work = this.cfg?.pomodoroWorkMin ?? 25;
    this.pomodoro = { phase: 'work', endsAt: now + work * MIN };
  }

  stopPomodoro(): void {
    this.pomodoro = null;
  }

  pomodoroRemaining(now: number): number | null {
    return this.pomodoro ? Math.max(0, this.pomodoro.endsAt - now) : null;
  }

  tick(now: number): ReminderEvent[] {
    const out: ReminderEvent[] = [];
    const cfg = this.cfg;
    if (!cfg) return out;

    const due = (k: Periodic) => this.next[k] !== null && now >= (this.next[k] as number);
    if (due('break')) {
      out.push({
        kind: 'break',
        title: 'Time for a break',
        body: `You've been at it for ${cfg.break.intervalMin} minutes. Stand up and stretch!`,
        bubble: 'Stretch break!',
      });
      this.next.break = now + cfg.break.intervalMin * MIN;
    }
    if (due('water')) {
      out.push({ kind: 'water', title: 'Drink some water', body: 'Stay hydrated!', bubble: 'Water time!' });
      this.next.water = now + cfg.water.intervalMin * MIN;
    }

    if (this.pomodoro && now >= this.pomodoro.endsAt) {
      if (this.pomodoro.phase === 'work') {
        out.push({
          kind: 'pomodoro-work',
          title: 'Pomodoro complete',
          body: `Nice focus! Take a ${cfg.pomodoroBreakMin}-minute break.`,
          bubble: 'Break time!',
        });
        this.pomodoro = { phase: 'break', endsAt: now + cfg.pomodoroBreakMin * MIN };
      } else {
        out.push({
          kind: 'pomodoro-break',
          title: "Break's over",
          body: `Back to focus for ${cfg.pomodoroWorkMin} minutes.`,
          bubble: "Let's focus!",
        });
        this.pomodoro = { phase: 'work', endsAt: now + cfg.pomodoroWorkMin * MIN };
      }
    }
    return out;
  }
}

export function formatCountdown(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}
