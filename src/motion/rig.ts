import { Matrix4, Quaternion, Vector3 } from 'three';
import { groundBelow } from './level';
import { RADIUS, STEP, type Runner } from './runner';

/**
 * The skeleton and everything that makes it move.
 *
 * There are no recorded animations. Each frame a target pose is worked out
 * from what the runner is doing, and every joint is pulled towards it by a
 * spring, so moves flow into each other and overshoot a little. Hands and
 * feet are then put exactly on the walls, edges and ground they should touch.
 */

export const JOINTS = [
  'pelvis',
  'chest',
  'neck',
  'head',
  'shoulderL',
  'elbowL',
  'handL',
  'shoulderR',
  'elbowR',
  'handR',
  'hipL',
  'kneeL',
  'footL',
  'toeL',
  'hipR',
  'kneeR',
  'footR',
  'toeR',
] as const;
export type Joint = (typeof JOINTS)[number];

/** Bones as pairs of joints, with a thickness. */
export const BONES: readonly [Joint, Joint, number][] = [
  ['pelvis', 'chest', 0.075],
  ['chest', 'neck', 0.07],
  ['neck', 'head', 0.05],
  ['chest', 'shoulderL', 0.05],
  ['chest', 'shoulderR', 0.05],
  ['shoulderL', 'elbowL', 0.052],
  ['elbowL', 'handL', 0.044],
  ['shoulderR', 'elbowR', 0.052],
  ['elbowR', 'handR', 0.044],
  ['pelvis', 'hipL', 0.06],
  ['pelvis', 'hipR', 0.06],
  ['hipL', 'kneeL', 0.066],
  ['kneeL', 'footL', 0.054],
  ['footL', 'toeL', 0.05],
  ['hipR', 'kneeR', 0.066],
  ['kneeR', 'footR', 0.054],
  ['footR', 'toeR', 0.05],
];

const THIGH = 0.47;
const SHIN = 0.47;
const UPPER_ARM = 0.285;
const FOREARM = 0.285;
const FOOT = 0.17;
const ANKLE = 0.07;

/**
 * A pose is a handful of angles. Limbs are described by where they swing in
 * the body's own upright frame (0 hangs down, a quarter turn points forward),
 * how far out they go, and how much the elbow or knee is bent.
 */
const KEYS = [
  'hipX',
  'hipY',
  'hipZ',
  'bank',
  'pitch',
  'roll',
  'twist',
  'bend',
  'sway',
  'turn',
  'nod',
  'look',
  'armLw',
  'armLo',
  'armLb',
  'armRw',
  'armRo',
  'armRb',
  'legLw',
  'legLo',
  'legLb',
  'legRw',
  'legRo',
  'legRb',
  'toeL',
  'toeR',
] as const;
type Key = (typeof KEYS)[number];
type Pose = Record<Key, number>;
const LIMBS = new Set<Key>(KEYS.filter((k) => /^(arm|leg|toe)/.test(k)));
const LEGS = new Set<Key>(KEYS.filter((k) => /^(leg|toe)/.test(k)));

const zero = (): Pose => Object.fromEntries(KEYS.map((k) => [k, 0])) as Pose;
const TAU = Math.PI * 2;
const clamp = (v: number, lo = 0, hi = 1): number => Math.max(lo, Math.min(hi, v));
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const ease = (k: number): number => k * k * (3 - 2 * k);
const frac = (v: number): number => v - Math.floor(v);

/** Smooth curve through (time, value) points. */
function curve(keys: readonly [number, number][], t: number): number {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const [t0, v0] = keys[i];
  const [t1, v1] = keys[i + 1];
  const prev = keys[i - 1] ?? keys[i];
  const next = keys[i + 2] ?? keys[i + 1];
  const h = t1 - t0;
  const m0 = ((v1 - prev[1]) / (t1 - prev[0] || 1)) * h;
  const m1 = ((next[1] - v0) / (next[0] - t0 || 1)) * h;
  const k = clamp((t - t0) / h);
  const k2 = k * k;
  const k3 = k2 * k;
  return (2 * k3 - 3 * k2 + 1) * v0 + (k3 - 2 * k2 + k) * m0 + (-2 * k3 + 3 * k2) * v1 + (k3 - k2) * m1;
}

interface Plant {
  at: Vector3;
  weight: number;
  want: number;
}

export type Style = 'front' | 'twist' | 'side';

export class Rig {
  readonly joints = Object.fromEntries(JOINTS.map((j) => [j, new Vector3()])) as Record<Joint, Vector3>;
  /** Which way the head faces, for drawing the visor. */
  readonly gaze = new Quaternion();
  /** How the hips and the chest are turned, for a body with a front and a back. */
  readonly turns = { pelvis: new Quaternion(), chest: new Quaternion() };
  /** Set for one step when a foot comes down. */
  step: 'L' | 'R' | null = null;

  private readonly cur = zero();
  private readonly vel = zero();
  private readonly want = zero();
  private phase = 0;
  private time = 0;
  private spin = 0;
  private readonly axis = new Vector3(1, 0, 0);
  private readonly plants: Record<'handL' | 'handR' | 'footL' | 'footR', Plant> = {
    handL: { at: new Vector3(), weight: 0, want: 0 },
    handR: { at: new Vector3(), weight: 0, want: 0 },
    footL: { at: new Vector3(), weight: 0, want: 0 },
    footR: { at: new Vector3(), weight: 0, want: 0 },
  };
  private lastLand = Infinity;
  private bankNow = 0;

  constructor(private readonly runner: Runner) {
    this.pose();
    Object.assign(this.cur, this.want);
  }

  get grounded(): boolean {
    return this.runner.grounded;
  }

  /** Snap to the current pose, after a respawn. */
  reset(): void {
    for (const p of Object.values(this.plants)) p.weight = p.want = 0;
    this.spin = 0;
    this.pose();
    Object.assign(this.cur, this.want);
    for (const k of KEYS) this.vel[k] = 0;
  }

  /** Advance the springs by one simulation step. */
  update(): void {
    const r = this.runner;
    this.time += STEP;
    this.step = null;
    for (const p of Object.values(this.plants)) p.want = 0;
    this.pose();

    if (r.sinceLand < this.lastLand && r.landed > 3) {
      // The hips drop with the force of the landing, and the spring catches them.
      this.vel.hipY -= Math.min(5.2, r.landed * 0.26);
      this.vel.bend += Math.min(6, r.landed * 0.28);
      this.vel.armLo += Math.min(9, r.landed * 0.5);
      this.vel.armRo += Math.min(9, r.landed * 0.5);
    }
    this.lastLand = r.sinceLand;

    const running = r.mode === 'ground' || r.mode === 'wallrun' || r.mode === 'climb';
    const quick = r.mode === 'dash' || r.mode === 'vault' || r.mode === 'mantle' || r.rolling > 0;
    for (const k of KEYS) {
      let stiff = 19;
      let damp = 0.72;
      if (LEGS.has(k) && running) {
        stiff = 60;
        damp = 0.85;
      } else if (LIMBS.has(k)) stiff = running ? 34 : quick ? 30 : 21;
      else if (quick) stiff = 28;
      if (k === 'hipY' && running) {
        stiff = 21;
        damp = 0.62;
      }
      const a = stiff * stiff * (this.want[k] - this.cur[k]) - 2 * damp * stiff * this.vel[k];
      this.vel[k] += a * STEP;
      this.cur[k] += this.vel[k] * STEP;
    }
    this.cur.hipY = Math.max(0.26, this.cur.hipY);
    for (const p of Object.values(this.plants)) {
      p.weight += (p.want - p.weight) * (1 - Math.exp(-(p.want > p.weight ? 34 : 15) * STEP));
    }
  }

  // --- Poses ---------------------------------------------------------------------

  private arm(side: 'L' | 'R', swing: number, out: number, bend: number): void {
    this.want[`arm${side}w`] = swing;
    this.want[`arm${side}o`] = out;
    this.want[`arm${side}b`] = bend;
  }

  private leg(side: 'L' | 'R', swing: number, out: number, bend: number, toe = 0): void {
    this.want[`leg${side}w`] = swing;
    this.want[`leg${side}o`] = out;
    this.want[`leg${side}b`] = bend;
    this.want[`toe${side}`] = toe;
  }

  /** Bend a leg so that its ankle ends up here, in the body's upright frame. */
  private legTo(side: 'L' | 'R', x: number, y: number, z: number, toe = 0): void {
    const s = side === 'L' ? 1 : -1;
    const dx = x - this.cur.hipX - s * 0.1;
    const dy = y - this.cur.hipY + 0.03;
    const dz = z - this.cur.hipZ;
    const d = clamp(Math.hypot(dx, dy, dz), 0.2, (THIGH + SHIN) * 0.995);
    const lift = Math.acos(clamp((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d), -1, 1));
    const bend = Math.PI - Math.acos(clamp((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN), -1, 1));
    this.leg(side, Math.atan2(dz, -dy) + lift, Math.asin(clamp((s * dx) / d, -0.9, 0.9)), bend, toe);
  }

  private body(values: Partial<Pose>): void {
    Object.assign(this.want, values);
  }

  private plant(limb: keyof Rig['plants'], x: number, y: number, z: number, weight = 1): void {
    const p = this.plants[limb];
    p.at.set(x, y, z);
    p.want = weight;
  }

  private pose(): void {
    const r = this.runner;
    const w = this.want;
    for (const k of KEYS) w[k] = 0;
    w.hipY = 0.95;
    this.spin = 0;

    const fx = Math.sin(r.yaw);
    const fz = Math.cos(r.yaw);
    const speed = r.speed;
    const forward = r.accelX * fx + r.accelZ * fz;
    const left = r.accelX * fz - r.accelZ * fx;
    const lean = clamp(-left * 0.021, -0.55, 0.55);
    this.bankNow += (lean - this.bankNow) * 0.09;

    switch (r.mode) {
      case 'ground':
        if (r.rolling > 0) this.rollPose();
        else if (r.skidding) this.skidPose();
        else if (speed > 0.8) this.runPose(speed, forward);
        else this.idlePose();
        break;
      case 'slide':
        this.slidePose();
        break;
      case 'dash':
        this.dashPose();
        break;
      case 'wallrun':
        this.wallPose(speed);
        break;
      case 'climb':
        this.climbPose();
        break;
      case 'mantle':
        this.mantlePose();
        break;
      case 'vault':
        this.vaultPose();
        break;
      default:
        this.airPose();
    }
  }

  private idlePose(): void {
    const t = this.time;
    const breath = Math.sin(t * 2.1);
    const shift = Math.sin(t * 0.7);
    const hard = this.runner.landed > 13 && this.runner.sinceLand < 0.5;
    if (hard) {
      // Caught a big drop from standing: one knee and one fist down.
      this.body({ hipY: 0.42, hipZ: -0.08, pitch: 0.75, bend: 0.35, nod: -0.1, twist: 0.25 });
      this.legTo('L', 0.2, ANKLE, 0.3);
      this.legTo('R', -0.2, ANKLE, -0.38, 0.9);
      this.arm('L', -0.9, 1, 0.3);
      this.arm('R', 0.35, 0.1, 0.15);
      return;
    }
    this.body({
      hipX: 0.03 * shift,
      hipY: 0.885 + 0.012 * breath,
      pitch: 0.1,
      bend: 0.1 + 0.025 * breath,
      twist: 0.3,
      turn: -0.12,
      roll: 0.03 * shift,
      look: 0.35 * Math.sin(t * 0.43) * Math.max(0, Math.sin(t * 0.19)),
      nod: 0.02,
    });
    this.legTo('L', 0.13, ANKLE, 0.15);
    this.legTo('R', -0.17, ANKLE, -0.13);
    this.arm('L', 0.1 + 0.05 * breath, 0.2, 0.75);
    this.arm('R', -0.15 + 0.05 * breath, 0.22, 0.65);
  }

  /** Where a foot is in its stride: planted and moving back, then swinging through. */
  private stride(u: number, speed: number, travel: number, duty: number): { y: number; z: number; toe: number; down: boolean } {
    const k = clamp((speed - 1.5) / 8);
    if (u < duty) {
      const q = u / duty;
      return { y: ANKLE + 0.13 * clamp((q - 0.62) / 0.38) ** 1.5, z: travel * (0.46 - q), toe: mix(-0.25, 0.75, ease(q)), down: true };
    }
    const q = (u - duty) / (1 - duty);
    const y = curve(
      [
        [0, ANKLE + 0.13],
        [0.3, ANKLE + 0.16 + 0.5 * k],
        [0.62, ANKLE + 0.12 + 0.34 * k],
        [0.86, ANKLE + 0.06 + 0.1 * k],
        [1, ANKLE],
      ],
      q,
    );
    const z = curve(
      [
        [0, -0.54 * travel],
        [0.3, -0.5 * travel + 0.06],
        [0.62, 0.12 * travel],
        [0.86, 0.52 * travel],
        [1, 0.46 * travel],
      ],
      q,
    );
    return { y, z, toe: curve([[0, 0.9], [0.35, 1.1], [0.75, 0.1], [1, -0.25]], q), down: false };
  }

  private advance(speed: number): { k: number; travel: number; duty: number; at: number } {
    const k = clamp((speed - 1.5) / 8);
    const length = 1.25 + 0.33 * speed;
    const duty = mix(0.6, 0.31, k);
    const before = this.phase;
    this.phase = frac(this.phase + (speed * STEP) / length);
    if (this.phase < before) this.step = 'L';
    else if (before < 0.5 && this.phase >= 0.5) this.step = 'R';
    // The leg springs run a little late, so aim a little ahead.
    return { k, travel: Math.min(length * duty, 1.45), duty, at: frac(this.phase + (speed / length) * 0.028) };
  }

  private runPose(speed: number, forward: number): void {
    const { k, travel, duty, at } = this.advance(speed);
    const swing = Math.cos(TAU * (at + 0.04));
    const over = clamp((speed - 9) / 5);
    this.body({
      hipY: 0.93 - 0.05 * k - 0.03 * over - (0.02 + 0.035 * k) * Math.cos(2 * TAU * (at - duty / 2)),
      bank: this.bankNow,
      pitch: 0.06 + 0.17 * k + 0.12 * over + clamp(forward * 0.011, -0.25, 0.4),
      roll: 0.07 * k * Math.sin(TAU * at),
      twist: -0.24 * k * swing,
      turn: (0.24 + 0.36 * k) * swing,
      bend: 0.08 + 0.1 * k + 0.08 * over,
      sway: -0.06 * k * Math.sin(TAU * at),
      look: clamp(-this.bankNow * 0.8, -0.5, 0.5),
      nod: 0.02 + 0.03 * Math.cos(2 * TAU * at),
    });
    for (const side of ['L', 'R'] as const) {
      const s = side === 'L' ? 1 : -1;
      const f = this.stride(frac(at + (side === 'L' ? 0 : 0.5)), speed, travel, duty);
      this.legTo(side, s * mix(0.1, 0.05, k), f.y, f.z, f.toe);
      const pump = -s * swing;
      this.arm(side, 0.08 + pump * (0.45 + 0.65 * k) - 0.35 * over, 0.14 + 0.1 * k + 0.2 * over, mix(0.5, 1.55, k) + pump * 0.4 * k - 0.5 * over);
    }
  }

  private skidPose(): void {
    const shake = Math.sin(this.time * 55) * 0.02;
    this.body({ hipY: 0.66 + shake, hipZ: -0.14, pitch: -0.42, bend: 0.32, twist: 0.5, turn: -0.35, bank: this.bankNow, nod: 0.1 });
    this.legTo('L', 0.16, ANKLE, 0.62, -0.5);
    this.legTo('R', -0.24, ANKLE, 0.02, 0.2);
    this.arm('L', 1.1, 0.75, 0.6);
    this.arm('R', -0.7, 1, 0.5);
  }

  private rollPose(): void {
    const k = 1 - this.runner.rolling / 0.46;
    const tuck = Math.sin(clamp(k * 1.05) * Math.PI);
    this.spinTo(ease(clamp(0.18 + k * 0.82)) * TAU, 'front');
    this.body({ hipY: mix(0.86, 0.4, tuck), pitch: 0.4, bend: 0.5 + 0.8 * tuck, nod: 0.5 + 0.8 * tuck });
    this.leg('L', 1.25 + 0.7 * tuck, 0.12, 1.3 + 0.95 * tuck, 0.4);
    this.leg('R', 0.5 + 1.3 * tuck, 0.16, 1.1 + 1.1 * tuck, 0.4);
    this.arm('L', 1.1, 0.25, 0.7 + 1.1 * tuck);
    this.arm('R', 1.3, 0.25, 0.6 + 1.2 * tuck);
  }

  private slidePose(): void {
    const r = this.runner;
    const wobble = Math.sin(this.time * 31) * 0.012;
    this.body({ hipY: 0.27 + wobble, hipZ: -0.1, pitch: -0.82, bend: 0.42, twist: -0.35, turn: 0.2, bank: this.bankNow * 1.3 + 0.12, nod: 0.05 });
    this.legTo('L', 0.1, 0.1 + wobble, 0.82, -0.5);
    this.legTo('R', -0.2, 0.12, 0.22, 0.3);
    this.arm('L', 1.35, 0.5, 0.5);
    this.arm('R', -0.75, 0.55, 0.25);
    // Trail a hand along the ground.
    const fx = Math.sin(r.yaw);
    const fz = Math.cos(r.yaw);
    const x = r.x - fx * 0.52 - fz * 0.42;
    const z = r.z - fz * 0.52 + fx * 0.42;
    const y = groundBelow(r.level, x, z, r.y + 0.8).y;
    if (y > r.y - 0.8) this.plant('handR', x, y + 0.04, z, clamp(r.t * 8));
  }

  private dashPose(): void {
    const r = this.runner;
    const strike = r.vy !== 0 || r.y - r.below > 0.6;
    const k = clamp(r.t / 0.06);
    this.body({ hipY: strike ? 1 : 0.78, pitch: mix(0.5, 1.2, k), bend: 0.12, turn: strike ? 0.5 : 0, nod: 0.05 });
    this.arm('L', -1.55, 0.35, 0.1);
    if (strike) this.arm('R', 1.75, 0.05, 0.05);
    else this.arm('R', -1.45, 0.4, 0.15);
    const lead = r.jumps % 2 ? 'L' : 'R';
    const trail = lead === 'L' ? 'R' : 'L';
    if (strike) {
      this.leg(lead, 0.35, 0.05, 2, 0.8);
      this.leg(trail, -1.25, 0.05, 0.12, 1);
    } else {
      this.leg(lead, 1.1, 0.02, 1.15, 0);
      this.leg(trail, -1.15, 0.05, 0.12, 1);
    }
  }

  private wallPose(speed: number): void {
    const r = this.runner;
    const s = r.side;
    const { travel, duty, at } = this.advance(speed);
    const swing = Math.cos(TAU * (at + 0.04));
    const near = s === 1 ? 'L' : 'R';
    const far = s === 1 ? 'R' : 'L';
    this.body({
      hipX: -s * 0.08,
      hipY: 0.9 - 0.04 * Math.cos(2 * TAU * (at - duty / 2)),
      bank: s * 0.44,
      pitch: 0.2,
      twist: -0.2 * swing,
      turn: 0.4 * swing - s * 0.12,
      bend: 0.12,
      sway: -s * 0.18,
      nod: -0.02,
      look: -s * 0.1,
    });
    for (const side of ['L', 'R'] as const) {
      const f = this.stride(frac(at + (side === 'L' ? 0 : 0.5)), speed, travel, duty);
      this.legTo(side, s * 0.24 + (side === near ? s * 0.03 : -s * 0.05), f.y, f.z, f.toe);
      // Press the planted foot against the wall itself.
      if (f.down) {
        const fx = Math.sin(r.yaw);
        const fz = Math.cos(r.yaw);
        const reach = RADIUS - 0.05;
        this.plant(side === 'L' ? 'footL' : 'footR', r.x + fx * f.z - r.wallX * reach, r.y + f.y, r.z + fz * f.z - r.wallZ * reach);
      }
    }
    this.arm(far, 0.25 + 0.7 * swing * s, 0.95, 0.55);
    this.arm(near, 1, 0.9, 0.35);
    // The near hand brushes along the wall.
    const ahead = 0.3 + 0.08 * swing;
    const reach = RADIUS - 0.03;
    this.plant(
      near === 'L' ? 'handL' : 'handR',
      r.x + Math.sin(r.yaw) * ahead - r.wallX * reach,
      r.y + 1.32 + 0.05 * swing,
      r.z + Math.cos(r.yaw) * ahead - r.wallZ * reach,
      clamp(r.t * 9),
    );
  }

  private climbPose(): void {
    const r = this.runner;
    const reach = RADIUS - 0.04;
    const tx = -r.wallZ;
    const tz = r.wallX;
    const on = (limb: keyof Rig['plants'], across: number, up: number, weight = 1): void =>
      this.plant(limb, r.x - r.wallX * reach + tx * across, r.y + up, r.z - r.wallZ * reach + tz * across, weight);
    // Seen from the climber, left is the wall's right.
    const l = tx * Math.cos(r.yaw) - tz * Math.sin(r.yaw) > 0 ? 1 : -1;
    if (r.vy > 0) {
      this.phase = frac(this.phase + (r.vy * STEP) / 1.7);
      if (this.phase < 0.03 || Math.abs(this.phase - 0.5) < 0.015) this.step = this.phase < 0.25 ? 'L' : 'R';
      this.body({ hipY: 0.92, hipZ: -0.12, pitch: 0.12, bend: 0.05, nod: -0.55, twist: 0.12 * Math.sin(TAU * this.phase) });
      for (const side of ['L', 'R'] as const) {
        const s = (side === 'L' ? 1 : -1) * l;
        const u = frac(this.phase + (side === 'L' ? 0 : 0.5));
        // Hold a spot while the body rises past it, then reach for the next one.
        const hold = u < 0.6 ? 1 - u / 0.6 : ease((u - 0.6) / 0.4);
        const feet = frac(u + 0.5) < 0.6 ? 1 - frac(u + 0.5) / 0.6 : ease((frac(u + 0.5) - 0.6) / 0.4);
        on(side === 'L' ? 'handL' : 'handR', s * 0.22, 1.35 + 0.65 * hold);
        on(side === 'L' ? 'footL' : 'footR', s * 0.12, 0.12 + 0.62 * feet, u > 0.6 && u < 0.9 ? 0.3 : 1);
        this.arm(side, 2.4, 0.15, 0.5);
        this.leg(side, 1.1, 0.1, 1.5, -0.6);
      }
      return;
    }
    // Sliding back down: crouched against the wall, ready to spring off it.
    const shake = Math.sin(this.time * 47) * 0.015;
    this.body({ hipY: 0.78 + shake, hipZ: -0.2, pitch: 0.05, bend: 0.25, twist: 0.7 * l, turn: 0.35 * l, nod: -0.15, look: 0.7 * l });
    on('handL', l * 0.26, 1.5);
    on('footL', l * 0.16, 0.5);
    on('footR', -l * 0.14, 0.12);
    this.arm('L', 2, 0.2, 0.6);
    this.arm('R', -0.3, 0.9, 0.6);
    this.leg('L', 1.3, 0.2, 1.8, -0.6);
    this.leg('R', 0.9, 0.2, 1.6, -0.6);
  }

  private mantlePose(): void {
    const r = this.runner;
    const p = r.path;
    const k = clamp(r.t / p.time);
    const tx = Math.cos(r.yaw);
    const tz = -Math.sin(r.yaw);
    for (const [limb, s] of [
      ['handL', 1],
      ['handR', -1],
    ] as const) {
      this.plant(limb, p.edgeX + tx * s * 0.24, p.edgeY + 0.03, p.edgeZ + tz * s * 0.24, k < 0.86 ? 1 : 0);
    }
    const press = ease(clamp((k - 0.3) / 0.5));
    this.body({ hipY: mix(0.9, 0.66, press), hipZ: -0.12 * (1 - press), pitch: mix(0.15, 0.85, press), bend: 0.25, nod: -0.2 });
    const lead = r.jumps % 2 ? 'L' : 'R';
    const trail = lead === 'L' ? 'R' : 'L';
    this.leg(lead, mix(0.7, 1.9, press), 0.15, mix(1.5, 2.1, press), -0.2);
    this.leg(trail, mix(0.2, -0.55, press), 0.05, mix(0.9, 0.5, press), 0.8);
    this.arm('L', mix(2.7, 0.3, press), 0.2, mix(0.5, 0.2, press));
    this.arm('R', mix(2.7, 0.3, press), 0.2, mix(0.5, 0.2, press));
  }

  private vaultPose(): void {
    const r = this.runner;
    const p = r.path;
    const k = clamp(r.t / 0.26);
    const tx = Math.cos(r.yaw);
    const tz = -Math.sin(r.yaw);
    const style = r.jumps % 3;
    if (style === 0) {
      // Kong: both hands down, legs shot through between them.
      this.body({ hipY: 0.98, pitch: mix(1.25, 0.1, ease(k)), bend: 0.2, nod: -0.05 });
      for (const [limb, s] of [
        ['handL', 1],
        ['handR', -1],
      ] as const) {
        this.plant(limb, p.edgeX + tx * s * 0.2, p.edgeY + 0.03, p.edgeZ + tz * s * 0.2, k < 0.55 ? 1 : 0);
      }
      this.leg('L', mix(-0.3, 1.75, ease(k)), 0.08, mix(1.7, 1.1, k), 0.2);
      this.leg('R', mix(-0.5, 1.6, ease(k)), 0.08, mix(1.5, 1.2, k), 0.2);
      this.arm('L', mix(1.5, -0.5, k), 0.3, 0.2);
      this.arm('R', mix(1.5, -0.5, k), 0.3, 0.2);
      return;
    }
    // Speed vault: one hand down, both legs swept past on the other side.
    const s = style === 1 ? 1 : -1;
    const hand = s === 1 ? 'L' : 'R';
    const other = s === 1 ? 'R' : 'L';
    this.plant(hand === 'L' ? 'handL' : 'handR', p.edgeX + tx * s * 0.34, p.edgeY + 0.03, p.edgeZ + tz * s * 0.34, k < 0.6 ? 1 : 0);
    const sweep = Math.sin(clamp(k * 1.1) * Math.PI);
    this.body({ hipX: -s * 0.12 * sweep, hipY: 0.95, bank: -s * 0.62 * sweep, pitch: 0.4, bend: 0.15, turn: s * 0.25, nod: 0 });
    this.leg(other, mix(0.2, 1.1, k), 0.95 * sweep, 0.35 + 0.3 * k, 0.4);
    this.leg(hand, mix(-0.7, 0.9, ease(k)), -0.75 * sweep, 0.9, 0.5);
    this.arm(hand, 0.3, 0.45, 0.1);
    this.arm(other, mix(0.9, -0.6, k), 1, 0.7);
  }

  private spinTo(angle: number, style: Style): void {
    this.spin = angle;
    if (style === 'front') this.axis.set(1, 0, 0);
    else if (style === 'side') this.axis.set(0.25, 0, 1).normalize();
    else this.axis.set(0.35, 1, 0).normalize();
  }

  private airPose(): void {
    const r = this.runner;
    const lead = r.jumps % 2 ? 'L' : 'R';
    const trail = lead === 'L' ? 'R' : 'L';
    const t = this.time;

    if (r.flipping < 0.54) {
      const k = r.flipping / 0.54;
      const style = (['front', 'twist', 'side'] as const)[r.jumps % 3];
      const tuck = Math.sin(k * Math.PI) ** 0.7;
      this.spinTo(ease(k) * TAU, style);
      const open = style === 'front' ? 0 : 1;
      this.body({ hipY: 1, pitch: 0.15 + 0.25 * tuck, bend: 0.2 + 0.65 * tuck * (1 - open), nod: 0.3 * tuck });
      this.leg('L', mix(0.6, 2, tuck * (1 - 0.6 * open)), 0.1 + 0.5 * open * tuck, mix(0.6, 2.2, tuck * (1 - 0.55 * open)), 0.7);
      this.leg('R', mix(-0.2, 1.8, tuck * (1 - 0.8 * open)), 0.1 + 0.4 * open * tuck, mix(0.6, 2.2, tuck * (1 - 0.35 * open)), 0.7);
      this.arm('L', mix(1.8, 1.2, tuck), 0.3 + 0.7 * open * tuck, mix(0.4, 1.9, tuck * (1 - 0.5 * open)));
      this.arm('R', mix(1.4, 1.2, tuck), 0.3 + 0.2 * open * tuck, mix(0.4, 1.9, tuck));
      return;
    }
    if (r.diving) {
      this.body({ hipY: 1, pitch: 2.05, bend: 0.1, nod: 0.9 });
      this.leg('L', -2, 0.08, 0.12, 1);
      this.leg('R', -1.75, 0.08, 0.35, 1);
      this.arm('L', 1.2, 0.2, 0.05);
      this.arm('R', 1.05, 0.2, 0.1);
      return;
    }

    const room = r.y - r.below;
    const until = r.vy < 0 ? room / -r.vy : 1;
    if (until < 0.17 && r.vy < -3) {
      // Reach for the ground.
      this.body({ hipY: 0.97, pitch: 0.12, bend: 0.15, bank: this.bankNow * 0.5, nod: 0.2 });
      this.leg(lead, 0.55, 0.06, 0.35, -0.2);
      this.leg(trail, -0.15, 0.08, 0.6, 0.3);
      this.arm(lead, -0.5, 0.9, 0.6);
      this.arm(trail, 0.6, 0.9, 0.6);
      return;
    }

    const rise = clamp((r.vy + 3) / 9);
    if (r.longJump) {
      const land = 1 - rise;
      this.body({ hipY: 1, pitch: mix(0.5, -0.05, land), bend: mix(0.1, 0.35, land), turn: lead === 'L' ? -0.35 : 0.35, nod: 0 });
      this.leg(lead, 1.45, 0.05, mix(0.55, 0.3, land), 0);
      this.leg(trail, mix(-1.05, 0.75, land), 0.05, mix(0.5, 0.85, land), mix(1, 0, land));
      this.arm(lead, mix(-1, 0.9, land), 0.4, 0.35);
      this.arm(trail, mix(2.4, 1.2, land), 0.25, 0.3);
      return;
    }
    // Drive up off one leg, float open at the top, then fall with arms wide.
    const fall = 1 - rise;
    const flail = clamp(-r.vy / 18) * 0.35;
    const pedal = Math.sin(t * 9) * (0.12 + flail);
    this.body({
      hipY: 1,
      bank: this.bankNow * 0.7,
      pitch: mix(0.2, 0.06, fall),
      bend: mix(0, 0.22, fall),
      twist: (lead === 'L' ? -0.2 : 0.2) * rise,
      turn: (lead === 'L' ? 0.45 : -0.45) * rise,
      nod: mix(-0.15, 0.25, fall),
    });
    this.leg(lead, mix(1.5, 0.75, fall) + pedal, 0.06 + 0.12 * fall, mix(1.65, 1.05, fall), 0.2);
    this.leg(trail, mix(-0.75, -0.05, fall) - pedal, 0.05 + 0.14 * fall, mix(0.4, 1, fall), 0.9);
    this.arm(lead, mix(-0.95, 0.35, fall) + pedal, mix(0.25, 1.45, fall), mix(0.7, 0.5, fall));
    this.arm(trail, mix(1.7, 0.75, fall) - pedal, mix(0.3, 1.3, fall), mix(0.95, 0.55, fall));
  }

  // --- From angles to positions ----------------------------------------------------------

  /** Work out where every joint is, for a runner drawn at this position. */
  solve(x: number, y: number, z: number): void {
    const c = this.cur;
    const j = this.joints;
    // Pelvis, spine and head, in the body's upright frame.
    const pelvisTurn = new Quaternion().setFromAxisAngle(UP, c.twist).multiply(new Quaternion().setFromAxisAngle(SIDE, c.pitch)).multiply(new Quaternion().setFromAxisAngle(AHEAD, c.roll));
    const chestTurn = pelvisTurn.clone().multiply(new Quaternion().setFromAxisAngle(UP, c.turn)).multiply(new Quaternion().setFromAxisAngle(SIDE, c.bend)).multiply(new Quaternion().setFromAxisAngle(AHEAD, c.sway));
    const headTurn = new Quaternion().setFromAxisAngle(UP, c.look + c.twist * 0.3).multiply(new Quaternion().setFromAxisAngle(SIDE, c.nod));
    j.pelvis.set(c.hipX, c.hipY, c.hipZ);
    j.chest.set(0, 0.3, 0).applyQuaternion(pelvisTurn).add(j.pelvis);
    j.neck.set(0, 0.23, 0).applyQuaternion(chestTurn).add(j.chest);
    j.head.set(0, 0.2, 0.02).applyQuaternion(headTurn.clone().slerp(chestTurn, 0.45)).add(j.neck);
    j.shoulderL.set(0.205, 0.165, 0).applyQuaternion(chestTurn).add(j.chest);
    j.shoulderR.set(-0.205, 0.165, 0).applyQuaternion(chestTurn).add(j.chest);
    j.hipL.set(0.1, -0.03, 0).applyQuaternion(pelvisTurn).add(j.pelvis);
    j.hipR.set(-0.1, -0.03, 0).applyQuaternion(pelvisTurn).add(j.pelvis);

    const armYaw = (c.twist + c.turn) * 0.7;
    limb(j.shoulderL, j.elbowL, j.handL, 1, c.armLw, c.armLo, c.armLb, UPPER_ARM, FOREARM, 1, armYaw);
    limb(j.shoulderR, j.elbowR, j.handR, -1, c.armRw, c.armRo, c.armRb, UPPER_ARM, FOREARM, 1, armYaw);
    limb(j.hipL, j.kneeL, j.footL, 1, c.legLw, c.legLo, c.legLb, THIGH, SHIN, -1, 0);
    limb(j.hipR, j.kneeR, j.footR, -1, c.legRw, c.legRo, c.legRb, THIGH, SHIN, -1, 0);

    // Lean about the feet, somersault about the middle, turn to face, and place.
    const spin = new Quaternion().setFromAxisAngle(this.axis, this.spin);
    const whole = new Quaternion().setFromAxisAngle(UP, this.runner.yaw).multiply(new Quaternion().setFromAxisAngle(AHEAD, c.bank));
    const middle = new Vector3(c.hipX, c.hipY + 0.12, c.hipZ);
    const m = new Matrix4()
      .makeTranslation(x, y, z)
      .multiply(new Matrix4().makeRotationFromQuaternion(whole))
      .multiply(new Matrix4().makeTranslation(middle))
      .multiply(new Matrix4().makeRotationFromQuaternion(spin))
      .multiply(new Matrix4().makeTranslation(middle.clone().negate()));
    for (const name of JOINTS) if (!name.startsWith('toe')) j[name].applyMatrix4(m);
    const facing = whole.clone().multiply(spin);
    this.gaze.copy(facing).multiply(headTurn);
    this.turns.pelvis.copy(facing).multiply(pelvisTurn);
    this.turns.chest.copy(facing).multiply(chestTurn);

    this.touch(j.shoulderL, j.elbowL, j.handL, UPPER_ARM, FOREARM, this.plants.handL);
    this.touch(j.shoulderR, j.elbowR, j.handR, UPPER_ARM, FOREARM, this.plants.handR);
    this.touch(j.hipL, j.kneeL, j.footL, THIGH, SHIN, this.plants.footL);
    this.touch(j.hipR, j.kneeR, j.footR, THIGH, SHIN, this.plants.footR);
    if (this.runner.grounded) {
      this.keepAbove(j.hipL, j.kneeL, j.footL);
      this.keepAbove(j.hipR, j.kneeR, j.footR);
    }
    this.toe(j.kneeL, j.footL, j.toeL, c.toeL, facing);
    this.toe(j.kneeR, j.footR, j.toeR, c.toeR, facing);
  }

  private readonly goal = new Vector3();

  private touch(root: Vector3, mid: Vector3, end: Vector3, a: number, b: number, plant: Plant): void {
    if (plant.weight < 0.02) return;
    this.goal.copy(end).lerp(plant.at, plant.weight);
    reachFor(root, mid, end, a, b, this.goal);
  }

  /** Feet never sink into slopes or steps. */
  private keepAbove(hip: Vector3, knee: Vector3, foot: Vector3): void {
    const ground = groundBelow(this.runner.level, foot.x, foot.z, this.runner.y + 0.6).y;
    if (foot.y >= ground + ANKLE || ground < this.runner.y - 1) return;
    this.goal.set(foot.x, ground + ANKLE, foot.z);
    reachFor(hip, knee, foot, THIGH, SHIN, this.goal);
  }

  private toe(knee: Vector3, foot: Vector3, toe: Vector3, point: number, facing: Quaternion): void {
    // Straight out from the shin, tipped towards it by how far the toes point.
    const shin = new Vector3().subVectors(foot, knee).normalize();
    const ahead = new Vector3(0, 0, 1).applyQuaternion(facing);
    ahead.addScaledVector(shin, -ahead.dot(shin));
    if (ahead.lengthSq() < 0.01) ahead.set(0, 1, 0).applyQuaternion(facing).addScaledVector(shin, -shin.y);
    ahead.normalize();
    toe.copy(foot).addScaledVector(ahead, Math.cos(point) * FOOT).addScaledVector(shin, Math.sin(point) * FOOT);
    if (this.runner.grounded) {
      const ground = groundBelow(this.runner.level, toe.x, toe.z, this.runner.y + 0.6).y;
      if (ground > this.runner.y - 1) toe.y = Math.max(toe.y, ground + 0.045);
    }
  }
}

const UP = new Vector3(0, 1, 0);
const SIDE = new Vector3(1, 0, 0);
const AHEAD = new Vector3(0, 0, 1);

/** Lay out one arm or leg from its angles. Elbows fold forwards (1), knees back (-1). */
function limb(root: Vector3, mid: Vector3, end: Vector3, side: number, swing: number, out: number, bend: number, a: number, b: number, fold: 1 | -1, yaw: number): void {
  const so = Math.sin(out) * side;
  const co = Math.cos(out);
  const cs = Math.cos(swing);
  const ss = Math.sin(swing);
  const d1 = new Vector3(so, -co * cs, co * ss);
  const f = new Vector3(0, ss, cs);
  const d2 = d1.clone().multiplyScalar(Math.cos(bend)).addScaledVector(f, fold * Math.sin(bend));
  if (yaw) {
    d1.applyAxisAngle(UP, yaw);
    d2.applyAxisAngle(UP, yaw);
  }
  mid.copy(root).addScaledVector(d1, a);
  end.copy(mid).addScaledVector(d2, b);
}

/** Two-bone reach: put the end on the goal, keeping the middle joint pointing the way it was. */
export function reachFor(root: Vector3, mid: Vector3, end: Vector3, a: number, b: number, goal: Vector3): void {
  const to = new Vector3().subVectors(goal, root);
  const d = clamp(to.length(), Math.abs(a - b) + 0.02, (a + b) * 0.998);
  to.normalize();
  const pole = new Vector3().subVectors(mid, root);
  pole.addScaledVector(to, -pole.dot(to));
  if (pole.lengthSq() < 1e-6) pole.set(0, 0, 1).addScaledVector(to, -to.z);
  pole.normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  const off = Math.sqrt(Math.max(0, a * a - along * along));
  mid.copy(root).addScaledVector(to, along).addScaledVector(pole, off);
  end.copy(root).addScaledVector(to, d);
}
