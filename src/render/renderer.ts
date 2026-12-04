import type { Pet, Rope } from '../engine/pet';
import { currentFrame, pickSkin, type LoadedSkin } from './skins';

export interface Particle {
  kind: 'heart' | 'note' | 'sparkle';
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

export interface DrawOptions {
  hovered: Pet | null;
  showNeeds: boolean;
  timer: string | null;
  time: number;
}

const HEART = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];
const SPARKLE = ['..X..', '.XXX.', 'XXXXX', '.XXX.', '..X..'];

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  width = 0;
  height = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas not supported');
    this.ctx = ctx;
  }

  resize(width: number, height: number): void {
    this.dpr = window.devicePixelRatio || 1;
    this.width = width;
    this.height = height;
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
  }

  draw(pets: Pet[], skins: Map<string, LoadedSkin>, particles: Particle[], sizeMul: number, o: DrawOptions): void {
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;

    for (const pet of pets) if (pet.rope) this.drawRope(pet, pet.rope);
    for (const pet of pets) {
      const skin = pickSkin(skins, pet.skin);
      if (skin) this.drawPet(pet, skin, sizeMul);
    }
    for (const p of particles) this.drawParticle(p);
    for (const pet of pets) {
      if (pet.state === 'sleep') this.drawZzz(pet, o.time);
      if (pet.bubble) this.drawBubble(pet, pet.bubble.text);
    }
    if (o.hovered) this.drawHoverInfo(o.hovered, o.showNeeds);
    if (o.timer && pets[0]) this.drawTimer(pets[0], o.timer);
  }

  private drawPet(pet: Pet, skin: LoadedSkin, sizeMul: number): void {
    const { ctx } = this;
    const m = skin.manifest;
    const scale = m.scale * sizeMul;
    const w = m.frameWidth * scale;
    const h = m.frameHeight * scale;
    const f = currentFrame(skin, pet.animation, pet.stateTime);
    const snap = (v: number) => Math.round(v * this.dpr) / this.dpr;
    const x = snap(pet.x - w / 2);
    const y = snap(pet.y - h);
    ctx.save();
    if (pet.facing < 0) {
      ctx.translate(snap(pet.x) * 2, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(skin.image, f.col * m.frameWidth, f.row * m.frameHeight, m.frameWidth, m.frameHeight, x, y, w, h);
    ctx.restore();
  }

  /** Rope and three-pronged hook, flying from the pet's hands up to the window's top edge. */
  private drawRope(pet: Pet, rope: Rope): void {
    const { ctx } = this;
    const hand = pet.y - pet.height * 0.35;
    const top = Math.max(6, rope.top);
    const head = hand + (top - hand) * rope.progress;
    // A little sideways swing while the hook is in the air.
    const x = rope.x + Math.sin(rope.progress * Math.PI) * 18 * -pet.facing;
    const tail = rope.progress < 1 ? hand : rope.bottom;
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(rope.x, tail);
      ctx.lineTo(x, head);
      ctx.moveTo(x - 8, head + 7);
      ctx.quadraticCurveTo(x - 8, head - 5, x, head);
      ctx.quadraticCurveTo(x + 8, head - 5, x + 8, head + 7);
    };
    ctx.lineCap = 'round';
    // Dark edge under a light core, so it shows on any wallpaper.
    for (const [color, width] of [['#1d1b22', 5], ['#d9b46f', 2]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      path();
      ctx.stroke();
    }
  }

  private pixelShape(shape: string[], x: number, y: number, size: number, color: string, alpha: number): void {
    const { ctx } = this;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    const w = shape[0].length;
    shape.forEach((row, r) => {
      for (let c = 0; c < row.length; c++) {
        if (row[c] === 'X') ctx.fillRect(x + (c - w / 2) * size, y + (r - shape.length / 2) * size, size, size);
      }
    });
    ctx.globalAlpha = 1;
  }

  private drawParticle(p: Particle): void {
    const a = Math.min(1, p.life / (p.maxLife * 0.5));
    if (p.kind === 'heart') this.pixelShape(HEART, p.x, p.y, 3, '#ff5c8a', a);
    else if (p.kind === 'sparkle') this.pixelShape(SPARKLE, p.x, p.y, 2, '#ffd34d', a);
    else {
      const { ctx } = this;
      ctx.globalAlpha = a;
      ctx.fillStyle = '#6b5cff';
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('♪', p.x, p.y);
      ctx.globalAlpha = 1;
    }
  }

  private headY(pet: Pet): number {
    return pet.y - pet.height * 0.92;
  }

  private drawZzz(pet: Pet, time: number): void {
    const { ctx } = this;
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.textAlign = 'left';
    for (let i = 0; i < 3; i++) {
      const t = (time / 1000 + i * 0.7) % 2.1;
      ctx.globalAlpha = Math.max(0, 1 - t / 2.1);
      ctx.fillStyle = '#5a6cff';
      ctx.fillText(i % 2 ? 'Z' : 'z', pet.x + pet.width * 0.22 + t * 10, this.headY(pet) - t * 18 + 10);
    }
    ctx.globalAlpha = 1;
  }

  private roundRect(x: number, y: number, w: number, h: number, r: number): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  private clampX(x: number, w: number): number {
    return Math.min(Math.max(x, 4), Math.max(4, this.width - w - 4));
  }

  private drawBubble(pet: Pet, text: string): void {
    const { ctx } = this;
    ctx.font = '600 13px system-ui, sans-serif';
    const tw = ctx.measureText(text).width;
    const w = tw + 18;
    const h = 26;
    const bx = this.clampX(pet.x - w / 2, w);
    const by = Math.max(4, this.headY(pet) - h - 12);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#1d1b22';
    ctx.lineWidth = 2;
    this.roundRect(bx, by, w, h, 8);
    ctx.fill();
    ctx.stroke();
    const tx = Math.min(Math.max(pet.x, bx + 12), bx + w - 12);
    ctx.beginPath();
    ctx.moveTo(tx - 6, by + h - 1);
    ctx.lineTo(tx, by + h + 8);
    ctx.lineTo(tx + 6, by + h - 1);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(tx - 6, by + h);
    ctx.lineTo(tx, by + h + 8);
    ctx.lineTo(tx + 6, by + h);
    ctx.stroke();
    ctx.fillStyle = '#1d1b22';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + 9, by + h / 2 + 1);
    ctx.textBaseline = 'alphabetic';
  }

  private drawHoverInfo(pet: Pet, showNeeds: boolean): void {
    if (pet.bubble) return;
    const { ctx } = this;
    const rows: Array<[string, number, string]> = showNeeds
      ? [
          ['Food', pet.needs.hunger, '#ff9f43'],
          ['Energy', pet.needs.energy, '#4dabf7'],
          ['Fun', pet.needs.fun, '#f06595'],
        ]
      : [];
    const w = 120;
    const h = 22 + rows.length * 14;
    const bx = this.clampX(pet.x - w / 2, w);
    const by = Math.max(4, this.headY(pet) - h - 10);
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = '#1d1b22';
    this.roundRect(bx, by, w, h, 8);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(pet.name, bx + w / 2, by + 15);
    ctx.font = '10px system-ui, sans-serif';
    rows.forEach(([label, value, color], i) => {
      const y = by + 24 + i * 14;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#cfcfd8';
      ctx.fillText(label, bx + 8, y + 8);
      ctx.fillStyle = '#3a3845';
      ctx.fillRect(bx + 48, y + 1, 64, 8);
      ctx.fillStyle = color;
      ctx.fillRect(bx + 48, y + 1, Math.round((64 * value) / 100), 8);
    });
  }

  private drawTimer(pet: Pet, text: string): void {
    const { ctx } = this;
    ctx.font = '700 12px system-ui, sans-serif';
    const w = ctx.measureText(text).width + 16;
    const h = 20;
    const bx = this.clampX(pet.x - w / 2, w);
    const by = Math.min(this.height - h - 2, pet.y + 2 - pet.height - h - (pet.bubble ? 44 : 6));
    ctx.fillStyle = '#e8590c';
    this.roundRect(bx, Math.max(2, by), w, h, 10);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(text, bx + w / 2, Math.max(2, by) + 14);
  }
}

export function spawnParticles(out: Particle[], kind: Particle['kind'], x: number, y: number, count: number): void {
  for (let i = 0; i < count; i++) {
    out.push({
      kind,
      x: x + (Math.random() - 0.5) * 40,
      y: y + (Math.random() - 0.5) * 10,
      vx: (Math.random() - 0.5) * 30,
      vy: -40 - Math.random() * 40,
      life: 1.2 + Math.random() * 0.6,
      maxLife: 1.8,
    });
  }
}

export function updateParticles(ps: Particle[], dt: number): void {
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.life <= 0) ps.splice(i, 1);
  }
}
