import type { Block, Level } from './level';

/**
 * Two skyscraper roofs with an alley between them. Everything that stands on
 * them is listed here once: the view builds it, and the runner collides with it.
 */

export interface Roof {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export const FIRST: Roof = { x0: -9, x1: 9, z0: -24, z1: 0 };
export const SECOND: Roof = { x0: -10, x1: 11, z0: 5.6, z1: 34 };

export type Thing =
  /** An air-conditioning unit, with fans on top. */
  | { is: 'cooler'; x: number; z: number; w: number; h: number; d: number; turn?: number; fans?: number; tint?: string }
  | { is: 'vent'; x: number; z: number; h: number; r: number }
  /** A run of pipes along the roof, side by side from x. */
  | { is: 'pipes'; x: number; z0: number; z1: number; radii: number[]; tints: string[] }
  | { is: 'skylight'; x: number; z: number; w: number; d: number }
  /** The brick hut over the stairs. */
  | { is: 'hut'; x: number; z: number }
  | { is: 'tank'; x: number; z: number }
  /** Steel frame that carries a sign from y0 to y1. */
  | { is: 'frame'; x: number; z: number; w: number; y0: number; y1: number }
  | { is: 'duct'; x: number; z: number; w: number }
  /** The mast of a work light. */
  | { is: 'mast'; x: number; z: number };

export const HUT = { w: 4.4, h: 3.05, d: 5 };
export const TANK = { turn: 0.2, legs: 2.5, r: 1.42, h: 2.35 };

export const THINGS: readonly Thing[] = [
  // The first roof
  { is: 'cooler', x: -6.2, z: -8.6, w: 2.6, h: 1.55, d: 1.7, turn: 0.02, fans: 2 },
  { is: 'cooler', x: -6.3, z: -13.4, w: 2.2, h: 1.4, d: 1.6, tint: '#9a9f98' },
  { is: 'vent', x: 5.6, z: -5.4, h: 0.85, r: 0.14 },
  { is: 'vent', x: 6.5, z: -4.7, h: 0.6, r: 0.1 },
  { is: 'vent', x: -3.6, z: -4.2, h: 0.55, r: 0.11 },
  { is: 'pipes', x: 7.3, z0: -20, z1: -1.1, radii: [0.1, 0.06, 0.13], tints: ['#6e3b2c', '#9aa1a7', '#8d9091'] },
  { is: 'skylight', x: 4.4, z: -12, w: 2.2, d: 3.8 },
  { is: 'mast', x: 6.6, z: -21.3 },
  // The second roof
  { is: 'cooler', x: 0.6, z: 17.5, w: 3, h: 0.95, d: 1.1, fans: 2, tint: '#b3b5ad' },
  { is: 'cooler', x: -6.3, z: 12.2, w: 3, h: 1.75, d: 2, fans: 2 },
  { is: 'cooler', x: -6.2, z: 16.6, w: 2.6, h: 1.6, d: 1.9, tint: '#979d9b' },
  { is: 'tank', x: -6, z: 24.5 },
  { is: 'hut', x: 6.9, z: 20.6 },
  { is: 'vent', x: 3.2, z: 10.6, h: 0.7, r: 0.13 },
  { is: 'vent', x: -2.9, z: 21.4, h: 0.95, r: 0.16 },
  { is: 'vent', x: 8.6, z: 11.2, h: 0.6, r: 0.12 },
  { is: 'pipes', x: -9.3, z0: 7, z1: 30, radii: [0.09, 0.12], tints: ['#5e6a5c', '#8f969b'] },
  { is: 'pipes', x: 9.6, z0: 7, z1: 16.4, radii: [0.07, 0.07], tints: ['#8d9091', '#6e3b2c'] },
  { is: 'frame', x: -2.2, z: 33.3, w: 15, y0: 5.2, y1: 9.1 },
  { is: 'skylight', x: 4.6, z: 13.6, w: 1.8, d: 3 },
  { is: 'duct', x: -1.1, z: 26.6, w: 6.6 },
];

const block = (kind: Block['kind'], x: number, z: number, w: number, d: number, top: number, bottom = 0, more: Partial<Block> = {}): Block => ({ kind, x, z, hx: w / 2, hz: d / 2, yaw: 0, top, rise: 0, bottom, ...more });

/** What is solid about a thing. */
function solid(t: Thing): Block[] {
  switch (t.is) {
    case 'cooler':
      return [block(t.h < 1 ? 'hurdle' : 'ledge', t.x, t.z, t.w, t.d, t.h + 0.05, 0, { yaw: t.turn ?? 0 })];
    case 'vent':
      return [block('hurdle', t.x, t.z, t.r * 2.6, t.r * 2.6, t.h + 0.2)];
    case 'pipes': {
      const w = t.radii.reduce((n, r) => n + r * 2 + 0.07, 0);
      return [block('hurdle', t.x + w / 2, (t.z0 + t.z1) / 2, w, t.z1 - t.z0, 0.24 + 2 * Math.max(...t.radii))];
    }
    case 'skylight':
      return [block('floor', t.x, t.z, t.w, t.d, 0.35)];
    case 'hut':
      return [block('ledge', t.x, t.z, HUT.w, HUT.d, HUT.h + 0.2), block('hurdle', t.x + 1.2, t.z - 1.2, 0.5, 0.5, HUT.h + 1.2, HUT.h)];
    case 'tank': {
      const turn = { yaw: TANK.turn, open: true };
      const top = TANK.legs + TANK.h;
      return [block('ledge', t.x, t.z, 3, 3, TANK.legs + 0.02, 0, turn), block('ledge', t.x, t.z, 2.6, 2.6, top, TANK.legs, { yaw: TANK.turn }), block('ledge', t.x, t.z, 1.3, 1.3, top + 0.2, top, { yaw: TANK.turn })];
    }
    case 'frame':
      return [block('wall', t.x, t.z, t.w, 0.2, t.y1, 0, { open: true })];
    case 'duct':
      return [block('hurdle', t.x, t.z, t.w, 0.68, 0.95)];
    case 'mast':
      return [block('wall', t.x, t.z, 0.3, 0.3, 5.8, 0, { open: true })];
  }
}

function building(r: Roof): Block[] {
  const x = (r.x0 + r.x1) / 2;
  const z = (r.z0 + r.z1) / 2;
  const d = r.z1 - r.z0;
  return [
    block('floor', x, z, r.x1 - r.x0, d, 0, -75),
    // Low walls along the sides; the ends are open, to jump from.
    block('hurdle', r.x0 + 0.13, z, 0.3, d, 0.515, -0.33),
    block('hurdle', r.x1 - 0.13, z, 0.3, d, 0.515, -0.33),
  ];
}

export function twoRoofs(): Level {
  return {
    blocks: [...building(FIRST), ...building(SECOND), ...THINGS.flatMap(solid)],
    lanterns: [],
    motes: [],
    gates: [
      { x: 0, y: 0, z: -20, yaw: 0, name: 'First roof', hint: 'Run, then {jump} the alley. Hold to float further.' },
      { x: 0, y: 0, z: 8.4, yaw: 0, name: 'Second roof', hint: 'Run straight at the brick hut to climb it.' },
      { x: 6.9, y: HUT.h + 0.2, z: 20.6, yaw: Math.PI, name: 'Top of the hut', hint: 'Now back home. {jump} again in the air to flip.' },
      { x: 0, y: 0, z: -14, yaw: Math.PI, name: 'Finish', hint: '' },
    ],
    floor: -30,
  };
}

/** Over the alley, over the unit, up the hut, and home. */
export const ROOFTOP_LEGS = [
  { x: 0, z: -1, do: 'jump' },
  { x: 0.6, z: 13 },
  { x: 0.9, z: 20.4 },
  { x: 7, z: 20.6, mode: 'mantle', after: 0.1 },
  { x: 6.6, z: 20.4 },
  { x: 6, z: 18.7, do: 'jump' },
  { x: 2.2, z: 11 },
  { x: 0.8, z: 6.5, do: 'jump' },
  { x: 0, z: -8, mode: 'air', after: 0.24, do: 'jump' },
  { x: 0, z: -14 },
] as const;
