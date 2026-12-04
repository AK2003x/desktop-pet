import type { Settings } from './settings';
import type { WinRect } from '../engine/surfaces';

/** True inside the Tauri app; false when the page is opened in a plain browser (dev preview). */
export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

type Unlisten = () => void;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(cmd, args);
}

async function listen<T>(event: string, cb: (payload: T) => void): Promise<Unlisten> {
  const ev = await import('@tauri-apps/api/event');
  return ev.listen<T>(event, (e) => cb(e.payload));
}

const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('desktop-pet') : null;

function onChannel<T>(type: string, cb: (payload: T) => void): Unlisten {
  if (!channel) return () => {};
  const handler = (e: MessageEvent) => {
    if (e.data?.type === type) cb(e.data.payload as T);
  };
  channel.addEventListener('message', handler);
  return () => channel.removeEventListener('message', handler);
}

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

// ----------------------------------------------------------------- settings

export async function broadcastSettings(s: Settings): Promise<void> {
  if (isTauri) {
    const ev = await import('@tauri-apps/api/event');
    await ev.emit('settings-changed', s);
  } else channel?.postMessage({ type: 'settings-changed', payload: s });
}

export function onSettingsChanged(cb: (s: Settings) => void): Promise<Unlisten> {
  return isTauri ? listen<Settings>('settings-changed', cb) : Promise.resolve(onChannel('settings-changed', cb));
}

// ------------------------------------------------------------------ overlay

export async function setClickThrough(ignore: boolean): Promise<void> {
  if (isTauri) await invoke('set_click_through', { ignore });
}

/** Cursor position relative to the overlay, in CSS pixels, even while click-through is on. */
export function onCursor(cb: (p: { x: number; y: number }) => void): Promise<Unlisten> {
  if (isTauri) return listen<{ x: number; y: number }>('cursor', cb);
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

export interface MonitorInfo {
  index: number;
  name: string;
  primary: boolean;
}

export async function listMonitors(): Promise<MonitorInfo[]> {
  return isTauri ? invoke<MonitorInfo[]>('list_monitors') : [{ index: 0, name: 'Browser', primary: true }];
}

export async function setOverlayMonitor(index: number): Promise<number> {
  return isTauri ? invoke<number>('set_overlay_monitor', { index }) : 0;
}

export type TrayAction = 'feed' | 'play' | 'add-pet' | 'pomodoro' | 'next-monitor';

export function onTrayAction(cb: (a: TrayAction) => void): Promise<Unlisten> {
  return isTauri ? listen<TrayAction>('tray-action', cb) : Promise.resolve(onChannel('tray-action', cb));
}

/** Lets the settings window trigger the same actions as the tray menu. */
export async function sendTrayAction(action: TrayAction): Promise<void> {
  if (isTauri) {
    const ev = await import('@tauri-apps/api/event');
    await ev.emitTo('overlay', 'tray-action', action);
  } else channel?.postMessage({ type: 'tray-action', payload: action });
}

export async function setPomodoroLabel(running: boolean): Promise<void> {
  if (isTauri) await invoke('set_pomodoro_label', { running });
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

export async function quitApp(): Promise<void> {
  if (isTauri) await invoke('quit_app');
}
