/** A display's work area in physical virtual-desktop pixels, plus its DPI scale. */
export interface Display {
  index: number;
  label: string;
  name?: string;
  primary?: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
}

export type Side = 'left' | 'right';

const EDGE_SLACK = 16;

export function localSize(d: Display): { width: number; height: number } {
  return { width: d.width / d.scale, height: d.height / d.scale };
}

export function toGlobal(d: Display, lx: number, ly: number): { x: number; y: number } {
  return { x: d.x + lx * d.scale, y: d.y + ly * d.scale };
}

export function toLocal(d: Display, gx: number, gy: number): { x: number; y: number } {
  return { x: (gx - d.x) / d.scale, y: (gy - d.y) / d.scale };
}

function touches(self: Display, d: Display, side: Side): boolean {
  return side === 'left'
    ? Math.abs(d.x + d.width - self.x) <= EDGE_SLACK
    : Math.abs(self.x + self.width - d.x) <= EDGE_SLACK;
}

/** The display directly beside `self` on `side` whose vertical extent contains global y `gy`. */
export function neighbor(displays: Display[], self: Display, side: Side, gy: number): Display | null {
  for (const d of displays) {
    if (d.index === self.index || !touches(self, d, side)) continue;
    if (gy >= d.y - EDGE_SLACK && gy <= d.y + d.height + EDGE_SLACK) return d;
  }
  return null;
}

/** Which screen edges lead to another display at the given local feet height. */
export function exitsAt(displays: Display[], self: Display, localY: number): { left: boolean; right: boolean } {
  const gy = toGlobal(self, 0, localY).y;
  return {
    left: neighbor(displays, self, 'left', gy) !== null,
    right: neighbor(displays, self, 'right', gy) !== null,
  };
}

/** Where a pet leaving `from` through `side` appears on `to`, in `to`'s local CSS pixels. */
export function entryPoint(from: Display, to: Display, side: Side, localY: number, onFloor: boolean): { x: number; y: number } {
  const size = localSize(to);
  const gy = toGlobal(from, 0, localY).y;
  const y = onFloor ? size.height : Math.min(size.height, Math.max(0, toLocal(to, to.x, gy).y));
  return { x: side === 'right' ? 2 : size.width - 2, y };
}

/** Velocities are in CSS px/s; keep physical speed constant across displays with different scales. */
export function rescaleVelocity(v: number, from: Display, to: Display): number {
  return (v * from.scale) / to.scale;
}

/**
 * Which configured pets this display's overlay should own. `ownership` comes from pets.json and
 * hand-off events; unknown or stale entries fall back to the home display (then the primary).
 */
export function ownedPets(
  petIds: string[],
  ownership: Record<string, number>,
  home: number,
  me: number,
  displayCount: number,
): string[] {
  const valid = (d: number) => Number.isInteger(d) && d >= 0 && d < displayCount;
  const fallback = valid(home) ? home : 0;
  return petIds.filter((id) => {
    const d = ownership[id];
    return (valid(d) ? d : fallback) === me;
  });
}
