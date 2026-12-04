export interface AnimationDef {
  row: number;
  frames: number;
  fps: number;
  loop?: boolean;
}

export interface SkinManifest {
  id: string;
  name: string;
  author?: string;
  image: string;
  frameWidth: number;
  frameHeight: number;
  /** Integer pixel-art upscale before the user's size setting is applied. */
  scale: number;
  animations: Record<string, AnimationDef>;
}

/** Ordered fallbacks so a skin only has to provide `idle`. */
const FALLBACKS: Record<string, string[]> = {
  run: ['walk'],
  chase: ['run', 'walk'],
  walk: [],
  throw: ['happy'],
  climb: ['walk'],
  cling: ['climb', 'sit'],
  sit: [],
  sleep: ['sit'],
  fall: ['dragged'],
  dragged: ['fall'],
  land: ['sit'],
  pet: ['happy'],
  eat: ['happy'],
  happy: [],
  sad: ['sit'],
};

export function resolveAnimation(m: SkinManifest, wanted: string): string {
  if (m.animations[wanted]) return wanted;
  for (const alt of FALLBACKS[wanted] ?? []) if (m.animations[alt]) return alt;
  return m.animations.idle ? 'idle' : Object.keys(m.animations)[0];
}

export function frameIndex(anim: AnimationDef, seconds: number): number {
  const i = Math.floor(Math.max(0, seconds) * anim.fps);
  return anim.loop === false ? Math.min(i, anim.frames - 1) : i % anim.frames;
}

const ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

/** Validate untrusted skin.json content. Throws with a readable message. */
export function validateManifest(raw: unknown, fallbackId?: string): SkinManifest {
  if (!raw || typeof raw !== 'object') throw new Error('skin.json must be an object');
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' && ID_RE.test(r.id) ? r.id : fallbackId;
  if (!id || !ID_RE.test(id)) throw new Error('skin id must be letters, numbers, - or _');
  const int = (v: unknown, name: string, min: number, max: number) => {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max)
      throw new Error(`${name} must be an integer between ${min} and ${max}`);
    return v;
  };
  const image = typeof r.image === 'string' ? r.image : 'sprite.png';
  if (!/^[\w.-]+\.png$/i.test(image)) throw new Error('image must be a .png file name in the skin folder');
  const frameWidth = int(r.frameWidth, 'frameWidth', 4, 512);
  const frameHeight = int(r.frameHeight, 'frameHeight', 4, 512);
  const scale = r.scale === undefined ? 1 : int(r.scale, 'scale', 1, 16);
  if (!r.animations || typeof r.animations !== 'object') throw new Error('animations is required');

  const animations: Record<string, AnimationDef> = {};
  for (const [name, a] of Object.entries(r.animations as Record<string, unknown>)) {
    if (!a || typeof a !== 'object') continue;
    const d = a as Record<string, unknown>;
    animations[name] = {
      row: int(d.row, `${name}.row`, 0, 255),
      frames: int(d.frames, `${name}.frames`, 1, 256),
      fps: typeof d.fps === 'number' && d.fps > 0 && d.fps <= 60 ? d.fps : 4,
      ...(d.loop === false ? { loop: false } : {}),
    };
  }
  if (!animations.idle) throw new Error('an "idle" animation is required');

  return {
    id,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 60) : id,
    author: typeof r.author === 'string' ? r.author.slice(0, 80) : undefined,
    image,
    frameWidth,
    frameHeight,
    scale,
    animations,
  };
}
