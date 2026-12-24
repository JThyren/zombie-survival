import type { Command, Mode, Runner, Wish } from './runner';

/**
 * Runs the course with the same stick and three commands a player has. It is
 * the in-game demonstration, and the proof that the course can be finished.
 */

export interface Leg {
  /** Steer towards this point... */
  x: number;
  z: number;
  /** ...until this mode has lasted `after` seconds, or else until the point is passed. */
  mode?: Mode;
  after?: number;
  /** Then give this command. */
  do?: Command;
  /** Keep the jump held for extra hang time from here on. */
  hold?: boolean;
}

export const COURSE_LEGS: readonly Leg[] = [
  { x: 0, z: -35.4, do: 'jump' },
  { x: 0, z: -48.4, do: 'jump' },
  { x: 0, z: -61.4, do: 'jump' },
  { x: 0, z: -66.5, do: 'jump' },
  // One wall
  { x: -1.6, z: -80 },
  { x: -2.2, z: -81.5, do: 'jump' },
  { x: -3.4, z: -97 },
  // Two walls
  { x: -1, z: -105 },
  { x: -1.5, z: -107.4, do: 'jump' },
  { x: -4, z: -116, mode: 'wallrun', after: 0.6, do: 'jump' },
  { x: 3.4, z: -128, mode: 'wallrun', after: 0 },
  { x: 3, z: -131 },
  { x: 3, z: -139 },
  // Up the blocks
  { x: 9, z: -138.5 },
  { x: 26, z: -137.5 },
  { x: 33, z: -137.5, do: 'slide' },
  { x: 67.2, z: -137.5, do: 'jump' },
  { x: 73, z: -137.5, do: 'jump' },
  { x: 82, z: -137 },
  // Up the chimney
  { x: 86, z: -134 },
  { x: 86, z: -120, mode: 'climb', after: 0.3, do: 'jump' },
  { x: 86, z: -120, mode: 'air', after: 0 },
  { x: 86, z: -120, mode: 'climb', after: 0.24, do: 'jump' },
  { x: 86, z: -120, mode: 'mantle', after: 0 },
  // Lanterns
  { x: 86, z: -112.6, do: 'jump' },
  { x: 86, z: -80, mode: 'air', after: 0.2, do: 'dash' },
  { x: 86, z: -80, mode: 'dash', after: 0.1 },
  { x: 86, z: -80, mode: 'air', after: 0.22, do: 'dash' },
  { x: 86, z: -80, mode: 'dash', after: 0.1 },
  { x: 86, z: -80, mode: 'air', after: 0.22, do: 'dash' },
  { x: 86, z: -80, mode: 'dash', after: 0.1 },
  // Long drop
  { x: 86, z: -66.6, do: 'jump' },
  { x: 86, z: -50, mode: 'air', after: 0.8, do: 'slide' },
  { x: 86, z: -50 },
  // Pillars
  { x: 84, z: -46 },
  { x: 79.8, z: -45.2, do: 'jump' },
  { x: 70.9, z: -42.8, do: 'jump' },
  { x: 62.4, z: -39.3, do: 'jump' },
  { x: 53.6, z: -35.6, do: 'jump' },
  // Home
  { x: 42, z: -33 },
  { x: 32, z: -32 },
  { x: 28.5, z: -26, do: 'slide' },
  { x: 27.5, z: -13 },
  { x: 27, z: -8.5 },
  { x: 24.4, z: -7, do: 'dash' },
  { x: 21, z: -7, mode: 'dash', after: 0.05, do: 'jump' },
  { x: 5, z: -7 },
];

export class Pilot {
  private leg = 0;
  private fromX: number;
  private fromZ: number;
  private hold = false;

  constructor(
    private readonly runner: Runner,
    private readonly legs: readonly Leg[] = COURSE_LEGS,
  ) {
    this.fromX = runner.x;
    this.fromZ = runner.z;
  }

  get done(): boolean {
    return this.leg >= this.legs.length;
  }
  get index(): number {
    return this.leg;
  }

  /** The stick for this step; commands go straight to the runner. */
  steer(): Wish {
    const r = this.runner;
    while (!this.done) {
      const leg = this.legs[this.leg];
      const past = (r.x - leg.x) * (leg.x - this.fromX) + (r.z - leg.z) * (leg.z - this.fromZ) > 0;
      const reached = leg.mode ? r.mode === leg.mode && r.t >= (leg.after ?? 0) : past;
      if (!reached) break;
      if (leg.do) r.press(leg.do);
      this.hold = !!leg.hold;
      if (!leg.mode) {
        this.fromX = leg.x;
        this.fromZ = leg.z;
      }
      this.leg++;
      if (leg.do) break;
    }
    if (this.done) return { x: 0, z: 0, hold: false };
    const leg = this.legs[this.leg];
    const dx = leg.x - r.x;
    const dz = leg.z - r.z;
    const d = Math.hypot(dx, dz) || 1;
    return { x: dx / d, z: dz / d, hold: this.hold };
  }
}
