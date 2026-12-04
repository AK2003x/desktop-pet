import { describe, expect, it } from 'vitest';
import { DragTracker, FrameLimiter, renderKey, windowPollMs } from './interaction';

describe('DragTracker', () => {
  it('treats small movements as a click', () => {
    const d = new DragTracker();
    d.start(100, 100, 0);
    expect(d.move(103, 102, 10)).toBe(false);
    expect(d.moved).toBe(false);
  });

  it('becomes a drag past the threshold, exactly once', () => {
    const d = new DragTracker();
    d.start(100, 100, 0);
    expect(d.move(110, 100, 10)).toBe(true);
    expect(d.move(120, 100, 20)).toBe(false);
    expect(d.moved).toBe(true);
  });

  it('measures throw velocity over the recent window only', () => {
    const d = new DragTracker();
    d.start(0, 0, 0);
    d.move(10, 0, 10);
    d.move(20, 0, 500);
    d.move(120, -50, 550);
    d.move(220, -100, 600);
    const v = d.velocity();
    expect(v.vx).toBeCloseTo(2000, 0);
    expect(v.vy).toBeCloseTo(-1000, 0);
  });

  it('returns zero velocity without movement', () => {
    const d = new DragTracker();
    d.start(5, 5, 0);
    expect(d.velocity()).toEqual({ vx: 0, vy: 0 });
  });
});

describe('windowPollMs', () => {
  it('polls fast only when a pet depends on window positions', () => {
    expect(windowPollMs([{ surfaceId: 0, state: 'idle' }], false)).toBe(1000);
    expect(windowPollMs([{ surfaceId: 0, state: 'idle' }], true)).toBe(100);
    expect(windowPollMs([{ surfaceId: 1234, state: 'walk' }], false)).toBe(100);
    expect(windowPollMs([{ surfaceId: null, state: 'fall' }], false)).toBe(100);
    expect(windowPollMs([], false)).toBe(1000);
  });
});

describe('FrameLimiter', () => {
  it('renders every other frame on a 60 Hz display', () => {
    const f = new FrameLimiter(30);
    const rendered = Array.from({ length: 12 }, (_, i) => f.ready(i * (1000 / 60))).filter(Boolean).length;
    expect(rendered).toBe(6);
  });

  it('caps a 144 Hz display near 30 fps', () => {
    const f = new FrameLimiter(30);
    const rendered = Array.from({ length: 144 }, (_, i) => f.ready(i * (1000 / 144))).filter(Boolean).length;
    expect(rendered).toBeGreaterThan(25);
    expect(rendered).toBeLessThan(31);
  });
});

describe('renderKey', () => {
  const pet = { x: 10.2, y: 20, facing: 1 as const, skin: 's', width: 96, bubble: null };

  it('ignores sub-pixel movement and changes with frames or bubbles', () => {
    const a = renderKey([pet], ['idle:0'], '');
    expect(renderKey([{ ...pet, x: 10.4 }], ['idle:0'], '')).toBe(a);
    expect(renderKey([pet], ['idle:1'], '')).not.toBe(a);
    expect(renderKey([{ ...pet, bubble: { text: 'hi' } }], ['idle:0'], '')).not.toBe(a);
    expect(renderKey([pet], ['idle:0'], 'timer')).not.toBe(a);
  });
});
