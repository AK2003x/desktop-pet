import { describe, expect, it } from 'vitest';
import { computeSurfaces, findLanding, segmentAt } from './surfaces';

describe('computeSurfaces', () => {
  it('always includes the floor', () => {
    const s = computeSurfaces([], 800, 600, 50);
    expect(s).toEqual([{ windowId: 0, x1: 0, x2: 800, y: 600, originX: 0 }]);
  });

  it('cuts out parts of an edge covered by a higher window', () => {
    const s = computeSurfaces(
      [
        { id: 1, x: 150, y: 100, width: 100, height: 300 },
        { id: 2, x: 100, y: 200, width: 300, height: 200 },
      ],
      800,
      600,
      50,
    );
    const w2 = s.filter((x) => x.windowId === 2).map((x) => [x.x1, x.x2]);
    expect(w2).toEqual([
      [100, 150],
      [250, 400],
    ]);
    expect(s.find((x) => x.windowId === 1)).toBeTruthy();
  });

  it('drops edges without headroom, off-screen or too short', () => {
    const s = computeSurfaces(
      [
        { id: 1, x: 0, y: 0, width: 800, height: 600 },
        { id: 2, x: 0, y: 700, width: 300, height: 100 },
        { id: 3, x: 100, y: 300, width: 20, height: 100 },
      ],
      800,
      600,
      50,
    );
    expect(s.map((x) => x.windowId)).toEqual([0]);
  });

  it('clips edges to the screen', () => {
    const s = computeSurfaces([{ id: 1, x: -100, y: 300, width: 300, height: 100 }], 800, 600, 50);
    expect(s[1]).toMatchObject({ x1: 0, x2: 200, originX: -100 });
  });
});

describe('findLanding', () => {
  const surfaces = computeSurfaces([{ id: 1, x: 100, y: 300, width: 300, height: 100 }], 800, 600, 50);

  it('lands on the first surface crossed', () => {
    expect(findLanding(surfaces, 200, 290, 310)?.windowId).toBe(1);
    expect(findLanding(surfaces, 200, 290, 700)?.windowId).toBe(1);
  });

  it('ignores surfaces not under the pet', () => {
    expect(findLanding(surfaces, 50, 290, 310)).toBeNull();
    expect(findLanding(surfaces, 50, 590, 610)?.windowId).toBe(0);
  });

  it('does not land when moving through from below', () => {
    expect(findLanding(surfaces, 200, 310, 320)).toBeNull();
  });

  it('segmentAt finds the right window segment', () => {
    expect(segmentAt(surfaces, 1, 150)?.x1).toBe(100);
    expect(segmentAt(surfaces, 1, 50)).toBeNull();
  });
});
