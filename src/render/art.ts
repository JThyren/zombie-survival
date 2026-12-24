import { rng } from '../game/rng';
import type { EnemyKind } from '../game/world';

/**
 * All the artwork, drawn once into off-screen canvases at start-up. Blurred
 * glows are slow on phones, so they are baked in here and never drawn live.
 */

export const COLORS = {
  void: '#03090c',
  ground: '#0a1a1d',
  stone: '#10262a',
  moss: '#1d4a45',
  bone: '#f3ffe9',
  mint: '#9dffe4',
  gold: '#ffd98a',
  soul: '#7dffcf',
  hostile: '#ff3d74',
  danger: '#ff5a4d',
  well: '#6f7dff',
} as const;

export interface Sprite {
  canvas: HTMLCanvasElement;
  /** Size in world units. */
  w: number;
  h: number;
  /** Where the feet are. */
  ax: number;
  ay: number;
}

type Draw = (c: CanvasRenderingContext2D) => void;

const DENSITY = 3;

function bake(w: number, h: number, ax: number, ay: number, draw: Draw, density = DENSITY): Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * density);
  canvas.height = Math.ceil(h * density);
  const c = canvas.getContext('2d')!;
  c.scale(density, density);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  draw(c);
  return { canvas, w, h, ax, ay };
}

/** A copy of a sprite with its silhouette tinted. */
function tinted(s: Sprite, color: string, alpha: number): Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = s.canvas.width;
  canvas.height = s.canvas.height;
  const c = canvas.getContext('2d')!;
  c.drawImage(s.canvas, 0, 0);
  c.globalCompositeOperation = 'source-atop';
  c.globalAlpha = alpha;
  c.fillStyle = color;
  c.fillRect(0, 0, canvas.width, canvas.height);
  return { ...s, canvas };
}

const path = (d: string): Path2D => new Path2D(d);

/** A line of light: wide soft glow, then colour, then a hot core. */
function neon(c: CanvasRenderingContext2D, p: Path2D, color: string, width = 1.6, glow = 9): void {
  c.save();
  c.strokeStyle = color;
  c.shadowColor = color;
  c.shadowBlur = glow * DENSITY;
  c.lineWidth = width;
  c.stroke(p);
  c.shadowBlur = (glow / 3) * DENSITY;
  c.stroke(p);
  c.shadowBlur = 0;
  c.globalAlpha = 0.75;
  c.strokeStyle = '#ffffff';
  c.lineWidth = width * 0.35;
  c.stroke(p);
  c.restore();
}

function lit(c: CanvasRenderingContext2D, p: Path2D, color: string, glow = 8): void {
  c.save();
  c.fillStyle = color;
  c.shadowColor = color;
  c.shadowBlur = glow * DENSITY;
  c.fill(p);
  c.fill(p);
  c.restore();
}

function body(c: CanvasRenderingContext2D, p: Path2D, top: string, bottom: string, y0: number, y1: number): void {
  const g = c.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  c.fillStyle = g;
  c.fill(p);
}

/** Shade the side away from the light (which comes from the upper left). */
function shade(c: CanvasRenderingContext2D, p: Path2D, x: number, color: string, alpha: number): void {
  c.save();
  c.clip(p);
  c.globalAlpha = alpha;
  c.fillStyle = color;
  c.fillRect(x, -10, 400, 400);
  c.restore();
}

const dot = (x: number, y: number, r: number, ry = r): Path2D => {
  const p = new Path2D();
  p.ellipse(x, y, r, ry, 0, 0, Math.PI * 2);
  return p;
};

// --- The mage --------------------------------------------------------------

const mage = (): Sprite =>
  bake(84, 96, 40, 86, (c) => {
    const staff = path('M66 88 C65 66 65 46 67 26');
    c.strokeStyle = '#5b4a36';
    c.lineWidth = 3;
    c.stroke(staff);
    c.strokeStyle = '#a58a5f';
    c.lineWidth = 1;
    c.stroke(staff);

    const cloak = path(
      'M40 8 C52 8 57 19 56 30 C62 38 64 56 67 82 C61 88 57 82 52 87 C47 82 43 88 38 85 C33 89 28 83 23 87 C19 83 15 86 12 81 C16 57 18 39 25 30 C24 18 29 8 40 8 Z',
    );
    body(c, cloak, '#1f6a66', '#0c2a33', 8, 88);
    shade(c, cloak, 45, '#041418', 0.45);
    // Folds
    c.strokeStyle = 'rgba(157,255,228,.28)';
    c.lineWidth = 1.2;
    c.stroke(path('M27 46 C24 60 22 72 21 82 M52 44 C55 58 57 70 57 82 M36 60 C35 70 34 78 34 84'));
    neon(c, cloak, COLORS.mint, 1.5, 8);

    // Gold trim down the opening of the cloak, and its clasp
    neon(c, path('M43 41 C42 56 44 70 46 84'), COLORS.gold, 1.5, 5);
    lit(c, path('M43 36 L48 41 L43 46 L38 41 Z'), COLORS.gold, 6);

    // Hood shadow and eyes
    body(c, path('M43 15 C52 15 54 23 52 30 C49 36 38 36 34 30 C32 22 35 15 43 15 Z'), '#02090b', '#04161a', 14, 36);
    lit(c, path('M38 25 L43.5 26.5 L39.5 28.5 Z M51.5 24.5 L46.5 26.5 L50.5 28 Z'), '#fff2c4', 5);

    // Hand and staff head: a crescent holding a star
    lit(c, dot(65, 54, 3.2), '#ffe9c2', 3);
    neon(c, path('M73 10 C64 9 59 16 60 22 C62 28 71 28 74 23 C69 24 65 21 66 17 C67 13 70 11 73 10 Z'), COLORS.gold, 1.4, 7);
    lit(c, path('M73 13 L74.4 16.4 L78 17 L74.4 18 L73 21.4 L71.6 18 L68 17 L71.6 16.4 Z'), '#ffffff', 9);
  });

// --- Monsters --------------------------------------------------------------

const shadeArt = (): Sprite =>
  bake(62, 72, 31, 62, (c) => {
    const p = path(
      'M31 7 C43 7 48 18 47 29 C52 33 55 41 56 50 C52 47 50 47 48 48 C50 54 49 59 46 64 C43 58 40 57 38 59 C36 63 33 66 31 69 C29 64 27 60 24 59 C21 58 19 61 16 65 C14 59 13 54 14 48 C11 47 9 48 6 51 C7 41 10 34 15 29 C14 17 19 7 31 7 Z',
    );
    body(c, p, '#4a1238', '#12060f', 7, 66);
    shade(c, p, 35, '#08020a', 0.45);
    neon(c, p, COLORS.hostile, 1.5, 8);
    lit(c, path('M21 24 C24 22 28 25 28 29 C24 31 21 28 21 24 Z M41 24 C38 22 34 25 34 29 C38 31 41 28 41 24 Z'), '#ffd6e2', 6);
    neon(c, path('M25 37 C28 42 34 42 37 37 M28 39 L28.5 42 M34 39 L33.5 42'), COLORS.hostile, 1, 4);
  });

const gnawArt = (): Sprite =>
  bake(72, 52, 36, 44, (c) => {
    // Faces right; the renderer flips it.
    const p = path(
      'M6 22 C9 25 12 26 16 25 L20 14 L25 22 L31 10 L35 21 L42 11 L44 20 C49 16 52 9 60 5 C58 11 58 14 60 17 C65 20 68 25 68 30 L58 31 L63 36 C57 40 50 38 47 34 L46 45 L41 45 L40 36 C35 38 29 38 25 37 L22 46 L16 46 L18 34 C12 33 7 29 6 22 Z',
    );
    body(c, p, '#5a1320', '#16060a', 8, 46);
    neon(c, p, COLORS.danger, 1.5, 7);
    lit(c, path('M55 20 L61 22 L56 24 Z'), '#fff0c9', 5);
    neon(c, path('M58 31 L60 34 L62 31 L64 33.5 L66 30.5'), '#ffd0c4', 0.9, 3);
  });

const hexerArt = (): Sprite =>
  bake(72, 92, 36, 82, (c) => {
    const robe = path(
      'M36 26 C44 26 47 32 47 38 C53 50 55 66 57 82 C52 79 49 85 44 82 C41 86 38 81 35 84 C31 81 27 86 24 82 C21 84 18 80 15 82 C17 66 20 50 25 38 C25 32 28 26 36 26 Z',
    );
    body(c, robe, '#3b1450', '#0e0616', 26, 86);
    shade(c, robe, 39, '#05020a', 0.45);
    neon(c, robe, '#f05cff', 1.4, 8);
    // Stag skull
    const skull = path('M36 14 C43 14 46 19 45 25 C44 30 41 31 40 37 C39 41 33 41 32 37 C31 31 28 30 27 25 C26 19 29 14 36 14 Z');
    body(c, skull, '#fbe9ff', '#a884b8', 14, 40);
    c.fillStyle = '#1b0826';
    c.fill(path('M30 23 L35 26 L31 28 Z M42 23 L37 26 L41 28 Z M35 33 L36 36 L37 33 Z'));
    lit(c, path('M31.5 24.5 L34 26 L32 27 Z M40.5 24.5 L38 26 L40 27 Z'), '#ff7bff', 4);
    neon(c, path('M29 17 C22 15 18 10 18 3 M22 13 C17 14 13 12 11 8 M43 17 C50 15 54 10 54 3 M50 13 C55 14 59 12 61 8'), '#f7c8ff', 1.7, 5);
    // A hex burning between its hands
    neon(c, path('M36 50 L43 62 L29 62 Z'), '#f05cff', 1.2, 7);
    lit(c, dot(36, 58, 2), '#ffffff', 6);
  });

const golemArt = (): Sprite =>
  bake(116, 112, 58, 98, (c) => {
    const parts = [
      path('M34 72 L52 74 L52 96 L48 100 L30 100 L28 90 Z'),
      path('M64 74 L82 72 L88 90 L86 100 L68 100 L64 96 Z'),
      path('M30 30 L50 22 L70 23 L88 31 L92 58 L80 78 L56 82 L36 78 L25 58 Z'),
      path('M10 40 L26 32 L32 46 L28 66 L30 84 L18 92 L6 84 L8 62 Z'),
      path('M106 40 L90 32 L84 46 L88 66 L86 84 L98 92 L110 84 L108 62 Z'),
      path('M46 10 L60 6 L72 12 L74 26 L64 33 L52 32 L44 24 Z'),
    ];
    for (const p of parts) {
      body(c, p, '#4b3a3c', '#150d10', 6, 100);
      shade(c, p, 62, '#090406', 0.35);
      neon(c, p, '#ff6a4a', 1.4, 6);
    }
    neon(c, path('M42 40 L50 50 L46 60 L56 66 M50 50 L62 46 L74 54 M62 46 L66 34 M56 66 L54 78'), '#ffb04d', 1.8, 8);
    neon(c, path('M14 54 L20 62 L16 74 M100 52 L96 64 L102 76'), '#ffb04d', 1.4, 6);
    lit(c, path('M50 19 L57 21 L51 23.5 Z M69 19 L62 21 L68 23.5 Z'), '#ffe9a8', 7);
  });

const kingArt = (): Sprite =>
  bake(190, 208, 95, 186, (c) => {
    const cloak = path(
      'M95 58 C116 58 126 70 128 84 C146 108 152 146 162 186 C152 180 146 194 134 186 C126 196 118 184 108 192 C102 184 94 196 86 188 C78 196 70 184 62 192 C54 182 44 194 28 186 C38 146 46 108 62 84 C64 70 74 58 95 58 Z',
    );
    body(c, cloak, '#5a0f33', '#12040d', 56, 192);
    shade(c, cloak, 104, '#07020a', 0.5);
    c.strokeStyle = 'rgba(255,61,116,.35)';
    c.lineWidth = 1.6;
    c.stroke(path('M66 104 C56 130 50 156 46 180 M124 104 C134 130 140 156 144 180 M82 150 C80 166 78 178 76 188 M110 150 C112 166 113 178 114 188'));
    neon(c, cloak, COLORS.hostile, 2.2, 12);

    // Hollow ribcage with a captured star inside
    body(c, path('M95 84 C112 84 117 98 114 116 C111 132 103 140 95 140 C87 140 79 132 76 116 C73 98 78 84 95 84 Z'), '#050104', '#1c0610', 84, 140);
    lit(c, path('M95 98 L98.5 107 L108 109 L98.5 112.5 L95 124 L91.5 112.5 L82 109 L91.5 107 Z'), '#ffe3a0', 16);
    neon(c, path('M95 86 L95 92 M78 98 C86 92 90 96 92 102 M112 98 C104 92 100 96 98 102 M76 112 C84 108 88 116 91 120 M114 112 C106 108 102 116 99 120 M81 126 C87 124 91 130 93 134 M109 126 C103 124 99 130 97 134'), '#ffb3c8', 1.8, 6);

    // Skull
    const skull = path('M95 28 C110 28 116 38 115 49 C114 57 109 59 108 66 C106 74 84 74 82 66 C81 59 76 57 75 49 C74 38 80 28 95 28 Z');
    body(c, skull, '#fff1ec', '#a3707c', 28, 74);
    c.fillStyle = '#1d0610';
    c.fill(path('M82 46 L92 50 L84 56 Z M108 46 L98 50 L106 56 Z M93 58 L95 63 L97 58 Z M86 66 L104 66 L102 70 L88 70 Z'));
    lit(c, path('M84.5 48.5 L90 50.5 L85.5 53.5 Z M105.5 48.5 L100 50.5 L104.5 53.5 Z'), '#ff5c86', 8);

    // Antlers and crown
    neon(c, path('M82 34 C66 34 50 26 44 6 M64 30 C54 34 42 32 34 24 M52 20 C48 18 46 14 58 8 M108 34 C124 34 140 26 146 6 M126 30 C136 34 148 32 156 24 M138 20 C142 18 144 14 132 8'), '#ffd0dc', 3, 9);
    neon(c, path('M80 32 L79 17 L87 25 L95 12 L103 25 L111 17 L110 32 Z'), '#ffc84d', 2, 9);
  });

// --- Scenery -----------------------------------------------------------------

const mushrooms = (color: string): Sprite =>
  bake(44, 40, 22, 34, (c) => {
    c.strokeStyle = '#7fae9f';
    c.lineWidth = 2.4;
    c.stroke(path('M17 34 C17 28 16 24 15 19 M30 34 C30 30 31 27 31 25'));
    for (const cap of [path('M4 19 C6 9 23 8 26 18 C20 22 10 22 4 19 Z'), path('M23 25 C25 18 37 18 39 25 C34 28 28 28 23 25 Z')]) {
      body(c, cap, color, '#0d2a2c', 8, 28);
      neon(c, cap, color, 1.1, 8);
    }
    lit(c, path('M10 15 a1.4 1.4 0 1 0 .1 0 Z M18 14 a1.7 1.7 0 1 0 .1 0 Z M31 21 a1.3 1.3 0 1 0 .1 0 Z'), '#ffffff', 3);
  });

const crystal = (color: string): Sprite =>
  bake(46, 58, 23, 51, (c) => {
    for (const p of [path('M8 50 L6 34 L12 24 L18 34 L17 51 Z'), path('M28 51 L28 32 L35 25 L41 36 L38 50 Z'), path('M15 52 L14 20 L23 5 L31 20 L30 52 Z')]) {
      body(c, p, color, '#0b1f2a', 0, 62);
      shade(c, p, 23, '#04121a', 0.45);
      neon(c, p, color, 1.1, 8);
    }
    c.strokeStyle = 'rgba(255,255,255,.5)';
    c.lineWidth = 0.8;
    c.stroke(path('M23 5 L22 22 L20 52 M14 20 L22 22 L31 20'));
  });

const fern = (): Sprite =>
  bake(48, 32, 24, 28, (c) => {
    neon(c, path('M24 28 C20 18 13 12 5 11 M24 28 C23 16 22 9 18 3 M24 28 C26 16 29 10 35 5 M24 28 C30 20 36 17 44 17'), '#2f9c84', 1.3, 4);
  });

const RUNE_MARKS = [
  'M0 -12 L0 12 M-8 -4 L0 -12 L8 -4',
  'M-7 -12 L7 -4 L-7 4 L7 12',
  'M0 -12 L8 0 L0 12 L-8 0 Z',
  'M-7 12 L-7 -12 L7 0 L-7 0',
  'M-8 -10 L0 0 L8 -10 M0 0 L0 12',
  'M-7 -12 L-7 12 M7 -12 L7 12 M-7 0 L7 0',
];

const standingStone = (i: number): Sprite =>
  bake(72, 122, 36, 112, (c) => {
    const p = [
      path('M14 112 L12 60 C12 36 16 18 28 10 C38 5 50 12 54 26 C59 48 60 82 60 112 Z'),
      path('M12 112 L16 46 L22 14 L46 8 L56 30 L60 112 Z'),
      path('M16 112 L10 70 L18 24 C24 10 42 6 52 18 L58 66 L56 112 Z'),
    ][i % 3];
    body(c, p, '#2b5257', '#0a1c20', 6, 114);
    shade(c, p, 40, '#030d10', 0.5);
    c.strokeStyle = 'rgba(157,255,228,.35)';
    c.lineWidth = 1.2;
    c.stroke(p);
    c.save();
    c.translate(35, 58);
    c.scale(1.15, 1.35);
    neon(c, path(RUNE_MARKS[i % RUNE_MARKS.length]), COLORS.mint, 2, 10);
    c.restore();
  });

const wellArt = (): Sprite =>
  // Drawn flat, as seen from above; the renderer tilts it with the ground.
  bake(260, 260, 130, 130, (c) => {
    const random = rng(5);
    const edge = new Path2D();
    const pts: [number, number][] = [];
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const r = 96 + random() * 9;
      pts.push([130 + Math.cos(a) * r, 130 + Math.sin(a) * r]);
    }
    pts.forEach(([x, y], i) => (i ? edge.lineTo(x, y) : edge.moveTo(x, y)));
    edge.closePath();
    const g = c.createRadialGradient(130, 150, 10, 130, 130, 105);
    g.addColorStop(0, '#000002');
    g.addColorStop(0.55, '#03041a');
    g.addColorStop(1, '#1c2370');
    c.fillStyle = g;
    c.fill(edge);
    c.save();
    c.clip(edge);
    for (let i = 0; i < 60; i++) {
      c.globalAlpha = 0.25 + random() * 0.75;
      c.fillStyle = random() < 0.3 ? '#ffd98a' : '#cfd6ff';
      c.fill(dot(40 + random() * 180, 40 + random() * 180, 0.5 + random() * 1.1));
    }
    c.restore();
    neon(c, edge, COLORS.well, 2.2, 11);
  }, 2);

/** Cracked flagstones with moss between them; tiles seamlessly. */
function groundTile(): HTMLCanvasElement {
  const n = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const c = canvas.getContext('2d')!;
  const random = rng(11);
  c.fillStyle = COLORS.ground;
  c.fillRect(0, 0, n, n);
  const cells = 6;
  const size = n / cells;
  const corner: [number, number][][] = [];
  for (let y = 0; y <= cells; y++) {
    corner.push([]);
    for (let x = 0; x <= cells; x++) {
      if (y === cells) corner[y].push([corner[0][x][0], corner[0][x][1] + n]);
      else if (x === cells) corner[y].push([corner[y][0][0] + n, corner[y][0][1]]);
      else corner[y].push([(x + (random() - 0.5) * 0.5) * size, (y + (random() - 0.5) * 0.5) * size]);
    }
  }
  const shades = ['#0e2226', '#10272b', '#0d1f24', '#122b2e', '#0c1d20'];
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const q = [corner[y][x], corner[y][x + 1], corner[y + 1][x + 1], corner[y + 1][x]];
      const mx = q.reduce((s, p) => s + p[0], 0) / 4;
      const my = q.reduce((s, p) => s + p[1], 0) / 4;
      const stone = new Path2D();
      q.forEach(([px, py], i) => {
        const ix = mx + (px - mx) * 0.93;
        const iy = my + (py - my) * 0.93;
        if (i) stone.lineTo(ix, iy);
        else stone.moveTo(ix, iy);
      });
      stone.closePath();
      const tone = shades[Math.floor(random() * shades.length)];
      const cracked = random() < 0.3;
      const crack = [random(), random(), random()];
      // Draw wrapped copies so stones that cross an edge continue on the other side.
      for (const ox of [-n, 0, n]) {
        for (const oy of [-n, 0, n]) {
          c.save();
          c.translate(ox, oy);
          c.fillStyle = tone;
          c.fill(stone);
          c.strokeStyle = 'rgba(94,178,166,.13)';
          c.lineWidth = 1.5;
          c.stroke(stone);
          if (cracked) {
            c.strokeStyle = 'rgba(2,8,10,.8)';
            c.lineWidth = 1.6;
            c.beginPath();
            c.moveTo(mx - 24, my - 22 + crack[0] * 26);
            c.lineTo(mx - 4 + crack[1] * 9, my + 2);
            c.lineTo(mx + 26, my + 4 + crack[2] * 20);
            c.stroke();
          }
          c.restore();
        }
      }
    }
  }
  for (let i = 0; i < 260; i++) {
    c.fillStyle = random() < 0.5 ? 'rgba(47,156,132,.22)' : 'rgba(29,74,69,.5)';
    c.fill(dot(random() * n, random() * n, 0.8 + random() * 2.2));
  }
  return canvas;
}

/** The great circle at the heart of the arena. */
const shrine = (): Sprite =>
  bake(640, 640, 320, 320, (c) => {
    const ring = (r: number, width: number, alpha: number): void => {
      c.globalAlpha = alpha;
      neon(c, dot(320, 320, r), '#3fd9b8', width, 6);
    };
    ring(292, 2.4, 0.5);
    ring(268, 1.2, 0.4);
    ring(150, 1.6, 0.45);
    c.globalAlpha = 0.4;
    const star = new Path2D();
    for (let i = 0; i <= 7; i++) {
      const a = ((i * 3) / 7) * Math.PI * 2 - Math.PI / 2;
      const x = 320 + Math.cos(a) * 268;
      const y = 320 + Math.sin(a) * 268;
      if (i) star.lineTo(x, y);
      else star.moveTo(x, y);
    }
    neon(c, star, '#3fd9b8', 1.3, 6);
    c.globalAlpha = 0.65;
    for (let i = 0; i < 28; i++) {
      c.save();
      c.translate(320, 320);
      c.rotate((i / 28) * Math.PI * 2);
      c.translate(0, -280);
      c.scale(0.55, 0.55);
      neon(c, path(RUNE_MARKS[(i * 5) % RUNE_MARKS.length]), '#7dffcf', 2.2, 5);
      c.restore();
    }
  }, 1.5);

/** A soft round glow, tinted once per colour and reused for everything that shines. */
const glows = new Map<string, HTMLCanvasElement>();
export function glow(color: string): HTMLCanvasElement {
  let canvas = glows.get(color);
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const c = canvas.getContext('2d')!;
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.16, color);
    g.addColorStop(0.5, `${color}44`);
    g.addColorStop(1, `${color}00`);
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    glows.set(color, canvas);
  }
  return canvas;
}

export interface MonsterArt {
  normal: Sprite;
  hit: Sprite;
  frozen: Sprite;
}

export interface Art {
  mage: Sprite;
  mageHurt: Sprite;
  monsters: Record<EnemyKind, MonsterArt>;
  scenery: Sprite[];
  stones: Sprite[];
  well: Sprite;
  shrine: Sprite;
  ground: HTMLCanvasElement;
}

export function createArt(): Art {
  const monster = (s: Sprite): MonsterArt => ({
    normal: s,
    hit: tinted(s, '#ffffff', 0.75),
    frozen: tinted(s, '#8fe4ff', 0.62),
  });
  const m = mage();
  return {
    mage: m,
    mageHurt: tinted(m, '#ff3d74', 0.6),
    monsters: {
      shade: monster(shadeArt()),
      gnaw: monster(gnawArt()),
      hexer: monster(hexerArt()),
      golem: monster(golemArt()),
      king: monster(kingArt()),
    },
    scenery: [mushrooms('#4dffc9'), crystal('#5cc8ff'), fern(), mushrooms('#ffb84d'), fern(), crystal('#9b8cff'), fern()],
    stones: [0, 1, 2, 3, 4, 5].map(standingStone),
    well: wellArt(),
    shrine: shrine(),
    ground: groundTile(),
  };
}
