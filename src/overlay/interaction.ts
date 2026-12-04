import type { Pet } from '../engine/pet';

/** Separates clicks (pet the pet) from drags (pick it up) and measures throw velocity. */
export class DragTracker {
  static readonly THRESHOLD_PX = 5;
  static readonly VELOCITY_WINDOW_MS = 90;

  moved = false;
  private startX = 0;
  private startY = 0;
  private samples: Array<{ x: number; y: number; t: number }> = [];

  start(x: number, y: number, t: number): void {
    this.moved = false;
    this.startX = x;
    this.startY = y;
    this.samples = [{ x, y, t }];
  }

  /** Returns true on the move that turns a press into a drag. */
  move(x: number, y: number, t: number): boolean {
    let began = false;
    if (!this.moved && Math.hypot(x - this.startX, y - this.startY) > DragTracker.THRESHOLD_PX) {
      this.moved = true;
      began = true;
    }
    if (this.moved) {
      this.samples.push({ x, y, t });
      while (this.samples.length > 2 && t - this.samples[0].t > DragTracker.VELOCITY_WINDOW_MS) this.samples.shift();
    }
    return began;
  }

  /** Release velocity in px/s over the last ~90 ms of movement. */
  velocity(): { vx: number; vy: number } {
    const a = this.samples[0];
    const b = this.samples[this.samples.length - 1];
    if (!a || !b || a === b) return { vx: 0, vy: 0 };
    const dt = Math.max(16, b.t - a.t) / 1000;
    return { vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt };
  }
}

/** Poll window positions fast only while a pet could be affected by them. */
export function windowPollMs(pets: Pick<Pet, 'surfaceId' | 'state'>[], dragging: boolean): number {
  const busy = dragging || pets.some((p) => (p.surfaceId !== null && p.surfaceId !== 0) || p.state === 'fall' || p.state === 'throw' || p.state === 'climb' || p.state === 'cling');
  return busy ? 100 : 1000;
}

/** Caps rendering at a fixed rate while staying phase-locked to requestAnimationFrame. */
export class FrameLimiter {
  private last = -Infinity;
  constructor(private readonly fps: number) {}

  ready(t: number): boolean {
    // 1 ms of slack so a 60 Hz display reliably lands on every second frame.
    if (t - this.last < 1000 / this.fps - 1) return false;
    this.last = t;
    return true;
  }
}

/**
 * A cheap fingerprint of everything that affects the picture. If it is unchanged since the
 * previous frame (pets standing still between animation frames), drawing can be skipped.
 */
export function renderKey(
  pets: Array<Pick<Pet, 'x' | 'y' | 'facing' | 'skin' | 'width'> & { bubble: { text: string } | null }>,
  frames: string[],
  extra: string,
): string {
  let key = extra;
  pets.forEach((p, i) => {
    key += `|${p.skin}:${frames[i]}:${Math.round(p.x)}:${Math.round(p.y)}:${p.facing}:${Math.round(p.width)}:${p.bubble?.text ?? ''}`;
  });
  return key;
}
