import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, MAX_PETS, newPetId, normalizeSettings } from './settings';

describe('normalizeSettings', () => {
  it('returns defaults for garbage', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings('nope')).toEqual(DEFAULT_SETTINGS);
  });

  it('clamps numbers and keeps valid values', () => {
    const s = normalizeSettings({ size: 99, speed: -1, needsRate: 2, cursorMode: 'always', sitOnWindows: false });
    expect(s.size).toBe(3);
    expect(s.speed).toBe(0.25);
    expect(s.needsRate).toBe(2);
    expect(s.cursorMode).toBe('always');
    expect(s.sitOnWindows).toBe(false);
  });

  it('dedupes and limits pets', () => {
    const pets = Array.from({ length: 20 }, (_, i) => ({ id: `p${i % 12}`, name: 'x', skin: 'chibi-me' }));
    const s = normalizeSettings({ pets });
    expect(s.pets).toHaveLength(MAX_PETS);
    expect(new Set(s.pets.map((p) => p.id)).size).toBe(MAX_PETS);
  });

  it('fills partial reminder config', () => {
    const s = normalizeSettings({ reminders: { break: { enabled: true } } });
    expect(s.reminders.break).toEqual({ enabled: true, intervalMin: 50 });
    expect(s.reminders.water).toEqual(DEFAULT_SETTINGS.reminders.water);
  });

  it('generates unique pet ids', () => {
    expect(newPetId([{ id: 'pet-2', name: '', skin: '' }, { id: 'pet-3', name: '', skin: '' }])).toBe('pet-4');
  });
});
