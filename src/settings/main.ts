import { loadAllSkins, type LoadedSkin } from '../render/skins';
import {
  beforeClose,
  checkForUpdate,
  getAutostart,
  isTauri,
  onSettingsChanged,
  openSkinsFolder,
  sendTrayAction,
  setAutostart,
  type TrayAction,
  type UpdateInfo,
} from '../shared/bridge';
import { MAX_PETS, newPetId, type Settings } from '../shared/settings';
import { loadSettings, saveSettings } from '../shared/settingsStore';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let settings: Settings;
let skins = new Map<string, LoadedSkin>();
let saveTimer: number | undefined;
let pendingSave = false;
let lastSavedJson = '';

function flashSaved(text = 'Saved'): void {
  const el = $('saved');
  el.textContent = text;
  window.setTimeout(() => {
    if (el.textContent === text) el.textContent = '';
  }, 1500);
}

async function flushSave(): Promise<void> {
  window.clearTimeout(saveTimer);
  if (!pendingSave) return;
  pendingSave = false;
  settings = await saveSettings(settings);
  lastSavedJson = JSON.stringify(settings);
  flashSaved();
}

function queueSave(): void {
  pendingSave = true;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void flushSave(), 250);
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

/** Rebuild the pet rows, keeping keyboard focus/caret in a name field if the user is typing. */
function renderPets(): void {
  const host = $('pets');
  const focused = document.activeElement as HTMLInputElement | null;
  const focusId = focused?.dataset.petName ?? null;
  const caret = focusId ? focused?.selectionStart ?? null : null;
  host.replaceChildren();
  settings.pets.forEach((pet) => {
    const row = document.createElement('div');
    row.className = 'pet-row';

    const preview = document.createElement('canvas');
    drawPreview(preview, pet.skin);

    const name = document.createElement('input');
    name.type = 'text';
    name.value = pet.name;
    name.maxLength = 40;
    name.dataset.petName = pet.id;
    name.setAttribute('aria-label', 'Pet name');
    name.addEventListener('input', () => {
      const p = settings.pets.find((x) => x.id === pet.id);
      if (p) p.name = name.value.trim() || 'Pet';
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
      const p = settings.pets.find((x) => x.id === pet.id);
      if (p) p.skin = skin.value;
      drawPreview(preview, skin.value);
      queueSave();
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'danger';
    remove.textContent = 'Remove';
    remove.disabled = settings.pets.length <= 1;
    remove.addEventListener('click', () => {
      settings.pets = settings.pets.filter((x) => x.id !== pet.id);
      renderPets();
      queueSave();
    });

    row.append(preview, name, skin, remove);
    host.appendChild(row);
    if (focusId === pet.id) {
      name.focus();
      if (caret !== null) name.setSelectionRange(caret, caret);
    }
  });
  ($('add-pet') as HTMLButtonElement).disabled = settings.pets.length >= MAX_PETS;
}

// Each control reads/writes through getters on the *current* `settings`, so replacing the object
// when another window saves never leaves a control editing a stale copy.
function bindRange(id: 'size' | 'speed' | 'needsRate', fmt: (v: number) => string): void {
  const input = $<HTMLInputElement>(id);
  const out = $(`${id}-out`);
  if (document.activeElement !== input) input.value = String(settings[id]);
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
  if (document.activeElement !== input) input.value = String(get());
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
  const rem = () => settings.reminders;
  bindCheck('sitOnWindows', () => settings.sitOnWindows, (v) => (settings.sitOnWindows = v));
  bindCheck('needsEnabled', () => settings.needsEnabled, (v) => (settings.needsEnabled = v));
  bindCheck('break-enabled', () => rem().break.enabled, (v) => (rem().break.enabled = v));
  bindNumber('break-interval', () => rem().break.intervalMin, (v) => (rem().break.intervalMin = v));
  bindCheck('water-enabled', () => rem().water.enabled, (v) => (rem().water.enabled = v));
  bindNumber('water-interval', () => rem().water.intervalMin, (v) => (rem().water.intervalMin = v));
  bindNumber('pomodoro-work', () => rem().pomodoroWorkMin, (v) => (rem().pomodoroWorkMin = v));
  bindNumber('pomodoro-break', () => rem().pomodoroBreakMin, (v) => (rem().pomodoroBreakMin = v));
  bindCheck('notifications', () => rem().notifications, (v) => (rem().notifications = v));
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

function initUpdates(): void {
  const button = $<HTMLButtonElement>('check-update');
  const status = $('update-status');
  let found: UpdateInfo | null = null;
  if (!isTauri) {
    button.disabled = true;
    status.textContent = 'Only available in the installed app.';
    return;
  }
  button.onclick = async () => {
    button.disabled = true;
    try {
      if (!found) {
        status.textContent = 'Checking…';
        found = await checkForUpdate();
        status.textContent = found ? `Version ${found.version} is available.` : "You're up to date.";
        button.textContent = found ? `Install ${found.version} and restart` : 'Check for updates';
      } else {
        await flushSave();
        status.textContent = 'Downloading…';
        await found.install((f) => (status.textContent = `Downloading… ${Math.round(f * 100)}%`));
      }
    } catch (e) {
      status.textContent = `Update failed: ${e}`;
    } finally {
      button.disabled = false;
    }
  };
}

async function boot(): Promise<void> {
  settings = await loadSettings();
  lastSavedJson = JSON.stringify(settings);
  skins = await loadAllSkins({ hitTesting: false });
  renderAll();
  await initAutostart();
  initUpdates();
  $('version').textContent = typeof __APP_VERSION__ === 'string' ? `v${__APP_VERSION__}` : 'dev';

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

  // Adopt changes made elsewhere (tray "Add a pet", display moves…), ignoring our own echoes.
  // Unsaved local edits are re-applied on top so neither side's change is lost.
  await onSettingsChanged((incoming) => {
    const json = JSON.stringify(incoming);
    if (json === lastSavedJson) return;
    lastSavedJson = json;
    if (pendingSave) {
      settings = { ...incoming, ...pickLocalEdits(settings, incoming) };
      queueSave();
    } else settings = incoming;
    renderAll();
  });
  await beforeClose(flushSave);
}

/** Keep the user's in-flight form edits but take the pet list from the newer incoming copy. */
function pickLocalEdits(local: Settings, incoming: Settings): Partial<Settings> {
  const pets = incoming.pets.map((p) => {
    const mine = local.pets.find((x) => x.id === p.id);
    return mine ? { ...p, name: mine.name, skin: mine.skin } : p;
  });
  const { pets: _ignored, monitor: _monitor, ...rest } = local;
  return { ...rest, pets };
}

boot().catch((e) => {
  document.body.textContent = `Failed to load settings: ${e}`;
});
