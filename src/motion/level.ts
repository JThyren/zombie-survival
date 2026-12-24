/**
 * The world to move through: solid blocks that can be turned around the
 * vertical axis and can have a sloping top. Units are metres, y is up.
 */

export type BlockKind = 'floor' | 'wall' | 'hurdle' | 'ledge' | 'beam' | 'ramp';

export interface Block {
  kind: BlockKind;
  /** Centre of the block, seen from above. */
  x: number;
  z: number;
  /** Half its width and depth, before turning. */
  hx: number;
  hz: number;
  /** Turn around the vertical axis, in radians. */
  yaw: number;
  /** Height of the top at the block's near (-z) end. */
  top: number;
  /** How much higher the top is at the far (+z) end. */
  rise: number;
  bottom: number;
  /** A frame or lattice: solid to run into, but the camera sees through it. */
  open?: boolean;
}

/** A floating light to dash into. It gives the dash and the air jump back. */
export interface Lantern {
  x: number;
  y: number;
  z: number;
  /** Seconds until it lights again; 0 while it can be hit. */
  out: number;
}

export interface Mote {
  x: number;
  y: number;
  z: number;
  taken: boolean;
}

export interface Gate {
  x: number;
  y: number;
  z: number;
  /** Heading to face when starting again from here. */
  yaw: number;
  /** What the menu calls it. */
  name?: string;
  /** Shown when the runner reaches it. */
  hint: string;
}

export interface Level {
  blocks: Block[];
  lanterns: Lantern[];
  motes: Mote[];
  /** Checkpoints in order; the first is the start and the last the finish. */
  gates: Gate[];
  /** Below this the runner has fallen. */
  floor: number;
}

export interface LocalPoint {
  x: number;
  z: number;
}

export const toLocal = (b: Block, x: number, z: number): LocalPoint => {
  const dx = x - b.x;
  const dz = z - b.z;
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  return { x: dx * c - dz * s, z: dx * s + dz * c };
};

/** Turn a direction from the block's own axes into the world's. */
export const toWorldDir = (b: Block, x: number, z: number): LocalPoint => {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  return { x: x * c + z * s, z: -x * s + z * c };
};

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export const topAt = (b: Block, localZ: number): number =>
  b.top + (b.rise ? b.rise * (clamp(localZ, -b.hz, b.hz) / b.hz + 1) * 0.5 : 0);

export const highest = (b: Block): number => b.top + Math.max(0, b.rise);

/** The highest ground at or below `from`, or -Infinity over a drop. */
export function groundBelow(level: Level, x: number, z: number, from: number, margin = 0): { y: number; block: Block | null } {
  let y = -Infinity;
  let block: Block | null = null;
  for (const b of level.blocks) {
    const reach = b.hx + b.hz + margin;
    if (Math.abs(x - b.x) > reach || Math.abs(z - b.z) > reach) continue;
    const p = toLocal(b, x, z);
    if (Math.abs(p.x) > b.hx + margin || Math.abs(p.z) > b.hz + margin) continue;
    const top = topAt(b, p.z);
    if (top <= from && top > y) {
      y = top;
      block = b;
    }
  }
  return { y, block };
}

/** Whether something solid fills any of the space from y0 up to y1 here. */
export function blocked(level: Level, x: number, z: number, y0: number, y1: number, radius: number, skip?: Block): boolean {
  return level.blocks.some((b) => {
    if (b === skip || y1 <= b.bottom) return false;
    const p = toLocal(b, x, z);
    if (Math.abs(p.x) > b.hx + radius || Math.abs(p.z) > b.hz + radius) return false;
    return y0 < topAt(b, p.z);
  });
}

/** How far a ray from a to b gets before it hits something, from 0 to 1. */
export function sight(level: Level, ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  let near = 1;
  for (const b of level.blocks) {
    if (b.open) continue;
    const p = toLocal(b, ax, az);
    const q = toLocal(b, bx, bz);
    let t0 = 0;
    let t1 = near;
    const slabs = [
      [p.x, q.x - p.x, -b.hx, b.hx],
      [p.z, q.z - p.z, -b.hz, b.hz],
      [ay, by - ay, b.bottom, highest(b)],
    ];
    for (const [from, d, lo, hi] of slabs) {
      if (Math.abs(d) < 1e-9) {
        if (from < lo || from > hi) t0 = 2;
        continue;
      }
      const u = (lo - from) / d;
      const v = (hi - from) / d;
      t0 = Math.max(t0, Math.min(u, v));
      t1 = Math.min(t1, Math.max(u, v));
    }
    if (t0 <= t1 && t0 > 0) near = Math.min(near, t0);
  }
  return near;
}
