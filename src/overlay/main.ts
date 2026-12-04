import { Pet, type PetSnapshot, type World } from '../engine/pet';
import { applyOfflineDecay, moodLabel, sanitizeNeeds } from '../engine/needs';
import { ReminderScheduler, formatCountdown, type SchedulerState } from '../engine/reminders';
import { computeSurfaces, floorSurface, type Surface, type WinRect } from '../engine/surfaces';
import {
  entryPoint,
  exitsAt,
  localSize,
  neighbor,
  ownedPets,
  rescaleVelocity,
  toGlobal,
  type Display,
  type Side,
} from '../engine/displays';
import { Renderer, spawnParticles, updateParticles, type Particle } from '../render/renderer';
import { currentFrame, hitFrame, loadAllSkins, pickSkin, type LoadedSkin } from '../render/skins';
import {
  checkForUpdate,
  emitAll,
  emitTo,
  getIdleMs,
  getWindowRects,
  isTauri,
  listDisplays,
  mergePets,
  notify,
  on,
  onCursor,
  onSettingsChanged,
  onTrayAction,
  openSettings,
  overlayLabel,
  quitApp,
  readJson,
  sendTrayAction,
  setClickThrough,
  setPomodoroLabel,
  setTrayStatus,
  writeJson,
  type SavedPets,
  type TrayAction,
} from '../shared/bridge';
import { MAX_PETS, newPetId, type Settings } from '../shared/settings';
import { loadSettings, saveSettings } from '../shared/settingsStore';
import { setupDemo } from './demo';
import { DragTracker, FrameLimiter, renderKey, windowPollMs } from './interaction';

interface Arrival {
  snap: PetSnapshot;
  x: number;
  y: number;
  onFloor: boolean;
}

interface ReminderBroadcast {
  bubble: string;
  celebrate: boolean;
}

type PomodoroState = SchedulerState['pomodoro'];

const RENDER_FPS = 30;
/** Extra clickable margin around a pet, in CSS pixels (see hitFrame). */
const GRAB_MARGIN_PX = 8;
const UPDATE_CHECK_MS = 12 * 3_600_000;

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const menu = document.getElementById('menu') as HTMLDivElement;
const renderer = new Renderer(canvas);
const limiter = new FrameLimiter(RENDER_FPS);
const reminders = new ReminderScheduler();
const dragTracker = new DragTracker();
const particles: Particle[] = [];
const demoRects = isTauri ? null : setupDemo();

let settings: Settings;
let me: Display;
let displays: Display[] = [];
let isLeader = true;
let skins = new Map<string, LoadedSkin>();
let pets: Pet[] = [];
/** Which display owns each pet (from pets.json and hand-off events). */
const ownership: Record<string, number> = {};
let savedPets: SavedPets | null = null;
let surfaces: Surface[] = [];
let lastRectsKey = '';
let windowRects: WinRect[] = [];
let cursor: { x: number; y: number } | null = null;
let clickThrough = true;
let hovered: Pet | null = null;
let drag: { pet: Pet; pointerId: number; offX: number; offY: number } | null = null;
let menuPet: Pet | null = null;
let lastFrame = performance.now();
let lastRenderKey = '';
let pomodoro: PomodoroState = null;
let idleMs = 0;
let trayText: string | null = null;
let notifiedUpdate = '';

// ------------------------------------------------------------------ helpers

function spriteScale(skinId: string): number {
  return (pickSkin(skins, skinId)?.manifest.scale ?? 3) * settings.size;
}

function petSize(skinId: string): { width: number; height: number } {
  const m = pickSkin(skins, skinId)?.manifest;
  const s = spriteScale(skinId);
  return { width: (m?.frameWidth ?? 32) * s, height: (m?.frameHeight ?? 32) * s };
}

function petAt(x: number, y: number): Pet | null {
  for (let i = pets.length - 1; i >= 0; i--) {
    const p = pets[i];
    const skin = pickSkin(skins, p.skin);
    if (!skin) continue;
    const m = skin.manifest;
    const scale = spriteScale(p.skin);
    let fx = (x - (p.x - p.width / 2)) / scale;
    const fy = (y - (p.y - p.height)) / scale;
    if (p.facing < 0) fx = m.frameWidth - fx;
    const tolerance = Math.max(1, Math.ceil(GRAB_MARGIN_PX / scale));
    if (hitFrame(skin, currentFrame(skin, p.animation, p.stateTime), fx, fy, tolerance)) return p;
  }
  return null;
}

function maxPetHeight(): number {
  return pets.reduce((h, p) => Math.max(h, p.height), 96);
}

function setInteractive(on: boolean): void {
  if (on === !clickThrough) return;
  clickThrough = !on;
  if (demoRects) document.body.classList.toggle('pet-hover', on);
  setClickThrough(clickThrough).catch((e) => console.warn('set_click_through failed', e));
}

function updateHover(): void {
  hovered = cursor && !drag ? petAt(cursor.x, cursor.y) : null;
  setInteractive(Boolean(drag || hovered || menuPet));
  canvas.style.cursor = drag && dragTracker.moved ? 'grabbing' : hovered ? 'grab' : 'default';
}

function firstPetSays(text: string, seconds = 3): void {
  pets[0]?.say(text, seconds);
}

// -------------------------------------------------------------------- pets

function syncPets(): void {
  const mine = new Set(ownedPets(settings.pets.map((p) => p.id), ownership, settings.monitor, me.index, displays.length));
  const byId = new Map(pets.map((p) => [p.id, p]));
  const next: Pet[] = [];
  const now = Date.now();
  for (const cfg of settings.pets) {
    const size = petSize(cfg.skin);
    let pet = byId.get(cfg.id);
    if (pet) {
      pet.name = cfg.name;
      pet.skin = cfg.skin;
      pet.resize(size.width, size.height);
    } else if (mine.has(cfg.id)) {
      const saved = savedPets?.pets[cfg.id];
      const needs = saved
        ? applyOfflineDecay(sanitizeNeeds(saved.needs), now - (savedPets?.savedAt ?? now), settings.needsRate)
        : undefined;
      pet = new Pet({
        id: cfg.id,
        name: cfg.name,
        skin: cfg.skin,
        x: size.width + Math.random() * Math.max(1, renderer.width - size.width * 2),
        y: size.height + 10,
        ...size,
        needs: settings.needsEnabled ? needs : undefined,
      });
      pet.facing = Math.random() < 0.5 ? 1 : -1;
      pet.say(`Hi! I'm ${cfg.name}`, 3);
      if (ownership[cfg.id] !== me.index) {
        ownership[cfg.id] = me.index;
        void emitAll('pet-owner', { id: cfg.id, display: me.index });
      }
    } else continue;
    next.push(pet);
  }
  pets = next;
  if (menuPet && !pets.includes(menuPet)) closeMenu();
}

async function savePets(): Promise<void> {
  const entries: Record<string, { needs: unknown; display: number }> = {};
  for (const p of pets) entries[p.id] = { needs: p.needs, display: me.index };
  await mergePets(entries, settings.pets.map((p) => p.id)).catch((e) => console.warn('save pets failed', e));
}

async function addPet(): Promise<void> {
  if (settings.pets.length >= MAX_PETS) {
    firstPetSays(`Max ${MAX_PETS} pets!`, 2.5);
    return;
  }
  const ids = [...skins.keys()];
  const skin = ids[settings.pets.length % Math.max(1, ids.length)] ?? settings.pets[0].skin;
  settings = await saveSettings({
    ...settings,
    pets: [...settings.pets, { id: newPetId(settings.pets), name: `Pet ${settings.pets.length + 1}`, skin }],
  });
  syncPets();
}

async function removePet(pet: Pet): Promise<void> {
  if (settings.pets.length <= 1) return;
  settings = await saveSettings({ ...settings, pets: settings.pets.filter((p) => p.id !== pet.id) });
  syncPets();
}

function drainEffects(p: Pet): void {
  for (const e of p.effects.splice(0)) {
    const y = p.y - p.height * 0.9;
    if (e === 'hearts') spawnParticles(particles, 'heart', p.x, y, 4);
    else if (e === 'notes') spawnParticles(particles, 'note', p.x, y, 3);
    else spawnParticles(particles, 'sparkle', p.x, y + p.height * 0.3, 5);
  }
}

// ---------------------------------------------------------- display hand-off

function handOff(p: Pet, target: Display, x: number, y: number, onFloor: boolean): void {
  const snap = p.snapshot();
  snap.vx = rescaleVelocity(p.vx, me, target);
  snap.vy = rescaleVelocity(p.vy, me, target);
  pets = pets.filter((q) => q !== p);
  if (menuPet === p) closeMenu();
  if (drag?.pet === p) drag = null;
  ownership[p.id] = target.index;
  void emitTo(target.label, 'pet-arrive', { snap, x, y, onFloor } satisfies Arrival);
  void emitAll('pet-owner', { id: p.id, display: target.index });
  void mergePets({ [p.id]: { needs: p.needs, display: target.index } });
}

function handleExit(p: Pet, side: Side): void {
  const gy = toGlobal(me, 0, p.y).y;
  const target = neighbor(displays, me, side, gy);
  if (!target) {
    p.exited = null;
    p.x = Math.min(Math.max(p.x, 0), renderer.width);
    return;
  }
  const onFloor = p.surfaceId === 0;
  const entry = entryPoint(me, target, side, p.y, onFloor);
  handOff(p, target, entry.x, entry.y, onFloor);
}

function onArrival(a: Arrival): void {
  if (pets.some((p) => p.id === a.snap.id)) return;
  const cfg = settings.pets.find((c) => c.id === a.snap.id);
  if (!cfg) return;
  const size = petSize(cfg.skin);
  const p = Pet.fromSnapshot(a.snap, a.x, a.y, size.width, size.height);
  if (a.onFloor) {
    p.surfaceId = 0;
    p.setState('walk');
    p.stateDuration = 1.5 + Math.random() * 2;
  } else {
    p.state = 'fall';
  }
  ownership[p.id] = me.index;
  pets.push(p);
}

/** Move every pet to the next display (tray: "Move pets to next display"). */
async function moveAllToNextDisplay(): Promise<void> {
  if (displays.length < 2) {
    if (isLeader) firstPetSays('Only one display found', 2.5);
    return;
  }
  const nextIndex = (settings.monitor + 1) % displays.length;
  const target = displays.find((d) => d.index === nextIndex);
  if (!target) return;
  if (target.index !== me.index) {
    const size = localSize(target);
    for (const p of [...pets]) {
      p.vx = 0;
      p.vy = 0;
      handOff(p, target, p.width + Math.random() * Math.max(1, size.width - p.width * 2), p.height + 10, false);
    }
  }
  if (isLeader) settings = await saveSettings({ ...settings, monitor: nextIndex });
}

// ---------------------------------------------------------------- surfaces

async function refreshSurfaces(): Promise<void> {
  let rects: WinRect[] = [];
  if (settings?.sitOnWindows) rects = demoRects ? demoRects() : await getWindowRects();
  windowRects = rects;
  const key = JSON.stringify(rects) + renderer.width + 'x' + renderer.height + maxPetHeight();
  if (key === lastRectsKey) return;
  lastRectsKey = key;
  surfaces = rects.length
    ? computeSurfaces(rects, renderer.width, renderer.height, maxPetHeight())
    : [floorSurface(renderer.width, renderer.height)];
}

function pollWindows(): void {
  void refreshSurfaces().finally(() => window.setTimeout(pollWindows, windowPollMs(pets, drag !== null)));
}

function resize(): void {
  renderer.resize(window.innerWidth, window.innerHeight);
  lastRectsKey = '';
  surfaces = surfaces.map((s) => (s.windowId === 0 ? floorSurface(renderer.width, renderer.height) : s));
  if (!surfaces.length) surfaces = [floorSurface(renderer.width, renderer.height)];
}

// ------------------------------------------------- reminders (leader overlay)

function timerText(now: number): string | null {
  if (!pomodoro) return null;
  return `${pomodoro.phase === 'work' ? 'Focus' : 'Break'} ${formatCountdown(Math.max(0, pomodoro.endsAt - now))}`;
}

async function persistScheduler(): Promise<void> {
  await writeJson('scheduler', reminders.serialize()).catch(() => {});
}

async function publishPomodoro(): Promise<void> {
  await emitAll('pomodoro-state', reminders.pomodoro);
  await setPomodoroLabel(reminders.pomodoroRunning).catch(() => {});
  await persistScheduler();
}

async function togglePomodoro(): Promise<void> {
  if (reminders.pomodoroRunning) {
    reminders.stopPomodoro();
    await emitAll('reminder', { bubble: 'Pomodoro stopped', celebrate: false } satisfies ReminderBroadcast);
  } else {
    reminders.startPomodoro(Date.now());
    await emitAll('reminder', {
      bubble: `Focus for ${settings.reminders.pomodoroWorkMin} min!`,
      celebrate: false,
    } satisfies ReminderBroadcast);
  }
  await publishPomodoro();
}

function leaderTick(): void {
  const now = Date.now();
  const before = JSON.stringify(reminders.pomodoro);
  for (const e of reminders.tick(now, idleMs)) {
    void emitAll('reminder', { bubble: e.bubble, celebrate: true } satisfies ReminderBroadcast);
    if (settings.reminders.notifications) notify(e.title, e.body).catch(() => {});
  }
  if (JSON.stringify(reminders.pomodoro) !== before) void publishPomodoro();
  const text = timerText(now);
  if (text !== trayText) {
    trayText = text;
    void setTrayStatus(text).catch(() => {});
  }
}

async function checkUpdates(): Promise<void> {
  try {
    const update = await checkForUpdate();
    if (!update || update.version === notifiedUpdate) return;
    notifiedUpdate = update.version;
    void emitAll('reminder', { bubble: `Update ${update.version} is here!`, celebrate: true } satisfies ReminderBroadcast);
    notify('Desktop Pet update available', `Version ${update.version} is ready. Open Settings to install it.`).catch(() => {});
  } catch (e) {
    console.warn('update check failed', e);
  }
}

function onReminder(r: ReminderBroadcast): void {
  pets.forEach((p, i) => {
    if (i === 0) p.say(r.bubble, 6);
    if (r.celebrate && p.grounded && p.state !== 'sleep') p.setState('happy');
  });
}

// -------------------------------------------------------------------- menu

function closeMenu(): void {
  menu.hidden = true;
  menuPet = null;
  updateHover();
}

function openMenu(pet: Pet, x: number, y: number): void {
  menuPet = pet;
  const items: Array<[string, () => void] | null> = [
    ['Feed', () => pet.feed()],
    ['Play', () => pet.play()],
    [pet.state === 'sleep' ? 'Wake up' : 'Nap', () => (pet.state === 'sleep' ? pet.wake() : pet.sleep())],
    null,
    [pomodoro ? 'Stop Pomodoro' : 'Start Pomodoro', () => void sendTrayAction('pomodoro')],
    ['Add a pet', () => void sendTrayAction('add-pet')],
    ...(settings.pets.length > 1 ? [['Remove this pet', () => void removePet(pet)] as [string, () => void]] : []),
    ...(displays.length > 1
      ? [['Move pets to next display', () => void sendTrayAction('next-monitor')] as [string, () => void]]
      : []),
    null,
    ['Settings…', () => void openSettings()],
    ...(isTauri ? [['Quit', () => void quit()] as [string, () => void]] : []),
  ];
  menu.replaceChildren();
  const header = document.createElement('div');
  header.className = 'menu-header';
  header.textContent = settings.needsEnabled ? `${pet.name} · ${moodLabel(pet.needs)}` : pet.name;
  menu.appendChild(header);
  for (const item of items) {
    if (!item) {
      menu.appendChild(document.createElement('hr'));
      continue;
    }
    const b = document.createElement('button');
    b.textContent = item[0];
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      closeMenu();
      item[1]();
    });
    menu.appendChild(b);
  }
  menu.hidden = false;
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(x, renderer.width - r.width - 4)}px`;
  menu.style.top = `${Math.max(4, Math.min(y, renderer.height - r.height - 4))}px`;
  setInteractive(true);
}

async function quit(): Promise<void> {
  await savePets();
  if (isLeader) await persistScheduler();
  await quitApp();
}

// ----------------------------------------------------------------- pointer

canvas.addEventListener('pointerdown', (e) => {
  cursor = { x: e.clientX, y: e.clientY };
  if (menuPet) {
    closeMenu();
    return;
  }
  if (e.button !== 0) return;
  const pet = petAt(cursor.x, cursor.y);
  if (!pet) return;
  canvas.setPointerCapture(e.pointerId);
  drag = { pet, pointerId: e.pointerId, offX: pet.x - cursor.x, offY: pet.y - cursor.y };
  dragTracker.start(cursor.x, cursor.y, performance.now());
  updateHover();
});

canvas.addEventListener('pointermove', (e) => {
  cursor = { x: e.clientX, y: e.clientY };
  if (!drag || e.pointerId !== drag.pointerId) {
    updateHover();
    return;
  }
  if (dragTracker.move(cursor.x, cursor.y, performance.now())) drag.pet.startDrag();
  if (dragTracker.moved) drag.pet.dragTo(cursor.x + drag.offX, cursor.y + drag.offY);
  updateHover();
});

function endDrag(e: PointerEvent): void {
  if (!drag || e.pointerId !== drag.pointerId) return;
  const { pet } = drag;
  drag = null;
  if (dragTracker.moved) {
    const v = dragTracker.velocity();
    pet.release(v.vx, v.vy);
  } else if (e.type === 'pointerup') {
    pet.petted();
  }
  updateHover();
}

canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const pet = petAt(e.clientX, e.clientY);
  if (pet) openMenu(pet, e.clientX, e.clientY);
  else if (menuPet) closeMenu();
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && menuPet) closeMenu();
});
// The overlay never shows the webview's own context menu (Reload / Inspect …).
document.addEventListener('contextmenu', (e) => e.preventDefault());

// --------------------------------------------------------------------- tray

async function onTray(a: TrayAction): Promise<void> {
  switch (a) {
    case 'feed':
      pets.forEach((p) => p.feed());
      break;
    case 'play':
      pets.forEach((p) => p.play());
      break;
    case 'add-pet':
      if (isLeader) await addPet();
      break;
    case 'pomodoro':
      if (isLeader) await togglePomodoro();
      break;
    case 'next-monitor':
      await moveAllToNextDisplay();
      break;
  }
}

// --------------------------------------------------------------------- loop

function frame(t: number): void {
  requestAnimationFrame(frame);
  if (!limiter.ready(t)) return;
  const dt = (t - lastFrame) / 1000;
  lastFrame = t;
  // Frames pause while the PC sleeps or the overlay is hidden; catch needs up on wall-clock time.
  if (dt > 1 && settings.needsEnabled) {
    for (const p of pets) p.needs = applyOfflineDecay(p.needs, dt * 1000, settings.needsRate);
  }
  const inBounds = cursor && cursor.x >= 0 && cursor.y >= 0 && cursor.x <= renderer.width && cursor.y <= renderer.height;
  const world: World = {
    width: renderer.width,
    height: renderer.height,
    surfaces,
    windows: windowRects,
    cursor: inBounds ? cursor : null,
    cursorMode: settings.cursorMode,
    speed: settings.speed,
    needsEnabled: settings.needsEnabled,
    needsRate: settings.needsRate,
    rng: Math.random,
    others: pets,
    exitAt: displays.length > 1 ? (side, y) => exitsAt(displays, me, y)[side] : undefined,
  };
  for (const p of [...pets]) {
    p.update(dt, world);
    drainEffects(p);
    if (p.exited) handleExit(p, p.exited);
  }
  updateParticles(particles, Math.min(dt, 0.1));
  updateHover();

  const now = Date.now();
  const timer = timerText(now);
  const frames = pets.map((p) => {
    const skin = pickSkin(skins, p.skin);
    if (!skin) return '';
    const f = currentFrame(skin, p.animation, p.stateTime);
    return `${f.row}:${f.col}`;
  });
  const sleeping = pets.some((p) => p.state === 'sleep');
  const hoverKey = hovered ? `${hovered.id}:${Math.round(hovered.needs.hunger)}:${Math.round(hovered.needs.energy)}:${Math.round(hovered.needs.fun)}` : '';
  const key = renderKey(
    pets,
    frames,
    `${renderer.width}x${renderer.height}|${pets.some((p) => p.state === 'throw') ? t : ''}|${hoverKey}|${timer ?? ''}|${particles.length ? t : ''}|${sleeping ? Math.floor(t / 100) : ''}`,
  );
  if (key === lastRenderKey) return;
  lastRenderKey = key;
  renderer.draw(pets, skins, particles, settings.size, { hovered, showNeeds: settings.needsEnabled, timer, time: t });
}

// --------------------------------------------------------------------- boot

async function applySettings(next: Settings): Promise<void> {
  const sitChanged = settings && next.sitOnWindows !== settings.sitOnWindows;
  settings = next;
  if (isLeader) reminders.configure(settings.reminders, Date.now());
  syncPets();
  lastRenderKey = '';
  if (sitChanged) {
    lastRectsKey = '';
    await refreshSurfaces();
  }
}

async function boot(): Promise<void> {
  const label = await overlayLabel();
  displays = await listDisplays();
  me = displays.find((d) => d.label === label) ?? displays[0];
  isLeader = me.index === 0;

  settings = await loadSettings();
  resize();
  skins = await loadAllSkins();
  savedPets = await readJson<SavedPets>('pets');
  for (const [id, entry] of Object.entries(savedPets?.pets ?? {})) {
    if (typeof entry?.display === 'number') ownership[id] = entry.display;
  }

  if (isLeader) {
    reminders.configure(settings.reminders, Date.now());
    reminders.restore(await readJson<SchedulerState>('scheduler'), Date.now());
    pomodoro = reminders.pomodoro;
  }
  await applySettings(settings);
  await refreshSurfaces();

  window.addEventListener('resize', () => {
    resize();
    void refreshSurfaces();
  });
  await onCursor((p) => {
    cursor = p;
  });
  await onSettingsChanged((s) => void applySettings(s));
  await onTrayAction((a) => void onTray(a));
  await on<Arrival>('pet-arrive', onArrival);
  await on<{ id: string; display: number }>('pet-owner', ({ id, display }) => {
    ownership[id] = display;
  });
  await on<ReminderBroadcast>('reminder', onReminder);
  await on<PomodoroState>('pomodoro-state', (s) => {
    pomodoro = s;
  });
  await on('app-quitting', () => {
    void savePets();
    if (isLeader) void persistScheduler();
  });
  window.addEventListener('beforeunload', () => void savePets());

  pollWindows();
  window.setInterval(() => void savePets(), 30_000);
  if (isLeader) {
    await publishPomodoro();
    leaderTick();
    window.setInterval(leaderTick, 1000);
    window.setInterval(() => void persistScheduler(), 60_000);
    const pollIdle = async () => {
      idleMs = await getIdleMs();
    };
    void pollIdle();
    window.setInterval(() => void pollIdle(), 10_000);
    window.setTimeout(() => void checkUpdates(), 15_000);
    window.setInterval(() => void checkUpdates(), UPDATE_CHECK_MS);
  }
  requestAnimationFrame((t) => {
    lastFrame = t;
    requestAnimationFrame(frame);
  });
}

boot().catch((e) => console.error('overlay boot failed', e));
