import { WebGLRenderer } from 'three';
import { Caster } from '../gestures/caster';
import { Runebook } from '../gestures/runebook';
import { Controls } from '../input/controls';
import { buildCourse, YARD } from '../motion/course';
import { Pilot } from '../motion/pilot';
import { Rig } from '../motion/rig';
import { Runner, STEP, type Command, type MotionEvent, type Trick, type Wish } from '../motion/runner';
import { drawRuneIcon } from '../render/strokes';
import { BindScreen } from '../ui/bind';
import { $, el } from '../ui/dom';
import { ChaseCamera } from '../view/camera';
import { Effects } from '../view/effects';
import { Figure } from '../view/figure';
import { Stage } from '../view/stage';
import { Menu } from './menu';
import { KEYS, MOVE_INFO } from './moves';
import { Overlay } from './overlay';
import { ParkourSound } from './sound';
import { load, store } from './store';

const TRICK_NAMES: Partial<Record<Trick, string>> = {
  flip: 'Flip',
  dashjump: 'Dash leap',
  longjump: 'Slide leap',
  dive: 'Dive',
  roll: 'Roll',
  vault: 'Vault',
  wallrun: 'Wall run',
  walljump: 'Wall kick',
  mantle: 'Pull-up',
  lantern: 'Drone hit',
};

const SHARPEST = (): number => Math.min(2, devicePixelRatio || 1);
const clock = (s: number): string => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

class Sandbox {
  private readonly save = load();
  private readonly level = buildCourse();
  private readonly runner = new Runner(this.level, this.save.feel);
  private readonly rig = new Rig(this.runner);
  private readonly figure = new Figure(this.rig, this.runner);
  private readonly stage = new Stage(this.level, true);
  private readonly effects = new Effects();
  private readonly chase = new ChaseCamera();
  private readonly renderer: WebGLRenderer;
  private readonly controls = new Controls($('touch'));
  private readonly caster = new Caster<Command>();
  private readonly book = new Runebook<Command>(this.save.moves, MOVE_INFO);
  private readonly overlay = new Overlay($<HTMLCanvasElement>('overlay'));
  private readonly sound = new ParkourSound();
  private readonly bind = new BindScreen<Command>(
    this.book,
    () => this.sound.bound(),
    () => this.sound.fizzle(),
  );
  private readonly menu: Menu;

  /** Someone else is at the controls: the demo behind the first screen, or "Watch a run". */
  private pilot: Pilot | null = null;
  private attract = true;
  private paused = false;
  private slow = false;

  private last = 0;
  private spare = 0;
  private freeze = 0;
  private scale = 1;
  private readonly was = { x: 0, y: 0, z: 0 };
  private clockOn = false;
  private time = 0;
  private falls = 0;
  private chain: string[] = [];
  private chainWait = 0;
  private hintLeft = 0;
  private motesAt = 0;
  private streak = 0;
  // Picture quality. The first frames are always slow, so they don't count.
  private ratio = SHARPEST();
  private frames = -40;
  private slowness = 0;
  private lastAverage = Infinity;
  private noGain = 0;
  private steady = false;

  constructor() {
    this.renderer = new WebGLRenderer({ canvas: $<HTMLCanvasElement>('stage'), antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.stage.scene.add(this.figure.group, this.effects.group);
    this.chase.view = this.save.view;
    this.chase.distance = this.save.distance;
    this.controls.side = this.save.stick;
    this.sound.enabled = this.save.sound;
    this.learn();

    this.controls.onStroke = (stroke) => {
      const { casts, fizzled } = this.caster.finish(stroke, performance.now() / 1000);
      for (const c of casts) this.cast(c.id, c.points);
      if (fizzled) {
        this.overlay.pop(stroke.points, '#ff6f97');
        this.sound.fizzle();
      }
    };
    this.controls.onKey = (key) => {
      if (KEYS[key]) this.runner.press(KEYS[key]);
      if (key === 'r') this.restart(0);
      if (key === 'escape') this.openMenu();
    };

    this.menu = new Menu(this.save, this.book, this.caster, {
      close: () => this.closeMenu(),
      restart: (gate) => {
        this.closeMenu();
        this.restart(gate);
      },
      watch: () => {
        this.closeMenu();
        this.watch();
      },
      redraw: async (id) => {
        document.body.classList.add('drawing');
        await this.bind.open(id);
        document.body.classList.remove('drawing');
        this.learn();
        store(this.save);
      },
      changed: () => {
        this.chase.view = this.save.view;
        this.chase.distance = this.save.distance;
        this.controls.side = this.save.stick;
        this.sound.enabled = this.save.sound;
        this.learn();
        store(this.save);
      },
      slow: (on) => (this.slow = on),
      tap: () => this.sound.tap(),
    });

    $('open-menu').onclick = () => this.openMenu();
    $('start').onclick = () => this.play();
    $('again').onclick = () => this.restart(0);
    $('stop-watching').onclick = () => this.play();
    addEventListener('pointerdown', () => this.sound.unlock(), { passive: true });
    addEventListener('keydown', () => this.sound.unlock());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !this.attract && !this.pilot && !this.paused) this.openMenu();
    });

    this.drawIntro();
    for (const b of $('intro-stick').querySelectorAll('button')) {
      b.onclick = () => {
        this.save.stick = this.controls.side = b.dataset.value as 'left' | 'right';
        store(this.save);
        this.sound.tap();
        this.showSide();
      };
    }
    this.showSide();
    this.pilot = new Pilot(this.runner);
    this.settle();
    requestAnimationFrame(this.frame);
  }

  private learn(): void {
    this.caster.learn(this.book.known(['jump', 'dash', 'slide']));
  }

  private showSide(): void {
    const { stick } = this.save;
    for (const b of $('intro-stick').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.value === stick));
    $('intro-text').textContent = `Steer with your ${stick} thumb. Draw moves with your ${stick === 'left' ? 'right' : 'left'}.`;
  }

  private drawIntro(): void {
    const list = $('intro-moves');
    list.replaceChildren(
      ...(['jump', 'dash', 'slide'] as const).map((id) => {
        const icon = el('canvas');
        drawRuneIcon(icon, this.book.shape(id), MOVE_INFO[id].color, 56);
        return el('li', {}, icon, el('b', { textContent: MOVE_INFO[id].name }));
      }),
    );
  }

  // --- Starting and stopping ----------------------------------------------------------

  private play(): void {
    this.attract = false;
    this.pilot = null;
    $('intro').hidden = true;
    $('watching').hidden = true;
    $('hud').hidden = false;
    (document.activeElement as HTMLElement | null)?.blur();
    this.controls.enabled = true;
    this.restart(0);
  }

  private watch(): void {
    this.restart(0);
    this.pilot = new Pilot(this.runner);
    this.controls.enabled = false;
    this.controls.release();
    $('watching').hidden = false;
    $('hint').hidden = true;
  }

  /** Back to the start of a section; -1 is the free yard. */
  private restart(gate: number): void {
    if (this.pilot && !this.attract) {
      this.pilot = null;
      $('watching').hidden = true;
      this.controls.enabled = true;
    }
    for (const m of this.level.motes) m.taken = false;
    for (const l of this.level.lanterns) l.out = 0;
    this.runner.motes = 0;
    this.runner.flow = 0;
    if (gate < 0) this.runner.place(0, YARD);
    else this.runner.place(gate);
    this.time = this.falls = 0;
    this.clockOn = gate === 0;
    this.motesAt = 0;
    this.chain = [];
    $('again').hidden = true;
    this.settle();
    this.showHint(gate);
  }

  /** Everything that follows the runner jumps to where they are now. */
  private settle(): void {
    Object.assign(this.was, { x: this.runner.x, y: this.runner.y, z: this.runner.z });
    this.rig.reset();
    this.figure.reset();
    this.chase.snap(this.runner);
  }

  private openMenu(): void {
    if (this.attract || this.paused) return;
    this.paused = true;
    this.controls.enabled = false;
    this.controls.release();
    this.menu.open();
    document.body.classList.add('paused');
  }

  private closeMenu(): void {
    this.paused = false;
    this.menu.close();
    document.body.classList.remove('paused');
    (document.activeElement as HTMLElement | null)?.blur();
    this.controls.enabled = !this.pilot;
  }

  // --- Words on screen ------------------------------------------------------------------

  private showHint(gate: number): void {
    const text = this.level.gates[gate]?.hint;
    const box = $('hint');
    if (!text || this.pilot) {
      box.hidden = true;
      return;
    }
    box.replaceChildren(
      ...text.split(/(\{\w+\})/).map((part) => {
        const id = part.match(/^\{(\w+)\}$/)?.[1] as Command | undefined;
        if (!id) return part;
        const icon = el('canvas');
        drawRuneIcon(icon, this.book.shape(id), MOVE_INFO[id].color, 30);
        const word = el('b', { textContent: MOVE_INFO[id].name });
        word.style.color = MOVE_INFO[id].color;
        return el('span', {}, word, icon);
      }),
    );
    box.hidden = false;
    this.hintLeft = 7;
  }

  private showTrick(name: string): void {
    if (this.chainWait <= 0) this.chain = [];
    this.chain.push(name);
    this.chainWait = 1.6;
    const n = $('trick');
    n.replaceChildren(el('b', { textContent: name }));
    if (this.chain.length > 1) n.append(el('i', { textContent: `${this.chain.length} in a row` }));
    n.classList.remove('pop');
    void n.offsetWidth;
    n.classList.add('pop');
  }

  private finish(): void {
    this.clockOn = false;
    const best = this.save.best;
    const record = !this.pilot && (!best || this.time < best);
    if (record) {
      this.save.best = this.time;
      store(this.save);
    }
    if (this.pilot) return;
    const box = $('hint');
    const falls = this.falls ? `${this.falls} ${this.falls === 1 ? 'fall' : 'falls'}` : 'no falls';
    box.replaceChildren(
      el('b', { textContent: `Finished in ${clock(this.time)}` }),
      `. ${record ? 'Your best yet' : `Best ${clock(best)}`}, ${falls}, ${this.runner.motes} of ${this.level.motes.length} lights.`,
    );
    box.hidden = false;
    this.hintLeft = 60;
    $('again').hidden = false;
  }

  // --- Moves ------------------------------------------------------------------------------

  private cast(id: Command, points: { x: number; y: number }[]): void {
    this.runner.press(id);
    this.overlay.pop(points, MOVE_INFO[id].color);
  }

  private wish(): Wish {
    if (this.pilot) return this.pilot.steer();
    const m = this.controls.move;
    // The stick points away from the camera when pushed up.
    const yaw = this.chase.facing;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const hold = (!!this.controls.stroke && this.lastCast === 'jump') || this.controls.held(' ');
    return { x: -m.y * fx - m.x * fz, z: -m.y * fz + m.x * fx, hold };
  }
  private lastCast: Command | null = null;

  private react(e: MotionEvent): void {
    const r = this.runner;
    const { effects: fx, sound, chase } = this;
    const loud = !this.attract;
    switch (e.type) {
      case 'trick': {
        if (loud) sound.trick(e.trick);
        const name = TRICK_NAMES[e.trick];
        if (name && loud) this.showTrick(name);
        const n = Math.hypot(r.vx, r.vz) || 1;
        switch (e.trick) {
          case 'jump':
            fx.dust(r.x, r.y, r.z, 7, 2.4);
            break;
          case 'flip':
            fx.ring(r.x, r.y + 0.1, r.z, 0, 1, 0, 1.3, '#5ff0ff');
            break;
          case 'dash':
            fx.ring(r.x, r.y + 0.9, r.z, r.vx || Math.sin(r.yaw), 0, r.vz || Math.cos(r.yaw), 1.7, '#5ff0ff');
            fx.dust(r.x, r.y, r.z, 10, 4);
            chase.kick(1);
            this.freeze = 0.025;
            break;
          case 'longjump':
          case 'dashjump':
            fx.ring(r.x, r.y + 0.1, r.z, r.vx / n, 0.9, r.vz / n, 2, '#ffd79a');
            fx.dust(r.x, r.y, r.z, 14, 4);
            chase.kick(0.9);
            break;
          case 'walljump':
            fx.ring(r.x - r.wallX * 0.3, r.y + 0.7, r.z - r.wallZ * 0.3, r.wallX, 0, r.wallZ, 1.5, '#a479ff');
            fx.dust(r.x, r.y + 0.6, r.z, 8, 3);
            chase.jolt(0.22);
            break;
          case 'vault':
            fx.dust(r.path.edgeX, r.path.edgeY, r.path.edgeZ, 6, 2);
            chase.kick(0.35);
            break;
          case 'roll':
            fx.dust(r.x, r.y, r.z, 16, 4.5, r.vx * 0.3, r.vz * 0.3);
            break;
          case 'dive':
            chase.kick(0.5);
            break;
        }
        break;
      }
      case 'land': {
        const k = Math.min(1, e.impact / 24);
        if (loud) sound.land(e.impact);
        fx.dust(r.x, r.y, r.z, Math.round(4 + 16 * k), 1.5 + 4 * k);
        if (e.impact > 15) {
          fx.ring(r.x, r.y + 0.05, r.z, 0, 1, 0, 1 + 1.8 * k, '#f6fff0');
          chase.jolt(k * 0.8);
          if (loud) navigator.vibrate?.(18);
        }
        break;
      }
      case 'skid':
        if (loud) sound.skid();
        break;
      case 'shatter':
        this.stage.flash(e.x, e.z);
        fx.sparks(e.x, e.y, e.z, 34, 11, '#ffc873');
        fx.ring(e.x, e.y, e.z, r.vx, 0, r.vz, 3, '#ffb24a', 0.5);
        chase.jolt(0.4);
        chase.kick(0.8);
        this.freeze = 0.06;
        if (loud) navigator.vibrate?.(25);
        break;
      case 'mote':
        this.streak = this.time - this.motesAt < 0.7 ? this.streak + 1 : 0;
        this.motesAt = this.time;
        if (loud) sound.mote(this.streak);
        fx.sparks(e.x, e.y, e.z, 5, 3, '#ffe08a');
        break;
      case 'fell':
        this.falls++;
        if (loud) sound.fell();
        break;
      case 'respawn':
        this.settle();
        fx.ring(r.x, r.y + 0.1, r.z, 0, 1, 0, 2, '#5ff0ff');
        break;
      case 'gate': {
        const last = e.index === this.level.gates.length - 1;
        const g = this.level.gates[e.index];
        fx.ring(g.x, g.y + 0.1, g.z, 0, 1, 0, last ? 6 : 3, last ? '#ffe08a' : '#5ff0ff', 0.6);
        if (loud) sound.gate(last);
        if (last && this.clockOn) this.finish();
        else if (loud) this.showHint(e.index);
        break;
      }
    }
  }

  // --- Every frame ------------------------------------------------------------------------------

  private readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const real = Math.min(0.05, (now - this.last) / 1000 || 0);
    this.last = now;
    this.adapt(real);
    const r = this.runner;

    const stroke = this.controls.stroke;
    if (stroke) {
      for (const c of this.caster.update(stroke, now / 1000)) {
        this.lastCast = c.id;
        this.cast(c.id, c.points);
      }
    } else this.lastCast = null;

    let dt = 0;
    if (!this.paused) {
      // Time gives way while a longer shape is being drawn, so any shape is usable in mid-air.
      const thinking = !!stroke && now - stroke.started > 170 && this.caster.pending(stroke) > 46;
      const want = (this.slow ? 0.3 : 1) * (thinking ? 0.35 : 1);
      this.scale += (want - this.scale) * (1 - Math.exp(-20 * real));
      this.freeze -= real;
      dt = real * (this.freeze > 0 ? 0.08 : this.scale);
    }
    this.spare += dt;
    while (this.spare >= STEP) {
      this.spare -= STEP;
      Object.assign(this.was, { x: r.x, y: r.y, z: r.z });
      r.step(this.wish());
      this.rig.update();
      if (this.rig.step && (r.mode === 'ground' || r.mode === 'wallrun' || r.mode === 'climb')) this.footfall();
      for (const e of r.events.splice(0)) this.react(e);
      if (this.clockOn) this.time += STEP;
    }
    if (this.pilot?.done && r.mode === 'ground') {
      if (this.attract) {
        this.restart(0);
        this.pilot = new Pilot(r);
      } else {
        this.pilot = null;
        this.openMenu();
        $('watching').hidden = true;
      }
    }

    const k = this.spare / STEP;
    const x = this.was.x + (r.x - this.was.x) * k;
    const y = this.was.y + (r.y - this.was.y) * k;
    const z = this.was.z + (r.z - this.was.z) * k;
    const canvas = this.renderer.domElement;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight || 1;
    const size = `${w}x${h}@${this.ratio}`;
    if (this.size !== size) {
      this.size = size;
      this.renderer.setPixelRatio(this.ratio);
      this.renderer.setSize(w, h, false);
    }
    this.chase.update(dt, r, this.level, x, y, z, w / h);
    const { camera } = this.chase;
    this.rig.solve(x, y, z);
    this.trailDust(dt);
    this.figure.update(dt, camera.position);
    this.effects.update(dt, r, camera);
    this.stage.update(dt, r, camera.position, x, y, z);
    this.renderer.render(this.stage.scene, camera);
    this.overlay.draw(this.controls, real);
    this.words(dt);
  };
  private size = '';

  private footfall(): void {
    const r = this.runner;
    const wall = r.mode !== 'ground';
    if (!this.attract) {
      if (wall) this.sound.wallStep();
      else this.sound.step(Math.min(1, r.speed / 14));
    }
    const foot = this.rig.joints[this.rig.step === 'L' ? 'footL' : 'footR'];
    if (r.speed > 8 || wall) this.effects.dust(foot.x, wall ? foot.y : r.y, foot.z, wall ? 3 : 2, 1.2);
  }

  private dustWait = 0;
  private trailDust(dt: number): void {
    const r = this.runner;
    this.dustWait -= dt;
    if (this.dustWait > 0 || dt === 0) return;
    if (r.mode === 'slide' || r.skidding) {
      this.dustWait = 0.02;
      this.effects.dust(r.x, r.y, r.z, 2, 1.8, r.vx * 0.35, r.vz * 0.35);
    } else if (r.mode === 'climb' && r.vy < 0) {
      this.dustWait = 0.05;
      this.effects.dust(r.x - r.wallX * 0.3, r.y + 0.4, r.z - r.wallZ * 0.3, 1, 1);
    }
  }

  private shown = { time: '', motes: -1, flow: -1 };
  private words(dt: number): void {
    if (this.attract) return;
    const time = clock(this.time);
    if (time !== this.shown.time) $('time').textContent = this.shown.time = time;
    if (this.runner.motes !== this.shown.motes) $('motes').textContent = String((this.shown.motes = this.runner.motes));
    const flow = Math.round(this.runner.flow * 50) / 50;
    if (flow !== this.shown.flow) {
      this.shown.flow = flow;
      $('flow').style.setProperty('--flow', String(flow));
    }
    this.chainWait -= dt;
    this.hintLeft -= dt;
    if (this.hintLeft < 0 && !$('hint').hidden) $('hint').hidden = true;
  }

  /**
   * Give up sharpness, then shadows, before giving up smoothness. If that
   * doesn't help, the screen itself is slow (battery savers cap it at 30 a
   * second), so put everything back and leave it alone.
   */
  private adapt(real: number): void {
    if (this.paused || document.hidden || this.steady) return;
    if (++this.frames <= 0) return;
    this.slowness += real;
    if (this.frames < 50) return;
    const average = this.slowness / this.frames;
    this.frames = this.slowness = 0;
    if (average < 0.0195) {
      this.lastAverage = Infinity;
      return;
    }
    this.noGain = average > this.lastAverage * 0.93 ? this.noGain + 1 : 0;
    this.lastAverage = average;
    if (this.noGain >= 2) {
      this.ratio = SHARPEST();
      this.stage.shadows = true;
      this.steady = true;
    } else if (this.ratio > 1) this.ratio = Math.max(1, this.ratio - 0.34);
    else if (this.stage.shadows) this.stage.shadows = false;
    else if (this.ratio > 0.7) this.ratio = 0.7;
    else this.steady = true;
  }
}

try {
  const sandbox = new Sandbox();
  if (import.meta.env.DEV) Object.assign(window, { sandbox });
} catch (error) {
  console.error(error);
  $('intro').hidden = true;
  $('broken').hidden = false;
}
