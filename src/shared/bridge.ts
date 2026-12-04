import type { Settings } from './settings';
import type { WinRect } from '../engine/surfaces';
import type { Display } from '../engine/displays';

/** True inside the Tauri app; false when the page is opened in a plain browser (dev preview). */
export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

type Unlisten = () => void;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(cmd, args);
}

/**
 * Listen for an event sent to this window or to every window (Tauri), or a same-origin broadcast
 * (browser preview). Tauri's global listen() would also receive other windows' events.
 */
export async function on<T>(event: string, cb: (payload: T) => void): Promise<Unlisten> {
  if (isTauri) {
    const w = await import('@tauri-apps/api/webviewWindow');
    return w.getCurrentWebviewWindow().listen<T>(event, (e) => cb(e.payload));
  }
  const handler = (e: MessageEvent) => {
    if (e.data?.type === event) cb(e.data.payload as T);
  };
  const local = (payload: unknown) => cb(payload as T);
  if (!localListeners.has(event)) localListeners.set(event, new Set());
  localListeners.get(event)!.add(local);
  channel?.addEventListener('message', handler);
  return () => {
    localListeners.get(event)?.delete(local);
    channel?.removeEventListener('message', handler);
  };
}

function broadcastLocal(event: string, payload: unknown): void {
  channel?.postMessage({ type: event, payload });
  // BroadcastChannel never delivers to its own sender, but Tauri events do; mirror that.
  localListeners.get(event)?.forEach((fn) => fn(payload));
}

/** Emit to every window (including the sender in Tauri). */
export async function emitAll(event: string, payload?: unknown): Promise<void> {
  if (isTauri) {
    const ev = await import('@tauri-apps/api/event');
    await ev.emit(event, payload);
  } else broadcastLocal(event, payload);
}

export async function emitTo(label: string, event: string, payload?: unknown): Promise<void> {
  if (isTauri) {
    const ev = await import('@tauri-apps/api/event');
    await ev.emitTo(label, event, payload);
  } else broadcastLocal(event, payload);
}

const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('desktop-pet') : null;
const localListeners = new Map<string, Set<(payload: unknown) => void>>();

// ------------------------------------------------------------------ storage

export async function readJson<T>(name: string): Promise<T | null> {
  try {
    const text = isTauri ? await invoke<string | null>('read_json', { name }) : localStorage.getItem(`desktop-pet:${name}`);
    return text ? (JSON.parse(text) as T) : null;
  } catch (e) {
    console.warn(`readJson(${name}) failed`, e);
    return null;
  }
}

export async function writeJson(name: string, data: unknown): Promise<void> {
  const contents = JSON.stringify(data, null, 2);
  if (isTauri) await invoke('write_json', { name, contents });
  else localStorage.setItem(`desktop-pet:${name}`, contents);
}

export interface SavedPet {
  needs: unknown;
  display?: number;
}

export interface SavedPets {
  savedAt: number;
  pets: Record<string, SavedPet>;
}

/** Merge some pets' state into pets.json without clobbering pets owned by other displays. */
export async function mergePets(entries: Record<string, SavedPet>, keep?: string[]): Promise<void> {
  if (isTauri) {
    await invoke('merge_pets', { entries, keep: keep ?? null });
    return;
  }
  const current = (await readJson<SavedPets>('pets')) ?? { savedAt: 0, pets: {} };
  const pets = { ...current.pets, ...entries };
  if (keep) for (const id of Object.keys(pets)) if (!keep.includes(id)) delete pets[id];
  await writeJson('pets', { savedAt: Date.now(), pets });
}

// ----------------------------------------------------------------- settings

export const broadcastSettings = (s: Settings) => emitAll('settings-changed', s);
export const onSettingsChanged = (cb: (s: Settings) => void) => on<Settings>('settings-changed', cb);

// ------------------------------------------------------------------ overlay

/** This overlay's label, e.g. "overlay-1". The browser preview acts as the primary display. */
export async function overlayLabel(): Promise<string> {
  if (!isTauri) return 'overlay-0';
  const w = await import('@tauri-apps/api/webviewWindow');
  return w.getCurrentWebviewWindow().label;
}

export async function listDisplays(): Promise<Display[]> {
  if (isTauri) return invoke<Display[]>('list_displays');
  const dpr = window.devicePixelRatio || 1;
  return [{ index: 0, label: 'overlay-0', name: 'Browser', primary: true, x: 0, y: 0, width: innerWidth * dpr, height: innerHeight * dpr, scale: dpr }];
}

export async function setClickThrough(ignore: boolean): Promise<void> {
  if (isTauri) await invoke('set_click_through', { ignore });
}

/** Cursor position relative to this overlay, in CSS pixels, even while click-through is on. */
export function onCursor(cb: (p: { x: number; y: number }) => void): Promise<Unlisten> {
  if (isTauri) return on<{ x: number; y: number }>('cursor', cb);
  const handler = (e: MouseEvent) => cb({ x: e.clientX, y: e.clientY });
  window.addEventListener('mousemove', handler);
  return Promise.resolve(() => window.removeEventListener('mousemove', handler));
}

export async function getWindowRects(): Promise<WinRect[]> {
  if (!isTauri) return [];
  try {
    return await invoke<WinRect[]>('get_window_rects');
  } catch {
    return [];
  }
}

export async function getIdleMs(): Promise<number> {
  if (!isTauri) return 0;
  try {
    return (await invoke<number>('get_idle_seconds')) * 1000;
  } catch {
    return 0;
  }
}

export type TrayAction = 'feed' | 'play' | 'add-pet' | 'pomodoro' | 'next-monitor';

export const onTrayAction = (cb: (a: TrayAction) => void) => on<TrayAction>('tray-action', cb);

/** Same as clicking the tray item; every overlay receives it. */
export const sendTrayAction = (action: TrayAction) => emitAll('tray-action', action);

export async function setPomodoroLabel(running: boolean): Promise<void> {
  if (isTauri) await invoke('set_pomodoro_label', { running });
}

export async function setTrayStatus(text: string | null): Promise<void> {
  if (isTauri) await invoke('set_tray_status', { text });
}

export async function openSettings(): Promise<void> {
  if (isTauri) await invoke('open_settings');
  else window.open('/settings.html', 'desktop-pet-settings', 'width=520,height=760');
}

// -------------------------------------------------------------------- skins

export interface CustomSkinEntry {
  dir: string;
  manifest: string;
}

export async function listCustomSkins(): Promise<CustomSkinEntry[]> {
  if (!isTauri) return [];
  try {
    return await invoke<CustomSkinEntry[]>('list_custom_skins');
  } catch (e) {
    console.warn('listCustomSkins failed', e);
    return [];
  }
}

export async function readCustomSkinFile(dir: string, file: string): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>('read_custom_skin_file', { dir, file });
}

export async function openSkinsFolder(): Promise<void> {
  if (isTauri) await invoke('open_skins_folder');
}

// ------------------------------------------------------------ notifications

let notifyPermission: boolean | null = null;

export async function notify(title: string, body: string): Promise<void> {
  if (isTauri) {
    const n = await import('@tauri-apps/plugin-notification');
    if (notifyPermission === null) {
      notifyPermission = await n.isPermissionGranted();
      if (!notifyPermission) notifyPermission = (await n.requestPermission()) === 'granted';
    }
    if (notifyPermission) n.sendNotification({ title, body });
    return;
  }
  if (typeof Notification === 'undefined') return;
  if (Notification.permission === 'default') await Notification.requestPermission();
  if (Notification.permission === 'granted') new Notification(title, { body });
}

// ---------------------------------------------------------------- autostart

export async function setAutostart(enabled: boolean): Promise<boolean> {
  if (!isTauri) return enabled;
  const a = await import('@tauri-apps/plugin-autostart');
  if (enabled) await a.enable();
  else await a.disable();
  return a.isEnabled();
}

export async function getAutostart(): Promise<boolean | null> {
  if (!isTauri) return null;
  const a = await import('@tauri-apps/plugin-autostart');
  return a.isEnabled();
}

// ------------------------------------------------------------------ updates

export interface UpdateInfo {
  version: string;
  notes?: string;
  install: (onProgress?: (fraction: number) => void) => Promise<void>;
}

/** Returns the available update, or null when up to date / not running in Tauri. */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  if (!isTauri) return null;
  const { check } = await import('@tauri-apps/plugin-updater');
  const update = await check();
  if (!update) return null;
  return {
    version: update.version,
    notes: update.body,
    install: async (onProgress) => {
      let total = 0;
      let done = 0;
      await update.downloadAndInstall((e) => {
        if (e.event === 'Started') total = e.data.contentLength ?? 0;
        else if (e.event === 'Progress') {
          done += e.data.chunkLength;
          if (total) onProgress?.(done / total);
        }
      });
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    },
  };
}

export async function quitApp(): Promise<void> {
  if (isTauri) await invoke('quit_app');
}

/** Run `cb` before this window closes (Tauri) or unloads (browser). */
export async function beforeClose(cb: () => Promise<void> | void): Promise<void> {
  if (isTauri) {
    const w = await import('@tauri-apps/api/window');
    await w.getCurrentWindow().onCloseRequested(async () => {
      await cb();
    });
  } else window.addEventListener('pagehide', () => void cb());
}
