import { describe, expect, it } from 'vitest';
import { Pet, PHYSICS, type World } from './pet';
import { computeSurfaces, floorSurface, type Surface } from './surfaces';

const W = 1000;
const H = 700;

function seq(...values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length];
}

function world(over: Partial<World> = {}): World {
  return {
    width: W,
    height: H,
    surfaces: [floorSurface(W, H)],
    cursor: null,
    cursorMode: 'off',
    speed: 1,
    needsEnabled: false,
    needsRate: 1,
    rng: seq(0.5),
    ...over,
  };
}

function makePet(x = 500, y = 100): Pet {
  return new Pet({ id: 'p', name: 'Test', skin: 's', x, y, width: 96, height: 96 });
}

function run(p: Pet, w: World, seconds: number, step = 1 / 60) {
  for (let t = 0; t < seconds; t += step) p.update(step, w);
}

describe('Pet physics', () => {
  it('falls and lands on the floor', () => {
    const p = makePet();
    const w = world();
    run(p, w, 2);
    expect(p.y).toBe(H);
    expect(p.surfaceId).toBe(0);
    expect(p.state).not.toBe('fall');
  });

  it('lands on a window top instead of the floor', () => {
    const p = makePet(300, 100);
    const surfaces = computeSurfaces([{ id: 7, x: 200, y: 400, width: 300, height: 200 }], W, H, 96);
    const w = world({ surfaces });
    run(p, w, 1);
    expect(p.surfaceId).toBe(7);
    expect(p.y).toBe(400);
  });

  it('is carried along when its window moves and falls when the window disappears', () => {
    const p = makePet(300, 100);
    const w = world({ surfaces: computeSurfaces([{ id: 7, x: 200, y: 400, width: 300, height: 200 }], W, H, 96) });
    run(p, w, 1);
    p.setState('sit');
    p.stateDuration = 100;
    const before = p.x;
    w.surfaces = computeSurfaces([{ id: 7, x: 250, y: 380, width: 300, height: 200 }], W, H, 96);
    p.update(1 / 60, w);
    expect(p.x).toBeCloseTo(before + 50);
    expect(p.y).toBe(380);

    w.surfaces = [floorSurface(W, H)];
    p.update(1 / 60, w);
    expect(p.state).toBe('fall');
    run(p, w, 2);
    expect(p.surfaceId).toBe(0);
  });

  it('bounces off walls when thrown', () => {
    const p = makePet(500, 300);
    const w = world();
    p.startDrag();
    p.release(-2500, -200);
    run(p, w, 0.5);
    expect(p.vx >= 0 || p.surfaceId !== null).toBe(true);
    expect(p.x).toBeGreaterThanOrEqual(p.width * 0.3);
  });

  it('clamps throw velocity', () => {
    const p = makePet();
    p.startDrag();
    p.release(99999, -99999);
    expect(p.vx).toBe(PHYSICS.maxThrow);
    expect(p.vy).toBe(-PHYSICS.maxThrow);
    expect(p.state).toBe('fall');
  });

  it('does not move while dragged', () => {
    const p = makePet();
    p.startDrag();
    p.dragTo(123, 456);
    run(p, world(), 1);
    expect([p.x, p.y]).toEqual([123, 456]);
  });
});

describe('Pet walking', () => {
  it('turns around at the screen edge', () => {
    const p = makePet(60, H);
    const w = world();
    run(p, w, 1);
    p.setState('walk');
    p.stateDuration = 100;
    p.facing = -1;
    run(p, w, 3);
    expect(p.facing).toBe(1);
    expect(p.x).toBeGreaterThanOrEqual(p.width * 0.32);
  });

  it('may hop off the edge of a window', () => {
    const surfaces: Surface[] = computeSurfaces([{ id: 3, x: 400, y: 400, width: 200, height: 200 }], W, H, 96);
    const p = makePet(590, 100);
    const w = world({ surfaces, rng: seq(0.1) });
    run(p, w, 1);
    expect(p.surfaceId).toBe(3);
    p.setState('walk');
    p.stateDuration = 100;
    p.facing = 1;
    run(p, w, 1.5);
    expect(p.surfaceId === 0 || p.state === 'fall').toBe(true);
  });
});

describe('Pet interactions', () => {
  function grounded() {
    const p = makePet();
    run(p, world(), 2);
    return p;
  }

  it('feeds when hungry and refuses when full', () => {
    const p = grounded();
    expect(p.feed()).toBe(false);
    expect(p.bubble?.text).toBe("I'm full!");
    p.needs.hunger = 30;
    expect(p.feed()).toBe(true);
    expect(p.state).toBe('eat');
    expect(p.needs.hunger).toBe(65);
    expect(p.effects).toContain('food');
  });

  it('petting raises fun and shows hearts', () => {
    const p = grounded();
    p.needs.fun = 50;
    expect(p.petted()).toBe(true);
    expect(p.state).toBe('pet');
    expect(p.needs.fun).toBeGreaterThan(50);
    expect(p.effects).toContain('hearts');
  });

  it('cannot be fed mid-air', () => {
    const p = makePet();
    p.needs.hunger = 10;
    expect(p.feed()).toBe(false);
  });

  it('petting a sleeping pet wakes it', () => {
    const p = grounded();
    p.sleep();
    expect(p.state).toBe('sleep');
    p.petted();
    expect(p.state).toBe('idle');
  });
});

describe('Pet AI', () => {
  it('chases the cursor in always mode', () => {
    const p = makePet(200, H);
    const w = world({ cursorMode: 'always', cursor: { x: 800, y: 300 } });
    run(p, w, 1);
    run(p, w, 6);
    expect(Math.abs(p.x - 800)).toBeLessThan(20);
  });

  it('gets sleepy when energy is low', () => {
    const p = makePet();
    const w = world({ needsEnabled: true, rng: seq(0.9, 0.5, 0.3) });
    run(p, w, 2);
    p.needs.energy = 5;
    let slept = false;
    for (let i = 0; i < 20 && !slept; i++) {
      p.stateTime = p.stateDuration;
      p.update(1 / 60, w);
      slept = p.state === 'sleep';
    }
    expect(slept).toBe(true);
  });

  it('sleep restores energy and the pet wakes up', () => {
    const p = makePet();
    const w = world({ needsEnabled: true, needsRate: 200 });
    run(p, w, 2);
    p.needs.energy = 50;
    p.sleep();
    run(p, w, 30, 0.1);
    expect(p.state).not.toBe('sleep');
    expect(p.needs.energy).toBeGreaterThan(90);
  });

  it('nags about its lowest need', () => {
    const p = makePet();
    const w = world({ needsEnabled: true });
    run(p, w, 2);
    p.needs.hunger = 5;
    (p as unknown as { nagCooldown: number }).nagCooldown = 0;
    p.stateTime = p.stateDuration = 0;
    p.update(1 / 60, w);
    expect(p.bubble?.text).toBe("I'm hungry…");
  });
});

describe('Pet displays', () => {
  it('walks off a screen edge that leads to another display', () => {
    const p = makePet(W - 60, H);
    const w = world({ exitAt: (side) => side === 'right', rng: seq(0.1) });
    run(p, w, 1);
    p.setState('walk');
    p.stateDuration = 100;
    p.facing = 1;
    run(p, w, 3);
    expect(p.exited).toBe('right');
  });

  it('still turns around at edges without a neighbour', () => {
    const p = makePet(W - 60, H);
    const w = world({ exitAt: (side) => side === 'left', rng: seq(0.1) });
    run(p, w, 1);
    p.setState('walk');
    p.stateDuration = 100;
    p.facing = 1;
    run(p, w, 3);
    expect(p.exited).toBeNull();
    expect(p.facing).toBe(-1);
  });

  it('flies through an edge with a neighbour when thrown', () => {
    const p = makePet(500, 300);
    const w = world({ exitAt: () => true });
    p.startDrag();
    p.release(-2500, -100);
    run(p, w, 1);
    expect(p.exited).toBe('left');
  });

  it('round-trips through a snapshot', () => {
    const p = makePet();
    p.needs.hunger = 42;
    p.facing = -1;
    p.say('hello', 2);
    const q = Pet.fromSnapshot(JSON.parse(JSON.stringify(p.snapshot())), 10, 20, 96, 96);
    expect([q.id, q.needs.hunger, q.facing, q.bubble?.text, q.x, q.y]).toEqual(['p', 42, -1, 'hello', 10, 20]);
  });
});

describe('Pet social behaviour', () => {
  function pair(gap: number) {
    const a = new Pet({ id: 'a', name: 'A', skin: 's', x: 400, y: H, width: 96, height: 96 });
    const b = new Pet({ id: 'b', name: 'B', skin: 's', x: 400 + gap, y: H, width: 96, height: 96 });
    const pets = [a, b];
    const w = world({ others: pets, rng: seq(0.5) });
    for (const p of pets) {
      p.surfaceId = 0;
      p.setState('idle');
      p.stateDuration = 100;
    }
    return { a, b, w };
  }

  it('greets a nearby pet and faces it', () => {
    const { a, b, w } = pair(60);
    a.greetCooldown = b.greetCooldown = 0;
    a.update(1 / 60, w);
    expect(a.state).toBe('happy');
    expect(b.state).toBe('happy');
    expect(a.facing).toBe(1);
    expect(b.facing).toBe(-1);
    expect(a.bubble).toBeTruthy();
    expect(a.greetCooldown).toBeGreaterThan(30);
  });

  it('steps aside when standing inside another pet', () => {
    const { a, b, w } = pair(10);
    a.greetCooldown = b.greetCooldown = 100;
    a.update(1 / 60, w);
    expect(a.state).toBe('walk');
    expect(a.facing).toBe(-1);
  });

  it('plays tag and catches the other pet', () => {
    const { a, b, w } = pair(300);
    a.greetCooldown = b.greetCooldown = 100;
    a.setState('chase');
    a.chaseTarget = 'b';
    for (let i = 0; i < 240 && a.state === 'chase'; i++) a.update(1 / 60, w);
    expect(a.state).toBe('happy');
    expect(b.bubble?.text).toBe('Hey!');
  });
});

describe('Pet climbing towards the cursor', () => {
  const WIN = { id: 7, x: 400, y: 200, width: 300, height: 500 };
  const MAXIMISED = { id: 9, x: 0, y: 0, width: W, height: H };

  function climbWorld(windows = [WIN], over: Partial<World> = {}): World {
    return world({
      windows,
      surfaces: computeSurfaces(windows, W, H, 96),
      cursor: { x: 550, y: 260 },
      cursorMode: 'always',
      ...over,
    });
  }

  function onFloor(x = 150): Pet {
    const p = makePet(x, H - 1);
    run(p, world(), 0.2);
    p.setState('idle');
    return p;
  }

  /** Runs until the predicate holds, and reports whether it ever did. */
  function until(p: Pet, w: World, done: () => boolean, seconds = 20): boolean {
    for (let t = 0; t < seconds && !done(); t += 1 / 60) p.update(1 / 60, w);
    return done();
  }

  it('climbs the nearer side of the window under the cursor and gets on top', () => {
    const p = onFloor();
    const w = climbWorld();
    expect(until(p, w, () => p.state === 'climb')).toBe(true);
    expect(p.x).toBeLessThan(WIN.x);
    expect(p.facing).toBe(1);
    expect(until(p, w, () => p.surfaceId === 7)).toBe(true);
    expect(p.y).toBe(WIN.y);
    run(p, w, 2);
    expect(p.surfaceId).toBe(7);
    expect(Math.abs(p.x - 550)).toBeLessThan(65);
  });

  it('uses the right-hand side when that is nearer', () => {
    const p = onFloor(900);
    const w = climbWorld();
    expect(until(p, w, () => p.state === 'climb')).toBe(true);
    expect(p.x).toBeGreaterThan(WIN.x + WIN.width);
    expect(p.facing).toBe(-1);
  });

  it('clings as high as it fits on a window with no room on top', () => {
    const p = onFloor();
    const w = climbWorld([MAXIMISED]);
    expect(until(p, w, () => p.state === 'cling')).toBe(true);
    expect(p.y).toBe(p.height);
    expect(p.x).toBeGreaterThanOrEqual(0);
    run(p, w, 5);
    expect(p.state).toBe('cling');
  });

  it('is carried along when the window moves while climbing', () => {
    const p = onFloor();
    const w = climbWorld();
    until(p, w, () => p.state === 'climb' && p.y < 500);
    const { x, y } = p;
    w.windows = [{ ...WIN, x: WIN.x + 40, y: WIN.y - 20 }];
    w.surfaces = computeSurfaces(w.windows, W, H, 96);
    p.update(1 / 60, w);
    expect(p.x).toBeCloseTo(x + 40);
    expect(p.y).toBeLessThan(y - 15);
  });

  it.each<[string, (w: World) => void]>([
    ['the window closes', (w) => (w.windows = [])],
    ['the cursor leaves the window', (w) => (w.cursor = { x: 900, y: 260 })],
    ['the cursor drops below the pet', (w) => (w.cursor = { x: 550, y: 690 })],
    ['cursor following is turned off', (w) => (w.cursorMode = 'off')],
  ])('lets go when %s', (_, change) => {
    const p = onFloor();
    const w = climbWorld();
    until(p, w, () => p.state === 'climb' && p.y < 500);
    change(w);
    p.update(1 / 60, w);
    expect(p.state).toBe('fall');
  });

  it('can be picked up while climbing', () => {
    const p = onFloor();
    const w = climbWorld();
    until(p, w, () => p.state === 'climb');
    p.startDrag();
    p.update(1 / 60, w);
    expect(p.state).toBe('dragged');
  });

  it('does not climb when cursor following is off', () => {
    const p = onFloor();
    const w = climbWorld([WIN], { cursorMode: 'off' });
    expect(until(p, w, () => p.state === 'climb' || p.state === 'cling', 5)).toBe(false);
  });
});

describe('Pet grappling up to a floating window', () => {
  const FLOATING = { id: 7, x: 400, y: 150, width: 300, height: 300 };

  function setup() {
    const windows = [FLOATING];
    const w = world({ windows, surfaces: computeSurfaces(windows, W, H, 96), cursor: { x: 550, y: 400 }, cursorMode: 'always' });
    const p = makePet(150, H - 1);
    run(p, world(), 0.2);
    p.setState('idle');
    for (let t = 0; t < 12 && p.state !== 'throw'; t += 1 / 60) p.update(1 / 60, w);
    return { p, w };
  }

  it('throws a hook up to the top of the window while staying on the ground', () => {
    const { p, w } = setup();
    expect(p.state).toBe('throw');
    const first = p.rope!;
    expect(first.top).toBe(FLOATING.y);
    run(p, w, 0.3);
    expect(p.y).toBe(H);
    expect(p.rope!.progress).toBeGreaterThan(first.progress);
  });

  it('then climbs the rope and gets on top, putting the hook away', () => {
    const { p, w } = setup();
    run(p, w, 1);
    expect(p.state).toBe('climb');
    expect(p.rope!.progress).toBe(1);
    expect(p.y).toBeLessThan(H);
    for (let t = 0; t < 12 && p.surfaceId !== 7; t += 1 / 60) p.update(1 / 60, w);
    expect(p.surfaceId).toBe(7);
    expect(p.y).toBe(FLOATING.y);
    expect(p.rope).toBeNull();
  });

  it('gives up the throw if the cursor leaves the window', () => {
    const { p, w } = setup();
    w.cursor = { x: 900, y: 400 };
    p.update(1 / 60, w);
    expect(p.state).toBe('fall');
    expect(p.rope).toBeNull();
  });

  it('needs no hook for a window that reaches the floor', () => {
    const windows = [{ id: 7, x: 400, y: 200, width: 300, height: 500 }];
    const w = world({ windows, surfaces: computeSurfaces(windows, W, H, 96), cursor: { x: 550, y: 260 }, cursorMode: 'always' });
    const p = makePet(150, H - 1);
    run(p, world(), 0.2);
    p.setState('idle');
    for (let t = 0; t < 12 && p.state !== 'climb'; t += 1 / 60) p.update(1 / 60, w);
    expect(p.state).toBe('climb');
    expect(p.rope).toBeNull();
  });
});
