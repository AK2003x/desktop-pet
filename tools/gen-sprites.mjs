// Generates the built-in pixel-art skins (sprite sheets + skin.json) and the app icon source.
// Usage: node tools/gen-sprites.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeIcns, encodeIco, encodePng, hexToRgba, resize } from './png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FW = 32;
const FH = 32;
const COLS = 4;

const BASE_PALETTE = {
  outline: '#17121a',
  hair: '#1d1b22',
  hairHi: '#3e3b48',
  skin: '#f6d5bd',
  skinSh: '#e2b396',
  blush: '#f2a0a0',
  eye: '#221a1c',
  eyeHi: '#ffffff',
  mouth: '#7a3236',
  tongue: '#e07a7a',
  shirt: '#3d3634',
  shirtSh: '#2b2624',
  pants: '#1f1f24',
  pantsSh: '#141417',
  cord: '#ececec',
  shoe: '#f4f4f4',
  shoeSh: '#c4c4c8',
  watch: '#c4c9cf',
  tear: '#8fd3ff',
  rice: '#fbfbf7',
  nori: '#23382a',
  pillow: '#f3f3f8',
  pillowSh: '#d6d6e2',
  blanket: '#7aa2e3',
  blanketHi: '#9dbbf0',
  blanketSh: '#5f86c7',
  blanketDot: '#cfe0ff',
};

const SKINS = [
  {
    id: 'chibi-me',
    name: 'Chibi Me',
    palette: BASE_PALETTE,
  },
  {
    id: 'chibi-me-white',
    name: 'Chibi Me (white tee)',
    palette: { ...BASE_PALETTE, shirt: '#ebe8e3', shirtSh: '#cbc6bf', pants: '#2a3246', pantsSh: '#1c2232' },
  },
  {
    id: 'chibi-me-hoodie',
    name: 'Chibi Me (green hoodie)',
    palette: {
      ...BASE_PALETTE,
      shirt: '#5f7d55',
      shirtSh: '#48613f',
      pants: '#4a4f58',
      pantsSh: '#373b42',
      shoe: '#2c2c30',
      shoeSh: '#1c1c20',
    },
  },
];

class Frame {
  constructor() {
    this.px = new Array(FW * FH).fill(null);
  }
  set(x, y, c) {
    if (x >= 0 && y >= 0 && x < FW && y < FH) this.px[y * FW + x] = c;
  }
  get(x, y) {
    if (x < 0 || y < 0 || x >= FW || y >= FH) return null;
    return this.px[y * FW + x];
  }
  rect(x0, y0, x1, y1, c) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set(x, y, c);
  }
  /** Draw a point and its horizontal mirror around the sprite centre. */
  sym(x, y, c) {
    this.set(x, y, c);
    this.set(FW - 1 - x, y, c);
  }
}

// ---------------------------------------------------------------- body parts

function drawLegs(f, p, kind, dy) {
  const hipTop = 24 + dy;
  const leg = (x0, x1, y0, y1) => {
    f.rect(x0, y0, x1, y1, p.pants);
  };
  const shoe = (x0, x1, y0, y1) => {
    f.rect(x0, y0, x1, y1, p.shoe);
    f.rect(x0, y1, x1, y1, p.shoeSh);
  };
  const hips = (bottom = 26) => f.rect(11, hipTop, 20, bottom, p.pants);

  switch (kind) {
    case 'stand':
      hips();
      leg(10, 14, 27, 29);
      leg(17, 21, 27, 29);
      shoe(10, 14, 30, 31);
      shoe(17, 22, 30, 31);
      break;
    case 'stepA':
      hips();
      leg(10, 14, 27, 28);
      shoe(10, 14, 29, 30);
      leg(17, 21, 27, 29);
      shoe(17, 22, 30, 31);
      break;
    case 'stepB':
      hips();
      leg(10, 14, 27, 29);
      shoe(10, 14, 30, 31);
      leg(17, 21, 27, 28);
      shoe(17, 22, 29, 30);
      break;
    case 'runA':
      hips();
      leg(9, 13, 27, 27);
      shoe(8, 12, 28, 29);
      leg(17, 21, 27, 29);
      shoe(18, 23, 30, 31);
      break;
    case 'runB':
      hips();
      leg(10, 14, 27, 29);
      shoe(10, 15, 30, 31);
      leg(18, 22, 27, 27);
      shoe(19, 24, 28, 29);
      break;
    case 'sit':
      hips(26);
      f.rect(9, 27, 22, 29, p.pants);
      f.rect(9, 29, 22, 29, p.pantsSh);
      shoe(8, 12, 30, 31);
      shoe(19, 24, 30, 31);
      break;
    case 'spread':
      hips();
      leg(9, 13, 27, 28);
      leg(8, 12, 29, 29);
      shoe(6, 11, 30, 30);
      leg(18, 22, 27, 28);
      leg(19, 23, 29, 29);
      shoe(20, 25, 30, 30);
      break;
    case 'dangleA':
      hips();
      leg(10, 14, 27, 29);
      shoe(10, 13, 30, 31);
      leg(18, 22, 27, 29);
      shoe(19, 22, 30, 31);
      break;
    case 'dangleB':
      hips();
      leg(9, 13, 27, 29);
      shoe(10, 13, 30, 31);
      leg(17, 21, 27, 29);
      shoe(18, 21, 30, 31);
      break;
    case 'squash':
      hips();
      leg(9, 14, 27, 29);
      leg(17, 22, 27, 29);
      shoe(8, 14, 30, 31);
      shoe(17, 23, 30, 31);
      break;
    default:
      throw new Error(`unknown legs ${kind}`);
  }

  // inner-leg shading + drawstring
  for (let y = 27; y <= 29; y++) {
    if (f.get(14, y) === p.pants) f.set(14, y, p.pantsSh);
    if (f.get(17, y) === p.pants) f.set(17, y, p.pantsSh);
  }
  f.set(15, hipTop, p.cord);
  f.set(16, hipTop, p.cord);
  f.set(15, hipTop + 1, p.cord);
  f.set(15, hipTop + 2, p.cord);
  f.set(16, hipTop + 1, p.cord);
}

function drawTorso(f, p, T) {
  f.rect(10, T, 21, T, p.shirt);
  f.rect(11, T + 1, 20, T + 5, p.shirt);
  f.rect(20, T + 1, 20, T + 5, p.shirtSh);
  f.rect(11, T + 5, 20, T + 5, p.shirtSh);
  f.rect(14, T, 17, T, p.skinSh);
}

function arm(f, p, side, pts, hand, watch) {
  const mx = (x) => (side === 'L' ? x : FW - 1 - x);
  for (const [x, y, c] of pts) f.set(mx(x), y, p[c]);
  for (const [x, y] of hand) f.set(mx(x), y, p.skin);
  if (watch) for (const [x, y] of watch) f.set(mx(x), y, p.watch);
}

function drawArms(f, p, kind, T) {
  const down = (side, lift = 0, watch = false) =>
    arm(
      f,
      p,
      side,
      [
        [9, T, 'shirt'],
        [10, T, 'shirt'],
        [9, T + 1, 'shirt'],
        [10, T + 1, 'shirt'],
        [9, T + 2 - lift, 'shirt'],
        [10, T + 2 - lift, 'shirtSh'],
        [9, T + 3 - lift, 'skin'],
        [10, T + 3 - lift, 'skin'],
        [9, T + 4 - lift, 'skin'],
        [10, T + 4 - lift, 'skin'],
      ],
      [
        [9, T + 5 - lift],
        [10, T + 5 - lift],
      ],
      watch ? [[9, T + 4 - lift], [10, T + 4 - lift]] : null,
    );

  switch (kind) {
    case 'down':
      down('L', 0, true);
      down('R', 0, false);
      break;
    case 'swingA':
      down('L', 1, true);
      down('R', 0, false);
      break;
    case 'swingB':
      down('L', 0, true);
      down('R', 1, false);
      break;
    case 'up':
      for (const side of ['L', 'R']) {
        arm(
          f,
          p,
          side,
          [
            [9, T, 'shirt'],
            [10, T, 'shirt'],
            [8, T - 1, 'shirt'],
            [9, T - 1, 'shirt'],
            [7, T - 2, 'skin'],
            [8, T - 2, 'skin'],
            [6, T - 3, 'skin'],
            [7, T - 3, 'skin'],
          ],
          [
            [4, T - 5],
            [5, T - 5],
            [4, T - 4],
            [5, T - 4],
            [6, T - 4],
          ],
          side === 'L' ? [[6, T - 3], [7, T - 3]] : null,
        );
      }
      break;
    case 'out':
      for (const side of ['L', 'R']) {
        arm(
          f,
          p,
          side,
          [
            [8, T, 'shirt'],
            [9, T, 'shirt'],
            [10, T, 'shirt'],
            [8, T + 1, 'shirtSh'],
            [9, T + 1, 'shirt'],
            [10, T + 1, 'shirt'],
            [6, T, 'skin'],
            [7, T, 'skin'],
            [6, T + 1, 'skin'],
            [7, T + 1, 'skin'],
          ],
          [
            [4, T],
            [5, T],
            [4, T + 1],
            [5, T + 1],
            [5, T - 1],
          ],
          side === 'L' ? [[7, T], [7, T + 1]] : null,
        );
      }
      break;
    case 'eat':
      down('L', 0, true);
      // right arm bent across the chest, hand just under the chin holding the food
      arm(
        f,
        p,
        'R',
        [
          [9, T, 'shirt'],
          [10, T, 'shirt'],
          [9, T + 1, 'shirt'],
          [10, T + 1, 'shirtSh'],
          [8, T - 1, 'skin'],
          [9, T - 1, 'skin'],
        ],
        [
          [10, T - 1],
          [11, T - 1],
          [12, T - 1],
        ],
        null,
      );
      break;
    default:
      throw new Error(`unknown arms ${kind}`);
  }
}

const HEAD_ROWS = {
  3: [11, 20],
  4: [9, 22],
  5: [8, 23],
  6: [7, 24],
  7: [7, 24],
  8: [7, 24],
  9: [7, 24],
  10: [7, 24],
  11: [7, 24],
  12: [7, 24],
  13: [7, 24],
  14: [7, 24],
  15: [8, 23],
  16: [9, 22],
  17: [11, 20],
};

function drawHead(f, p, H, face) {
  for (const [row, [x0, x1]] of Object.entries(HEAD_ROWS)) f.rect(x0, +row + H, x1, +row + H, p.skin);
  // jaw shading
  f.rect(11, 17 + H, 20, 17 + H, p.skinSh);
  f.set(9, 16 + H, p.skinSh);
  f.set(22, 16 + H, p.skinSh);
  // ears
  f.rect(6, 10 + H, 6, 12 + H, p.skin);
  f.rect(25, 10 + H, 25, 12 + H, p.skin);
  f.set(6, 11 + H, p.skinSh);
  f.set(25, 11 + H, p.skinSh);

  // hair: swept-back quiff, visible forehead, short sides and one loose strand
  const hairRows = {
    0: [12, 19],
    1: [10, 21],
    2: [8, 23],
    3: [7, 24],
    4: [6, 25],
    5: [6, 25],
  };
  for (const [row, [x0, x1]] of Object.entries(hairRows)) f.rect(x0, +row + H, x1, +row + H, p.hair);
  f.rect(6, 6 + H, 10, 6 + H, p.hair);
  f.rect(20, 6 + H, 25, 6 + H, p.hair);
  f.rect(6, 7 + H, 8, 7 + H, p.hair);
  f.rect(23, 7 + H, 25, 7 + H, p.hair);
  f.rect(6, 8 + H, 7, 8 + H, p.hair);
  f.rect(24, 8 + H, 25, 8 + H, p.hair);
  f.set(6, 9 + H, p.hair);
  f.set(25, 9 + H, p.hair);
  f.rect(12, 6 + H, 14, 6 + H, p.hair);
  f.set(13, 7 + H, p.hair);
  // highlights follow the swept-back direction
  f.rect(14, 1 + H, 17, 1 + H, p.hairHi);
  f.rect(11, 2 + H, 14, 2 + H, p.hairHi);
  f.rect(9, 3 + H, 11, 3 + H, p.hairHi);
  f.rect(18, 3 + H, 20, 3 + H, p.hairHi);
  f.set(21, 4 + H, p.hairHi);
  f.set(8, 4 + H, p.hairHi);

  drawFace(f, p, H, face);
}

function drawFace(f, p, H, { eyes, mouth, blush = 1, tear = false }) {
  const y = (r) => r + H;
  const eyeL = 12;
  const eyeR = 20;
  const openEye = (x, hi = true) => {
    f.rect(x, y(10), x + 1, y(12), p.eye);
    if (hi) f.set(x, y(10), p.eyeHi);
  };
  const brows = () => {
    f.rect(eyeL - 1, y(8), eyeL + 1, y(8), p.hair);
    f.rect(eyeR, y(8), eyeR + 2, y(8), p.hair);
  };
  if (eyes !== 'sad' && eyes !== 'determined') brows();
  switch (eyes) {
    case 'open':
      openEye(eyeL);
      openEye(eyeR);
      break;
    case 'blink':
    case 'closed':
      f.rect(eyeL, y(12), eyeL + 1, y(12), p.eye);
      f.rect(eyeR, y(12), eyeR + 1, y(12), p.eye);
      f.set(eyeL - 1, y(11), p.eye);
      f.set(eyeR + 2, y(11), p.eye);
      break;
    case 'happy':
      for (const x of [eyeL, eyeR]) {
        f.rect(x, y(11), x + 1, y(11), p.eye);
        f.set(x - 1, y(12), p.eye);
        f.set(x + 2, y(12), p.eye);
      }
      break;
    case 'sad':
      f.rect(eyeL, y(11), eyeL + 1, y(12), p.eye);
      f.rect(eyeR, y(11), eyeR + 1, y(12), p.eye);
      f.set(eyeL - 1, y(9), p.hair);
      f.set(eyeL, y(9), p.hair);
      f.set(eyeL + 1, y(8), p.hair);
      f.set(eyeR, y(8), p.hair);
      f.set(eyeR + 1, y(9), p.hair);
      f.set(eyeR + 2, y(9), p.hair);
      break;
    case 'determined':
      openEye(eyeL);
      openEye(eyeR);
      f.set(eyeL - 1, y(8), p.hair);
      f.set(eyeL, y(8), p.hair);
      f.set(eyeL + 1, y(9), p.hair);
      f.set(eyeR, y(9), p.hair);
      f.set(eyeR + 1, y(8), p.hair);
      f.set(eyeR + 2, y(8), p.hair);
      break;
    case 'dizzy':
      f.set(eyeL, y(10), p.eye);
      f.set(eyeL + 1, y(11), p.eye);
      f.set(eyeL, y(12), p.eye);
      f.set(eyeR + 1, y(10), p.eye);
      f.set(eyeR, y(11), p.eye);
      f.set(eyeR + 1, y(12), p.eye);
      break;
    default:
      throw new Error(`unknown eyes ${eyes}`);
  }

  if (blush >= 1) {
    f.rect(10, y(13), 11, y(13), p.blush);
    f.rect(22, y(13), 23, y(13), p.blush);
  }
  if (blush >= 2) {
    f.set(9, y(13), p.blush);
    f.set(24, y(13), p.blush);
    f.set(10, y(14), p.blush);
    f.set(23, y(14), p.blush);
  }
  if (tear) {
    f.set(eyeL, y(13), p.tear);
    f.set(eyeL, y(14), p.tear);
  }

  const m = (x, r, c = p.mouth) => f.set(x, y(r), c);
  switch (mouth) {
    case 'smile':
      m(15, 14);
      m(16, 15);
      m(17, 15);
      m(18, 14);
      break;
    case 'neutral':
      m(16, 15);
      m(17, 15);
      break;
    case 'open':
      m(15, 14);
      m(16, 14);
      m(17, 14);
      m(18, 14);
      m(16, 15, p.tongue);
      m(17, 15, p.tongue);
      break;
    case 'o':
      m(16, 14);
      m(17, 14);
      m(16, 15);
      m(17, 15);
      break;
    case 'frown':
      m(15, 15);
      m(16, 14);
      m(17, 14);
      m(18, 15);
      break;
    case 'chewA':
      m(16, 15);
      m(17, 15);
      f.set(22, y(14), p.skinSh);
      break;
    case 'chewB':
      m(16, 14);
      m(17, 14);
      m(16, 15);
      m(17, 15);
      break;
    case 'sleep':
      m(17, 15);
      break;
    case 'wavy':
      m(15, 15);
      m(16, 14);
      m(17, 15);
      m(18, 14);
      break;
    default:
      throw new Error(`unknown mouth ${mouth}`);
  }
}

function drawFood(f, p, T, kind) {
  if (!kind) return;
  // onigiri held in the right hand, beside the mouth
  const rows = [
    [T - 5, 20, 20],
    [T - 4, 19, 21],
    [T - 3, 18, 22],
    [T - 2, 18, 22],
  ];
  for (const [y, x0, x1] of rows) f.rect(x0, y, x1, y, p.rice);
  f.rect(19, T - 2, 21, T - 2, p.nori);
  if (kind === 'bitten' || kind === 'bitten2') {
    f.set(18, T - 3, null);
    f.set(19, T - 4, null);
    f.set(18, T - 2, null);
  }
  if (kind === 'bitten2') {
    f.set(20, T - 5, null);
    f.set(19, T - 3, null);
    f.set(20, T - 4, null);
  }
}

function outline(f, color) {
  const add = [];
  for (let y = 0; y < FH; y++) {
    for (let x = 0; x < FW; x++) {
      if (f.get(x, y)) continue;
      if (f.get(x - 1, y) || f.get(x + 1, y) || f.get(x, y - 1) || f.get(x, y + 1)) add.push([x, y]);
    }
  }
  for (const [x, y] of add) f.set(x, y, color);
}

function drawChar(p, o) {
  if (o.view === 'side') return drawSide(p, o);
  if (o.view === 'lying') return drawLying(p, o);
  const f = new Frame();
  const dy = o.dy ?? 0;
  const T = 18 + dy;
  const H = dy + (o.headDy ?? 0);
  const armsBehindHead = o.arms === 'up';
  drawLegs(f, p, o.legs ?? 'stand', dy);
  drawTorso(f, p, T);
  if (armsBehindHead) drawArms(f, p, o.arms, T);
  drawHead(f, p, H, { eyes: o.eyes ?? 'open', mouth: o.mouth ?? 'smile', blush: o.blush ?? 1, tear: o.tear });
  if (!armsBehindHead) drawArms(f, p, o.arms ?? 'down', T);
  drawFood(f, p, T, o.food);
  outline(f, p.outline);
  return f;
}

// ------------------------------------------------------------ side view (walk/run)

/** Profile head facing right: hair sweeps back, one eye, small nose and ear. */
function drawSideHead(f, p, H, hx, { eyes = 'open', mouth = 'smile' }) {
  const X = (x) => x + hx;
  const Y = (y) => y + H;
  for (const [row, [x0, x1]] of Object.entries(HEAD_ROWS)) f.rect(X(x0), Y(+row), X(x1), Y(+row), p.skin);
  f.rect(X(11), Y(17), X(20), Y(17), p.skinSh);
  f.set(X(25), Y(12), p.skin);
  f.set(X(25), Y(13), p.skinSh);

  const hair = {
    0: [11, 18],
    1: [9, 20],
    2: [8, 22],
    3: [7, 23],
    4: [6, 24],
    5: [6, 24],
    6: [6, 15],
    7: [6, 13],
    8: [6, 12],
    9: [6, 11],
    10: [6, 10],
    11: [6, 9],
    12: [7, 8],
  };
  for (const [row, [x0, x1]] of Object.entries(hair)) f.rect(X(x0), Y(+row), X(x1), Y(+row), p.hair);
  f.set(X(15), Y(7), p.hair);
  f.set(X(15), Y(8), p.hair);
  f.rect(X(13), Y(1), X(16), Y(1), p.hairHi);
  f.rect(X(10), Y(2), X(13), Y(2), p.hairHi);
  f.rect(X(8), Y(3), X(10), Y(3), p.hairHi);
  f.rect(X(17), Y(3), X(19), Y(3), p.hairHi);
  // ear
  f.rect(X(13), Y(10), X(14), Y(12), p.skin);
  f.set(X(13), Y(11), p.skinSh);

  if (eyes === 'determined') {
    f.set(X(19), Y(8), p.hair);
    f.set(X(20), Y(8), p.hair);
    f.set(X(21), Y(9), p.hair);
  } else f.rect(X(19), Y(8), X(21), Y(8), p.hair);
  f.rect(X(20), Y(10), X(21), Y(12), p.eye);
  f.set(X(20), Y(10), p.eyeHi);
  f.rect(X(20), Y(13), X(21), Y(13), p.blush);
  if (mouth === 'open') {
    f.rect(X(22), Y(14), X(23), Y(14), p.mouth);
    f.rect(X(22), Y(15), X(23), Y(15), p.tongue);
  } else {
    f.set(X(22), Y(15), p.mouth);
    f.set(X(23), Y(14), p.mouth);
  }
}

function drawSideLegs(f, p, kind, dy) {
  const top = 24 + dy;
  f.rect(12, top, 19, 26, p.pants);
  f.set(17, top, p.cord);
  f.set(17, top + 1, p.cord);
  const leg = (rows, color) => rows.forEach(([y, x0, x1]) => f.rect(x0, y, x1, y, color));
  const shoe = (y, x0, x1, dark) => {
    f.rect(x0, y, x1, y + 1, dark ? p.shoeSh : p.shoe);
    f.rect(x0, y + 1, x1, y + 1, p.shoeSh);
  };
  const frontLeg = [
    [27, 16, 19],
    [28, 17, 20],
    [29, 18, 21],
  ];
  const backLeg = [
    [27, 12, 15],
    [28, 11, 14],
    [29, 10, 13],
  ];
  switch (kind) {
    case 'together':
      leg([[27, 14, 17], [28, 14, 17], [29, 14, 17]], p.pants);
      shoe(30, 14, 19, false);
      break;
    case 'strideA': // near leg forward
      leg(backLeg, p.pantsSh);
      shoe(30, 9, 13, true);
      leg(frontLeg, p.pants);
      shoe(30, 18, 23, false);
      break;
    case 'strideB': // near leg back
      leg(frontLeg, p.pantsSh);
      shoe(30, 18, 23, true);
      leg(backLeg, p.pants);
      shoe(30, 9, 13, false);
      break;
    case 'runA':
      leg([[27, 11, 14], [28, 9, 12]], p.pantsSh);
      shoe(28, 6, 10, true);
      leg([[27, 16, 19], [28, 18, 21], [29, 19, 22]], p.pants);
      shoe(30, 19, 25, false);
      break;
    case 'runB':
      leg([[27, 16, 19], [28, 18, 21], [29, 19, 22]], p.pantsSh);
      shoe(30, 19, 25, true);
      leg([[27, 11, 14], [28, 9, 12]], p.pants);
      shoe(28, 6, 10, false);
      break;
    default:
      throw new Error(`unknown side legs ${kind}`);
  }
}

function drawSideArm(f, p, kind, T) {
  const put = (pts, c) => pts.forEach(([x, y]) => f.set(x, y, c));
  const arms = {
    fwd: { sleeve: [[15, T], [16, T], [16, T + 1], [17, T + 1]], skin: [[17, T + 2], [18, T + 2], [18, T + 3], [19, T + 3], [19, T + 4], [20, T + 4]] },
    mid: { sleeve: [[15, T], [16, T], [15, T + 1], [16, T + 1]], skin: [[15, T + 2], [16, T + 2], [15, T + 3], [16, T + 3], [15, T + 4], [16, T + 4]], watch: [[15, T + 3], [16, T + 3]] },
    back: { sleeve: [[15, T], [16, T], [14, T + 1], [15, T + 1]], skin: [[13, T + 2], [14, T + 2], [12, T + 3], [13, T + 3], [11, T + 4], [12, T + 4]] },
    // both hands on a wall to the right, one reaching higher than the other
    reachA: { sleeve: [[17, T], [18, T], [19, T - 1]], skin: [[20, T - 2], [21, T - 3], [22, T - 4], [23, T - 4], [18, T + 2], [19, T + 2], [20, T + 2], [21, T + 2], [22, T + 2]] },
    reachB: { sleeve: [[17, T], [18, T], [19, T]], skin: [[20, T], [21, T], [22, T], [23, T], [18, T + 2], [19, T + 3], [20, T + 3], [21, T + 3], [22, T + 3]] },
    // arm swung back, then flung up and forward
    windUp: { sleeve: [[15, T], [14, T], [13, T]], skin: [[12, T], [11, T], [10, T - 1], [9, T - 1], [9, T - 2]] },
    toss: { sleeve: [[16, T], [17, T - 1], [18, T - 1]], skin: [[19, T - 2], [20, T - 3], [21, T - 3], [22, T - 4], [23, T - 5], [24, T - 6], [25, T - 6]] },
    run: { sleeve: [[15, T], [16, T], [17, T]], skin: [[18, T + 1], [19, T + 1], [19, T + 2], [20, T + 2], [20, T + 1]] },
  }[kind];
  put(arms.sleeve, p.shirt);
  put(arms.skin, p.skin);
  if (arms.watch) put(arms.watch, p.watch);
}

function drawSide(p, o) {
  const f = new Frame();
  const dy = o.dy ?? 0;
  const T = 18 + dy;
  drawSideLegs(f, p, o.legs ?? 'together', dy);
  f.rect(12, T, 19, T + 5, p.shirt);
  f.rect(12, T + 1, 12, T + 5, p.shirtSh);
  f.rect(12, T + 5, 19, T + 5, p.shirtSh);
  f.rect(15, T, 16, T, p.skinSh);
  drawSideHead(f, p, dy, o.lean ?? 0, { eyes: o.eyes, mouth: o.mouth });
  drawSideArm(f, p, o.arm ?? 'mid', T);
  outline(f, p.outline);
  return f;
}

// --------------------------------------------------------------- lying (sleep)

function drawLying(p, o) {
  const f = new Frame();
  const breathe = o.breathe ?? 0;
  // pillow
  f.rect(0, 24, 13, 30, p.pillow);
  f.rect(1, 23, 12, 23, p.pillow);
  f.rect(0, 30, 13, 30, p.pillowSh);
  // head resting on the pillow (front view, eyes closed), drawn on a scratch frame and shifted
  const head = new Frame();
  drawHead(head, p, 0, { eyes: 'closed', mouth: 'sleep', blush: 1 });
  for (let y = 0; y < FH; y++)
    for (let x = 0; x < FW; x++) {
      const c = head.get(x, y);
      if (c) f.set(x - 6, y + 11, c);
    }
  // blanket tucked up to the chin, rising and falling with each breath
  const top = 21 - breathe;
  f.rect(15, top + 1, 31, 31, p.blanket);
  f.rect(14, top + 2, 14, 31, p.blanket);
  f.rect(16, top, 30, top, p.blanketHi);
  f.rect(15, 31, 31, 31, p.blanketSh);
  for (let y = top + 3; y < 31; y += 3)
    for (let x = 17 + (Math.floor(y / 3) % 2) * 2; x < 31; x += 4) f.set(x, y, p.blanketDot);
  outline(f, p.outline);
  return f;
}

// ---------------------------------------------------------------- animations

const ANIMATIONS = [
  {
    name: 'idle',
    fps: 2.5,
    frames: [{}, { dy: 1 }, {}, { eyes: 'blink' }],
  },
  {
    name: 'walk',
    fps: 8,
    frames: [
      { view: 'side', legs: 'strideA', arm: 'back' },
      { view: 'side', legs: 'together', arm: 'mid', dy: 1 },
      { view: 'side', legs: 'strideB', arm: 'fwd' },
      { view: 'side', legs: 'together', arm: 'mid', dy: 1 },
    ],
  },
  {
    name: 'run',
    fps: 12,
    frames: [
      { view: 'side', legs: 'runA', arm: 'run', lean: 1, eyes: 'determined', mouth: 'open' },
      { view: 'side', legs: 'together', arm: 'run', lean: 1, dy: 1, eyes: 'determined', mouth: 'open' },
      { view: 'side', legs: 'runB', arm: 'run', lean: 1, eyes: 'determined', mouth: 'open' },
      { view: 'side', legs: 'together', arm: 'run', lean: 1, dy: 1, eyes: 'determined', mouth: 'open' },
    ],
  },
  {
    name: 'sit',
    fps: 2,
    frames: [
      { dy: 3, legs: 'sit' },
      { dy: 3, legs: 'sit' },
      { dy: 3, legs: 'sit' },
      { dy: 3, legs: 'sit', eyes: 'blink' },
    ],
  },
  {
    name: 'sleep',
    fps: 1.2,
    frames: [{ view: 'lying' }, { view: 'lying', breathe: 1 }],
  },
  {
    name: 'fall',
    fps: 6,
    frames: [
      { legs: 'spread', arms: 'up', mouth: 'o' },
      { legs: 'spread', arms: 'up', mouth: 'open' },
    ],
  },
  {
    name: 'dragged',
    fps: 4,
    frames: [
      { legs: 'dangleA', arms: 'out', eyes: 'dizzy', mouth: 'wavy' },
      { legs: 'dangleB', arms: 'out', eyes: 'dizzy', mouth: 'wavy' },
    ],
  },
  {
    name: 'land',
    fps: 6,
    loop: false,
    frames: [
      { dy: 2, legs: 'squash', eyes: 'closed', mouth: 'neutral' },
      { dy: 1, legs: 'squash', eyes: 'blink', mouth: 'neutral' },
    ],
  },
  {
    name: 'happy',
    fps: 6,
    frames: [
      { arms: 'up', eyes: 'happy', mouth: 'open' },
      { dy: 1, arms: 'up', eyes: 'happy', mouth: 'open' },
      { arms: 'up', eyes: 'happy', mouth: 'open' },
      { dy: 1, arms: 'up', eyes: 'happy', mouth: 'smile' },
    ],
  },
  {
    name: 'sad',
    fps: 1.5,
    frames: [
      { dy: 1, headDy: 1, eyes: 'sad', mouth: 'frown', tear: true, blush: 0 },
      { dy: 1, headDy: 1, eyes: 'sad', mouth: 'frown', blush: 0 },
    ],
  },
  {
    name: 'eat',
    fps: 3,
    frames: [
      { arms: 'eat', food: 'full', eyes: 'happy', mouth: 'open' },
      { arms: 'eat', food: 'bitten', eyes: 'happy', mouth: 'chewA' },
      { arms: 'eat', food: 'bitten', eyes: 'happy', mouth: 'chewB' },
      { arms: 'eat', food: 'bitten2', eyes: 'happy', mouth: 'chewA' },
    ],
  },
  {
    name: 'pet',
    fps: 3,
    frames: [
      { eyes: 'happy', mouth: 'smile', blush: 2 },
      { dy: 1, eyes: 'happy', mouth: 'smile', blush: 2 },
    ],
  },
  {
    name: 'climb',
    fps: 6,
    frames: [
      { view: 'side', legs: 'strideA', arm: 'reachA', eyes: 'determined' },
      { view: 'side', legs: 'together', arm: 'reachB', dy: 1, eyes: 'determined' },
      { view: 'side', legs: 'strideB', arm: 'reachA', eyes: 'determined' },
      { view: 'side', legs: 'together', arm: 'reachB', dy: 1, eyes: 'determined' },
    ],
  },
  {
    name: 'cling',
    fps: 1.5,
    frames: [
      { view: 'side', legs: 'strideA', arm: 'reachA' },
      { view: 'side', legs: 'strideA', arm: 'reachA', dy: 1 },
    ],
  },
  {
    name: 'throw',
    fps: 6,
    loop: false,
    frames: [
      { view: 'side', legs: 'strideB', arm: 'windUp', eyes: 'determined' },
      { view: 'side', legs: 'strideB', arm: 'windUp', dy: 1, eyes: 'determined' },
      { view: 'side', legs: 'strideA', arm: 'toss', lean: 1, eyes: 'determined', mouth: 'open' },
      { view: 'side', legs: 'strideA', arm: 'reachA', eyes: 'determined' },
    ],
  },
];

function toRgba(frames, cols, rows) {
  const w = cols * FW;
  const h = rows * FH;
  const out = new Uint8Array(w * h * 4);
  const cache = new Map();
  frames.forEach(({ frame, col, row }) => {
    for (let y = 0; y < FH; y++) {
      for (let x = 0; x < FW; x++) {
        const c = frame.get(x, y);
        if (!c) continue;
        if (!cache.has(c)) cache.set(c, hexToRgba(c));
        const i = ((row * FH + y) * w + col * FW + x) * 4;
        out.set(cache.get(c), i);
      }
    }
  });
  return { w, h, data: out };
}

function scaleUp(img, s) {
  const w = img.w * s;
  const h = img.h * s;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const si = ((Math.floor(y / s) * img.w) + Math.floor(x / s)) * 4;
      out.set(img.data.subarray(si, si + 4), (y * w + x) * 4);
    }
  return { w, h, data: out };
}

function buildSkin(skin) {
  const frames = [];
  const animations = {};
  ANIMATIONS.forEach((anim, row) => {
    anim.frames.forEach((o, col) => frames.push({ frame: drawChar(skin.palette, o), col, row }));
    animations[anim.name] = { row, frames: anim.frames.length, fps: anim.fps, ...(anim.loop === false ? { loop: false } : {}) };
  });
  const img = toRgba(frames, COLS, ANIMATIONS.length);
  const dir = join(ROOT, 'public', 'skins', skin.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'sprite.png'), encodePng(img.w, img.h, img.data));
  const manifest = {
    id: skin.id,
    name: skin.name,
    author: 'desktop-pet generator',
    image: 'sprite.png',
    frameWidth: FW,
    frameHeight: FH,
    scale: 3,
    animations,
  };
  writeFileSync(join(dir, 'skin.json'), JSON.stringify(manifest, null, 2) + '\n');
  return img;
}

function buildIcon(palette) {
  const f = drawChar(palette, { eyes: 'happy', mouth: 'open', blush: 2 });
  const S = 32;
  const out = { w: S, h: S, data: new Uint8Array(S * S * 4) };
  const bg = hexToRgba('#8ecbff');
  const bgEdge = hexToRgba('#5aa6e8');
  const r = 6;
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const cx = x < r ? r - x - 0.5 : x >= S - r ? x - (S - r) + 0.5 : 0;
      const cy = y < r ? r - y - 0.5 : y >= S - r ? y - (S - r) + 0.5 : 0;
      if (cx * cx + cy * cy > r * r) continue;
      out.data.set(y >= S - 6 ? bgEdge : bg, (y * S + x) * 4);
    }
  // place the character's head + shoulders, shifted down so the face is centred
  const offY = 5;
  for (let y = 0; y < FH; y++)
    for (let x = 0; x < FW; x++) {
      const c = f.get(x, y);
      const ty = y + offY;
      if (!c || ty >= S) continue;
      const di = (ty * S + x) * 4;
      if (out.data[di + 3] === 0) continue;
      out.data.set(hexToRgba(c), di);
    }
  return out;
}

const previews = SKINS.map(buildSkin);
const outDir = join(ROOT, 'tools', 'out');
mkdirSync(outDir, { recursive: true });
const preview = scaleUp(previews[0], 4);
writeFileSync(join(outDir, 'preview.png'), encodePng(preview.w, preview.h, preview.data));
writeFileSync(
  join(ROOT, 'public', 'skins', 'index.json'),
  JSON.stringify({ skins: SKINS.map((s) => s.id) }, null, 2) + '\n',
);

// App / tray / installer icons (what `tauri icon` would produce, without needing the CLI).
const icon = buildIcon(BASE_PALETTE);
const iconsDir = join(ROOT, 'src-tauri', 'icons');
mkdirSync(iconsDir, { recursive: true });
const png = (size) => {
  const img = resize(icon, size);
  return encodePng(img.w, img.h, img.data);
};
writeFileSync(join(ROOT, 'app-icon.png'), png(1024));
writeFileSync(join(iconsDir, '32x32.png'), png(32));
writeFileSync(join(iconsDir, '64x64.png'), png(64));
writeFileSync(join(iconsDir, '128x128.png'), png(128));
writeFileSync(join(iconsDir, '128x128@2x.png'), png(256));
writeFileSync(join(iconsDir, 'icon.png'), png(512));
writeFileSync(join(iconsDir, 'icon.ico'), encodeIco([16, 24, 32, 48, 64, 256].map((s) => resize(icon, s))));
writeFileSync(
  join(iconsDir, 'icon.icns'),
  encodeIcns([
    ['icp4', resize(icon, 16)],
    ['icp5', resize(icon, 32)],
    ['ic07', resize(icon, 128)],
    ['ic08', resize(icon, 256)],
    ['ic09', resize(icon, 512)],
    ['ic10', resize(icon, 1024)],
    ['ic11', resize(icon, 32)],
    ['ic12', resize(icon, 64)],
    ['ic13', resize(icon, 256)],
    ['ic14', resize(icon, 512)],
  ]),
);
console.log(`Generated ${SKINS.length} skins, preview, app-icon.png and src-tauri/icons`);
