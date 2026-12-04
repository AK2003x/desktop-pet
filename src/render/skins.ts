import { DEFAULT_SKIN } from '../shared/settings';
import { listCustomSkins, readCustomSkinFile } from '../shared/bridge';
import { frameIndex, resolveAnimation, validateManifest, type SkinManifest } from '../engine/skinManifest';

export interface LoadedSkin {
  manifest: SkinManifest;
  image: HTMLImageElement;
  alpha: ImageData | null;
  custom: boolean;
}

export interface FrameRef {
  anim: string;
  row: number;
  col: number;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`failed to load ${src}`));
    img.src = src;
  });
}

function readAlpha(img: HTMLImageElement): ImageData | null {
  try {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, c.width, c.height);
  } catch {
    return null;
  }
}

async function loadBuiltin(hit: boolean): Promise<LoadedSkin[]> {
  const index = (await fetch('skins/index.json').then((r) => r.json())) as { skins: string[] };
  const out: LoadedSkin[] = [];
  for (const id of index.skins) {
    try {
      const manifest = validateManifest(await fetch(`skins/${id}/skin.json`).then((r) => r.json()), id);
      const image = await loadImage(`skins/${id}/${manifest.image}`);
      out.push({ manifest, image, alpha: hit ? readAlpha(image) : null, custom: false });
    } catch (e) {
      console.warn(`built-in skin ${id} failed`, e);
    }
  }
  return out;
}

async function loadCustom(taken: Set<string>, hit: boolean): Promise<LoadedSkin[]> {
  const out: LoadedSkin[] = [];
  for (const entry of await listCustomSkins()) {
    try {
      const manifest = validateManifest(JSON.parse(entry.manifest), entry.dir);
      if (taken.has(manifest.id)) manifest.id = `custom-${manifest.id}`;
      const bytes = await readCustomSkinFile(entry.dir, manifest.image);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
      const image = await loadImage(url);
      taken.add(manifest.id);
      out.push({ manifest, image, alpha: hit ? readAlpha(image) : null, custom: true });
    } catch (e) {
      console.warn(`custom skin ${entry.dir} failed`, e);
    }
  }
  return out;
}

export async function loadAllSkins(opts: { hitTesting?: boolean } = {}): Promise<Map<string, LoadedSkin>> {
  const hit = opts.hitTesting ?? true;
  const builtin = await loadBuiltin(hit);
  const custom = await loadCustom(new Set(builtin.map((s) => s.manifest.id)), hit);
  return new Map([...builtin, ...custom].map((s) => [s.manifest.id, s]));
}

export function pickSkin(skins: Map<string, LoadedSkin>, id: string): LoadedSkin | undefined {
  return skins.get(id) ?? skins.get(DEFAULT_SKIN) ?? skins.values().next().value;
}

export function currentFrame(skin: LoadedSkin, wanted: string, seconds: number): FrameRef {
  const anim = resolveAnimation(skin.manifest, wanted);
  const def = skin.manifest.animations[anim];
  return { anim, row: def.row, col: frameIndex(def, seconds) };
}

/**
 * Pixel-accurate hit test. `tolerance` (in sprite pixels) grows the clickable area slightly so the
 * overlay starts capturing the mouse just before the cursor reaches the pet; that way the first
 * click lands on the pet instead of falling through to the app underneath.
 */
export function hitFrame(skin: LoadedSkin, f: FrameRef, fx: number, fy: number, tolerance = 1): boolean {
  const { frameWidth: fw, frameHeight: fh } = skin.manifest;
  if (fx < -tolerance || fy < -tolerance || fx > fw + tolerance || fy > fh + tolerance) return false;
  if (!skin.alpha) return fx >= 0 && fy >= 0 && fx < fw && fy < fh;
  const { data, width, height } = skin.alpha;
  for (let dy = -tolerance; dy <= tolerance; dy++)
    for (let dx = -tolerance; dx <= tolerance; dx++) {
      const x = Math.floor(fx) + dx;
      const y = Math.floor(fy) + dy;
      if (x < 0 || y < 0 || x >= fw || y >= fh) continue;
      const sx = f.col * fw + x;
      const sy = f.row * fh + y;
      if (sx >= width || sy >= height) continue;
      if (data[(sy * width + sx) * 4 + 3] > 24) return true;
    }
  return false;
}
