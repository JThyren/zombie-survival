import { PerspectiveCamera, Vector3 } from 'three';
import { groundBelow, sight, type Level } from '../motion/level';
import type { Runner } from '../motion/runner';

export type View = 'chase' | 'high' | 'side';

const VIEWS: Record<View, { back: number; up: number; look: number; turns: boolean }> = {
  /** Behind and a little above, swinging round to follow where you run. */
  chase: { back: 4.9, up: 2.1, look: 1.2, turns: true },
  /** Up high at an angle, never turning, as in the first version. */
  high: { back: 7.5, up: 8.6, look: 0.8, turns: false },
  /** From the side, for looking at the animation. */
  side: { back: 5.2, up: 1.1, look: 1, turns: true },
};

/** Follows by itself: both thumbs are busy, so nobody has to steer it. */
export class ChaseCamera {
  readonly camera = new PerspectiveCamera(58, 1, 0.1, 1500);
  /** The direction the camera looks along, as a heading. */
  yaw = Math.PI;
  view: View = 'chase';
  distance = 1;
  private readonly at = new Vector3();
  private readonly ahead = new Vector3();
  private lift = 0;
  private near = 1;
  /** 0 to 1: how far the camera has ducked down with a slide, to pass under beams too. */
  private duck = 0;
  private shake = 0;
  private punch = 0;
  private roll = 0;
  private time = 0;

  /** The direction that is "up" on the joystick. */
  get facing(): number {
    return this.view === 'side' ? this.yaw - Math.PI / 2 : this.yaw;
  }

  snap(runner: Runner): void {
    this.yaw = runner.yaw;
    this.at.set(runner.x, runner.y, runner.z);
    this.lift = runner.y;
    this.ahead.set(0, 0, 0);
    this.near = 1;
  }

  jolt(amount: number): void {
    this.shake = Math.min(1, Math.max(this.shake, amount));
  }

  /** Widen for a moment, as if the speed pulled the view open. */
  kick(amount: number): void {
    this.punch = Math.max(this.punch, amount);
  }

  update(dt: number, runner: Runner, level: Level, x: number, y: number, z: number, aspect: number): void {
    const v = VIEWS[this.view];
    this.time += dt;
    const speed = runner.speed;

    if (v.turns) {
      // Turn towards the way we're moving, faster the more sideways it is. Running
      // straight at the camera leaves it alone, so turning back is not a fight.
      const heading = speed > 1.5 ? Math.atan2(runner.vx, runner.vz) : this.yaw;
      let off = Math.atan2(Math.sin(heading - this.yaw), Math.cos(heading - this.yaw));
      if (Math.abs(off) > 2.5) off *= (Math.PI - Math.abs(off)) / (Math.PI - 2.5);
      const rate = runner.mode === 'wallrun' ? 3 : runner.mode === 'climb' || runner.mode === 'air' ? 1.2 : 2.3;
      this.yaw += off * (1 - Math.exp(-rate * Math.min(1, speed / 6) * dt));
    } else {
      // The first jump is towards +z, so that is up on the screen.
      this.yaw = 0;
    }

    // Height follows the ground, not every hop, unless we climb or fall a long way.
    const settled = runner.mode === 'ground' || runner.mode === 'slide' || runner.mode === 'climb' || runner.mode === 'wallrun' || runner.mode === 'mantle';
    const slack = settled ? 0 : 1.6;
    const gap = y - this.lift;
    const want = Math.abs(gap) > slack ? gap - Math.sign(gap) * slack : 0;
    this.lift += want * (1 - Math.exp(-(gap < -slack ? 13 : 6) * dt));

    this.at.set(x, this.lift, z);
    const look = 1 - Math.exp(-3.2 * dt);
    this.ahead.x += (runner.vx * 0.16 - this.ahead.x) * look;
    this.ahead.z += (runner.vz * 0.16 - this.ahead.z) * look;

    // Portrait screens see less to the sides, so step back.
    const wide = aspect < 1 ? 1.25 : 1;
    const back = v.back * this.distance * wide * (1 + Math.min(0.22, Math.max(0, speed - 9) * 0.022));
    const low = v.turns && runner.mode === 'slide' ? 1 : 0;
    this.duck += (low - this.duck) * (1 - Math.exp(-(low ? 14 : 4) * dt));
    const eye = 1.4 - 0.7 * this.duck;
    const up = v.up * this.distance * wide * (1 - this.duck) + 0.75 * this.duck;
    const angle = this.facing;
    const cx = x - Math.sin(angle) * back;
    const cz = z - Math.cos(angle) * back;
    // Going down a slope, the ground behind is higher than the runner.
    const cy = Math.max(this.lift + up, groundBelow(level, cx, cz, y + 3.2).y + 0.75);
    const clear = sight(level, x, y + eye, z, cx, cy, cz);
    this.near += (clear - this.near) * (1 - Math.exp(-(clear < this.near ? 22 : 5) * dt));
    const k = Math.max(0.22, this.near * (clear < 1 ? 0.94 : 1));

    const { camera } = this;
    camera.position.set(x + (cx - x) * k, y + eye + (cy - y - eye) * k, z + (cz - z) * k);
    const drop = runner.mode === 'air' || runner.mode === 'gone' ? Math.min(0, runner.vy + 9) * 0.07 : 0;
    const aim = new Vector3(x + this.ahead.x, this.lift + v.look * (1 - 0.45 * this.duck) + (y - this.lift) * 0.45 + drop, z + this.ahead.z);

    this.shake *= Math.exp(-7 * dt);
    if (this.shake > 0.01) {
      const s = this.shake * 0.22;
      camera.position.x += Math.sin(this.time * 71) * s;
      camera.position.y += Math.sin(this.time * 89 + 1) * s;
      aim.y += Math.sin(this.time * 63) * s;
    }
    camera.lookAt(aim);
    const tilt = runner.mode === 'wallrun' && this.view === 'chase' ? runner.side * 0.13 : 0;
    this.roll += (tilt - this.roll) * (1 - Math.exp(-6 * dt));
    camera.rotateZ(this.roll);

    this.punch *= Math.exp(-4.5 * dt);
    const fov = (aspect < 1 ? 66 : 56) + Math.min(13, Math.max(0, speed - 8) * 1.4) + this.punch * 13;
    camera.fov += (fov - camera.fov) * (1 - Math.exp(-7 * dt));
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  }
}
