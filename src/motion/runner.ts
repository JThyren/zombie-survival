import { blocked, groundBelow, highest, toLocal, toWorldDir, topAt, type Block, type Lantern, type Level } from './level';

/**
 * How the character moves. Three moves are drawn by the player (jump, dash,
 * slide); everything else happens by itself from where they are and how fast
 * they are going: vaulting, wall running, climbing, pulling up, rolling.
 *
 * This knows nothing about drawing or input devices. It is stepped at a fixed
 * rate, so the same inputs always give the same run.
 */

export const STEP = 1 / 120;
export const RADIUS = 0.34;
export const HEIGHT = 1.8;
const LOW_HEIGHT = 0.9;
const STEP_UP = 0.35;

/** Everything about the feel that can be changed while playing. */
export interface Feel {
  /** Top running speed, m/s. */
  speed: number;
  /** How quickly you reach it and change direction, m/s². */
  grip: number;
  /** Height of a jump, m. */
  jump: number;
  /** Pull downwards, m/s². */
  gravity: number;
  /** Steering in the air, m/s². */
  airControl: number;
  /** Dash speed, m/s. */
  dash: number;
  /** How long a wall run lasts, s. */
  wallRun: number;
  /** Extra top speed from keeping moves flowing; 0.4 is 40%. */
  flow: number;
}

export const DEFAULT_FEEL: Readonly<Feel> = {
  speed: 9,
  grip: 58,
  jump: 2.3,
  gravity: 30,
  airControl: 26,
  dash: 25,
  wallRun: 1.25,
  flow: 0.4,
};

export type Mode = 'ground' | 'air' | 'dash' | 'slide' | 'wallrun' | 'climb' | 'mantle' | 'vault' | 'gone';
export type Command = 'jump' | 'dash' | 'slide';

export interface Wish {
  /** Where the stick points, in world directions; length 0 to 1. */
  x: number;
  z: number;
  /** The jump is being held for extra hang time. */
  hold: boolean;
}

export type Trick =
  | 'jump'
  | 'flip'
  | 'dash'
  | 'dashjump'
  | 'longjump'
  | 'slide'
  | 'dive'
  | 'roll'
  | 'vault'
  | 'wallrun'
  | 'walljump'
  | 'climb'
  | 'mantle'
  | 'lantern';

export type MotionEvent =
  | { type: 'trick'; trick: Trick }
  | { type: 'land'; impact: number }
  | { type: 'skid' }
  | { type: 'fell' }
  | { type: 'respawn' }
  | { type: 'mote'; x: number; y: number; z: number }
  | { type: 'shatter'; x: number; y: number; z: number }
  | { type: 'gate'; index: number };

const FLOW: Partial<Record<Trick, number>> = {
  flip: 0.04,
  dashjump: 0.16,
  longjump: 0.12,
  dive: 0.02,
  roll: 0.12,
  vault: 0.16,
  wallrun: 0.1,
  walljump: 0.18,
  mantle: 0.06,
  lantern: 0.2,
};

const BUFFER = 0.16;
const COYOTE = 0.13;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const approach = (v: number, to: number, by: number): number => (v < to ? Math.min(to, v + by) : Math.max(to, v - by));

export class Runner {
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  /** Heading: 0 faces +z, a quarter turn faces +x. */
  yaw = 0;
  mode: Mode = 'ground';
  /** Seconds in the current mode. */
  t = 0;
  /** 0 to 1. Grows with every move that links into the next. */
  flow = 0;

  // What the skeleton needs to know to look right.
  /** Which way the ground or wall is facing. */
  wallX = 0;
  wallZ = 0;
  /** 1 if the wall is on the left while wall running, -1 on the right. */
  side: 1 | -1 = 1;
  skidding = false;
  rolling = 0;
  /** Seconds since the last flip began. */
  flipping = Infinity;
  jumps = 0;
  sinceLand = Infinity;
  landed = 0;
  diving = false;
  longJump = false;
  /** Start, end and length of a scripted climb over an edge. */
  path = { x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0, time: 0.3, edgeY: 0, edgeX: 0, edgeZ: 0 };
  /** Where the ground is underneath, for the shadow and for reaching feet. */
  below = 0;
  accelX = 0;
  accelZ = 0;

  canDash = true;
  canFlip = true;
  events: MotionEvent[] = [];
  gate = 0;
  motes = 0;
  /** Fall back to the last checkpoint rather than the last ledge. */
  readonly safe = { x: 0, y: 0, z: 0, yaw: 0 };

  private ground: Block | null = null;
  private coyote = 0;
  private dashWait = 0;
  private dashX = 0;
  private dashY = 0;
  private dashZ = 0;
  private dashTime = 0;
  private carry = 0;
  private wall: Block | null = null;
  private lastWall: Block | null = null;
  private lastWallX = 0;
  private lastWallZ = 0;
  private wallWait = 0;
  /** After kicking off a wall, the kick carries before steering takes over. */
  private kicked = 0;
  private climbed: Block | null = null;
  private clung = 0;
  private vaulting: Block | null = null;
  private settled = 0;
  private target: Lantern | null = null;
  private readonly queue: Record<Command, number> = { jump: 0, dash: 0, slide: 0 };

  constructor(
    readonly level: Level,
    readonly feel: Feel = { ...DEFAULT_FEEL },
  ) {
    this.place(0);
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }
  get topSpeed(): number {
    return this.feel.speed * (1 + this.feel.flow * this.flow);
  }
  get grounded(): boolean {
    return this.mode === 'ground' || this.mode === 'slide';
  }
  private get jumpSpeed(): number {
    return Math.sqrt(2 * this.feel.gravity * this.feel.jump);
  }

  /** Put the runner at a checkpoint and forget the run so far. */
  place(gate: number, g: { x: number; y: number; z: number; yaw: number } = this.level.gates[gate]): void {
    this.gate = gate;
    Object.assign(this.safe, { x: g.x, y: g.y, z: g.z, yaw: g.yaw });
    this.respawn();
    this.events.length = 0;
  }

  press(command: Command): void {
    this.queue[command] = BUFFER;
  }

  private take(command: Command): boolean {
    if (this.queue[command] <= 0) return false;
    this.queue[command] = 0;
    return true;
  }

  private trick(trick: Trick): void {
    this.flow = Math.min(1, this.flow + (FLOW[trick] ?? 0));
    this.events.push({ type: 'trick', trick });
  }

  private enter(mode: Mode): void {
    this.mode = mode;
    this.t = 0;
    this.skidding = false;
  }

  // --- One step ------------------------------------------------------------

  step(wish: Wish): void {
    const dt = STEP;
    this.t += dt;
    this.flipping += dt;
    this.sinceLand += dt;
    this.rolling = Math.max(0, this.rolling - dt);
    this.dashWait -= dt;
    this.wallWait -= dt;
    this.kicked -= dt;
    this.coyote -= dt;
    for (const c of ['jump', 'dash', 'slide'] as const) this.queue[c] -= dt;

    const vx = this.vx;
    const vz = this.vz;
    switch (this.mode) {
      case 'ground':
        this.onGround(wish, dt);
        break;
      case 'slide':
        this.onSlide(wish, dt);
        break;
      case 'air':
        this.inAir(wish, dt);
        break;
      case 'dash':
        this.inDash(dt);
        break;
      case 'wallrun':
        this.onWall(wish, dt);
        break;
      case 'climb':
        this.onClimb(wish, dt);
        break;
      case 'mantle':
        this.onMantle(wish);
        break;
      case 'vault':
        this.onVault(dt);
        break;
      case 'gone':
        if (this.t > 0.45) {
          this.respawn();
          this.events.push({ type: 'respawn' });
        }
        return;
    }
    const ease = 1 - Math.exp(-10 * dt);
    this.accelX += ((this.vx - vx) / dt - this.accelX) * ease;
    this.accelZ += ((this.vz - vz) / dt - this.accelZ) * ease;

    this.below = groundBelow(this.level, this.x, this.z, this.y + STEP_UP, 0.05).y;
    if (this.speed > this.feel.speed * 0.75 || !this.grounded) this.flow = Math.max(0, this.flow - 0.035 * dt);
    else this.flow = Math.max(0, this.flow - 0.45 * dt);

    this.collect();
    if (this.y < this.level.floor) {
      this.enter('gone');
      this.flow = 0;
      this.vx = this.vz = 0;
      this.events.push({ type: 'fell' });
    }
  }

  // --- On foot -------------------------------------------------------------

  private onGround(wish: Wish, dt: number): void {
    const push = Math.min(1, Math.hypot(wish.x, wish.z));
    const speed = this.speed;
    const wants = push > 0.1;
    const along = wants && speed > 0.1 ? (wish.x * this.vx + wish.z * this.vz) / (push * speed) : 1;

    const wasSkidding = this.skidding;
    this.skidding = wants && along < -0.35 && speed > 4.5;
    if (this.skidding && !wasSkidding) this.events.push({ type: 'skid' });

    const targetX = wish.x * this.topSpeed;
    const targetZ = wish.z * this.topSpeed;
    const target = Math.hypot(targetX, targetZ);
    if (speed > target && along > 0.6 && wants) {
      // Faster than running (out of a dash or slide): steer, and bleed off slowly.
      const keep = approach(speed, target, 9 * dt);
      const turn = Math.min(1, 9 * dt);
      const nx = this.vx / speed + (wish.x / push - this.vx / speed) * turn;
      const nz = this.vz / speed + (wish.z / push - this.vz / speed) * turn;
      const n = Math.hypot(nx, nz) || 1;
      this.vx = (nx / n) * keep;
      this.vz = (nz / n) * keep;
    } else {
      const dx = targetX - this.vx;
      const dz = targetZ - this.vz;
      const gap = Math.hypot(dx, dz);
      // Starting is snappy, reaching top speed takes a moment, stopping is firm.
      const rate = this.feel.grip * (this.skidding ? 0.85 : wants ? 1 - 0.45 * clamp(speed / this.topSpeed, 0, 1) : 0.8);
      const by = Math.min(1, (rate * dt) / (gap || 1));
      this.vx += dx * by;
      this.vz += dz * by;
    }
    if (this.speed > 0.6 && !this.skidding) this.face(this.vx, this.vz, 16, dt);

    if (this.take('dash') && this.startDash(wish)) return;
    if (this.queue.slide > 0) {
      this.take('slide');
      const boost = Math.max(this.speed * 1.12, this.topSpeed * 1.12);
      const [dx, dz] = this.heading(wish);
      this.vx = dx * boost;
      this.vz = dz * boost;
      this.enter('slide');
      this.trick('slide');
      return;
    }
    if (this.take('jump')) return this.jump(false);

    this.move(dt, HEIGHT);
    if (this.mode !== 'ground') return;
    this.stick();
  }

  private onSlide(wish: Wish, dt: number): void {
    const b = this.ground;
    const speed = this.speed || 0.01;
    let slope = 0;
    if (b?.rise) {
      const down = toWorldDir(b, 0, -Math.sign(b.rise));
      slope = (Math.abs(b.rise) / (2 * b.hz)) * ((this.vx * down.x + this.vz * down.z) / speed);
    }
    const next = clamp(speed + (slope * this.feel.gravity * 1.1 - (slope > 0.05 ? 0 : 7)) * dt, 0, 24);
    const push = Math.hypot(wish.x, wish.z);
    let nx = this.vx / speed;
    let nz = this.vz / speed;
    if (push > 0.2) {
      nx += (wish.x / push - nx) * Math.min(1, 3.2 * dt);
      nz += (wish.z / push - nz) * Math.min(1, 3.2 * dt);
      const n = Math.hypot(nx, nz) || 1;
      nx /= n;
      nz /= n;
    }
    this.vx = nx * next;
    this.vz = nz * next;
    this.face(this.vx, this.vz, 16, dt);

    const roof = blocked(this.level, this.x, this.z, this.y + LOW_HEIGHT, this.y + HEIGHT, 0.1);
    if (!roof) {
      if (this.take('dash') && this.startDash(wish)) return;
      if (this.take('jump')) {
        const leap = Math.min(17, next * 1.08) / (next || 1);
        this.vx *= leap;
        this.vz *= leap;
        return this.jump(true);
      }
    } else if (next < 6) {
      // Never leave anyone stuck under a beam.
      this.vx = nx * 6;
      this.vz = nz * 6;
    }
    this.move(dt, LOW_HEIGHT);
    if (this.mode !== 'slide') return;
    this.stick();
    // Slides last while they are faster than running.
    if (this.mode === 'slide' && !roof && slope < 0.05 && (next < 4.5 || (this.t > 0.6 && next < this.topSpeed * 1.05))) this.enter('ground');
  }

  /** Keep the feet on the ground, down small steps and slopes, or walk off the edge. */
  private stick(): void {
    const under = groundBelow(this.level, this.x, this.z, this.y + STEP_UP, 0.12);
    if (under.y >= this.y - STEP_UP) {
      this.y = under.y;
      this.vy = 0;
      this.ground = under.block;
      this.remember();
      return;
    }
    this.coyote = COYOTE;
    this.enter('air');
  }

  /** Remember a good place to come back to after a fall. */
  private remember(): void {
    this.lastWall = null;
    this.climbed = null;
    this.canFlip = true;
    if (this.dashWait <= 0) this.canDash = true;
    this.settled += STEP;
    if (this.settled < 0.12) return;
    const { x, y, z } = this;
    for (const [dx, dz] of [
      [0.8, 0],
      [-0.8, 0],
      [0, 0.8],
      [0, -0.8],
    ]) {
      if (groundBelow(this.level, x + dx, z + dz, y + STEP_UP).y < y - STEP_UP) return;
    }
    Object.assign(this.safe, { x, y, z, yaw: this.yaw });
  }

  private jump(long: boolean): void {
    this.vy = this.jumpSpeed * (long ? 0.94 : 1);
    this.longJump = long;
    this.diving = false;
    this.jumps++;
    this.coyote = 0;
    this.settled = 0;
    this.enter('air');
    this.trick(long ? 'longjump' : 'jump');
  }

  // --- In the air ------------------------------------------------------------

  private inAir(wish: Wish, dt: number): void {
    const push = Math.min(1, Math.hypot(wish.x, wish.z));
    const speed = this.speed;
    if (push > 0.1) {
      const along = speed > 0.1 ? (wish.x * this.vx + wish.z * this.vz) / (push * speed) : 0;
      const top = Math.max(this.topSpeed * push, along > 0.5 ? speed - 1.2 * dt : 0);
      const dx = (wish.x / push) * top - this.vx;
      const dz = (wish.z / push) * top - this.vz;
      const by = Math.min(1, (this.feel.airControl * (this.kicked > 0 ? 0.12 : 1) * dt) / (Math.hypot(dx, dz) || 1));
      this.vx += dx * by;
      this.vz += dz * by;
      if (this.t > 0.05 && this.kicked <= 0) this.face(wish.x, wish.z, 7, dt);
    } else {
      const drag = Math.exp(-0.9 * dt);
      this.vx *= drag;
      this.vz *= drag;
    }

    const floating = wish.hold && Math.abs(this.vy) < 4.5 && !this.diving;
    const pull = this.vy > 0 ? 1 : 1.35;
    this.vy = Math.max(this.diving ? -34 : -27, this.vy - this.feel.gravity * (floating ? 0.42 : pull) * dt);

    if (this.take('dash') && this.startDash(wish)) return;
    if (this.queue.jump > 0) {
      if (this.coyote > 0) {
        this.take('jump');
        return this.jump(false);
      }
      const near = this.touching(0.42);
      if (near) {
        this.take('jump');
        return this.wallJump(near.x, near.z, near.block);
      }
      // About to reach a wall: save the press for it instead of flipping early.
      const soon = this.touching(0.42 + this.speed * 0.1);
      const closing = soon && this.vx * soon.x + this.vz * soon.z < -2;
      if (this.canFlip && !closing) {
        this.take('jump');
        this.canFlip = false;
        this.flipping = 0;
        this.vy = this.jumpSpeed * 0.92;
        this.diving = false;
        this.longJump = false;
        this.jumps++;
        this.trick('flip');
      }
    }
    if (this.take('slide') && !this.diving) {
      this.diving = true;
      this.vy = Math.min(this.vy, -17);
      this.trick('dive');
    }

    this.drawToWall(wish);
    const hit = this.move(dt, HEIGHT);
    if (this.mode !== 'air') return;
    if (this.touchDown()) return;
    if (hit) this.meetWall(hit, wish);
  }

  /** Flying past a wall that could be run along pulls gently towards it: thumbs aren't precise. */
  private drawToWall(wish: Wish): void {
    if (this.t < 0.1 || this.wallWait > 0 || this.kicked > 0 || this.diving || this.y - this.below < 0.5) return;
    const near = this.touching(0.95);
    if (!near || highest(near.block) < this.y + 1.6 || near.block === this.lastWall) return;
    const along = Math.abs(this.vx * -near.z + this.vz * near.x);
    const away = wish.x * near.x + wish.z * near.z;
    const drift = this.vx * near.x + this.vz * near.z;
    if (along < 5 || away > 0.35 || drift < -3.2 || drift > 2.5) return;
    this.vx -= near.x * (drift + 3.2) * 0.12;
    this.vz -= near.z * (drift + 3.2) * 0.12;
  }

  private touchDown(): boolean {
    if (this.vy > 0) return false;
    const under = groundBelow(this.level, this.x, this.z, this.y + STEP_UP, 0.12);
    if (this.y > under.y || under.y < this.y - 1) return false;
    const impact = -this.vy;
    this.y = under.y;
    this.vy = 0;
    this.ground = under.block;
    this.landed = impact;
    this.sinceLand = 0;
    this.longJump = false;
    this.flipping = Infinity;
    const slide = this.queue.slide > 0;
    this.enter('ground');
    this.events.push({ type: 'land', impact });
    if ((this.diving || impact > 17) && this.speed > 3 && !slide) {
      // Turn the fall into speed instead of losing it.
      this.rolling = 0.46;
      const boost = Math.max(this.speed, this.topSpeed * 1.12) / this.speed;
      this.vx *= boost;
      this.vz *= boost;
      this.trick('roll');
    } else if (impact > 19) {
      this.vx *= 0.2;
      this.vz *= 0.2;
    }
    this.diving = false;
    return true;
  }

  // --- Dash --------------------------------------------------------------------

  private startDash(wish: Wish): boolean {
    if (!this.canDash || this.dashWait > 0) return false;
    let [dx, dz] = this.heading(wish);
    let dy = 0;
    let time = 0.17;
    this.target = null;
    let best = 11;
    for (const l of this.level.lanterns) {
      if (l.out > 0) continue;
      const x = l.x - this.x;
      const y = l.y - (this.y + 0.9);
      const z = l.z - this.z;
      const flat = Math.hypot(x, z);
      const d = Math.hypot(flat, y);
      if (d > best || d < 0.5 || Math.abs(y) > flat * 1.2) continue;
      if ((x * dx + z * dz) / flat < 0.72) continue;
      best = d;
      this.target = l;
    }
    if (this.target) {
      const x = this.target.x - this.x;
      const y = this.target.y - (this.y + 0.9);
      const z = this.target.z - this.z;
      const d = Math.hypot(x, y, z);
      dx = x / d;
      dy = y / d;
      dz = z / d;
      time = d / (this.feel.dash * 1.15) + 0.02;
    }
    this.carry = Math.max(this.speed, this.topSpeed * 1.25);
    this.dashX = dx;
    this.dashY = dy;
    this.dashZ = dz;
    this.dashTime = time;
    this.canDash = false;
    this.dashWait = 0.42;
    this.diving = false;
    this.settled = 0;
    this.yaw = Math.atan2(dx, dz);
    this.rolling = 0;
    this.flipping = Infinity;
    this.enter('dash');
    this.trick('dash');
    return true;
  }

  private inDash(dt: number): void {
    const speed = this.feel.dash * (this.target ? 1.15 : 1);
    this.vx = this.dashX * speed;
    this.vy = this.dashY * speed;
    this.vz = this.dashZ * speed;

    if (this.queue.jump > 0 && !this.target && this.t > 0.04) {
      const low = this.y - groundBelow(this.level, this.x, this.z, this.y + STEP_UP, 0.3).y < 0.6;
      if (low) {
        // Jumping out of a ground dash keeps its speed: the longest leap there is.
        this.take('jump');
        this.vx = this.dashX * this.carry * 1.16;
        this.vz = this.dashZ * this.carry * 1.16;
        this.canDash = true;
        this.dashWait = 0.1;
        this.vy = this.jumpSpeed * 0.94;
        this.longJump = true;
        this.jumps++;
        this.enter('air');
        this.trick('dashjump');
        return;
      }
    }

    const hit = this.move(dt, HEIGHT);
    if (this.mode !== 'dash') return;
    if (this.target && Math.hypot(this.target.x - this.x, this.target.y - this.y - 0.9, this.target.z - this.z) < 1) {
      const l = this.target;
      l.out = 2.6;
      this.events.push({ type: 'shatter', x: l.x, y: l.y, z: l.z });
      this.canDash = true;
      this.canFlip = true;
      this.dashWait = 0;
      const flat = Math.hypot(this.dashX, this.dashZ) || 1;
      this.vx = (this.dashX / flat) * this.carry;
      this.vz = (this.dashZ / flat) * this.carry;
      this.vy = 9;
      this.flipping = 0;
      this.enter('air');
      this.trick('lantern');
      return;
    }
    const under = groundBelow(this.level, this.x, this.z, this.y + STEP_UP, 0.12);
    if (!this.target && under.y > this.y - 0.2) this.y = under.y;
    const over = this.t >= this.dashTime;
    const stopped = !!hit && this.dashX * -hit.x + this.dashZ * -hit.z > 0.7;
    if (!over && !stopped) return;
    this.vx = this.dashX * this.carry;
    this.vz = this.dashZ * this.carry;
    this.vy = 0;
    this.enter('air');
    if (hit) this.meetWall(hit, { x: this.dashX, z: this.dashZ, hold: false });
    else if (Math.abs(this.y - under.y) < 0.05) {
      this.ground = under.block;
      this.enter('ground');
    } else {
      this.coyote = 0.08;
    }
  }

  // --- Walls ---------------------------------------------------------------------

  /** Something solid within reach, and which way it faces. */
  private touching(reach: number): { x: number; z: number; block: Block } | null {
    let best = reach;
    let found: { x: number; z: number; block: Block } | null = null;
    for (const b of this.level.blocks) {
      if (this.y + 0.9 > highest(b) || this.y + HEIGHT * 0.7 < b.bottom) continue;
      const near = this.nearest(b);
      if (near.d - RADIUS < best) {
        best = near.d - RADIUS;
        found = { x: near.nx, z: near.nz, block: b };
      }
    }
    return found;
  }

  /** The closest point of a block, seen from above. */
  private nearest(b: Block): { d: number; nx: number; nz: number; inside: boolean } {
    const p = toLocal(b, this.x, this.z);
    const cx = clamp(p.x, -b.hx, b.hx);
    const cz = clamp(p.z, -b.hz, b.hz);
    const dx = p.x - cx;
    const dz = p.z - cz;
    const d = Math.hypot(dx, dz);
    if (d > 1e-6) {
      const n = toWorldDir(b, dx / d, dz / d);
      return { d, nx: n.x, nz: n.z, inside: false };
    }
    const ex = b.hx - Math.abs(p.x);
    const ez = b.hz - Math.abs(p.z);
    const n = ex < ez ? toWorldDir(b, Math.sign(p.x) || 1, 0) : toWorldDir(b, 0, Math.sign(p.z) || 1);
    return { d: -Math.min(ex, ez), nx: n.x, nz: n.z, inside: true };
  }

  /** In the air and up against a wall: decide what the body does about it. */
  private meetWall(hit: Hit, wish: Wish): void {
    const { block } = hit;
    const push = Math.hypot(wish.x, wish.z);
    const into = push > 0.2 ? (wish.x * -hit.x + wish.z * -hit.z) / push : 0;
    const drive = hit.vx * -hit.x + hit.vz * -hit.z;
    const local = toLocal(block, this.x - hit.x * 0.5, this.z - hit.z * 0.5);
    const rel = topAt(block, local.z) - this.y;

    const tx = -hit.z;
    const tz = hit.x;
    const along = hit.vx * tx + hit.vz * tz;
    // Sweeping along a wall means running on it, not stopping to climb over it.
    const sweeping = Math.abs(along) > 6 && Math.abs(along) > drive * 1.3 && rel > 1.2;

    if (!sweeping && rel < 2.15 && rel > 0 && this.vy < 6 && (into > 0.35 || (push < 0.2 && drive > 3))) {
      if (this.pullUp(hit, rel, drive)) return;
    }
    if (rel < 1 || this.wallWait > 0) return;

    const same = this.lastWall === block && this.lastWallX * hit.x + this.lastWallZ * hit.z > 0.9;
    const high = this.y - this.below > 0.5;
    const glancing = Math.abs(along) > 4 && Math.abs(along) > drive * 0.62;
    if (glancing && !same && high && into > -0.3 && this.vy > -16) {
      const dir = Math.sign(along);
      this.wall = block;
      this.wallX = hit.x;
      this.wallZ = hit.z;
      const speed = Math.max(Math.hypot(hit.vx, hit.vz) * 0.98, this.feel.speed);
      this.vx = tx * dir * speed;
      this.vz = tz * dir * speed;
      this.vy = clamp(this.vy * 0.4 + 3, 2.4, 5.2);
      // Facing (sin, cos), the left hand points to (cos, -sin).
      const yaw = Math.atan2(this.vx, this.vz);
      this.side = Math.cos(yaw) * -hit.x + -Math.sin(yaw) * -hit.z > 0 ? 1 : -1;
      this.enter('wallrun');
      this.refresh();
      this.trick('wallrun');
      return;
    }
    if (into > 0.5 || (this.kicked > 0 && drive > 3)) {
      this.wall = block;
      this.wallX = hit.x;
      this.wallZ = hit.z;
      const fresh = this.climbed !== block || this.lastWallX * hit.x + this.lastWallZ * hit.z < 0.9;
      if (fresh && this.vy > -14) {
        this.vy = Math.max(this.vy * 0.5, 0) + 7.4;
        this.trick('climb');
      }
      this.climbed = block;
      this.lastWallX = hit.x;
      this.lastWallZ = hit.z;
      this.vx = this.vz = 0;
      this.clung = 0;
      this.enter('climb');
      this.refresh();
    }
  }

  private refresh(): void {
    this.canFlip = true;
    if (this.dashWait <= 0) this.canDash = true;
    this.diving = false;
    this.longJump = false;
    this.flipping = Infinity;
  }

  private wallJump(nx: number, nz: number, block: Block): void {
    const tx = -nz;
    const tz = nx;
    const along = this.vx * tx + this.vz * tz;
    const running = this.mode === 'wallrun';
    const out = running ? 6.4 : 8.8;
    this.kicked = running ? 0.18 : 0.45;
    this.vx = nx * out + tx * along;
    this.vz = nz * out + tz * along;
    this.vy = this.jumpSpeed * 0.98;
    this.lastWall = running ? block : null;
    this.lastWallX = nx;
    this.lastWallZ = nz;
    this.wallWait = 0.14;
    this.yaw = Math.atan2(this.vx, this.vz);
    this.jumps++;
    this.settled = 0;
    this.enter('air');
    this.refresh();
    this.trick('walljump');
  }

  private onWall(wish: Wish, dt: number): void {
    const wall = this.wall!;
    if (this.take('jump')) return this.wallJump(this.wallX, this.wallZ, wall);
    if (this.canDash && this.queue.dash > 0) {
      this.take('dash');
      this.leaveWall(1.5);
      const speed = this.speed || 1;
      this.startDash({ x: this.vx / speed, z: this.vz / speed, hold: false });
      return;
    }
    const speed = this.speed || 0.01;
    const next = approach(speed, this.topSpeed * 1.06, 8 * dt);
    const dx = this.vx / speed;
    const dz = this.vz / speed;
    this.vx = dx * next;
    this.vz = dz * next;
    this.yaw = Math.atan2(dx, dz);
    // Gravity creeps back in, so the run arcs up and then sinks.
    const tired = clamp(this.t / this.feel.wallRun, 0, 1);
    this.vy = Math.max(-7, this.vy - this.feel.gravity * (0.17 + 0.42 * tired * tired) * dt);
    this.flow = Math.min(1, this.flow + 0.16 * dt);

    this.x -= this.wallX * 0.6 * dt;
    this.z -= this.wallZ * 0.6 * dt;
    this.move(dt, HEIGHT);
    if (this.mode !== 'wallrun') return;
    const near = this.nearest(wall);
    const away = wish.x * this.wallX + wish.z * this.wallZ > 0.75;
    const held = near.d < RADIUS + 0.2 && near.nx * this.wallX + near.nz * this.wallZ > 0.9 && highest(wall) > this.y + 0.9;
    if (this.touchDownFromWall()) return;
    if (!held) {
      // Run off the end of the wall with a little hop.
      this.vy = Math.max(this.vy, 3.4);
      this.leaveWall(0);
      this.coyote = COYOTE;
    } else if (this.t > this.feel.wallRun || (away && this.t > 0.15)) {
      this.leaveWall(2.2);
      this.coyote = COYOTE;
    }
  }

  private touchDownFromWall(): boolean {
    if (this.vy > 0 || this.y > this.below + 0.02 || this.below < this.y - 1) return false;
    this.enter('air');
    return this.touchDown();
  }

  private leaveWall(out: number): void {
    this.lastWall = this.wall;
    this.lastWallX = this.wallX;
    this.lastWallZ = this.wallZ;
    this.wallWait = 0.18;
    this.vx += this.wallX * out;
    this.vz += this.wallZ * out;
    this.enter('air');
  }

  private onClimb(wish: Wish, dt: number): void {
    const wall = this.wall!;
    if (this.take('jump')) return this.wallJump(this.wallX, this.wallZ, wall);
    this.face(-this.wallX, -this.wallZ, 18, dt);
    this.vy -= this.feel.gravity * (this.vy > 0 ? 0.62 : 0.4) * dt;
    this.vy = Math.max(-4.2, this.vy);
    this.vx = -this.wallX * 0.8;
    this.vz = -this.wallZ * 0.8;
    const hit = this.move(dt, HEIGHT);
    if (this.mode !== 'climb') return;
    if (this.vy <= 0) {
      this.enter('climb');
      this.t = 1;
      if (this.y <= this.below + 0.01) {
        this.enter('air');
        this.touchDown();
        return;
      }
    }
    const push = Math.hypot(wish.x, wish.z);
    const into = push > 0.2 ? (wish.x * -this.wallX + wish.z * -this.wallZ) / push : 0;
    const local = toLocal(wall, this.x - this.wallX * 0.5, this.z - this.wallZ * 0.5);
    const rel = topAt(wall, local.z) - this.y;
    if (rel < 2.1 && into > -0.2 && this.pullUp({ x: this.wallX, z: this.wallZ, block: wall, vx: 0, vz: 0 }, rel, 3)) return;
    const near = this.nearest(wall);
    if (!hit && near.d > RADIUS + 0.15) this.enter('air');
    else if (into < 0.1 && this.vy < 1 && (this.clung += dt) > 0.3) this.leaveWall(1.5);
  }

  // --- Over edges ------------------------------------------------------------------

  /** Grab the top of a block and get onto it, if there is room to stand there. */
  private pullUp(hit: Hit, rel: number, drive: number): boolean {
    const inset = RADIUS + 0.32;
    const x = this.x - hit.x * (RADIUS + inset);
    const z = this.z - hit.z * (RADIUS + inset);
    const top = groundBelow(this.level, x, z, this.y + rel + 0.3, 0.1).y;
    if (top < this.y + rel - 0.3 || blocked(this.level, x, z, top + 0.06, top + 1.2, RADIUS * 0.8)) return false;
    const quick = rel < 1.15 && drive > 3;
    this.carry = Math.max(quick ? drive : 0, 5.5);
    this.path = {
      x0: this.x,
      y0: this.y,
      z0: this.z,
      x1: x,
      y1: top,
      z1: z,
      time: quick ? 0.2 : 0.2 + 0.1 * rel,
      edgeY: top,
      edgeX: this.x - hit.x * RADIUS,
      edgeZ: this.z - hit.z * RADIUS,
    };
    this.wallX = hit.x;
    this.wallZ = hit.z;
    this.yaw = Math.atan2(-hit.x, -hit.z);
    this.vx = this.vy = this.vz = 0;
    this.refresh();
    this.enter('mantle');
    this.trick('mantle');
    return true;
  }

  private onMantle(wish: Wish): void {
    const p = this.path;
    const k = clamp(this.t / p.time, 0, 1);
    // Up first, then over.
    const up = 1 - (1 - clamp(k / 0.72, 0, 1)) ** 2;
    const over = clamp((k - 0.42) / 0.58, 0, 1) ** 1.5;
    this.x = p.x0 + (p.x1 - p.x0) * over;
    this.z = p.z0 + (p.z1 - p.z0) * over;
    this.y = p.y0 + (p.y1 - p.y0) * up;
    if (k < 1) return;
    const push = Math.hypot(wish.x, wish.z);
    const speed = push > 0.2 ? this.carry : 1.5;
    this.vx = -this.wallX * speed;
    this.vz = -this.wallZ * speed;
    this.settled = 0;
    this.enter('ground');
    this.stick();
  }

  private startVault(hit: Hit, top: number): void {
    const speed = Math.max(Math.hypot(hit.vx, hit.vz), 7.5);
    const n = Math.hypot(hit.vx, hit.vz) || 1;
    this.vx = (hit.vx / n) * speed;
    this.vz = (hit.vz / n) * speed;
    this.vaulting = hit.block;
    this.path = {
      x0: this.x,
      y0: this.y,
      z0: this.z,
      x1: this.x,
      y1: top + 0.1,
      z1: this.z,
      time: 0.4,
      edgeY: top,
      edgeX: this.x - hit.x * (RADIUS + 0.2),
      edgeZ: this.z - hit.z * (RADIUS + 0.2),
    };
    this.wallX = hit.x;
    this.wallZ = hit.z;
    this.jumps++;
    this.enter('vault');
    this.trick('vault');
  }

  private onVault(dt: number): void {
    const p = this.path;
    const k = clamp(this.t / p.time, 0, 1);
    const up = 1 - (1 - clamp(k / 0.34, 0, 1)) ** 2;
    this.y = p.y0 + (p.y1 - p.y0) * up;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    if (this.take('jump')) {
      this.vaulting = null;
      return this.jump(true);
    }
    const under = groundBelow(this.level, this.x, this.z, this.y + STEP_UP, 0.1);
    const past = k > 0.34 && under.block !== this.vaulting;
    if (k < 1 && !past) return;
    this.vaulting = null;
    this.vy = past ? 1.2 : 0;
    this.enter('air');
    if (!past) this.stickAfterVault(under.y, under.block);
  }

  private stickAfterVault(y: number, block: Block | null): void {
    this.y = y;
    this.ground = block;
    this.enter('ground');
  }

  // --- Moving against the world ------------------------------------------------------

  /** Move, push out of anything solid, and report the wall that was hit hardest. */
  private move(dt: number, height: number): Hit | null {
    const steps = Math.max(1, Math.ceil((Math.hypot(this.vx, this.vy, this.vz) * dt) / 0.16));
    let result: Hit | null = null;
    for (let s = 0; s < steps; s++) {
      this.x += (this.vx * dt) / steps;
      this.y += (this.vy * dt) / steps;
      this.z += (this.vz * dt) / steps;
      for (const b of this.level.blocks) {
        const reach = b.hx + b.hz + RADIUS;
        if (Math.abs(this.x - b.x) > reach || Math.abs(this.z - b.z) > reach) continue;
        if (this.y + height <= b.bottom || this.y >= highest(b)) continue;
        const near = this.nearest(b);
        if (near.d >= RADIUS) continue;
        const local = toLocal(b, this.x, this.z);
        const top = topAt(b, local.z);
        if (this.y >= top - (this.grounded || this.mode === 'dash' ? STEP_UP : 0.12)) continue;
        if (this.vy > 0 && this.y + height - this.vy * dt <= b.bottom + 0.05) {
          this.y = b.bottom - height;
          this.vy = 0;
          continue;
        }
        const hit: Hit = { x: near.nx, z: near.nz, block: b, vx: this.vx, vz: this.vz };
        const rel = top - this.y;
        const drive = -(this.vx * near.nx + this.vz * near.nz);
        if (this.mode === 'ground' && drive > 4.5 && rel < 1.3 && this.landsBeyond() && !blocked(this.level, this.x - near.nx * 0.8, this.z - near.nz * 0.8, top + 0.1, top + 1.1, 0.1)) {
          this.startVault(hit, top);
          return hit;
        }
        this.x += near.nx * (RADIUS - near.d);
        this.z += near.nz * (RADIUS - near.d);
        if (drive > 0) {
          this.vx += near.nx * drive;
          this.vz += near.nz * drive;
        }
        if (this.mode === 'ground' && drive > 3 && rel >= 1.3) {
          // Running straight at a tall wall: go up it.
          this.enter('air');
          this.vy = 2;
          this.wallWait = 0;
          this.meetWall(hit, { x: hit.vx / (Math.hypot(hit.vx, hit.vz) || 1), z: hit.vz / (Math.hypot(hit.vx, hit.vz) || 1), hold: false });
          return hit;
        }
        if (!result || drive > hit.vx * -result.x + hit.vz * -result.z) result = hit;
      }
    }
    return result;
  }

  /** Never vault off a building by accident; going over the edge takes a jump. */
  private landsBeyond(): boolean {
    const reach = 3 / (this.speed || 1);
    return groundBelow(this.level, this.x + this.vx * reach, this.z + this.vz * reach, this.y + 1.5).y > this.y - 6;
  }

  // --- Small things --------------------------------------------------------------------

  private heading(wish: Wish): [number, number] {
    const push = Math.hypot(wish.x, wish.z);
    return push > 0.2 ? [wish.x / push, wish.z / push] : [Math.sin(this.yaw), Math.cos(this.yaw)];
  }

  private face(x: number, z: number, rate: number, dt: number): void {
    let d = Math.atan2(x, z) - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * (1 - Math.exp(-rate * dt));
  }

  private collect(): void {
    for (const l of this.level.lanterns) l.out = Math.max(0, l.out - STEP);
    for (const m of this.level.motes) {
      if (m.taken || Math.abs(m.x - this.x) > 1.3 || Math.abs(m.z - this.z) > 1.3 || Math.abs(m.y - this.y - 0.9) > 1.6) continue;
      m.taken = true;
      this.motes++;
      this.events.push({ type: 'mote', x: m.x, y: m.y, z: m.z });
    }
    // Leaping clean over a checkpoint must not lose the ones after it.
    for (let i = this.gate + 2; i > this.gate; i--) {
      const g = this.level.gates[i];
      if (!g || Math.hypot(g.x - this.x, g.z - this.z) > 4 || Math.abs(g.y - this.y) > 3) continue;
      this.gate = i;
      this.events.push({ type: 'gate', index: i });
    }
  }

  private respawn(): void {
    const s = this.safe;
    this.x = s.x;
    this.y = s.y;
    this.z = s.z;
    this.yaw = s.yaw;
    this.vx = this.vy = this.vz = 0;
    this.below = s.y;
    this.settled = 0;
    this.lastWall = this.wall = this.climbed = null;
    this.diving = false;
    this.longJump = false;
    this.canDash = this.canFlip = true;
    this.dashWait = 0;
    this.rolling = 0;
    this.flipping = Infinity;
    this.enter('ground');
  }
}

interface Hit {
  /** Which way the wall faces. */
  x: number;
  z: number;
  block: Block;
  /** Velocity just before the hit. */
  vx: number;
  vz: number;
}
