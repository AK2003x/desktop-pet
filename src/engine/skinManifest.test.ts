import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { frameIndex, resolveAnimation, validateManifest } from './skinManifest';

const builtin = JSON.parse(readFileSync('public/skins/chibi-me/skin.json', 'utf8'));

describe('skin manifests', () => {
  it('accepts the built-in skin', () => {
    const m = validateManifest(builtin);
    expect(m.id).toBe('chibi-me');
    expect(m.animations.idle.frames).toBeGreaterThan(0);
  });

  it('rejects unsafe or broken manifests', () => {
    expect(() => validateManifest(null)).toThrow();
    expect(() => validateManifest({ ...builtin, image: '../../secret.png' })).toThrow(/png/);
    expect(() => validateManifest({ ...builtin, frameWidth: 0 })).toThrow(/frameWidth/);
    expect(() => validateManifest({ ...builtin, animations: { walk: { row: 0, frames: 2 } } })).toThrow(/idle/);
    expect(() => validateManifest({ ...builtin, id: '../x' })).toThrow(/id/);
  });

  it('uses the folder name when id is missing', () => {
    const { id: _id, ...rest } = builtin;
    expect(validateManifest(rest, 'my-skin').id).toBe('my-skin');
  });

  it('falls back to related animations', () => {
    const m = validateManifest({ ...builtin, animations: { idle: { row: 0, frames: 1 }, walk: { row: 1, frames: 2 } } });
    expect(resolveAnimation(m, 'chase')).toBe('walk');
    expect(resolveAnimation(m, 'sleep')).toBe('idle');
    expect(resolveAnimation(m, 'walk')).toBe('walk');
    expect(resolveAnimation(m, 'unknown')).toBe('idle');
  });

  it('computes looping and one-shot frames', () => {
    expect(frameIndex({ row: 0, frames: 4, fps: 4 }, 1.3)).toBe(1);
    expect(frameIndex({ row: 0, frames: 2, fps: 6, loop: false }, 5)).toBe(1);
  });
});
