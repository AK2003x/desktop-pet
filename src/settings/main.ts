import { loadAllSkins, type LoadedSkin } from '../render/skins';
import {
  getAutostart,
  isTauri,
  onSettingsChanged,
  openSkinsFolder,
  sendTrayAction,
  setAutostart,
  type TrayAction,
} from '../shared/bridge';
import { MAX_PETS, newPetId, type Settings } from '../shared/settings';
import { loadSettings, saveSettings } from '../shared/settingsStore';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let settings: Settings;
let skins = new Map<string, LoadedSkin>();
let saveTimer: number | undefined;

function flashSaved(text = 'Saved'): void {
  const el = $('saved');
  el.textContent = text;
  window.setTimeout(() => {
    if (el.textContent === text) el.textContent = '';
  }, 1500);
}

function queueSave(): void {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(async () => {
    settings = await saveSettings(settings);
    flashSaved();
  }, 250);
}

function drawPreview(canvas: HTMLCanvasElement, skinId: string): void {
  const skin = skins.get(skinId);
  const ctx = canvas.getContext('2d');
  if (!skin || !ctx) return;
  const m = skin.manifest;
  canvas.width = m.frameWidth;
  canvas.height = m.frameHeight;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const row = m.animations.idle.row;
  ctx.drawImage(skin.image, 0, row * m.frameHeight, m.frameWidth, m.frameHeight, 0, 0, m.frameWidth, m.frameHeight);
}

function renderPets(): void {
  const host = $('pets');
  host.replaceChildren();
  settings.pets.forEach((pet, i) => {
    const row = document.createElement('div');
    row.className = 'pet-row';

    const preview = document.createElement('canvas');
    drawPreview(preview, pet.skin);

    const name = document.createElement('input');
    name.type = 'text';
    name.value = pet.name;
    name.maxLength = 40;
    name.setAttribute('aria-label', 'Pet name');
    name.addEventListener('input', () => {
      settings.pets[i].name = name.value.trim() || 'Pet';
      queueSave();
    });

    const skin = document.createElement('select');
    skin.setAttribute('aria-label', 'Skin');
    for (const s of skins.values()) {
      const o = document.createElement('option');
      o.value = s.manifest.id;
      o.textContent = s.custom ? `${s.manifest.name} (custom)` : s.manifest.name;
      skin.appendChild(o);
    }
    if (!skins.has(pet.skin)) {
      const o = document.createElement('option');
      o.value = pet.skin;
      o.textContent = `${pet.skin} (missing)`;
      skin.appendChild(o);
    }
    skin.value = pet.skin;
    skin.addEventListener('change', () => {
      settings.pets[i].skin = skin.value;
      drawPreview(preview, skin.value);
      queueSave();
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'danger';
    remove.textContent = 'Remove';
    remove.disabled = settings.pets.length <= 1;
    remove.addEventListener('click', () => {
      settings.pets.splice(i, 1);
      renderPets();
      queueSave();
    });

    row.append(preview, name, skin, remove);
    host.appendChild(row);
  });
  ($('add-pet') as HTMLButtonElement).disabled = settings.pets.length >= MAX_PETS;
}

function bindRange(id: 'size' | 'speed' | 'needsRate', fmt: (v: number) => string): void {
  const input = $<HTMLInputElement>(id);
  const out = $(`${id}-out`);
  input.value = String(settings[id]);
  out.textContent = fmt(settings[id]);
  input.oninput = () => {
    settings[id] = Number(input.value);
    out.textContent = fmt(settings[id]);
    queueSave();
  };
}

function bindCheck(id: string, get: () => boolean, set: (v: boolean) => void): void {
  const input = $<HTMLInputElement>(id);
  input.checked = get();
  input.onchange = () => {
    set(input.checked);
    queueSave();
  };
}

function bindNumber(id: string, get: () => number, set: (v: number) => void): void {
  const input = $<HTMLInputElement>(id);
  input.value = String(get());
  input.onchange = () => {
    const n = Number(input.value);
    if (Number.isFinite(n) && n > 0) {
      set(Math.round(n));
      queueSave();
    } else input.value = String(get());
  };
}

function renderAll(): void {
  renderPets();
  bindRange('size', (v) => `${v}×`);
  bindRange('speed', (v) => `${v}×`);
  bindRange('needsRate', (v) => `${v}×`);
  const cursorMode = $<HTMLSelectElement>('cursorMode');
  cursorMode.value = settings.cursorMode;
  cursorMode.onchange = () => {
    settings.cursorMode = cursorMode.value as Settings['cursorMode'];
    queueSave();
  };
  bindCheck('sitOnWindows', () => settings.sitOnWindows, (v) => (settings.sitOnWindows = v));
  bindCheck('needsEnabled', () => settings.needsEnabled, (v) => (settings.needsEnabled = v));
  const r = settings.reminders;
  bindCheck('break-enabled', () => r.break.enabled, (v) => (r.break.enabled = v));
  bindNumber('break-interval', () => r.break.intervalMin, (v) => (r.break.intervalMin = v));
  bindCheck('water-enabled', () => r.water.enabled, (v) => (r.water.enabled = v));
  bindNumber('water-interval', () => r.water.intervalMin, (v) => (r.water.intervalMin = v));
  bindNumber('pomodoro-work', () => r.pomodoroWorkMin, (v) => (r.pomodoroWorkMin = v));
  bindNumber('pomodoro-break', () => r.pomodoroBreakMin, (v) => (r.pomodoroBreakMin = v));
  bindCheck('notifications', () => r.notifications, (v) => (r.notifications = v));
}

async function initAutostart(): Promise<void> {
  const box = $<HTMLInputElement>('autostart');
  const note = $('autostart-note');
  const actual = await getAutostart().catch(() => null);
  box.checked = actual ?? settings.autostart;
  if (!isTauri) {
    box.disabled = true;
    note.textContent = 'Only available in the installed app.';
  }
  box.onchange = async () => {
    try {
      const enabled = await setAutostart(box.checked);
      box.checked = enabled;
      settings.autostart = enabled;
      queueSave();
    } catch (e) {
      box.checked = !box.checked;
      note.textContent = `Could not change launch-at-login: ${e}`;
    }
  };
}

async function boot(): Promise<void> {
  settings = await loadSettings();
  skins = await loadAllSkins();
  renderAll();
  await initAutostart();

  $('add-pet').onclick = () => {
    if (settings.pets.length >= MAX_PETS) return;
    const ids = [...skins.keys()];
    settings.pets.push({
      id: newPetId(settings.pets),
      name: `Pet ${settings.pets.length + 1}`,
      skin: ids[settings.pets.length % Math.max(1, ids.length)] ?? 'chibi-me',
    });
    renderPets();
    queueSave();
  };
  $('open-skins').onclick = () => void openSkinsFolder();
  $<HTMLButtonElement>('open-skins').disabled = !isTauri;
  $('next-monitor').onclick = () => void sendTrayAction('next-monitor');
  document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((b) => {
    b.onclick = () => void sendTrayAction(b.dataset.action as TrayAction);
  });

  // Keep in sync with changes made from the overlay (add/remove pet, display moves).
  await onSettingsChanged((s) => {
    const focused = document.activeElement;
    if (focused && focused !== document.body && focused.tagName !== 'BUTTON') return;
    settings = s;
    renderAll();
  });
}

boot().catch((e) => {
  document.body.textContent = `Failed to load settings: ${e}`;
});
