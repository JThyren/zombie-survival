import { rng } from '../game/rng';
import { RUNES, type RuneId } from '../game/runes';
import { ARENA_RADIUS, BOSS_TIME, RISE_TIME, type Enemy, type GameEvent, type World } from '../game/world';
import type { Shape } from '../gestures/recognizer';
import { suggestedShape } from '../gestures/shapes';
import type { Controls, Stroke } from '../input/controls';
import { COLORS, createArt, glow, type Art, type Sprite } from './art';
import { fitShape, strokeLight, tracePath } from './strokes';

/** The camera looks down at an angle: the ground is squashed, things stand up. */
const TILT = 0.78;
const MAX_PARTICLES = 260;
const FONT = '"Grenze", Georgia, serif';

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  total: number;
  size: number;
  color: string;
}

interface Wave {
  x: number;
  y: number;
  r: number;
  t: number;
  total: number;
  color: string;
}

interface Decor {
  x: number;
  y: number;
  sprite: Sprite;
  flip: boolean;
}

export interface HudRune {
  id: RuneId;
  shape: Shape;
}

export interface FrameState {
  mode: 'title' | 'play';
  controls: Controls;
  runes: HudRune[];
  hud: boolean;
  /** 0 to 1: how far time has been slowed by drawing. */
  slow: number;
}

export class Renderer {
  private readonly c: CanvasRenderingContext2D;
  private readonly art: Art;
  private readonly pattern: CanvasPattern;
  private readonly decor: Decor[] = [];
  private w = 0;
  private h = 0;
  private dpr = 1;
  private quality = 1;
  private frameTime = 1 / 60;
  private vignette: HTMLCanvasElement | null = null;

  private camX = 0;
  private camY = 0;
  private zoom = 1;
  private shake = 0;
  private hurtFlash = 0;
  private clock = 0;

  private particles: Particle[] = [];
  private waves: Wave[] = [];
  private bolts: { points: { x: number; y: number }[]; t: number; seed: number }[] = [];
  private numbers: { x: number; y: number; t: number; text: string; big: boolean }[] = [];
  private decals: { x: number; y: number; t: number; path: Path2D; color: string }[] = [];
  private flares: { path: Path2D; color: string; t: number; total: number; dud: boolean }[] = [];
  private ghosts: { x: number; y: number; z: number; t: number; flip: boolean }[] = [];
  private readonly nudges = new Map<RuneId, number>();
  private readonly ready = new Map<RuneId, number>();
  private mageLeft = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.c = canvas.getContext('2d', { alpha: false })!;
    this.art = createArt();
    this.pattern = this.c.createPattern(this.art.ground, 'repeat')!;
    this.scatter();
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  private scatter(): void {
    const random = rng(42);
    const { stones, scenery } = this.art;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 - Math.PI / 2 + 0.22;
      this.decor.push({ x: Math.cos(a) * 226, y: Math.sin(a) * 226, sprite: stones[i % stones.length], flip: i % 2 === 0 });
    }
    // A wall of stones marks the edge of the arena.
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2;
      const r = ARENA_RADIUS + 26 + random() * 22;
      this.decor.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, sprite: stones[Math.floor(random() * stones.length)], flip: random() < 0.5 });
    }
    for (let i = 0; i < 150; i++) {
      const a = random() * Math.PI * 2;
      const r = 200 + Math.sqrt(random()) * (ARENA_RADIUS - 200);
      this.decor.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, sprite: scenery[Math.floor(random() * scenery.length)], flip: random() < 0.5 });
    }
    this.decor.sort((a, b) => a.y - b.y);
  }

  resize(): void {
    this.w = this.canvas.clientWidth || innerWidth;
    this.h = this.canvas.clientHeight || innerHeight;
    this.dpr = Math.min(2, devicePixelRatio || 1) * this.quality;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    const v = document.createElement('canvas');
    v.width = 160;
    v.height = 160;
    const c = v.getContext('2d')!;
    const g = c.createRadialGradient(80, 80, 40, 80, 80, 112);
    g.addColorStop(0, 'rgba(2,6,9,0)');
    g.addColorStop(1, 'rgba(2,6,9,.82)');
    c.fillStyle = g;
    c.fillRect(0, 0, 160, 160);
    this.vignette = v;
  }

  /** Forget the last run's leftovers. */
  reset(): void {
    this.particles = [];
    this.waves = [];
    this.bolts = [];
    this.numbers = [];
    this.decals = [];
    this.flares = [];
    this.ghosts = [];
    this.shake = 0;
    this.hurtFlash = 0;
    this.ready.clear();
  }

  // --- Things the game tells us about ---------------------------------------

  handle(e: GameEvent, world: World, shapes: (id: RuneId) => Shape): void {
    const p = world.player;
    switch (e.type) {
      case 'cast': {
        const color = RUNES[e.rune].color;
        this.decals.push({ x: e.x, y: e.y, t: 0, path: tracePath(fitShape(shapes(e.rune), 120)), color });
        this.burst(e.x, e.y, 10, color, 130);
        break;
      }
      case 'hit':
        this.burst(e.x, e.y, 2, '#ffd98a', 110, 22);
        if (e.big || e.damage >= 25) this.numbers.push({ x: e.x, y: e.y, t: 0, text: String(Math.round(e.damage)), big: e.big });
        if (this.numbers.length > 24) this.numbers.shift();
        break;
      case 'kill':
        this.burst(e.x, e.y, e.kind === 'golem' ? 24 : e.kind === 'king' ? 90 : 10, COLORS.hostile, e.kind === 'king' ? 420 : 170, 24);
        if (e.kind === 'golem') this.shake = Math.max(this.shake, 5);
        if (e.kind === 'king') this.shake = 16;
        break;
      case 'hurt':
        this.shake = Math.max(this.shake, 9);
        this.hurtFlash = 1;
        this.burst(p.x, p.y, 14, COLORS.hostile, 200, 30);
        break;
      case 'blocked':
        this.waves.push({ x: e.x, y: e.y, r: 120, t: 0, total: 0.4, color: RUNES.ward.color });
        this.burst(e.x, e.y, 22, RUNES.ward.color, 260, 30);
        break;
      case 'burst':
        this.waves.push({ x: e.x, y: e.y, r: e.r, t: 0, total: 0.45, color: e.color });
        this.burst(e.x, e.y, 26, e.color, e.r * 2.4);
        this.shake = Math.max(this.shake, 3);
        break;
      case 'lightning':
        this.bolts.push({ points: e.points, t: 0, seed: Math.random() * 1000 });
        for (const at of e.points.slice(1)) this.burst(at.x, at.y, 5, RUNES.chain.color, 170, 24);
        break;
      case 'land':
        this.waves.push({ x: e.x, y: e.y, r: e.r, t: 0, total: 0.35, color: RUNES.jump.color });
        this.burst(e.x, e.y, 12, RUNES.jump.color, 170);
        this.shake = Math.max(this.shake, 3);
        break;
      case 'impact':
        this.waves.push({ x: e.x, y: e.y, r: e.r, t: 0, total: 0.5, color: RUNES.meteor.color });
        this.burst(e.x, e.y, 34, RUNES.meteor.color, 330);
        this.shake = Math.max(this.shake, 8);
        break;
      case 'slam':
        this.shake = Math.max(this.shake, 7);
        this.burst(e.x, e.y, 16, COLORS.danger, 220);
        break;
      case 'revive':
        this.waves.push({ x: p.x, y: p.y, r: 260, t: 0, total: 0.8, color: '#ffd24d' });
        this.burst(p.x, p.y, 60, '#ffd24d', 420, 20);
        break;
      case 'level':
        this.burst(p.x, p.y, 26, COLORS.soul, 200, 20);
        break;
    }
  }

  /** The player's stroke on screen turns into the rune, or fades if it was a dud. */
  flare(stroke: Stroke, color: string | null): void {
    this.flares.push({
      path: tracePath(stroke.points),
      color: color ?? '#7f9a96',
      t: 0,
      total: color ? 0.42 : 0.3,
      dud: !color,
    });
  }

  /** Shake a rune's icon: it was drawn right but hasn't recharged. */
  nudge(id: RuneId): void {
    this.nudges.set(id, 0.35);
  }

  private burst(x: number, y: number, n: number, color: string, speed: number, z = 12): void {
    for (let i = 0; i < n && this.particles.length < MAX_PARTICLES; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.7);
      const life = 0.3 + Math.random() * 0.45;
      this.particles.push({
        x,
        y,
        z,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        vz: 40 + Math.random() * 140,
        life,
        total: life,
        size: 5 + Math.random() * 8,
        color,
      });
    }
  }

  // --- Drawing -------------------------------------------------------------

  private sx(x: number): number {
    return (x - this.camX) * this.zoom + this.w / 2;
  }
  private sy(y: number, z = 0): number {
    return (y - this.camY) * this.zoom * TILT + this.h / 2 - z * this.zoom;
  }

  /** `dt` is game time (it slows with the world); `real` is time on the wall. */
  draw(world: World, dt: number, real: number, state: FrameState): void {
    this.adapt(real);
    this.clock += real;
    const { c, w, h } = this;
    const p = world.player;
    const title = state.mode === 'title';

    const fit = Math.sqrt(w * h) / 600;
    const target = Math.min(1.7, Math.max(0.78, fit)) * (title ? 1.45 : 1);
    this.zoom += (target - this.zoom) * Math.min(1, real * (title ? 50 : 3));
    const follow = title ? 1 : Math.min(1, real * 9);
    this.camX += (p.x + p.dirX * (title ? 0 : 26) - this.camX) * follow;
    this.camY += (p.y - (title ? 34 : 14) - this.camY) * follow;
    this.shake *= Math.exp(-9 * real);
    this.hurtFlash = Math.max(0, this.hurtFlash - real * 2.4);
    const keepX = this.camX;
    const keepY = this.camY;
    if (this.shake > 0.3) {
      this.camX += (Math.random() - 0.5) * this.shake;
      this.camY += (Math.random() - 0.5) * this.shake;
    }
    this.advance(dt);

    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = COLORS.void;
    c.fillRect(0, 0, w, h);

    this.drawGround(world);
    this.drawStanding(world, title);
    this.drawAir(world);
    if (title) this.drawTitleRunes();

    if (this.vignette) c.drawImage(this.vignette, 0, 0, w, h);
    if (state.slow > 0.02) {
      c.fillStyle = `rgba(20,70,90,${0.24 * state.slow})`;
      c.fillRect(0, 0, w, h);
    }
    const low = !title && p.hp / p.maxHp < 0.3 && !world.over ? 0.16 + 0.08 * Math.sin(this.clock * 6) : 0;
    const red = Math.max(this.hurtFlash * 0.4, low);
    if (red > 0) {
      const g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.55);
      g.addColorStop(0, 'rgba(255,40,90,0)');
      g.addColorStop(1, `rgba(255,40,90,${red})`);
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    }

    this.drawFlares(real);
    if (state.hud) {
      this.drawControls(state.controls);
      this.drawHud(world, state, real);
    }
    this.camX = keepX;
    this.camY = keepY;
  }

  /** Lower the resolution if the phone can't keep up. */
  private adapt(real: number): void {
    this.frameTime += (real - this.frameTime) * 0.03;
    if (this.frameTime > 1 / 42 && this.quality > 0.55) {
      this.quality -= 0.15;
      this.frameTime = 1 / 60;
      this.resize();
    }
  }

  private advance(dt: number): void {
    this.particles = this.particles.filter((q) => {
      q.life -= dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.z = Math.max(0, q.z + q.vz * dt);
      q.vz -= 420 * dt;
      const drag = Math.exp(-3.4 * dt);
      q.vx *= drag;
      q.vy *= drag;
      return q.life > 0;
    });
    this.waves = this.waves.filter((v) => (v.t += dt) < v.total);
    this.bolts = this.bolts.filter((b) => (b.t += dt) < 0.28);
    this.numbers = this.numbers.filter((n) => (n.t += dt) < 0.7);
    this.decals = this.decals.filter((d) => (d.t += dt) < 0.7);
    this.ghosts = this.ghosts.filter((g) => (g.t += dt) < 0.26);
  }

  private onScreen(x: number, y: number, margin: number): boolean {
    const sx = this.sx(x);
    const sy = this.sy(y);
    return sx > -margin && sx < this.w + margin && sy > -margin && sy < this.h + margin * 1.6;
  }

  /** Draw in ground coordinates, so circles come out as ellipses. */
  private onGround(draw: () => void): void {
    const { c } = this;
    c.save();
    c.translate(this.sx(0), this.sy(0));
    c.scale(this.zoom, this.zoom * TILT);
    draw();
    c.restore();
  }

  private drawGround(world: World): void {
    const { c, art } = this;
    this.onGround(() => {
      c.save();
      c.beginPath();
      c.arc(0, 0, ARENA_RADIUS + 60, 0, Math.PI * 2);
      c.fillStyle = this.pattern;
      c.fill();
      c.restore();
      c.strokeStyle = 'rgba(63,217,184,.5)';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(0, 0, ARENA_RADIUS + 6, 0, Math.PI * 2);
      c.stroke();
      c.strokeStyle = 'rgba(63,217,184,.12)';
      c.lineWidth = 16;
      c.stroke();
      c.globalAlpha = 0.6 + 0.12 * Math.sin(this.clock * 1.3);
      c.drawImage(art.shrine.canvas, -230, -230, 460, 460);
      c.globalAlpha = 1;
      for (const well of world.wells) {
        if (!this.onScreen(well.x, well.y, 120)) continue;
        const k = (well.r / 100) * 130;
        c.drawImage(art.well.canvas, well.x - k, well.y - k, k * 2, k * 2);
      }

      c.globalCompositeOperation = 'lighter';
      for (const b of world.embers) {
        const r = 22 * Math.min(1, b.life * 2);
        c.globalAlpha = 0.7;
        c.drawImage(glow(RUNES.dash.color), b.x - r, b.y - r, r * 2, r * 2);
      }
      c.globalAlpha = 1;
      for (const e of world.enemies) this.drawWarning(e);
      for (const ring of world.rings) {
        const fade = Math.min(1, (ring.max - ring.r) / 60);
        this.ringLine(ring.x, ring.y, ring.r, COLORS.danger, 7, fade * (ring.spent ? 0.35 : 1));
      }
      for (const s of world.stars) {
        const k = 1 - Math.max(0, s.t) / 0.65;
        this.ringLine(s.x, s.y, s.r, RUNES.meteor.color, 2, 0.8);
        this.ringLine(s.x, s.y, s.r * Math.max(0.02, 1 - k), RUNES.meteor.color, 2, 0.6);
      }
      for (const v of this.waves) {
        const k = v.t / v.total;
        this.ringLine(v.x, v.y, v.r * (1 - (1 - k) ** 3), v.color, 8 * (1 - k) + 1, 1 - k);
      }
      for (const d of this.decals) {
        const k = d.t / 0.7;
        c.save();
        c.translate(d.x, d.y);
        c.scale(1 + k * 0.5, 1 + k * 0.5);
        strokeLight(c, d.path, d.color, 5, (1 - k) ** 1.5);
        c.restore();
      }
    });
  }

  private ringLine(x: number, y: number, r: number, color: string, width: number, alpha: number): void {
    const { c } = this;
    c.strokeStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.globalAlpha = alpha * 0.22;
    c.lineWidth = width * 3.2;
    c.stroke();
    c.globalAlpha = alpha;
    c.lineWidth = width;
    c.stroke();
    c.strokeStyle = '#fff';
    c.globalAlpha = alpha * 0.8;
    c.lineWidth = width * 0.3;
    c.stroke();
    c.globalAlpha = 1;
  }

  /** Show what a monster is about to do, and where. */
  private drawWarning(e: Enemy): void {
    if (e.state !== 'windup' || e.frozen > 0) return;
    const { c } = this;
    if (e.kind === 'golem' || (e.kind === 'king' && e.step % 3 === 0)) {
      const k = 1 - Math.max(0, e.t) / 0.95;
      c.globalAlpha = 0.25 + 0.35 * k;
      const r = e.r + 60 * k;
      c.drawImage(glow(COLORS.danger), e.x - r * 1.6, e.y - r * 1.6, r * 3.2, r * 3.2);
      c.globalAlpha = 1;
      this.ringLine(e.x, e.y, r, COLORS.danger, 2.5, 0.9);
    } else if (e.kind === 'gnaw') {
      c.strokeStyle = COLORS.danger;
      c.globalAlpha = 0.45;
      c.lineWidth = 4;
      c.setLineDash([10, 8]);
      c.beginPath();
      c.moveTo(e.x, e.y);
      c.lineTo(e.x + e.aimX * 165, e.y + e.aimY * 165);
      c.stroke();
      c.setLineDash([]);
      c.globalAlpha = 1;
    }
  }

  private shadow(x: number, y: number, r: number, alpha = 0.5): void {
    const { c } = this;
    c.fillStyle = `rgba(1,6,8,${alpha})`;
    c.beginPath();
    c.ellipse(this.sx(x), this.sy(y), r * this.zoom, r * this.zoom * TILT * 0.6, 0, 0, Math.PI * 2);
    c.fill();
  }

  private sprite(s: Sprite, x: number, y: number, z: number, flip: boolean, lean = 0, sxk = 1, syk = 1): void {
    const { c } = this;
    c.save();
    c.translate(this.sx(x), this.sy(y, z));
    c.transform(flip ? -this.zoom * sxk : this.zoom * sxk, 0, lean * this.zoom, this.zoom * syk, 0, 0);
    c.drawImage(s.canvas, -s.ax, -s.ay, s.w, s.h);
    c.restore();
  }

  private drawStanding(world: World, title: boolean): void {
    const { c } = this;
    const p = world.player;
    const items: { y: number; draw: () => void }[] = [];

    for (const d of this.decor) {
      if (!this.onScreen(d.x, d.y, 90)) continue;
      if (world.wells.some((w) => Math.hypot(w.x - d.x, w.y - d.y) < w.r + 14)) continue;
      // Tall stones turn to glass when the mage walks behind them.
      const hides = d.sprite.h > 100 && p.y < d.y && d.y - p.y < 120 && Math.abs(d.x - p.x) < 46;
      items.push({
        y: d.y,
        draw: () => {
          c.globalAlpha = hides ? 0.3 : 1;
          this.sprite(d.sprite, d.x, d.y, 0, d.flip);
          c.globalAlpha = 1;
        },
      });
    }

    for (const e of world.enemies) {
      if (!this.onScreen(e.x, e.y, 130)) continue;
      items.push({ y: e.y, draw: () => this.drawEnemy(e) });
    }

    for (const o of world.orbs) {
      if (!this.onScreen(o.x, o.y, 20)) continue;
      items.push({
        y: o.y,
        draw: () => {
          const r = (o.xp > 1 ? 13 : 9) * this.zoom;
          const bob = 9 + 3 * Math.sin(this.clock * 4 + o.x);
          c.globalCompositeOperation = 'lighter';
          c.drawImage(glow(COLORS.soul), this.sx(o.x) - r, this.sy(o.y, bob) - r, r * 2, r * 2);
          c.globalCompositeOperation = 'source-over';
        },
      });
    }

    if (Math.abs(p.dirX) > 0.15) this.mageLeft = p.dirX < 0;
    if (p.dash > 0 && (!this.ghosts.length || this.ghosts[this.ghosts.length - 1].t > 0.02)) {
      this.ghosts.push({ x: p.x, y: p.y, z: p.z, t: 0, flip: this.mageLeft });
    }
    for (const g of this.ghosts) {
      items.push({
        y: g.y - 1,
        draw: () => {
          c.globalAlpha = 0.5 * (1 - g.t / 0.26);
          c.globalCompositeOperation = 'lighter';
          this.sprite(this.art.mage, g.x, g.y, g.z, g.flip);
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = 1;
        },
      });
    }
    items.push({ y: p.y, draw: () => this.drawMage(world, title) });

    items.sort((a, b) => a.y - b.y);
    for (const item of items) item.draw();
  }

  private drawMage(world: World, title: boolean): void {
    const { c } = this;
    const p = world.player;
    if (world.over === 'lost') return;
    this.shadow(p.x, p.y, 20 - p.z * 0.07, 0.55);
    const halo = (title ? 150 : 74) * this.zoom;
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = title ? 0.3 : 0.2;
    c.drawImage(glow(title ? '#3fd9b8' : COLORS.mint), this.sx(p.x) - halo, this.sy(p.y, p.z + 26) - halo, halo * 2, halo * 2);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';

    const step = p.moving && p.air <= 0 ? this.clock * 13 : 0;
    const bob = p.moving && p.air <= 0 ? Math.abs(Math.sin(step)) * 4 : Math.sin(this.clock * 2.2) * 1.2;
    const lean = (p.dash > 0 ? -0.5 : p.moving ? -0.12 : 0) * p.dirX;
    const stretch = p.air > 0 ? 1.07 : 1;
    const blink = p.grace > 0 && p.shield <= 0 && !title && Math.sin(this.clock * 38) > 0.2;
    c.globalAlpha = blink ? 0.45 : 1;
    this.sprite(this.hurtFlash > 0.7 ? this.art.mageHurt : this.art.mage, p.x, p.y, p.z + bob, this.mageLeft, lean, 1 / stretch, stretch);
    c.globalAlpha = 1;

    if (p.shield > 0) {
      const x = this.sx(p.x);
      const y = this.sy(p.y, p.z + 32);
      const fading = p.shieldTime < 1.5 && Math.sin(this.clock * 16) > 0;
      c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < p.shield; i++) {
        const r = (46 + i * 6) * this.zoom;
        c.strokeStyle = RUNES.ward.color;
        c.lineWidth = 2;
        c.globalAlpha = fading ? 0.25 : 0.85 - i * 0.2;
        c.beginPath();
        for (let k = 0; k <= 6; k++) {
          const a = (k / 6) * Math.PI * 2 + this.clock * (i % 2 ? -0.8 : 0.8);
          c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        }
        c.stroke();
      }
      c.globalAlpha = 0.18;
      const r = 62 * this.zoom;
      c.drawImage(glow(RUNES.ward.color), x - r, y - r, r * 2, r * 2);
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
    }
  }

  private drawEnemy(e: Enemy): void {
    const { c } = this;
    const art = this.art.monsters[e.kind];
    const rise = Math.min(1, e.age / RISE_TIME);
    this.shadow(e.x, e.y, e.r * 1.15 * rise, 0.5);
    const s = e.frozen > 0 ? art.frozen : e.flash > 0 ? art.hit : art.normal;
    const t = this.clock * (e.kind === 'gnaw' ? 15 : 5) + e.id;
    const still = e.frozen > 0;
    const floating = e.kind === 'shade' || e.kind === 'hexer';
    let z = still ? 0 : floating ? 7 + Math.sin(t) * 4 : e.kind === 'king' ? 5 + Math.sin(this.clock * 2) * 4 : Math.abs(Math.sin(t)) * 3;
    let sx = 1;
    let sy = rise;
    let lean = 0;
    if (!still && e.state === 'windup') {
      if (e.kind === 'gnaw') sy *= 0.78;
      if (e.kind === 'golem' || e.kind === 'king') {
        z += 14 * (1 - Math.max(0, e.t));
        sx = 0.95;
        sy *= 1.06;
      }
      if (Math.sin(this.clock * 40) > 0) lean = 0.04;
    }
    c.globalAlpha = 0.3 + 0.7 * rise;
    // Only the hound is drawn side-on, facing right.
    this.sprite(s, e.x, e.y, z, e.faceLeft, lean, sx, sy);
    c.globalAlpha = 1;
    if (e.kind === 'hexer' && e.state === 'windup' && !still) {
      const r = (12 + 22 * (1 - Math.max(0, e.t) / 0.5)) * this.zoom;
      c.globalCompositeOperation = 'lighter';
      c.drawImage(glow('#f05cff'), this.sx(e.x) - r, this.sy(e.y, 32 + z) - r, r * 2, r * 2);
      c.globalCompositeOperation = 'source-over';
    }
    if (e.kind === 'golem' && e.hp < e.maxHp) {
      const w = 44 * this.zoom;
      const x = this.sx(e.x) - w / 2;
      const y = this.sy(e.y, 104);
      c.fillStyle = 'rgba(2,8,10,.8)';
      c.fillRect(x - 1, y - 1, w + 2, 5);
      c.fillStyle = COLORS.danger;
      c.fillRect(x, y, w * Math.max(0, e.hp / e.maxHp), 3);
    }
  }

  private drawAir(world: World): void {
    const { c } = this;
    c.globalCompositeOperation = 'lighter';

    for (const b of world.bolts) {
      const color = b.hostile ? '#f05cff' : '#ffd98a';
      const x = this.sx(b.x);
      const y = this.sy(b.y, 26);
      if (b.hostile) {
        const r = (21 + 3 * Math.sin(this.clock * 20)) * this.zoom;
        c.drawImage(glow(color), x - r, y - r, r * 2, r * 2);
        c.drawImage(glow(COLORS.hostile), x - r * 0.7, y - r * 0.7, r * 1.4, r * 1.4);
      } else {
        const len = 0.036;
        c.strokeStyle = color;
        c.lineCap = 'round';
        c.lineWidth = 4 * this.zoom;
        c.globalAlpha = 0.5;
        c.beginPath();
        c.moveTo(this.sx(b.x - b.vx * len), this.sy(b.y - b.vy * len, 26));
        c.lineTo(x, y);
        c.stroke();
        c.globalAlpha = 1;
        const r = 9 * this.zoom;
        c.drawImage(glow(color), x - r, y - r, r * 2, r * 2);
      }
    }

    if (world.player.wispTime > 0) {
      for (let i = 0; i < world.wispCount; i++) {
        const w = world.wispPosition(i);
        const r = 19 * this.zoom;
        c.drawImage(glow(RUNES.wisps.color), this.sx(w.x) - r, this.sy(w.y, 24) - r, r * 2, r * 2);
      }
    }

    for (const s of world.stars) {
      const k = Math.max(0, s.t) / 0.65;
      const x = this.sx(s.x + k * 190);
      const y = this.sy(s.y, k * 520);
      const r = 34 * this.zoom;
      c.strokeStyle = RUNES.meteor.color;
      c.globalAlpha = 0.5;
      c.lineWidth = 10 * this.zoom;
      c.beginPath();
      c.moveTo(x + 52 * this.zoom, y - 142 * this.zoom);
      c.lineTo(x, y);
      c.stroke();
      c.globalAlpha = 1;
      c.drawImage(glow(RUNES.meteor.color), x - r, y - r, r * 2, r * 2);
    }

    for (const b of this.bolts) {
      const random = rng(b.seed + Math.floor(b.t * 30));
      const pts: { x: number; y: number }[] = [];
      for (let i = 1; i < b.points.length; i++) {
        const from = { x: this.sx(b.points[i - 1].x), y: this.sy(b.points[i - 1].y, 28) };
        const to = { x: this.sx(b.points[i].x), y: this.sy(b.points[i].y, 24) };
        for (let k = 0; k < 6; k++) {
          const j = k === 0 ? 0 : 15;
          pts.push({
            x: from.x + ((to.x - from.x) * k) / 6 + (random() - 0.5) * j,
            y: from.y + ((to.y - from.y) * k) / 6 + (random() - 0.5) * j,
          });
        }
        pts.push(to);
      }
      const jag = new Path2D();
      pts.forEach((q, i) => (i ? jag.lineTo(q.x, q.y) : jag.moveTo(q.x, q.y)));
      strokeLight(c, jag, RUNES.chain.color, 2.6 * this.zoom, 1 - b.t / 0.28);
    }

    for (const q of this.particles) {
      const k = q.life / q.total;
      const r = q.size * (0.4 + 0.6 * k) * this.zoom;
      c.globalAlpha = k;
      c.drawImage(glow(q.color), this.sx(q.x) - r, this.sy(q.y, q.z) - r, r * 2, r * 2);
    }

    // Fireflies drift past to give the dark some depth.
    for (let i = 0; i < 16; i++) {
      const span = 900;
      const x = this.camX + ((((i * 211 + this.clock * (9 + (i % 5) * 3) - this.camX * 0.25) % span) + span) % span) - span / 2;
      const y = this.camY + ((((i * 137 + Math.sin(this.clock * 0.5 + i) * 40 - this.camY * 0.25) % span) + span) % span) - span / 2;
      const r = (3 + (i % 3) * 1.6) * this.zoom;
      c.globalAlpha = 0.35 + 0.35 * Math.sin(this.clock * 1.7 + i * 2);
      c.drawImage(glow(i % 4 ? COLORS.soul : COLORS.gold), this.sx(x) - r, this.sy(y, 40) - r, r * 2, r * 2);
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';

    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const n of this.numbers) {
      const k = n.t / 0.7;
      c.globalAlpha = 1 - k ** 3;
      c.font = `600 ${(n.big ? 20 : 15) * Math.max(0.9, this.zoom)}px ${FONT}`;
      const x = this.sx(n.x);
      const y = this.sy(n.y, 52 + 34 * k);
      c.lineWidth = 3;
      c.strokeStyle = 'rgba(2,8,10,.85)';
      c.strokeText(n.text, x, y);
      c.fillStyle = n.big ? '#ffe9ad' : '#e9fff6';
      c.fillText(n.text, x, y);
    }
    c.globalAlpha = 1;
  }

  /** On the title screen, runes write themselves in the air around the mage. */
  private drawTitleRunes(): void {
    const { c } = this;
    const list = ['nova', 'chain', 'frost', 'ward', 'wisps'] as const;
    const shapes = ['circle', 'zigzag', 'caret', 'vee', 'infinity'] as const;
    const spread = Math.min(this.w * 0.36, 330);
    list.forEach((id, i) => {
      const cycle = 5.5;
      const t = (this.clock + i * (cycle / list.length)) % cycle;
      if (t > 3.6) return;
      const pts = fitShape(suggestedShape(shapes[i]), Math.min(92, this.h * 0.2));
      const shown = pts.slice(0, Math.max(2, Math.ceil(pts.length * Math.min(1, t / 1.1))));
      const side = [-0.95, 0.92, -0.48, 0.5, 0][i];
      const up = [0.02, -0.03, -0.17, -0.18, -0.27][i];
      c.save();
      c.translate(this.w / 2 + side * spread, this.h * (0.52 + up) - t * 5);
      const fade = t > 2.4 ? 1 - (t - 2.4) / 1.2 : 1;
      strokeLight(c, tracePath(shown), RUNES[id].color, 3.2, fade * (i === 4 ? 0 : 1));
      if (t < 1.1 && i !== 4) {
        const tip = shown[shown.length - 1];
        c.globalCompositeOperation = 'lighter';
        c.drawImage(glow(RUNES[id].color), tip.x - 16, tip.y - 16, 32, 32);
      }
      c.restore();
    });
  }

  // --- On top of the world --------------------------------------------------

  private drawFlares(real: number): void {
    this.flares = this.flares.filter((f) => (f.t += real) < f.total);
    for (const f of this.flares) {
      const k = f.t / f.total;
      strokeLight(this.c, f.path, f.color, f.dud ? 3 : 4 + 7 * k, (1 - k) * (f.dud ? 0.5 : 1));
    }
  }

  private drawControls(controls: Controls): void {
    const { c } = this;
    const { stick, stroke } = controls;
    if (stick) {
      c.globalAlpha = 0.55;
      c.strokeStyle = COLORS.mint;
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(stick.ox, stick.oy, 52, 0, Math.PI * 2);
      c.stroke();
      c.globalAlpha = 0.12;
      c.fillStyle = COLORS.mint;
      c.fill();
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = 0.9;
      c.drawImage(glow(COLORS.mint), stick.x - 34, stick.y - 34, 68, 68);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
    }
    if (stroke && stroke.points.length > 1) {
      strokeLight(c, tracePath(stroke.points), '#ffe2a0', 4);
      const tip = stroke.points[stroke.points.length - 1];
      c.globalCompositeOperation = 'lighter';
      c.drawImage(glow('#ffd98a'), tip.x - 22, tip.y - 22, 44, 44);
      c.globalCompositeOperation = 'source-over';
    }
  }

  private drawHud(world: World, state: FrameState, real: number): void {
    const { c, w } = this;
    const p = world.player;
    const stickLeft = state.controls.side === 'left';
    c.textBaseline = 'middle';

    // Soul light towards the next level runs along the very top.
    c.fillStyle = 'rgba(2,8,10,.7)';
    c.fillRect(0, 0, w, 5);
    c.fillStyle = COLORS.soul;
    c.fillRect(0, 0, w * Math.min(1, world.xp / world.xpNeeded), 5);

    // Health sits on the steering side, runes on the drawing side.
    const barW = Math.min(190, w * 0.36);
    const x = stickLeft ? 16 : w - 16 - barW - 56;
    const y = 18;
    c.fillStyle = 'rgba(2,8,10,.75)';
    c.fillRect(x - 2, y - 2, barW + 4, 16);
    const hp = Math.max(0, p.hp / p.maxHp);
    const g = c.createLinearGradient(x, 0, x + barW, 0);
    g.addColorStop(0, '#ff3d74');
    g.addColorStop(1, '#ff8a5c');
    c.fillStyle = g;
    c.fillRect(x, y, barW * hp, 12);
    c.font = `600 14px ${FONT}`;
    c.textAlign = 'left';
    c.fillStyle = COLORS.bone;
    this.label(`${Math.ceil(p.hp)} / ${p.maxHp}`, x, y + 25);
    c.textAlign = 'right';
    c.fillStyle = COLORS.soul;
    this.label(`Level ${world.level}`, x + barW, y + 25);

    c.textAlign = 'center';
    if (world.boss && world.boss.hp > 0) {
      const bw = Math.min(360, w - 32);
      const wide = w > 640;
      const by = wide ? 34 : 138;
      const bossW = wide ? Math.min(bw, w - 2 * (barW + 80)) : bw;
      c.fillStyle = 'rgba(2,8,10,.8)';
      c.fillRect(w / 2 - bossW / 2 - 2, by - 2, bossW + 4, 12);
      c.fillStyle = COLORS.hostile;
      c.fillRect(w / 2 - bossW / 2, by, bossW * Math.max(0, world.boss.hp / world.boss.maxHp), 8);
      c.font = `600 16px ${FONT}`;
      c.fillStyle = '#ffd0dc';
      this.label('The Hollow King', w / 2, by - 13);
    } else if (!world.calm) {
      const left = Math.max(0, BOSS_TIME - world.time);
      c.font = `600 22px ${FONT}`;
      c.fillStyle = COLORS.bone;
      const text = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
      this.label(text, w > 640 ? w / 2 : w * 0.66, 26);
    }

    // Each rune shows the player's own drawing, filling up as it recharges.
    const size = 44;
    const gap = 8;
    state.runes.forEach((rune, i) => {
      const cooldown = world.cooldowns[rune.id] ?? 0;
      const k = 1 - cooldown / world.cooldownOf(rune.id);
      if (cooldown > 0) this.ready.set(rune.id, 0);
      const since = (this.ready.get(rune.id) ?? 1) + real;
      if (cooldown <= 0) this.ready.set(rune.id, since);
      const nudge = this.nudges.get(rune.id) ?? 0;
      if (nudge > 0) this.nudges.set(rune.id, nudge - real);
      const off = nudge > 0 ? Math.sin(nudge * 60) * 5 : 0;
      const n = state.runes.length;
      const cx = (stickLeft ? w - 16 - size / 2 - (n - 1 - i) * (size + gap) : 16 + size / 2 + i * (size + gap)) + off;
      const cy = 84;
      const color = RUNES[rune.id].color;
      c.fillStyle = 'rgba(3,12,15,.72)';
      c.beginPath();
      c.arc(cx, cy, size / 2, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = 'rgba(157,255,228,.18)';
      c.lineWidth = 2;
      c.stroke();
      c.strokeStyle = nudge > 0 ? COLORS.hostile : color;
      c.lineWidth = cooldown > 0 ? 2.5 : 2;
      c.beginPath();
      c.arc(cx, cy, size / 2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k);
      c.stroke();
      if (cooldown <= 0 && since < 0.4) {
        c.globalAlpha = 1 - since / 0.4;
        c.beginPath();
        c.arc(cx, cy, size / 2 + since * 26, 0, Math.PI * 2);
        c.stroke();
        c.globalAlpha = 1;
      }
      c.save();
      c.translate(cx, cy);
      strokeLight(c, this.iconPath(rune.shape, size * 0.48), color, 1.6, cooldown > 0 ? 0.3 : 1);
      c.restore();
    });
  }

  /** Text with a dark edge, readable over anything. */
  private label(text: string, x: number, y: number): void {
    const { c } = this;
    c.lineJoin = 'round';
    c.lineWidth = 4;
    c.strokeStyle = 'rgba(2,8,10,.85)';
    c.strokeText(text, x, y);
    c.fillText(text, x, y);
  }

  private readonly icons = new WeakMap<Shape, Path2D>();
  private iconPath(shape: Shape, size: number): Path2D {
    let p = this.icons.get(shape);
    if (!p) this.icons.set(shape, (p = tracePath(fitShape(shape, size))));
    return p;
  }
}
