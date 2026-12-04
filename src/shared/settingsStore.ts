import { DEFAULT_SETTINGS, normalizeSettings, type Settings } from './settings';
import { broadcastSettings, readJson, writeJson } from './bridge';

export async function loadSettings(): Promise<Settings> {
  const raw = await readJson<unknown>('settings');
  return raw ? normalizeSettings(raw) : structuredClone(DEFAULT_SETTINGS);
}

export async function saveSettings(s: Settings): Promise<Settings> {
  const clean = normalizeSettings(s);
  await writeJson('settings', clean);
  await broadcastSettings(clean);
  return clean;
}
