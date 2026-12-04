/** A native window rectangle in overlay-local logical (CSS) pixels, topmost first. */
export interface WinRect {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A walkable horizontal segment. windowId 0 is the floor (taskbar / dock edge). */
export interface Surface {
  windowId: number;
  x1: number;
  x2: number;
  y: number;
  /** Left edge of the owning window; used to carry a pet along when the window moves. */
  originX: number;
}

export const FLOOR_ID = 0;
const MIN_SEGMENT = 40;
const OCCLUSION_SLACK = 2;

export function floorSurface(width: number, height: number): Surface {
  return { windowId: FLOOR_ID, x1: 0, x2: width, y: height, originX: 0 };
}

function subtract(segs: Array<[number, number]>, a: number, b: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const [s, e] of segs) {
    if (b <= s || a >= e) {
      out.push([s, e]);
      continue;
    }
    if (a > s) out.push([s, a]);
    if (b < e) out.push([b, e]);
  }
  return out;
}

/**
 * Turn z-ordered window rectangles into the exposed top edges a pet can stand on.
 * Edges covered by a higher window are cut out, and edges too close to the top of the
 * screen (no headroom for the pet) or below the floor are dropped.
 */
export function computeSurfaces(windows: WinRect[], width: number, height: number, headroom: number): Surface[] {
  const result: Surface[] = [floorSurface(width, height)];
  windows.forEach((w, i) => {
    const y = w.y;
    if (y < headroom || y > height - 8) return;
    let segs: Array<[number, number]> = [[Math.max(0, w.x), Math.min(width, w.x + w.width)]];
    for (let j = 0; j < i && segs.length; j++) {
      const above = windows[j];
      if (above.y - OCCLUSION_SLACK <= y && above.y + above.height + OCCLUSION_SLACK >= y) {
        segs = subtract(segs, above.x, above.x + above.width);
      }
    }
    for (const [x1, x2] of segs) {
      if (x2 - x1 >= MIN_SEGMENT) result.push({ windowId: w.id, x1, x2, y, originX: w.x });
    }
  });
  return result;
}

/** The highest surface crossed while moving from prevY down to newY at x. */
export function findLanding(surfaces: Surface[], x: number, prevY: number, newY: number): Surface | null {
  let best: Surface | null = null;
  for (const s of surfaces) {
    if (x < s.x1 || x > s.x2) continue;
    if (prevY <= s.y + 0.5 && newY >= s.y) {
      if (!best || s.y < best.y) best = s;
    }
  }
  return best;
}

/** Segment of a given window that contains x (a window can be split into several segments). */
export function segmentAt(surfaces: Surface[], windowId: number, x: number): Surface | null {
  for (const s of surfaces) if (s.windowId === windowId && x >= s.x1 && x <= s.x2) return s;
  return null;
}

export function anyOfWindow(surfaces: Surface[], windowId: number): Surface | null {
  return surfaces.find((s) => s.windowId === windowId) ?? null;
}
