import { describe, expect, it } from 'vitest';
import { buildCourse } from '../src/motion/course';
import { blocked, groundBelow, type Block, type Lantern, type Level } from '../src/motion/level';
import { Pilot } from '../src/motion/pilot';
import { ROOFTOP_LEGS, twoRoofs } from '../src/motion/rooftops';
import { JOINTS, Rig } from '../src/motion/rig';
import { Runner, STEP, type Command, type MotionEvent, type Trick } from '../src/motion/runner';

type Box = [kind: Block['kind'], x0: number, x1: number, z0: number, z1: number, top: number, bottom?: number];

function world(boxes: Box[], lanterns: Lantern[] = []): Level {
  return {
    blocks: boxes.map(([kind, x0, x1, z0, z1, top, bottom = -40]) => ({ kind, x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2, yaw: 0, top, rise: 0, bottom })),
    lanterns,
    motes: [],
    gates: [{ x: 0, y: 0, z: 0, yaw: 0, hint: '' }],
    floor: -10,
  };
}

/** Run towards +z, pressing moves when a z position is passed. */
function run(level: Level, presses: [z: number, move: Command][], seconds: number, stick: { x: number; z: number } = { x: 0, z: 1 }) {
  const r = new Runner(level);
  const events: MotionEvent[] = [];
  let next = 0;
  let peak = 0;
  for (let t = 0; t < seconds; t += STEP) {
    if (next < presses.length && r.z >= presses[next][0]) r.press(presses[next++][1]);
    r.step({ ...stick, hold: false });
    peak = Math.max(peak, r.y);
    events.push(...r.events.splice(0));
  }
  const tricks = events.flatMap((e): Trick[] => (e.type === 'trick' ? [e.trick] : []));
  return { r, tricks, peak, fell: events.some((e) => e.type === 'fell') };
}

const gap = (width: number): Level => world([['floor', -5, 5, -5, 20, 0], ['floor', -5, 5, 20 + width, 80, 0]]);

describe('moving', () => {
  it('jumps as high as the setting says', () => {
    const { peak, r } = run(world([['floor', -50, 50, -50, 80, 0]]), [[5, 'jump']], 1.6);
    expect(peak).toBeCloseTo(r.feel.jump, 0);
  });

  it('clears wider gaps with better technique', () => {
    expect(run(gap(5), [], 5).fell).toBe(true);
    expect(run(gap(6), [[19.6, 'jump']], 4).fell).toBe(false);
    // Too far for a jump, but a flip or a jump out of a dash makes it.
    expect(run(gap(10.5), [[19.6, 'jump']], 4).fell).toBe(true);
    expect(run(gap(10.5), [[19.6, 'jump'], [25, 'jump']], 4).fell).toBe(false);
    const leap = run(gap(10.5), [[16.6, 'dash'], [18.8, 'jump']], 4);
    expect(leap.tricks).toContain('dashjump');
    expect(leap.fell).toBe(false);
  });

  it('forgives a jump pressed just past the edge', () => {
    const { tricks, fell } = run(gap(5), [[20.7, 'jump']], 4);
    expect(tricks).toContain('jump');
    expect(tricks).not.toContain('flip');
    expect(fell).toBe(false);
  });

  it('puts you back on the ledge after a fall', () => {
    const { r, fell } = run(gap(30), [], 4.2);
    expect(fell).toBe(true);
    expect(r.safe.z).toBeGreaterThan(15);
    expect(r.safe.z).toBeLessThan(20);
  });

  it('vaults hurdles, climbs blocks and slides under beams by itself', () => {
    const ground: Box = ['floor', -10, 10, -10, 80, 0];
    expect(run(world([ground, ['hurdle', -4, 4, 14, 14.5, 0.9]]), [], 3).tricks).toContain('vault');
    const climbed = run(world([ground, ['ledge', -4, 4, 14, 40, 3]]), [], 3.6);
    expect(climbed.tricks).toContain('mantle');
    expect(climbed.r.y).toBeCloseTo(3);
    const beam: Box = ['beam', -10, 10, 14, 15, 9, 1.1];
    expect(run(world([ground, beam]), [], 3).r.z).toBeLessThan(14);
    expect(run(world([ground, beam]), [[11, 'slide']], 3).r.z).toBeGreaterThan(15);
  });

  it('runs along walls and kicks off them', () => {
    const level = world([['floor', -5, 5, -5, 20, 0], ['wall', 5.4, 6.4, 20, 60, 8]]);
    const { tricks } = run(level, [[19, 'jump'], [30, 'jump']], 3.8, { x: 0.22, z: 0.97 });
    expect(tricks).toContain('wallrun');
    expect(tricks).toContain('walljump');
  });

  it('chains lanterns over a drop', () => {
    const level = world([['floor', -5, 5, -5, 20, 0], ['floor', -5, 5, 46, 80, 0]], [
      { x: 0, y: 3, z: 28, out: 0 },
      { x: 0, y: 4, z: 37, out: 0 },
    ]);
    const { tricks, fell } = run(level, [[19.5, 'jump'], [22, 'dash'], [29, 'dash'], [40, 'dash']], 4.5);
    expect(tricks.filter((t) => t === 'lantern').length).toBe(2);
    expect(fell).toBe(false);
  });
});

describe('the course', () => {
  it('can be run from start to finish without falling', () => {
    const r = new Runner(buildCourse());
    const pilot = new Pilot(r);
    const seen = new Set<string>();
    let falls = 0;
    let t = 0;
    for (; t < 60 && !pilot.done; t += STEP) {
      r.step(pilot.steer());
      for (const e of r.events.splice(0)) {
        if (e.type === 'trick') seen.add(e.trick);
        if (e.type === 'fell') falls++;
      }
    }
    expect(falls).toBe(0);
    expect(pilot.done).toBe(true);
    expect(r.gate).toBe(r.level.gates.length - 1);
    for (const trick of ['vault', 'flip', 'wallrun', 'walljump', 'climb', 'mantle', 'slide', 'longjump', 'lantern', 'dive', 'dashjump']) expect(seen).toContain(trick);
  });

  it('keeps the skeleton in one piece through every move', () => {
    const r = new Runner(buildCourse());
    const pilot = new Pilot(r);
    const rig = new Rig(r);
    let worst = 0;
    let sunk = 0;
    let steps = 0;
    for (let i = 0; i < 60 / STEP && !pilot.done; i++) {
      r.step(pilot.steer());
      rig.update();
      if (i % 4) continue;
      rig.solve(r.x, r.y, r.z);
      const j = rig.joints;
      for (const name of JOINTS) expect(Number.isFinite(j[name].x + j[name].y + j[name].z)).toBe(true);
      // Limbs keep their length, and nothing strays far from the body.
      expect(j.hipL.distanceTo(j.kneeL)).toBeCloseTo(0.47, 2);
      expect(j.kneeL.distanceTo(j.footL)).toBeCloseTo(0.47, 2);
      expect(j.shoulderR.distanceTo(j.elbowR)).toBeCloseTo(0.285, 2);
      for (const name of JOINTS) worst = Math.max(worst, Math.hypot(j[name].x - r.x, j[name].y - r.y - 0.9, j[name].z - r.z));
      if (r.mode === 'ground' && r.rolling === 0) {
        steps++;
        if (Math.min(j.footL.y, j.footR.y) < r.below - 0.05) sunk++;
      }
    }
    expect(worst).toBeLessThan(2.2);
    expect(sunk / steps).toBeLessThan(0.02);
  });
});

describe('the rooftops', () => {
  it('can be run across, up and back without falling', () => {
    const r = new Runner(twoRoofs());
    const pilot = new Pilot(r, ROOFTOP_LEGS);
    const seen = new Set<string>();
    let falls = 0;
    let t = 0;
    for (; t < 30 && !pilot.done; t += STEP) {
      r.step(pilot.steer());
      for (const e of r.events.splice(0)) {
        if (e.type === 'trick') seen.add(e.trick);
        if (e.type === 'fell') falls++;
      }
    }
    expect(pilot.done, `stuck at leg ${pilot.index}, ${r.x.toFixed(1)} ${r.y.toFixed(1)} ${r.z.toFixed(1)}`).toBe(true);
    expect(falls).toBe(0);
    expect(r.gate).toBe(r.level.gates.length - 1);
    for (const trick of ['jump', 'vault', 'mantle', 'flip']) expect(seen).toContain(trick);
  });

  it('has room to stand at every checkpoint', () => {
    const level = twoRoofs();
    for (const g of level.gates) {
      expect(groundBelow(level, g.x, g.z, g.y + 0.1).y).toBeCloseTo(g.y);
      expect(blocked(level, g.x, g.z, g.y + 0.1, g.y + 1.8, 0.4)).toBe(false);
    }
  });

  it('only leaves the roof with a jump at the low walls', () => {
    for (const x of [-1, 1]) {
      for (const z of [-18, -11, -3, 8, 14, 28]) {
        const r = new Runner(twoRoofs());
        r.place(0, { x: 0, y: 0, z, yaw: 0 });
        let fell = false;
        for (let t = 0; t < 4; t += STEP) {
          r.step({ x, z: 0, hold: false });
          fell ||= r.events.splice(0).some((e) => e.type === 'fell');
        }
        expect(fell, `over the side at z ${z}, going ${x}`).toBe(false);
      }
    }
  });
});
