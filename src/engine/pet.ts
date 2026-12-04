import type { CursorMode } from '../shared/settings';
import type { Side } from './displays';
import {
  FULL_NEEDS,
  LOW_THRESHOLD,
  decayNeeds,
  feedNeeds,
  lowestNeed,
  petNeeds,
  playNeeds,
  sanitizeNeeds,
  type Needs,
} from './needs';
import { FLOOR_ID, anyOfWindow, findLanding, segmentAt, type Surface, type WinRect } from './surfaces';

export type PetState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sit'
  | 'sleep'
  | 'fall'
  | 'dragged'
  | 'land'
  | 'chase'
  | 'throw'
  | 'climb'
  | 'cling'
  | 'pet'
  | 'eat'
  | 'happy'
  | 'sad';

export type PetEffect = 'hearts' | 'food' | 'notes';

/** A grappling hook's rope: it hangs from `top`; progress is how far the hook has flown. */
export interface Rope {
  x: number;
  top: number;
  bottom: number;
  progress: number;
}

export interface World {
  width: number;
  height: number;
  surfaces: Surface[];
  /** Window rectangles, topmost first; their sides can be climbed. */
  windows?: WinRect[];
  cursor: { x: number; y: number } | null;
  cursorMode: CursorMode;
  speed: number;
  needsEnabled: boolean;
  needsRate: number;
  rng: () => number;
  /** Other pets on the same display, for greetings, spacing and tag. */
  others?: Pet[];
  /** Whether walking/flying off this screen edge at height y leads to another display. */
  exitAt?: (side: Side, y: number) => boolean;
}

/** Everything needed to recreate a pet on another display. */
export interface PetSnapshot {
  id: string;
  name: string;
  skin: string;
  needs: Needs;
  state: PetState;
  facing: 1 | -1;
  vx: number;
  vy: number;
  bubble: { text: string; ttl: number } | null;
}

export const PHYSICS = {
  gravity: 2200,
  walkSpeed: 55,
  runSpeed: 165,
  maxFall: 2600,
  maxThrow: 2600,
  airDrag: 0.6,
  wallBounce: 0.45,
  floorBounce: 0.3,
  bounceMin: 950,
  hardLanding: 550,
  dropChance: 0.35,
  climbSpeed: 120,
  /** Seconds the grappling hook takes to reach the window. */
  hookFlight: 0.45,
  exitChance: 0.5,
} as const;

const DURATIONS: Partial<Record<PetState, [number, number]>> = {
  idle: [2, 5],
  walk: [3, 8],
  run: [1.5, 3],
  sit: [4, 10],
  sleep: [20, 45],
  sad: [3, 5],
  chase: [6, 10],
  land: [0.35, 0.35],
  throw: [0.7, 0.7],
  pet: [1.6, 1.6],
  eat: [2.6, 2.6],
  happy: [1.8, 2.4],
};

const NAG_TEXT: Record<keyof Needs, string> = {
  hunger: "I'm hungry…",
  energy: 'So sleepy…',
  fun: "I'm bored…",
};

const GREETINGS = ['Hi!', 'Hey you!', 'Yo!', 'Hello!', 'Oh, hi!'];
const NAG_COOLDOWN = 90;
const BUSY_STATES: ReadonlySet<PetState> = new Set(['dragged', 'fall']);
const SOCIAL_STATES: ReadonlySet<PetState> = new Set(['idle', 'walk', 'sit']);

export interface PetInit {
  id: string;
  name: string;
  skin: string;
  x: number;
  y: number;
  width: number;
  height: number;
  needs?: Needs;
}

export class Pet {
  readonly id: string;
  name: string;
  skin: string;
  x: number;
  /** Feet position (bottom centre of the sprite). */
  y: number;
  vx = 0;
  vy = 0;
  facing: 1 | -1 = 1;
  state: PetState = 'fall';
  stateTime = 0;
  stateDuration = Infinity;
  surfaceId: number | null = null;
  surfaceOffset = 0;
  needs: Needs;
  bubble: { text: string; ttl: number } | null = null;
  effects: PetEffect[] = [];
  width: number;
  height: number;
  /** Set while deliberately walking off a screen edge towards another display. */
  leaving: Side | null = null;
  /** Set once the pet has left this display; the overlay hands it over and removes it. */
  exited: Side | null = null;
  /** Pet id being chased in a game of tag; null means the cursor. */
  chaseTarget: string | null = null;
  greetCooldown = 8;
  /** The window side being climbed; offset is feet minus window top, from is where it started. */
  private climbing: { id: number; side: Side; offset: number; from: number; top: number; hook: boolean } | null = null;
  private nudgeCooldown = 0;
  private nagCooldown = 20;

  constructor(init: PetInit) {
    this.id = init.id;
    this.name = init.name;
    this.skin = init.skin;
    this.x = init.x;
    this.y = init.y;
    this.width = init.width;
    this.height = init.height;
    this.needs = { ...(init.needs ?? FULL_NEEDS) };
  }

  static fromSnapshot(s: PetSnapshot, x: number, y: number, width: number, height: number): Pet {
    const p = new Pet({ id: s.id, name: s.name, skin: s.skin, x, y, width, height, needs: sanitizeNeeds(s.needs) });
    p.facing = s.facing === -1 ? -1 : 1;
    p.vx = Number.isFinite(s.vx) ? s.vx : 0;
    p.vy = Number.isFinite(s.vy) ? s.vy : 0;
    p.bubble = s.bubble;
    return p;
  }

  snapshot(): PetSnapshot {
    return {
      id: this.id,
      name: this.name,
      skin: this.skin,
      needs: { ...this.needs },
      state: this.state,
      facing: this.facing,
      vx: this.vx,
      vy: this.vy,
      bubble: this.bubble ? { ...this.bubble } : null,
    };
  }

  /** Animation name to play; skins fall back through resolveAnimation(). */
  get animation(): string {
    return this.state === 'chase' ? 'run' : this.state;
  }

  /** The grappling hook to draw, while one is in use. */
  get rope(): Rope | null {
    const g = this.climbing;
    if (!g?.hook || (this.state !== 'throw' && this.state !== 'climb' && this.state !== 'cling')) return null;
    const progress = this.state === 'throw' ? Math.min(1, this.stateTime / PHYSICS.hookFlight) : 1;
    return { x: this.x + this.facing * this.width * 0.2, top: g.top, bottom: g.from, progress };
  }

  get grounded(): boolean {
    return this.surfaceId !== null && !BUSY_STATES.has(this.state);
  }

  setState(state: PetState, rng: () => number = Math.random): void {
    this.state = state;
    this.stateTime = 0;
    this.leaving = null;
    if (state !== 'chase') this.chaseTarget = null;
    const d = DURATIONS[state];
    this.stateDuration = d ? d[0] + (d[1] - d[0]) * rng() : Infinity;
  }

  say(text: string, seconds = 3): void {
    this.bubble = { text, ttl: seconds };
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  update(dtRaw: number, w: World): void {
    const dt = Math.min(Math.max(dtRaw, 0), 0.1);
    this.stateTime += dt;
    this.nagCooldown = Math.max(0, this.nagCooldown - dt);
    this.greetCooldown = Math.max(0, this.greetCooldown - dt);
    this.nudgeCooldown = Math.max(0, this.nudgeCooldown - dt);
    if (this.bubble) {
      this.bubble.ttl -= dt;
      if (this.bubble.ttl <= 0) this.bubble = null;
    }
    if (w.needsEnabled) this.needs = decayNeeds(this.needs, dt / 3600, this.state === 'sleep', w.needsRate);

    if (this.exited || this.state === 'dragged') return;
    if (this.state === 'fall') {
      this.updateAir(dt, w);
      return;
    }
    if (this.state === 'throw' || this.state === 'climb' || this.state === 'cling') {
      this.updateClimb(dt, w);
      return;
    }
    if (!this.followSurface(w)) {
      this.drop();
      this.updateAir(dt, w);
      return;
    }

    switch (this.state) {
      case 'walk':
      case 'run':
        this.moveAlong(dt, w, (this.state === 'run' ? PHYSICS.runSpeed : PHYSICS.walkSpeed) * w.speed, 'wander');
        if (this.grounded && !this.leaving && this.stateTime >= this.stateDuration) this.decide(w);
        break;
      case 'chase':
        this.updateChase(dt, w);
        break;
      case 'sleep': {
        const rested = !w.needsEnabled || this.needs.energy >= 99;
        const enough = !w.needsEnabled || this.needs.energy > 40;
        if ((rested && this.stateTime > 8 && w.needsEnabled) || (this.stateTime >= this.stateDuration && enough)) {
          this.setState('idle', w.rng);
          this.say('*yawn*', 2);
        }
        break;
      }
      default:
        if (this.stateTime >= this.stateDuration) this.decide(w);
    }

    if (this.grounded && !this.leaving) {
      this.socialize(w);
      this.maybeChaseCursor(w);
    }
  }

  // ------------------------------------------------------------------ ground

  private footMargin(seg: Surface, w: World): [number, number] {
    const screenMargin = this.width * 0.32;
    const edgeMargin = this.width * 0.12;
    const lo = seg.x1 <= 0.5 ? screenMargin : seg.x1 + edgeMargin;
    const hi = seg.x2 >= w.width - 0.5 ? w.width - screenMargin : seg.x2 - edgeMargin;
    return [lo, Math.max(lo, hi)];
  }

  private currentSegment(w: World): Surface | null {
    if (this.surfaceId === null) return null;
    if (this.surfaceId === FLOOR_ID) return w.surfaces.find((s) => s.windowId === FLOOR_ID) ?? null;
    return segmentAt(w.surfaces, this.surfaceId, this.x);
  }

  /** Keep the pet attached to its surface (and carried along if that window moved). */
  private followSurface(w: World): boolean {
    if (this.surfaceId === null) return false;
    if (this.surfaceId === FLOOR_ID) {
      this.y = w.height;
      if (!this.leaving) {
        const m = this.width * 0.32;
        this.x = Math.min(Math.max(this.x, m), Math.max(m, w.width - m));
      }
      return true;
    }
    const any = anyOfWindow(w.surfaces, this.surfaceId);
    if (!any) return false;
    const nx = any.originX + this.surfaceOffset;
    const seg = segmentAt(w.surfaces, this.surfaceId, nx);
    if (!seg) return false;
    this.x = nx;
    this.y = seg.y;
    return true;
  }

  private moveAlong(dt: number, w: World, speed: number, mode: 'wander' | 'chase'): void {
    const seg = this.currentSegment(w);
    if (!seg) return;
    const [lo, hi] = this.footMargin(seg, w);
    let nx = this.x + this.facing * speed * dt;
    if (nx < lo || nx > hi) {
      const side: Side = this.facing < 0 ? 'left' : 'right';
      const screenEdge = side === 'left' ? seg.x1 <= 0.5 : seg.x2 >= w.width - 0.5;
      // Walk off the screen edge onto a neighbouring display.
      if (
        screenEdge &&
        mode === 'wander' &&
        (this.leaving === side || (w.exitAt?.(side, this.y) && w.rng() < PHYSICS.exitChance))
      ) {
        this.leaving = side;
        this.x = nx;
        if (this.x < 0 || this.x > w.width) this.exited = side;
        return;
      }
      const onWindow = seg.windowId !== FLOOR_ID;
      if (onWindow && !screenEdge) {
        const wantsDown =
          mode === 'chase' ? this.chaseTargetY(w) > this.y + 10 : w.rng() < PHYSICS.dropChance;
        if (wantsDown) {
          this.hopOff(seg, speed);
          return;
        }
      }
      nx = Math.min(Math.max(nx, lo), hi);
      if (mode === 'wander') this.facing = this.facing === 1 ? -1 : 1;
    }
    this.x = nx;
    if (this.surfaceId !== null && this.surfaceId !== FLOOR_ID) this.surfaceOffset = this.x - seg.originX;
  }

  private hopOff(seg: Surface, speed: number): void {
    this.x = this.facing > 0 ? seg.x2 + 2 : seg.x1 - 2;
    this.vx = this.facing * Math.max(speed, 90);
    this.vy = -280;
    this.drop();
  }

  private drop(): void {
    this.surfaceId = null;
    this.state = 'fall';
    this.stateTime = 0;
    this.stateDuration = Infinity;
    this.leaving = null;
    this.chaseTarget = null;
  }

  // ------------------------------------------------------------------ chasing

  private targetPet(w: World): Pet | null {
    if (!this.chaseTarget) return null;
    return w.others?.find((o) => o.id === this.chaseTarget && o !== this) ?? null;
  }

  private chaseTargetY(w: World): number {
    return this.chaseTarget ? (this.targetPet(w)?.y ?? this.y) : (w.cursor?.y ?? this.y);
  }

  private updateChase(dt: number, w: World): void {
    if (this.stateTime >= this.stateDuration) {
      this.setState('idle', w.rng);
      return;
    }
    if (this.chaseTarget) {
      const target = this.targetPet(w);
      if (!target || !target.grounded || target.surfaceId !== this.surfaceId) {
        this.setState('idle', w.rng);
        return;
      }
      const dx = target.x - this.x;
      if (Math.abs(dx) < this.width * 0.45) {
        this.facing = dx >= 0 ? 1 : -1;
        target.facing = dx >= 0 ? -1 : 1;
        this.setState('happy', w.rng);
        target.setState('happy', w.rng);
        target.say('Hey!', 2);
        this.say('Tag!', 2);
        this.greetCooldown = target.greetCooldown = 30;
        return;
      }
      this.facing = dx > 0 ? 1 : -1;
      this.moveAlong(dt, w, PHYSICS.runSpeed * w.speed, 'chase');
      return;
    }
    if (!w.cursor || w.cursorMode === 'off') {
      this.setState('idle', w.rng);
      return;
    }
    const target = this.climbTarget(w);
    if (target) {
      this.approachClimb(dt, w, target);
      return;
    }
    const dx = w.cursor.x - this.x;
    if (Math.abs(dx) < 14) {
      this.facing = dx >= 0 ? 1 : -1;
      this.setState(w.cursorMode === 'always' ? 'idle' : 'happy', w.rng);
      return;
    }
    this.facing = dx > 0 ? 1 : -1;
    this.moveAlong(dt, w, PHYSICS.runSpeed * w.speed, 'chase');
  }

  private maybeChaseCursor(w: World): void {
    if (w.cursorMode !== 'always' || !w.cursor) return;
    if (!SOCIAL_STATES.has(this.state)) return;
    if (Math.abs(w.cursor.x - this.x) > 60 || this.climbTarget(w)) this.setState('chase', w.rng);
  }

  // ---------------------------------------------------------------- climbing

  /** The topmost window under the cursor, if the cursor is well above the pet. */
  private climbTarget(w: World): WinRect | null {
    const c = w.cursor;
    if (!c || w.cursorMode === 'off' || c.y >= this.y - this.height) return null;
    const win = w.windows?.find((r) => c.x >= r.x && c.x <= r.x + r.width && c.y >= r.y && c.y <= r.y + r.height);
    return win && win.y < this.y - this.height * 0.5 ? win : null;
  }

  /** Where the pet hangs beside a window; kept on screen when the window touches an edge. */
  private climbX(win: WinRect, side: Side, w: World): { x: number; facing: 1 | -1 } {
    const out = this.width * 0.25;
    const margin = this.width * 0.32;
    const wanted = side === 'left' ? win.x - out : win.x + win.width + out;
    const x = Math.min(Math.max(wanted, margin), Math.max(margin, w.width - margin));
    // Face the window, or the screen edge when there is no space outside the window.
    const inward = side === 'left' ? 1 : -1;
    return { x, facing: x === wanted ? inward : inward === 1 ? -1 : 1 };
  }

  private approachClimb(dt: number, w: World, win: WinRect): void {
    const side: Side = Math.abs(this.x - win.x) <= Math.abs(this.x - (win.x + win.width)) ? 'left' : 'right';
    const { x, facing } = this.climbX(win, side, w);
    const speed = PHYSICS.runSpeed * w.speed;
    if (Math.abs(x - this.x) <= Math.max(4, speed * dt)) {
      // A window that ends above the pet's reach needs a grappling hook.
      const hook = win.y + win.height < this.y - this.height * 0.5;
      this.climbing = { id: win.id, side, offset: this.y - win.y, from: this.y, top: win.y, hook };
      this.x = x;
      this.facing = facing;
      this.surfaceId = null;
      this.setState(hook ? 'throw' : 'climb', w.rng);
      return;
    }
    this.facing = x > this.x ? 1 : -1;
    const seg = this.currentSegment(w);
    if (!seg) return;
    const [lo, hi] = this.footMargin(seg, w);
    // The side to climb is beyond the window the pet is standing on: get down first.
    if (seg.windowId !== FLOOR_ID && (x < lo || x > hi)) this.hopOff(seg, speed);
    else this.moveAlong(dt, w, speed, 'chase');
  }

  private updateClimb(dt: number, w: World): void {
    const grip = this.climbing;
    const win = grip && w.windows?.find((r) => r.id === grip.id);
    const c = w.cursor;
    const pad = this.width;
    const wanted =
      win &&
      c &&
      w.cursorMode !== 'off' &&
      c.x >= win.x - pad &&
      c.x <= win.x + win.width + pad &&
      // The cursor has not come back down to where the climb started.
      c.y < grip.from - this.height * 0.5 &&
      (this.state !== 'cling' || this.stateTime < this.stateDuration);
    if (!grip || !win || !wanted) {
      this.drop();
      return;
    }
    const at = this.climbX(win, grip.side, w);
    this.x = at.x;
    this.facing = at.facing;
    this.y = win.y + grip.offset;
    grip.top = win.y;

    // Stay on the ground until the hook has caught.
    if (this.state === 'throw') {
      if (this.stateTime >= this.stateDuration) this.setState('climb', w.rng);
      return;
    }

    // As high as the window's top, or as high as the pet still fits on screen.
    const goal = Math.max(win.y, this.height);
    if (this.state === 'climb') this.y = Math.max(goal, this.y - PHYSICS.climbSpeed * w.speed * dt);
    else this.y = goal;
    grip.offset = this.y - win.y;
    if (this.state === 'climb' && this.y <= goal) this.finishClimb(w, win, grip.side);
  }

  private finishClimb(w: World, win: WinRect, side: Side): void {
    const tops = w.surfaces.filter((s) => s.windowId === win.id);
    const top = side === 'left' ? tops[0] : tops[tops.length - 1];
    if (top) {
      const [lo, hi] = this.footMargin(top, w);
      this.x = side === 'left' ? lo : hi;
      this.y = top.y;
      this.surfaceId = win.id;
      this.surfaceOffset = this.x - top.originX;
      this.climbing = null;
      this.setState('chase', w.rng);
      return;
    }
    this.setState('cling', w.rng);
    if (w.cursorMode !== 'always') this.stateDuration = 8;
  }

  /** Greet nearby pets, and step aside instead of standing inside each other. */
  private socialize(w: World): void {
    if (!w.others?.length || !SOCIAL_STATES.has(this.state)) return;
    for (const o of w.others) {
      if (o === this || !o.grounded || o.surfaceId !== this.surfaceId) continue;
      const dx = o.x - this.x;
      const dist = Math.abs(dx);
      if (dist > this.width * 0.8) continue;
      if (this.greetCooldown <= 0 && o.greetCooldown <= 0 && SOCIAL_STATES.has(o.state)) {
        this.facing = dx >= 0 ? 1 : -1;
        o.facing = dx >= 0 ? -1 : 1;
        this.setState('happy', w.rng);
        o.setState('happy', w.rng);
        this.say(GREETINGS[Math.floor(w.rng() * GREETINGS.length) % GREETINGS.length], 2.5);
        this.greetCooldown = o.greetCooldown = 45 + w.rng() * 45;
        return;
      }
      if (dist < this.width * 0.3 && this.state !== 'walk' && this.nudgeCooldown <= 0) {
        this.facing = dx > 0 ? -1 : dx < 0 ? 1 : w.rng() < 0.5 ? 1 : -1;
        this.setState('walk', w.rng);
        this.stateDuration = 0.8 + w.rng() * 0.8;
        this.nudgeCooldown = 3;
        return;
      }
    }
  }

  // --------------------------------------------------------------------- air

  private updateAir(dt: number, w: World): void {
    const prevY = this.y;
    this.vy = Math.min(this.vy + PHYSICS.gravity * dt, PHYSICS.maxFall);
    this.vx *= Math.max(0, 1 - PHYSICS.airDrag * dt);
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    const m = this.width * 0.3;
    if (this.x < m) {
      if (w.exitAt?.('left', this.y)) {
        if (this.x < 0) {
          this.exited = 'left';
          return;
        }
      } else {
        this.x = m;
        this.vx = Math.abs(this.vx) * PHYSICS.wallBounce;
      }
    } else if (this.x > w.width - m) {
      if (w.exitAt?.('right', this.y)) {
        if (this.x > w.width) {
          this.exited = 'right';
          return;
        }
      } else {
        this.x = w.width - m;
        this.vx = -Math.abs(this.vx) * PHYSICS.wallBounce;
      }
    }
    if (this.y - this.height < 0 && this.vy < 0) {
      this.y = this.height;
      this.vy = 0;
    }

    if (this.vy >= 0) {
      const s = findLanding(w.surfaces, this.x, prevY, this.y);
      if (s) this.land(s, w);
      else if (this.y > w.height) {
        const floor = w.surfaces.find((f) => f.windowId === FLOOR_ID);
        if (floor) this.land(floor, w);
      }
    }
  }

  private land(s: Surface, w: World): void {
    const impact = this.vy;
    this.y = s.y;
    if (impact > PHYSICS.bounceMin) {
      this.vy = -impact * PHYSICS.floorBounce;
      this.vx *= 0.6;
      return;
    }
    this.vx = 0;
    this.vy = 0;
    this.surfaceId = s.windowId;
    this.surfaceOffset = this.x - s.originX;
    this.setState(impact > PHYSICS.hardLanding ? 'land' : 'idle', w.rng);
  }

  // ---------------------------------------------------------------- decisions

  private decide(w: World): void {
    const rng = w.rng;
    const n = this.needs;
    const weights: Array<[PetState, number]> = [
      ['idle', 3],
      ['walk', 4],
      ['run', 0.8],
      ['sit', 2],
      ['sleep', 0.4],
    ];
    const add = (s: PetState, v: number) => {
      const e = weights.find(([k]) => k === s);
      if (e) e[1] += v;
      else weights.push([s, v]);
    };
    if (w.needsEnabled) {
      if (n.energy < LOW_THRESHOLD) {
        add('sleep', 8);
        add('run', -0.8);
      }
      if (n.hunger < LOW_THRESHOLD || n.fun < LOW_THRESHOLD) add('sad', 2.5);
    }
    const cursorChase = w.cursorMode === 'sometimes' && w.cursor ? 1.2 : 0;
    const playmates = (w.others ?? []).filter((o) => o !== this && o.grounded && o.surfaceId === this.surfaceId);
    const tagChase = playmates.length && this.greetCooldown <= 0 ? 0.8 : 0;
    add('chase', cursorChase + tagChase);

    const total = weights.reduce((t, [, v]) => t + Math.max(0, v), 0);
    let r = rng() * total;
    let pick: PetState = 'idle';
    for (const [s, v] of weights) {
      r -= Math.max(0, v);
      if (r <= 0) {
        pick = s;
        break;
      }
    }
    if (pick === 'walk' || pick === 'run') this.facing = rng() < 0.5 ? 1 : -1;
    this.setState(pick, rng);
    if (pick === 'chase' && rng() * (cursorChase + tagChase) < tagChase) {
      this.chaseTarget = playmates[Math.floor(rng() * playmates.length) % playmates.length].id;
    }

    if (w.needsEnabled && this.nagCooldown <= 0) {
      const low = lowestNeed(n);
      if (low) {
        this.say(NAG_TEXT[low], 4);
        this.nagCooldown = NAG_COOLDOWN;
      }
    }
  }

  // ------------------------------------------------------------- interaction

  startDrag(): void {
    this.surfaceId = null;
    this.vx = 0;
    this.vy = 0;
    this.state = 'dragged';
    this.stateTime = 0;
    this.stateDuration = Infinity;
    this.leaving = null;
  }

  dragTo(x: number, y: number): void {
    this.x = x;
    this.y = y;
  }

  release(vx: number, vy: number): void {
    const c = (v: number) => Math.min(PHYSICS.maxThrow, Math.max(-PHYSICS.maxThrow, v));
    this.vx = c(vx);
    this.vy = c(vy);
    if (Math.abs(this.vx) > 0.5) this.facing = this.vx > 0 ? 1 : -1;
    this.drop();
  }

  petted(): boolean {
    if (!this.grounded) return false;
    if (this.state === 'sleep') {
      this.setState('idle');
      this.say('5 more minutes…', 2.5);
      return true;
    }
    this.needs = petNeeds(this.needs);
    this.setState('pet');
    this.effects.push('hearts');
    return true;
  }

  feed(): boolean {
    if (!this.grounded) return false;
    if (this.needs.hunger > 92) {
      this.say("I'm full!", 2.5);
      return false;
    }
    this.needs = feedNeeds(this.needs);
    this.setState('eat');
    this.effects.push('food');
    this.say('Yum!', 2);
    return true;
  }

  play(): boolean {
    if (!this.grounded) return false;
    if (this.state === 'sleep') this.say('Huh? Playtime!', 2);
    this.needs = playNeeds(this.needs);
    this.setState('happy');
    this.effects.push('notes');
    return true;
  }

  sleep(): boolean {
    if (!this.grounded) return false;
    this.setState('sleep');
    this.stateDuration = 60;
    return true;
  }

  wake(): void {
    if (this.state === 'sleep') this.setState('idle');
  }
}
