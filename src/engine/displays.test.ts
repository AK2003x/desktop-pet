import { describe, expect, it } from 'vitest';
import { entryPoint, exitsAt, localSize, neighbor, ownedPets, rescaleVelocity, toGlobal, toLocal, type Display } from './displays';

// Primary 1920x1040 work area at 100%, a 4K display at 200% to its right (vertically offset),
// and a 1280x1024 display at 100% to the left.
const primary: Display = { index: 0, label: 'overlay-0', x: 0, y: 0, width: 1920, height: 1040, scale: 1 };
const right: Display = { index: 1, label: 'overlay-1', x: 1920, y: -200, width: 3840, height: 2080, scale: 2 };
const left: Display = { index: 2, label: 'overlay-2', x: -1280, y: 100, width: 1280, height: 984, scale: 1 };
const all = [primary, right, left];

describe('display geometry', () => {
  it('converts between local and global coordinates', () => {
    expect(localSize(right)).toEqual({ width: 1920, height: 1040 });
    expect(toGlobal(right, 100, 50)).toEqual({ x: 2120, y: -100 });
    expect(toLocal(right, 2120, -100)).toEqual({ x: 100, y: 50 });
  });

  it('finds neighbours on each side within their vertical range', () => {
    expect(neighbor(all, primary, 'right', 500)?.index).toBe(1);
    expect(neighbor(all, primary, 'left', 500)?.index).toBe(2);
    expect(neighbor(all, primary, 'left', 50)).toBeNull();
    expect(neighbor(all, right, 'right', 0)).toBeNull();
    expect(neighbor(all, left, 'right', 500)?.index).toBe(0);
  });

  it('reports exits at a given height', () => {
    expect(exitsAt(all, primary, 1040)).toEqual({ left: true, right: true });
    expect(exitsAt(all, primary, 20)).toEqual({ left: false, right: true });
    expect(exitsAt([primary], primary, 500)).toEqual({ left: false, right: false });
  });

  it('places arriving pets just inside the entry edge', () => {
    expect(entryPoint(primary, right, 'right', 1040, true)).toEqual({ x: 2, y: 1040 });
    expect(entryPoint(primary, right, 'right', 400, false)).toEqual({ x: 2, y: 300 });
    expect(entryPoint(primary, left, 'left', 300, false)).toEqual({ x: 1278, y: 200 });
  });

  it('keeps physical speed constant across scales', () => {
    expect(rescaleVelocity(400, primary, right)).toBe(200);
    expect(rescaleVelocity(200, right, primary)).toBe(400);
  });
});

describe('ownedPets', () => {
  const ids = ['a', 'b', 'c'];

  it('uses recorded ownership and falls back to home', () => {
    expect(ownedPets(ids, { a: 1 }, 0, 0, 2)).toEqual(['b', 'c']);
    expect(ownedPets(ids, { a: 1 }, 0, 1, 2)).toEqual(['a']);
  });

  it('reassigns pets whose display disappeared', () => {
    expect(ownedPets(ids, { a: 3, b: -1 }, 1, 1, 2)).toEqual(['a', 'b', 'c']);
    expect(ownedPets(ids, {}, 5, 0, 2)).toEqual(['a', 'b', 'c']);
  });
});
