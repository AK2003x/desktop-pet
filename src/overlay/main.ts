import { Pet, type World } from '../engine/pet';
import { applyOfflineDecay, moodLabel, sanitizeNeeds } from '../engine/needs';
import { ReminderScheduler, formatCountdown, type ReminderEvent } from '../engine/reminders';
import { computeSurfaces, floorSurface, type Surface, type WinRect } from '../engine/surfaces';
import { Renderer, spawnParticles, updateParticles, type Particle } from '../render/renderer';
import { currentFrame, hitFrame, loadAllSkins, pickSkin, type LoadedSkin } from '../render/skins';
import {
  getWindowRects,
  isTauri,
  listMonitors,
  notify,
  onCursor,
  onSettingsChanged,
  onTrayAction,
  openSettings,
  quitApp,
  readJson,
  setClickThrough,
  setOverlayMonitor,
  setPomodoroLabel,
  writeJson,
  type TrayAction,
} from '../shared/bridge';
import { MAX_PETS, newPetId, type Settings } from '../shared/settings';
import { loadSettings, saveSettings } from '../shared/settingsStore';
import { setupDemo } from './demo';

interface SavedPets {
  savedAt: number;
  pets: Record<string, { needs: unknown }>;
}

interface DragState {
  pet: Pet;
  pointerId: number;
  startX: number;
  startY: number;
  offX: number;
  offY: number;
  moved: boolean;
  samples: Array<{ x: number; y: number; t: number }>;
}

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const menu = document.getElementById('menu') as HTMLDivElement;
const renderer = new Renderer(canvas);
const reminders = new ReminderScheduler();
const particles: Particle[] = [];
const demoRects = isTauri ? null : setupDemo();

let settings: Settings;
let skins = new Map<string, LoadedSkin>();
let pets: Pet[] = [];
let surfaces: Surface[] = [];
let cursor: { x: number; y: number } | null = null;
let clickThrough = true;
let hovered: Pet | null = null;
let drag: DragState | null = null;
let menuPet: Pet | null = null;
let lastFrame = performance.now();
let savedPets: SavedPets | null = null;

// ------------------------------------------------------------------ helpers

function petSize(skinId: string): { width: number; height: number } {
  const skin = pickSkin(skins, skinId);
  const m = skin?.manifest;
  const s = (m?.scale ?? 3) * settings.size;
  return { width: (m?.frameWidth ?? 32) * s, height: (m?.frameHeight ?? 32) * s };
}

function petAt(x: number, y: number): Pet | null {
  for (let i = pets.length - 1; i >= 0; i--) {
    const p = pets[i];
    const skin = pickSkin(skins, p.skin);
    if (!skin) continue;
    const m = skin.manifest;
    const scale = m.scale * settings.size;
    let fx = (x - (p.x - p.width / 2)) / scale;
    const fy = (y - (p.y - p.height)) / scale;
    if (p.facing < 0) fx = m.frameWidth - fx;
    if (hitFrame(skin, currentFrame(skin, p.animation, p.stateTime), fx, fy)) return p;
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
  canvas.style.cursor = drag?.moved ? 'grabbing' : hovered ? 'grab' : 'default';
}

// -------------------------------------------------------------------- pets

function syncPets(): void {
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
    } else {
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
    }
    next.push(pet);
  }
  pets = next;
  if (menuPet && !pets.includes(menuPet)) closeMenu();
}

async function savePets(): Promise<void> {
  const data: SavedPets = { savedAt: Date.now(), pets: {} };
  for (const p of pets) data.pets[p.id] = { needs: p.needs };
  savedPets = data;
  await writeJson('pets', data).catch((e) => console.warn('save pets failed', e));
}

async function addPet(): Promise<void> {
  if (settings.pets.length >= MAX_PETS) {
    pets[0]?.say(`Max ${MAX_PETS} pets!`, 2.5);
    return;
  }
  const ids = [...skins.keys()];
  const skin = ids[settings.pets.length % Math.max(1, ids.length)] ?? settings.pets[0].skin;
  const id = newPetId(settings.pets);
  settings = await saveSettings({
    ...settings,
    pets: [...settings.pets, { id, name: `Pet ${settings.pets.length + 1}`, skin }],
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

// ---------------------------------------------------------------- surfaces

async function refreshSurfaces(): Promise<void> {
  let rects: WinRect[] = [];
  if (settings?.sitOnWindows) rects = demoRects ? demoRects() : await getWindowRects();
  surfaces = rects.length
    ? computeSurfaces(rects, renderer.width, renderer.height, maxPetHeight())
    : [floorSurface(renderer.width, renderer.height)];
}

function resize(): void {
  renderer.resize(window.innerWidth, window.innerHeight);
  surfaces = surfaces.map((s) => (s.windowId === 0 ? floorSurface(renderer.width, renderer.height) : s));
  if (!surfaces.length) surfaces = [floorSurface(renderer.width, renderer.height)];
}

// --------------------------------------------------------------- reminders

function handleReminder(e: ReminderEvent): void {
  pets.forEach((p, i) => {
    if (i === 0) p.say(e.bubble, 6);
    if (p.grounded && p.state !== 'sleep') p.setState('happy');
  });
  if (settings.reminders.notifications) notify(e.title, e.body).catch(() => {});
}

async function togglePomodoro(): Promise<void> {
  if (reminders.pomodoroRunning) {
    reminders.stopPomodoro();
    pets[0]?.say('Pomodoro stopped', 2.5);
  } else {
    reminders.startPomodoro(Date.now());
    pets[0]?.say(`Focus for ${settings.reminders.pomodoroWorkMin} min!`, 3);
  }
  await setPomodoroLabel(reminders.pomodoroRunning).catch(() => {});
}

function timerText(now: number): string | null {
  const left = reminders.pomodoroRemaining(now);
  if (left === null || !reminders.pomodoro) return null;
  return `${reminders.pomodoro.phase === 'work' ? 'Focus' : 'Break'} ${formatCountdown(left)}`;
}

// -------------------------------------------------------------------- menu

function closeMenu(): void {
  menu.hidden = true;
  menuPet = null;
  updateHover();
}

function openMenu(pet: Pet, x: number, y: number): void {
  menuPet = pet;
  const mood = moodLabel(pet.needs);
  const items: Array<[string, () => void] | null> = [
    ['Feed', () => pet.feed()],
    ['Play', () => pet.play()],
    [pet.state === 'sleep' ? 'Wake up' : 'Nap', () => (pet.state === 'sleep' ? pet.wake() : pet.sleep())],
    null,
    [reminders.pomodoroRunning ? 'Stop Pomodoro' : 'Start Pomodoro', () => void togglePomodoro()],
    ['Add a pet', () => void addPet()],
    ...(settings.pets.length > 1 ? [['Remove this pet', () => void removePet(pet)] as [string, () => void]] : []),
    null,
    ['Settings…', () => void openSettings()],
    ...(isTauri ? [['Quit', () => void quit()] as [string, () => void]] : []),
  ];
  menu.replaceChildren();
  const header = document.createElement('div');
  header.className = 'menu-header';
  header.textContent = settings.needsEnabled ? `${pet.name} · ${mood}` : pet.name;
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
  await quitApp();
}

// ----------------------------------------------------------------- pointer

function pointerPos(e: PointerEvent | MouseEvent) {
  return { x: e.clientX, y: e.clientY };
}

canvas.addEventListener('pointerdown', (e) => {
  const pos = pointerPos(e);
  cursor = pos;
  if (menuPet) {
    closeMenu();
    return;
  }
  if (e.button !== 0) return;
  const pet = petAt(pos.x, pos.y);
  if (!pet) return;
  canvas.setPointerCapture(e.pointerId);
  drag = {
    pet,
    pointerId: e.pointerId,
    startX: pos.x,
    startY: pos.y,
    offX: pet.x - pos.x,
    offY: pet.y - pos.y,
    moved: false,
    samples: [{ ...pos, t: performance.now() }],
  };
  updateHover();
});

canvas.addEventListener('pointermove', (e) => {
  const pos = pointerPos(e);
  cursor = pos;
  if (!drag || e.pointerId !== drag.pointerId) {
    updateHover();
    return;
  }
  if (!drag.moved && Math.hypot(pos.x - drag.startX, pos.y - drag.startY) > 5) {
    drag.moved = true;
    drag.pet.startDrag();
  }
  if (drag.moved) {
    drag.pet.dragTo(pos.x + drag.offX, pos.y + drag.offY);
    const t = performance.now();
    drag.samples.push({ ...pos, t });
    while (drag.samples.length > 2 && t - drag.samples[0].t > 90) drag.samples.shift();
  }
  updateHover();
});

function endDrag(e: PointerEvent): void {
  if (!drag || e.pointerId !== drag.pointerId) return;
  const d = drag;
  drag = null;
  if (d.moved) {
    const a = d.samples[0];
    const b = d.samples[d.samples.length - 1];
    const dt = Math.max(16, b.t - a.t) / 1000;
    d.pet.release((b.x - a.x) / dt, (b.y - a.y) / dt);
  } else if (e.type === 'pointerup') {
    d.pet.petted();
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
      await addPet();
      break;
    case 'pomodoro':
      await togglePomodoro();
      break;
    case 'next-monitor': {
      const monitors = await listMonitors();
      if (monitors.length < 2) {
        pets[0]?.say('Only one display found', 2.5);
        return;
      }
      const idx = await setOverlayMonitor((settings.monitor + 1) % monitors.length);
      settings = await saveSettings({ ...settings, monitor: idx });
      for (const p of pets) {
        p.release(0, 0);
        p.y = p.height + 10;
      }
      break;
    }
  }
}

// --------------------------------------------------------------------- loop

function frame(t: number): void {
  const dt = (t - lastFrame) / 1000;
  lastFrame = t;
  const now = Date.now();
  // Frames pause while the PC sleeps or the overlay is hidden; catch needs up on wall-clock time.
  if (dt > 1 && settings.needsEnabled) {
    for (const p of pets) p.needs = applyOfflineDecay(p.needs, dt * 1000, settings.needsRate);
  }
  const inBounds = cursor && cursor.x >= 0 && cursor.y >= 0 && cursor.x <= renderer.width && cursor.y <= renderer.height;
  const world: World = {
    width: renderer.width,
    height: renderer.height,
    surfaces,
    cursor: inBounds ? cursor : null,
    cursorMode: settings.cursorMode,
    speed: settings.speed,
    needsEnabled: settings.needsEnabled,
    needsRate: settings.needsRate,
    rng: Math.random,
  };
  for (const p of pets) {
    p.update(dt, world);
    drainEffects(p);
  }
  for (const e of reminders.tick(now)) handleReminder(e);
  updateParticles(particles, Math.min(dt, 0.1));
  updateHover();
  renderer.draw(pets, skins, particles, settings.size, {
    hovered,
    showNeeds: settings.needsEnabled,
    timer: timerText(now),
    time: t,
  });
  requestAnimationFrame(frame);
}

// --------------------------------------------------------------------- boot

async function applySettings(next: Settings): Promise<void> {
  const sitChanged = settings && next.sitOnWindows !== settings.sitOnWindows;
  settings = next;
  reminders.configure(settings.reminders, Date.now());
  syncPets();
  if (sitChanged) await refreshSurfaces();
}

async function boot(): Promise<void> {
  settings = await loadSettings();
  resize();
  skins = await loadAllSkins();
  savedPets = await readJson<SavedPets>('pets');
  if (settings.monitor !== 0) {
    const idx = await setOverlayMonitor(settings.monitor).catch(() => 0);
    if (idx !== settings.monitor) settings = await saveSettings({ ...settings, monitor: idx });
    resize();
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
  if (isTauri) {
    const ev = await import('@tauri-apps/api/event');
    await ev.listen('app-quitting', () => void savePets());
  }
  window.addEventListener('beforeunload', () => void savePets());

  setInterval(() => void refreshSurfaces(), 400);
  setInterval(() => void savePets(), 30_000);
  requestAnimationFrame((t) => {
    lastFrame = t;
    requestAnimationFrame(frame);
  });
}

boot().catch((e) => console.error('overlay boot failed', e));
