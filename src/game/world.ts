import { makeOffers, type Offer, type PerkId, type PerkLevels, type RuneLevels } from './perks';
import { rng } from './rng';
import { RUNES, type RuneId } from './runes';
import { unlockedRunes, type BoonLevels } from './sanctum';

/**
 * The simulation of one run. It knows nothing about drawing, sound or touch:
 * it takes a movement vector and cast commands, and reports what happened as
 * events. That keeps it testable, and lets bots play it for balancing.
 *
 * Units are roughly pixels on a phone; time is in seconds.
 */

export const ARENA_RADIUS = 820;
export const BOSS_TIME = 270;
/** How long monsters take to climb out of the ground. */
export const RISE_TIME = 0.45;

const PLAYER_RADIUS = 13;
const DASH_TIME = 0.18;
const DASH_SPEED = 1000;
const JUMP_TIME = 0.62;
const JUMP_HEIGHT = 95;
/** Above this height, things on the ground pass underneath. */
const CLEAR_HEIGHT = 18;
const HURT_GRACE = 0.7;

export type EnemyKind = 'shade' | 'gnaw' | 'hexer' | 'golem' | 'king';

interface EnemyInfo {
  hp: number;
  speed: number;
  r: number;
  damage: number;
  xp: number;
}

export const ENEMIES: Record<EnemyKind, EnemyInfo> = {
  shade: { hp: 18, speed: 84, r: 15, damage: 9, xp: 1 },
  gnaw: { hp: 13, speed: 132, r: 12, damage: 8, xp: 1 },
  hexer: { hp: 28, speed: 68, r: 15, damage: 8, xp: 2 },
  golem: { hp: 120, speed: 46, r: 27, damage: 16, xp: 6 },
  king: { hp: 2600, speed: 62, r: 44, damage: 20, xp: 0 },
};

export interface Enemy extends EnemyInfo {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  /** Knockback velocity, on top of walking. */
  kx: number;
  ky: number;
  maxHp: number;
  state: 'walk' | 'windup' | 'act';
  t: number;
  aimX: number;
  aimY: number;
  frozen: number;
  flash: number;
  /** Seconds since it rose from the ground; harmless until it is fully up. */
  age: number;
  wispHit: number;
  burn: number;
  /** Which attack a boss is on. */
  step: number;
  faceLeft: boolean;
}

export interface Bolt {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  r: number;
  damage: number;
  hostile: boolean;
  pierce: number;
  hits: number[];
}

/** An expanding ground shockwave. The player has to jump it. */
export interface Ring {
  x: number;
  y: number;
  r: number;
  max: number;
  speed: number;
  damage: number;
  spent: boolean;
}

export interface Orb {
  x: number;
  y: number;
  xp: number;
  pull: number;
}

export interface Star {
  x: number;
  y: number;
  t: number;
  r: number;
  damage: number;
}

export interface Ember {
  x: number;
  y: number;
  life: number;
}

export interface Well {
  x: number;
  y: number;
  r: number;
}

export type GameEvent =
  | { type: 'cast'; rune: RuneId; x: number; y: number }
  | { type: 'hit'; x: number; y: number; damage: number; big: boolean }
  | { type: 'kill'; x: number; y: number; kind: EnemyKind }
  | { type: 'hurt'; damage: number }
  | { type: 'blocked'; x: number; y: number }
  | { type: 'burst'; x: number; y: number; r: number; color: string }
  | { type: 'lightning'; points: { x: number; y: number }[] }
  | { type: 'land'; x: number; y: number; r: number }
  | { type: 'impact'; x: number; y: number; r: number }
  | { type: 'slam'; x: number; y: number }
  | { type: 'windup'; kind: EnemyKind; x: number; y: number }
  | { type: 'spark' }
  | { type: 'hex' }
  | { type: 'orb' }
  | { type: 'level' }
  | { type: 'boss' }
  | { type: 'revive' }
  | { type: 'fell' }
  | { type: 'end'; won: boolean };

export interface Player {
  x: number;
  y: number;
  z: number;
  /** Last direction moved, as a unit vector; where Dash goes from standstill. */
  dirX: number;
  dirY: number;
  moving: boolean;
  hp: number;
  maxHp: number;
  dash: number;
  dashX: number;
  dashY: number;
  air: number;
  grace: number;
  shield: number;
  shieldTime: number;
  wispTime: number;
  shot: number;
}

export type CastResult = 'cast' | 'recharging' | 'unknown';

export interface Move {
  x: number;
  y: number;
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

export class World {
  readonly random: () => number;
  time = 0;
  kills = 0;
  level = 1;
  xp = 0;
  /** Level-ups waiting for the player to choose. */
  choices = 0;
  over: 'won' | 'lost' | null = null;
  /** While true no monsters appear; used by the tutorial and the title screen. */
  calm = false;

  runes: RuneLevels = { dash: 1, jump: 1 };
  perks: PerkLevels = {};
  cooldowns: Partial<Record<RuneId, number>> = {};

  readonly player: Player;
  enemies: Enemy[] = [];
  bolts: Bolt[] = [];
  rings: Ring[] = [];
  orbs: Orb[] = [];
  stars: Star[] = [];
  embers: Ember[] = [];
  readonly wells: Well[] = [];
  boss: Enemy | null = null;
  events: GameEvent[] = [];

  private nextId = 1;
  private spawnIn = 1;
  private swarmIn = 45;
  private novaEcho = 0;
  private revives: number;
  private readonly unlocked: ReadonlySet<RuneId>;

  constructor(
    seed: number,
    private readonly boons: BoonLevels = {},
  ) {
    this.random = rng(seed);
    this.unlocked = unlockedRunes(boons);
    this.revives = boons.phoenix ?? 0;
    this.choices = boons.memory ?? 0;
    const hp = 100 + 10 * (boons.vitality ?? 0);
    this.player = {
      x: 0,
      y: 0,
      z: 0,
      dirX: 1,
      dirY: 0,
      moving: false,
      hp,
      maxHp: hp,
      dash: 0,
      dashX: 0,
      dashY: 0,
      air: 0,
      grace: 0,
      shield: 0,
      shieldTime: 0,
      wispTime: 0,
      shot: 0.5,
    };
    this.placeWells();
  }

  // --- Derived numbers -----------------------------------------------------

  private perk(id: PerkId): number {
    return this.perks[id] ?? 0;
  }

  get power(): number {
    return (1 + 0.2 * this.perk('might')) * (1 + 0.06 * (this.boons.power ?? 0));
  }

  get speed(): number {
    return 205 * (1 + 0.08 * this.perk('swift')) * (1 + 0.03 * (this.boons.stride ?? 0));
  }

  get xpNeeded(): number {
    return 5 + Math.round((this.level - 1) * 4.5);
  }

  cooldownOf(id: RuneId): number {
    return RUNES[id].cooldown * 0.88 ** this.perk('focus') * (1 - 0.04 * (this.boons.clarity ?? 0));
  }

  get wispCount(): number {
    return [0, 3, 4, 6][this.runes.wisps ?? 0];
  }

  wispPosition(i: number): { x: number; y: number } {
    const a = this.time * 3.4 + (i / this.wispCount) * Math.PI * 2;
    return { x: this.player.x + Math.cos(a) * 82, y: this.player.y + Math.sin(a) * 82 };
  }

  get airborne(): boolean {
    return this.player.z > CLEAR_HEIGHT;
  }

  // --- Commands ------------------------------------------------------------

  cast(id: RuneId): CastResult {
    const level = this.runes[id] ?? 0;
    if (!level || this.over) return 'unknown';
    if ((this.cooldowns[id] ?? 0) > 0) return 'recharging';
    const p = this.player;
    this.cooldowns[id] = this.cooldownOf(id);
    this.events.push({ type: 'cast', rune: id, x: p.x, y: p.y });

    switch (id) {
      case 'dash':
        p.dash = DASH_TIME;
        p.dashX = p.dirX;
        p.dashY = p.dirY;
        break;
      case 'jump':
        p.air = JUMP_TIME;
        break;
      case 'nova':
        this.nova(level);
        if (level >= 3) this.novaEcho = 0.35;
        break;
      case 'chain':
        this.chain(level);
        break;
      case 'frost': {
        const r = [190, 230, 260][level - 1];
        this.events.push({ type: 'burst', x: p.x, y: p.y, r, color: RUNES.frost.color });
        for (const e of this.within(p, r)) {
          e.frozen = [2.2, 3, 3.4][level - 1] * (e.kind === 'king' ? 0.5 : 1);
          this.damage(e, 8 * this.power, false);
        }
        break;
      }
      case 'ward':
        p.shield = level;
        p.shieldTime = 8;
        break;
      case 'meteor':
        this.callStars(level);
        break;
      case 'wisps':
        p.wispTime = 8;
        break;
    }
    return 'cast';
  }

  offers(): Offer[] {
    return makeOffers(this.random, this.runes, this.perks, this.unlocked);
  }

  take(offer: Offer): void {
    this.choices = Math.max(0, this.choices - 1);
    if (offer.kind === 'rune') {
      this.runes[offer.id] = offer.level;
      this.cooldowns[offer.id] = 0;
      return;
    }
    this.perks[offer.id] = offer.level;
    if (offer.id === 'vigor') {
      this.player.maxHp += 25;
      this.heal(25);
    }
  }

  // --- Update --------------------------------------------------------------

  update(dt: number, move: Move): void {
    if (this.over) return;
    this.time += dt;
    for (const id of Object.keys(this.cooldowns) as RuneId[]) {
      this.cooldowns[id] = Math.max(0, this.cooldowns[id]! - dt);
    }
    this.updatePlayer(dt, move);
    if (!this.calm) this.spawn(dt);
    this.updateEnemies(dt);
    this.updateBolts(dt);
    this.updateRings(dt);
    this.updateStars(dt);
    this.updateOrbs(dt);
    this.enemies = this.enemies.filter((e) => e.hp > 0);
  }

  private updatePlayer(dt: number, move: Move): void {
    const p = this.player;
    p.grace = Math.max(0, p.grace - dt);
    if (p.shield > 0 && (p.shieldTime -= dt) <= 0) p.shield = 0;

    const push = Math.min(1, Math.hypot(move.x, move.y));
    p.moving = push > 0.12;
    if (p.moving) {
      const len = Math.hypot(move.x, move.y);
      p.dirX = move.x / len;
      p.dirY = move.y / len;
    }

    if (p.dash > 0) {
      p.dash -= dt;
      p.x += p.dashX * DASH_SPEED * dt;
      p.y += p.dashY * DASH_SPEED * dt;
      if (this.perk('afterburn')) {
        const last = this.embers[this.embers.length - 1];
        if (!last || dist(last, p) > 22) this.embers.push({ x: p.x, y: p.y, life: 1.2 + 0.9 * this.perk('afterburn') });
      }
    } else if (p.moving) {
      const speed = this.speed * push * (p.air > 0 ? 1.3 : 1);
      p.x += p.dirX * speed * dt;
      p.y += p.dirY * speed * dt;
    }

    if (p.air > 0) {
      p.air = Math.max(0, p.air - dt);
      p.z = Math.sin((1 - p.air / JUMP_TIME) * Math.PI) * JUMP_HEIGHT;
      if (p.air === 0) this.land();
    }

    const edge = ARENA_RADIUS - PLAYER_RADIUS;
    const d = Math.hypot(p.x, p.y);
    if (d > edge) {
      p.x *= edge / d;
      p.y *= edge / d;
    }
    if (p.air <= 0) this.keepOutOfWells(p, PLAYER_RADIUS);

    if (p.wispTime > 0) {
      p.wispTime -= dt;
      const damage = [0, 9, 12, 15][this.runes.wisps ?? 0] * this.power;
      for (let i = 0; i < this.wispCount; i++) {
        const w = this.wispPosition(i);
        for (const e of this.enemies) {
          if (e.wispHit <= 0 && dist(w, e) < e.r + 12) {
            e.wispHit = 0.3;
            this.damage(e, damage, false);
          }
        }
      }
    }

    if (this.novaEcho > 0 && (this.novaEcho -= dt) <= 0) this.nova(3);

    // Sparks fly on their own, so both thumbs are free for moving and runes.
    p.shot -= dt * (1 + 0.18 * this.perk('haste'));
    if (p.shot <= 0) {
      const target = this.nearest(p, 380);
      if (target) {
        p.shot = 0.5;
        this.shoot(target);
      }
    }
  }

  private shoot(target: Enemy): void {
    const p = this.player;
    const count = 1 + this.perk('split');
    const base = Math.atan2(target.y - p.y, target.x - p.x);
    for (let i = 0; i < count; i++) {
      const a = base + (i - (count - 1) / 2) * 0.17;
      this.bolts.push({
        x: p.x,
        y: p.y,
        vx: Math.cos(a) * 540,
        vy: Math.sin(a) * 540,
        life: 0.85,
        r: 7,
        damage: 10 * this.power,
        hostile: false,
        pierce: this.perk('pierce'),
        hits: [],
      });
    }
    this.events.push({ type: 'spark' });
  }

  private land(): void {
    const p = this.player;
    const well = this.wells.find((w) => dist(w, p) < w.r - 4);
    if (well) {
      this.events.push({ type: 'fell' });
      this.keepOutOfWells(p, PLAYER_RADIUS);
      this.hurt(8, true);
      return;
    }
    const slam = this.perk('landing');
    const r = 72 + 34 * slam;
    this.events.push({ type: 'land', x: p.x, y: p.y, r });
    for (const e of this.within(p, r)) {
      this.knock(e, p, 190 + 40 * slam);
      this.damage(e, (9 + 16 * slam) * this.power, slam > 0);
    }
  }

  // --- Runes ---------------------------------------------------------------

  private nova(level: number): void {
    const p = this.player;
    const r = [135, 165, 195][level - 1];
    this.events.push({ type: 'burst', x: p.x, y: p.y, r, color: RUNES.nova.color });
    for (const e of this.within(p, r)) {
      this.knock(e, p, 330);
      this.damage(e, [30, 44, 44][level - 1] * this.power, true);
    }
  }

  private chain(level: number): void {
    const damage = [26, 36, 48][level - 1] * this.power;
    const points = [{ x: this.player.x, y: this.player.y }];
    const hit = new Set<Enemy>();
    let from: { x: number; y: number } = this.player;
    let range = 360;
    for (let i = 0; i < [4, 6, 9][level - 1]; i++) {
      const next = this.nearest(from, range, hit);
      if (!next) break;
      hit.add(next);
      points.push({ x: next.x, y: next.y });
      from = next;
      range = 190;
    }
    for (const e of hit) this.damage(e, damage, true);
    if (points.length === 1) points.push({ x: this.player.x + this.player.dirX * 120, y: this.player.y + this.player.dirY * 120 });
    this.events.push({ type: 'lightning', points });
  }

  private callStars(level: number): void {
    const p = this.player;
    const r = 105;
    const taken: { x: number; y: number }[] = [];
    for (let i = 0; i < level; i++) {
      let best = { x: p.x + p.dirX * 150, y: p.y + p.dirY * 150 };
      let most = 0;
      for (const e of this.within(p, 400)) {
        if (taken.some((t) => dist(t, e) < r)) continue;
        const crowd = this.within(e, r).length + (e.kind === 'king' || e.kind === 'golem' ? 3 : 0);
        if (crowd > most) {
          most = crowd;
          best = { x: e.x, y: e.y };
        }
      }
      if (i > 0 && most === 0) best = { x: p.x + (this.random() - 0.5) * 420, y: p.y + (this.random() - 0.5) * 420 };
      taken.push(best);
      this.stars.push({ ...best, t: 0.65 + i * 0.18, r, damage: (level >= 3 ? 95 : 72) * this.power });
    }
  }

  // --- Monsters ------------------------------------------------------------

  /** Put a monster in the arena; used by the spawner, the boss and tests. */
  add(kind: EnemyKind, x: number, y: number): Enemy {
    const info = ENEMIES[kind];
    const hp = kind === 'king' ? info.hp : info.hp * (1 + this.time / 130);
    const e: Enemy = {
      ...info,
      hp,
      maxHp: hp,
      id: this.nextId++,
      kind,
      x,
      y,
      kx: 0,
      ky: 0,
      state: 'walk',
      t: 1 + this.random() * 1.5,
      aimX: 0,
      aimY: 0,
      frozen: 0,
      flash: 0,
      age: 0,
      wispHit: 0,
      burn: 0,
      step: 0,
      faceLeft: false,
    };
    this.enemies.push(e);
    return e;
  }

  /** A spot just out of sight of the player, inside the arena. */
  private spawnPoint(): { x: number; y: number } {
    const p = this.player;
    for (let i = 0; i < 12; i++) {
      const a = this.random() * Math.PI * 2;
      const d = 430 + this.random() * 90;
      const at = { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d };
      if (Math.hypot(at.x, at.y) < ARENA_RADIUS - 40) return at;
    }
    const d = Math.hypot(p.x, p.y) || 1;
    return { x: p.x - (p.x / d) * 450, y: p.y - (p.y / d) * 450 };
  }

  private spawn(dt: number): void {
    if (!this.boss && this.time >= BOSS_TIME) {
      const at = this.spawnPoint();
      this.boss = this.add('king', at.x, at.y);
      this.events.push({ type: 'boss' });
      return;
    }
    const cap = this.boss ? 14 : 18 + this.time * 0.22;
    this.swarmIn -= dt;
    if (this.swarmIn <= 0 && !this.boss) {
      this.swarmIn = 45;
      const kind: EnemyKind = this.random() < 0.5 && this.time > 60 ? 'gnaw' : 'shade';
      const count = 9 + Math.floor(this.time / 28);
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        const x = this.player.x + Math.cos(a) * 440;
        const y = this.player.y + Math.sin(a) * 440;
        if (Math.hypot(x, y) < ARENA_RADIUS - 20) this.add(kind, x, y);
      }
    }
    this.spawnIn -= dt;
    if (this.spawnIn > 0 || this.enemies.length >= cap) return;
    this.spawnIn = (this.boss ? 2 : 1) * Math.max(0.34, 1.25 - this.time * 0.0036);
    const t = this.time;
    const kinds: [EnemyKind, number][] = [
      ['shade', 10],
      ['gnaw', t > 35 ? 5 : 0],
      ['hexer', t > 70 ? 3 : 0],
      ['golem', t > 105 ? 1.2 : 0],
    ];
    let roll = this.random() * kinds.reduce((sum, k) => sum + k[1], 0);
    const kind = kinds.find((k) => (roll -= k[1]) <= 0)?.[0] ?? 'shade';
    const at = this.spawnPoint();
    this.add(kind, at.x, at.y);
  }

  private updateEnemies(dt: number): void {
    const p = this.player;
    this.embers = this.embers.filter((b) => (b.life -= dt) > 0);

    for (const e of this.enemies) {
      e.age += dt;
      e.flash = Math.max(0, e.flash - dt);
      e.wispHit -= dt;
      e.burn -= dt;
      e.x += e.kx * dt;
      e.y += e.ky * dt;
      const drag = Math.exp(-7 * dt);
      e.kx *= drag;
      e.ky *= drag;

      if (e.burn <= 0 && this.embers.some((b) => dist(b, e) < e.r + 18)) {
        e.burn = 0.35;
        this.damage(e, 7 * this.perk('afterburn') * this.power, false);
      }

      if (e.frozen > 0) {
        e.frozen -= dt;
      } else if (e.age > RISE_TIME) {
        e.faceLeft = p.x < e.x;
        this.act(e, dt);
      }

      const d = Math.hypot(e.x, e.y);
      if (d > ARENA_RADIUS - e.r) {
        e.x *= (ARENA_RADIUS - e.r) / d;
        e.y *= (ARENA_RADIUS - e.r) / d;
      }
      if (e.kind !== 'king') this.keepOutOfWells(e, e.r);

      if (e.hp > 0 && e.age > RISE_TIME && e.frozen <= 0 && !this.airborne && p.dash <= 0 && dist(e, p) < e.r + PLAYER_RADIUS - 3) {
        this.hurt(e.damage);
      }
    }

    // Keep the crowd from piling into a single dot.
    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i];
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const min = (a.r + b.r) * 0.9;
        if (Math.abs(dx) > min || Math.abs(dy) > min) continue;
        const d = Math.hypot(dx, dy) || 0.01;
        if (d >= min) continue;
        const push = (min - d) / d / (a.r ** 2 + b.r ** 2);
        a.x -= dx * push * b.r ** 2;
        a.y -= dy * push * b.r ** 2;
        b.x += dx * push * a.r ** 2;
        b.y += dy * push * a.r ** 2;
      }
    }
  }

  private act(e: Enemy, dt: number): void {
    const p = this.player;
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    const walk = (speed: number): void => {
      e.x += (dx / d) * speed * dt;
      e.y += (dy / d) * speed * dt;
    };
    const windUp = (time: number): void => {
      e.state = 'windup';
      e.t = time;
      e.aimX = dx / d;
      e.aimY = dy / d;
      this.events.push({ type: 'windup', kind: e.kind, x: e.x, y: e.y });
    };
    e.t -= dt;

    switch (e.kind) {
      case 'shade':
        walk(e.speed);
        break;

      case 'gnaw': // Creeps close, crouches, then pounces in a straight line.
        if (e.state === 'walk') {
          walk(e.speed);
          if (d < 150 && e.t <= 0) windUp(0.45);
        } else if (e.state === 'windup') {
          if (e.t <= 0) {
            e.state = 'act';
            e.t = 0.38;
          }
        } else {
          e.x += e.aimX * 430 * dt;
          e.y += e.aimY * 430 * dt;
          if (e.t <= 0) {
            e.state = 'walk';
            e.t = 1.2;
          }
        }
        break;

      case 'hexer': // Keeps its distance and throws slow bolts to dash through.
        if (e.state === 'walk') {
          if (d > 270) walk(e.speed);
          else if (d < 190) walk(-e.speed * 0.8);
          if (e.t <= 0 && d < 380) windUp(0.5);
        } else if (e.t <= 0) {
          this.hex(e.x, e.y, Math.atan2(dy, dx), 185, e.damage + 2);
          e.state = 'walk';
          e.t = 2.4;
        }
        break;

      case 'golem': // Raises its fists, then sends out a wave to jump over.
        if (e.state === 'walk') {
          walk(e.speed);
          if (e.t <= 0 && d < 230) windUp(0.95);
        } else if (e.t <= 0) {
          this.slam(e, 330, 14);
          e.state = 'walk';
          e.t = 3.2;
        }
        break;

      case 'king':
        this.actKing(e, dt, walk, windUp);
        break;
    }
  }

  private actKing(e: Enemy, dt: number, walk: (speed: number) => void, windUp: (time: number) => void): void {
    const angry = e.hp < e.maxHp * 0.5;
    if (e.state === 'walk') {
      walk(e.speed * (angry ? 1.35 : 1));
      if (e.t <= 0) windUp(angry ? 0.65 : 0.9);
      return;
    }
    if (e.state === 'windup') {
      if (e.t > 0) return;
      e.state = 'act';
      e.aimX = 0; // Reused as the attack's own clock.
      e.aimY = 0; // Reused as the number of beats played.
      e.t = [1.7, 2, 0.4][e.step % 3];
      return;
    }
    e.aimX += dt;
    switch (e.step % 3) {
      case 0: // Waves to jump, one after another.
        if (e.aimX >= e.aimY * 0.75 && e.aimY < (angry ? 3 : 2)) {
          this.slam(e, 480, 16);
          e.aimY++;
        }
        break;
      case 1: // A turning fan of bolts to dash through.
        while (e.aimX >= e.aimY * 0.14 && e.aimY < 13) {
          const arms = angry ? 4 : 3;
          for (let k = 0; k < arms; k++) this.hex(e.x, e.y, e.aimY * 0.29 + (k / arms) * Math.PI * 2, 170, 11);
          e.aimY++;
        }
        break;
      case 2: // Calls for help.
        if (e.aimY === 0) {
          e.aimY = 1;
          for (let i = 0; i < (angry ? 6 : 4); i++) {
            const a = (i / 6) * Math.PI * 2;
            this.add(i % 2 ? 'gnaw' : 'shade', e.x + Math.cos(a) * 80, e.y + Math.sin(a) * 80);
          }
        }
        break;
    }
    if (e.t <= 0) {
      e.state = 'walk';
      e.t = angry ? 1 : 1.6;
      e.step++;
    }
  }

  private hex(x: number, y: number, angle: number, speed: number, damage: number): void {
    const v = { vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed };
    this.bolts.push({ x, y, ...v, life: 3.2, r: 9, damage, hostile: true, pierce: 0, hits: [] });
    this.events.push({ type: 'hex' });
  }

  private slam(e: Enemy, max: number, damage: number): void {
    this.rings.push({ x: e.x, y: e.y, r: e.r, max, speed: 250, damage, spent: false });
    this.events.push({ type: 'slam', x: e.x, y: e.y });
  }

  // --- Everything that flies, falls or lies on the ground ---------------------

  private updateBolts(dt: number): void {
    const p = this.player;
    this.bolts = this.bolts.filter((b) => {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0) return false;
      if (b.hostile) {
        if (p.dash <= 0 && dist(b, p) < b.r + PLAYER_RADIUS - 3) {
          this.hurt(b.damage);
          return false;
        }
        return true;
      }
      for (const e of this.enemies) {
        if ((e.x - b.x) ** 2 + (e.y - b.y) ** 2 > (b.r + e.r) ** 2 || e.hp <= 0 || b.hits.includes(e.id)) continue;
        b.hits.push(e.id);
        this.knock(e, { x: e.x - b.vx, y: e.y - b.vy }, 70);
        this.damage(e, b.damage, false);
        if (b.pierce-- <= 0) return false;
      }
      return true;
    });
  }

  private updateRings(dt: number): void {
    const p = this.player;
    this.rings = this.rings.filter((ring) => {
      ring.r += ring.speed * dt;
      // Dashing doesn't help here: the wave runs along the ground, so jump.
      if (!ring.spent && !this.airborne && Math.abs(dist(ring, p) - ring.r) < 15) {
        ring.spent = true;
        this.hurt(ring.damage);
      }
      return ring.r < ring.max;
    });
  }

  private updateStars(dt: number): void {
    this.stars = this.stars.filter((s) => {
      s.t -= dt;
      if (s.t > 0) return true;
      this.events.push({ type: 'impact', x: s.x, y: s.y, r: s.r });
      for (const e of this.within(s, s.r)) {
        this.knock(e, s, 240);
        this.damage(e, s.damage, true);
      }
      return false;
    });
  }

  private updateOrbs(dt: number): void {
    const p = this.player;
    const reach = 80 * (1 + 0.8 * this.perk('reach'));
    this.orbs = this.orbs.filter((o) => {
      const d = dist(o, p);
      if (o.pull > 0 || d < reach) {
        o.pull += dt;
        const step = (160 + o.pull * 900) * dt;
        if (d <= step + 12) {
          this.gain(o.xp);
          return false;
        }
        o.x += ((p.x - o.x) / d) * step;
        o.y += ((p.y - o.y) / d) * step;
      }
      return true;
    });
  }

  // --- Shared helpers ------------------------------------------------------

  private gain(xp: number): void {
    this.xp += xp;
    this.events.push({ type: 'orb' });
    while (this.xp >= this.xpNeeded) {
      this.xp -= this.xpNeeded;
      this.level++;
      this.choices++;
      this.events.push({ type: 'level' });
    }
  }

  private damage(e: Enemy, amount: number, big: boolean): void {
    if (e.hp <= 0) return;
    const dealt = amount * (e.frozen > 0 ? 1.4 : 1);
    e.hp -= dealt;
    e.flash = 0.1;
    this.events.push({ type: 'hit', x: e.x, y: e.y, damage: dealt, big });
    if (e.hp <= 0) this.kill(e);
  }

  private kill(e: Enemy): void {
    this.kills++;
    this.events.push({ type: 'kill', x: e.x, y: e.y, kind: e.kind });
    if (e.xp) this.orbs.push({ x: e.x, y: e.y, xp: e.xp, pull: 0 });
    if (this.perk('harvest')) this.heal(0.6 * this.perk('harvest'));
    if (e.frozen > 0 && (this.runes.frost ?? 0) >= 3) {
      this.events.push({ type: 'burst', x: e.x, y: e.y, r: 70, color: RUNES.frost.color });
      for (const other of this.within(e, 70)) this.damage(other, 18 * this.power, false);
    }
    if (e === this.boss) this.end(true);
  }

  private hurt(amount: number, always = false): void {
    const p = this.player;
    if (this.over || (!always && p.grace > 0)) return;
    p.grace = HURT_GRACE;
    if (p.shield > 0) {
      p.shield--;
      this.events.push({ type: 'blocked', x: p.x, y: p.y });
      for (const e of this.within(p, 120)) {
        this.knock(e, p, 300);
        this.damage(e, ((this.runes.ward ?? 1) >= 3 ? 45 : 20) * this.power, true);
      }
      return;
    }
    p.hp -= amount;
    this.events.push({ type: 'hurt', damage: amount });
    if (p.hp > 0) return;
    if (this.revives > 0) {
      this.revives--;
      p.hp = p.maxHp / 2;
      p.grace = 2;
      this.events.push({ type: 'revive' });
      for (const e of this.within(p, 260)) this.knock(e, p, 600);
      return;
    }
    p.hp = 0;
    this.end(false);
  }

  private end(won: boolean): void {
    if (this.over) return;
    this.over = won ? 'won' : 'lost';
    this.events.push({ type: 'end', won });
  }

  private heal(amount: number): void {
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + amount);
  }

  private knock(e: Enemy, from: { x: number; y: number }, force: number): void {
    const d = dist(e, from) || 1;
    const f = force * (e.kind === 'king' ? 0 : e.kind === 'golem' ? 0.3 : 1);
    e.kx += ((e.x - from.x) / d) * f;
    e.ky += ((e.y - from.y) / d) * f;
  }

  private within(at: { x: number; y: number }, r: number): Enemy[] {
    return this.enemies.filter((e) => e.hp > 0 && (e.x - at.x) ** 2 + (e.y - at.y) ** 2 < (r + e.r) ** 2);
  }

  private nearest(at: { x: number; y: number }, range: number, skip?: Set<Enemy>): Enemy | null {
    let best: Enemy | null = null;
    let bestD = range;
    for (const e of this.enemies) {
      if (e.hp <= 0 || skip?.has(e)) continue;
      const d = dist(e, at) - e.r;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  private placeWells(): void {
    for (let i = 0; i < 200 && this.wells.length < 7; i++) {
      const a = this.random() * Math.PI * 2;
      const d = 240 + this.random() * (ARENA_RADIUS - 380);
      const well = { x: Math.cos(a) * d, y: Math.sin(a) * d, r: 46 + this.random() * 24 };
      if (this.wells.every((w) => dist(w, well) > w.r + well.r + 130)) this.wells.push(well);
    }
  }

  /** Wells can only be crossed in the air; anything walking slides around them. */
  private keepOutOfWells(at: { x: number; y: number }, r: number): void {
    for (const w of this.wells) {
      const d = dist(w, at) || 0.01;
      const min = w.r + r * 0.6;
      if (d < min) {
        at.x = w.x + ((at.x - w.x) / d) * min;
        at.y = w.y + ((at.y - w.y) / d) * min;
      }
    }
  }
}
