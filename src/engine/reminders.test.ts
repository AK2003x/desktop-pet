import { describe, expect, it } from 'vitest';
import { ReminderScheduler, formatCountdown, type ReminderSettings } from './reminders';

const MIN = 60_000;
const cfg = (over: Partial<ReminderSettings> = {}): ReminderSettings => ({
  break: { enabled: true, intervalMin: 50 },
  water: { enabled: false, intervalMin: 60 },
  pomodoroWorkMin: 25,
  pomodoroBreakMin: 5,
  ...over,
});

describe('ReminderScheduler', () => {
  it('fires enabled periodic reminders on schedule', () => {
    const s = new ReminderScheduler();
    s.configure(cfg(), 0);
    expect(s.tick(49 * MIN)).toEqual([]);
    expect(s.tick(50 * MIN).map((e) => e.kind)).toEqual(['break']);
    expect(s.tick(51 * MIN)).toEqual([]);
    expect(s.tick(100 * MIN).map((e) => e.kind)).toEqual(['break']);
  });

  it('does not fire disabled reminders', () => {
    const s = new ReminderScheduler();
    s.configure(cfg({ break: { enabled: false, intervalMin: 1 } }), 0);
    expect(s.tick(10 * MIN)).toEqual([]);
  });

  it('reschedules when the interval changes but not on unrelated changes', () => {
    const s = new ReminderScheduler();
    s.configure(cfg(), 0);
    s.configure(cfg({ pomodoroWorkMin: 30 }), 10 * MIN);
    expect(s.nextDue('break')).toBe(50 * MIN);
    s.configure(cfg({ break: { enabled: true, intervalMin: 20 } }), 10 * MIN);
    expect(s.nextDue('break')).toBe(30 * MIN);
  });

  it('cycles pomodoro work and break phases', () => {
    const s = new ReminderScheduler();
    s.configure(cfg({ break: { enabled: false, intervalMin: 50 } }), 0);
    s.startPomodoro(0);
    expect(s.pomodoroRemaining(10 * MIN)).toBe(15 * MIN);
    expect(s.tick(25 * MIN).map((e) => e.kind)).toEqual(['pomodoro-work']);
    expect(s.pomodoro?.phase).toBe('break');
    expect(s.tick(30 * MIN).map((e) => e.kind)).toEqual(['pomodoro-break']);
    expect(s.pomodoro?.phase).toBe('work');
    s.stopPomodoro();
    expect(s.pomodoroRunning).toBe(false);
    expect(s.tick(100 * MIN)).toEqual([]);
  });

  it('formats countdowns', () => {
    expect(formatCountdown(25 * MIN)).toBe('25:00');
    expect(formatCountdown(61_500)).toBe('1:02');
  });
});
