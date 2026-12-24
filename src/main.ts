import { Sound } from './audio';
import { CORE_RUNES, RUNE_IDS, RUNES, type RuneId } from './game/runes';
import { embersEarned } from './game/sanctum';
import { World } from './game/world';
import { recognize, toShape } from './gestures/recognizer';
import { Runebook } from './gestures/runebook';
import { Controls, type Stroke } from './input/controls';
import { Renderer } from './render/renderer';
import { drawRuneIcon } from './render/strokes';
import { loadSave, storeSave } from './save';
import { BindScreen } from './ui/bind';
import { $ } from './ui/dom';
import { Screens } from './ui/screens';

/** While a rune is being drawn, the world slows to this fraction of its speed. */
const DRAW_SLOWDOWN = 0.25;
/** Flicks are over before the slowdown starts, so dashing never drags. */
const SLOW_AFTER = 0.14;
/** Holding a stroke forever is not a pause button. */
const SLOW_LIMIT = 2.4;
/** A rune drawn this long before it is ready is cast the moment it is. */
const EARLY_CAST = 0.35;

type Mode = 'title' | 'play' | 'menu' | 'ending';
type Lesson = 'move' | 'dash' | 'jump';

class Game {
  private readonly save = loadSave();
  private readonly book = new Runebook(this.save.runes, RUNES);
  private readonly sound = new Sound();
  private readonly renderer = new Renderer($<HTMLCanvasElement>('stage'));
  private readonly controls = new Controls($('touch'));
  private readonly bind = new BindScreen(
    this.book,
    () => {
      storeSave(this.save);
      this.sound.bound();
      this.buzz(25);
    },
    () => this.sound.fizzle(),
  );
  private readonly screens = new Screens(
    this.save,
    this.book,
    () => this.sound.tap(),
    (id) => this.bind.open(id),
    () => this.applySettings(),
  );

  private mode: Mode = 'title';
  private world = this.idleWorld();
  private speed = 1;
  private last = 0;
  private early: { id: RuneId; until: number } | null = null;
  private lesson: Lesson | null = null;
  private walked = 0;
  private hintTimer = 0;
  private endingFor = 0;

  constructor() {
    this.applySettings();
    this.controls.onStroke = (stroke) => this.drawn(stroke);
    this.controls.onKey = (key) => this.key(key);
    addEventListener('pointerdown', () => this.sound.unlock(), { capture: true });
    addEventListener('pointerup', () => this.sound.unlock(), { capture: true });
    addEventListener('keydown', () => this.sound.unlock(), { capture: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
    });
    $('pause').onclick = () => {
      this.sound.tap();
      this.pause();
    };
    for (const button of document.querySelectorAll<HTMLElement>('[data-go]')) {
      button.onclick = () => {
        this.sound.tap();
        this.go(button.dataset.go!);
      };
    }
    this.screens.show('title');
    requestAnimationFrame(this.frame);
  }

  private applySettings(): void {
    this.controls.side = this.save.settings.stick;
    this.sound.enabled = this.save.settings.sound;
  }

  private buzz(ms: number): void {
    if (this.save.settings.buzz) navigator.vibrate?.(ms);
  }

  private idleWorld(): World {
    const world = new World(4);
    world.calm = true;
    return world;
  }

  private get owned(): RuneId[] {
    return RUNE_IDS.filter((id) => this.world.runes[id]);
  }

  // --- Getting around ------------------------------------------------------

  private go(where: string): void {
    switch (where) {
      case 'play':
        void this.begin();
        break;
      case 'resume':
        this.play();
        break;
      case 'quit':
        this.finish();
        break;
      case 'title':
        this.mode = 'title';
        this.world = this.idleWorld();
        this.renderer.reset();
        this.screens.show('title');
        break;
      case 'runes':
      case 'sanctum':
      case 'settings':
        this.mode = 'title';
        this.world = this.idleWorld();
        this.renderer.reset();
        this.screens.show(where);
        break;
    }
  }

  private async begin(): Promise<void> {
    this.mode = 'menu';
    this.screens.show(null);
    this.world = new World(Math.floor(Math.random() * 2 ** 31), this.save.boons);
    this.renderer.reset();
    for (const id of CORE_RUNES) if (!this.book.has(id)) await this.bind.open(id);
    this.lesson = null;
    if (!this.save.taught.includes('basics')) {
      this.world.calm = true;
      this.walked = 0;
      this.teach('move');
    }
    this.play();
  }

  private play(): void {
    this.screens.show(null);
    this.mode = 'play';
    this.controls.enabled = true;
    // Ease back in, so nobody is hit in the first moment after a menu.
    this.speed = 0.1;
    this.world.player.grace = Math.max(this.world.player.grace, 0.6);
    $('pause').hidden = false;
    $('hint').hidden = this.hintTimer <= 0;
  }

  private leavePlay(mode: Mode): void {
    this.mode = mode;
    this.controls.enabled = false;
    this.controls.release();
    this.early = null;
    $('pause').hidden = true;
    $('hint').hidden = true;
  }

  private pause(): void {
    if (this.mode !== 'play') return;
    this.leavePlay('menu');
    this.screens.pause(this.owned);
  }

  private finish(): void {
    this.leavePlay('menu');
    this.hint(null);
    const { world, save } = this;
    const won = world.over === 'won';
    const embers = embersEarned(world.time, world.kills, won, save.boons);
    const record = world.time > save.best && save.runs > 0;
    save.embers += embers;
    save.runs++;
    save.best = Math.max(save.best, world.time);
    if (won) save.wins++;
    storeSave(save);
    this.screens.result(world, embers, record);
  }

  /** Spend waiting level-ups, drawing a shape for any rune met for the first time. */
  private async levelUp(): Promise<void> {
    const { world } = this;
    this.leavePlay('menu');
    while (world.choices > 0) {
      const offers = world.offers();
      if (!offers.length) {
        world.choices = 0;
        break;
      }
      const pick = await this.screens.choose(offers, world.level);
      world.take(pick);
      if (pick.kind === 'rune' && !this.book.has(pick.id)) await this.bind.open(pick.id);
    }
    this.play();
  }

  // --- Lessons ---------------------------------------------------------------

  private hint(text: string | null, rune?: RuneId, seconds = Infinity): void {
    $('hint').hidden = !text;
    this.hintTimer = text ? seconds : 0;
    if (!text) return;
    $('hint-text').textContent = text;
    const icon = $<HTMLCanvasElement>('hint-rune');
    icon.hidden = !rune;
    if (rune) drawRuneIcon(icon, this.book.shape(rune), RUNES[rune].color, 48);
  }

  private teach(lesson: Lesson): void {
    this.lesson = lesson;
    const thumb = this.save.settings.stick;
    const other = thumb === 'left' ? 'right' : 'left';
    if (lesson === 'move') this.hint(`Slide your ${thumb} thumb to walk`);
    if (lesson === 'dash') this.hint(`Now draw your Dash rune with your ${other} thumb`, 'dash');
    if (lesson === 'jump') this.hint('And your Jump rune', 'jump');
  }

  private learned(lesson: Lesson): void {
    if (this.lesson !== lesson) return;
    if (lesson === 'move') return this.teach('dash');
    if (lesson === 'dash') return this.teach('jump');
    this.lesson = null;
    this.save.taught.push('basics');
    storeSave(this.save);
    this.world.calm = false;
    this.world.time = 0;
    this.hint('They are coming. Sparks fly on their own, so keep moving.', undefined, 4.5);
  }

  /** Teach a trick the first time it is needed. */
  private once(name: string, text: string, rune: RuneId): void {
    if (this.save.taught.includes(name)) return;
    this.save.taught.push(name);
    storeSave(this.save);
    this.hint(text, rune, 4);
  }

  // --- Runes -----------------------------------------------------------------

  private drawn(stroke: Stroke): void {
    if (this.mode !== 'play') return;
    const match = recognize(toShape(stroke.points), this.book.known(this.owned));
    if (!match) {
      // A stray touch isn't a failed rune, so it stays quiet.
      if (stroke.length > 30) {
        this.renderer.flare(stroke, null);
        this.sound.fizzle();
      }
      return;
    }
    const cast = this.cast(match.id);
    this.renderer.flare(stroke, cast ? RUNES[match.id].color : null);
  }

  private cast(id: RuneId): boolean {
    const { world } = this;
    const result = world.cast(id);
    if (result === 'cast') {
      this.sound.cast(id);
      this.buzz(12);
      if (id === 'dash' || id === 'jump') this.learned(id);
      return true;
    }
    if (result === 'recharging') {
      if ((world.cooldowns[id] ?? 0) <= EARLY_CAST) {
        this.early = { id, until: world.time + EARLY_CAST + 0.05 };
        return true;
      }
      this.renderer.nudge(id);
      this.sound.fizzle();
    }
    return false;
  }

  private key(key: string): void {
    if (this.mode !== 'play') return;
    if (key === 'escape' || key === 'p') return this.pause();
    if (key === ' ') this.cast('jump');
    if (key === 'shift') this.cast('dash');
    const found = this.owned.filter((id) => !CORE_RUNES.includes(id));
    const rune = found[Number(key) - 1];
    if (rune) this.cast(rune);
  }

  // --- Every frame -------------------------------------------------------------

  private readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const real = Math.min(0.05, (now - this.last) / 1000 || 0);
    this.last = now;
    const { world, controls } = this;

    let target = 1;
    const { stroke } = controls;
    if (stroke) {
      const held = (now - stroke.started) / 1000;
      if (stroke.length > 34 && held > SLOW_AFTER && held < SLOW_LIMIT) target = DRAW_SLOWDOWN;
    }
    if (this.mode === 'ending') target = 0.3;
    this.speed += (target - this.speed) * Math.min(1, real * (target < this.speed ? 16 : 8));

    let dt = 0;
    if (this.mode === 'play') {
      dt = real * this.speed;
      world.update(dt, controls.move);
      this.hear();
      if (this.early && (world.cooldowns[this.early.id] ?? 0) <= 0) {
        const { id, until } = this.early;
        this.early = null;
        if (world.time <= until) this.cast(id);
      }
      if (this.lesson === 'move' && world.player.moving && (this.walked += dt) > 0.7) this.learned('move');
      if (this.hintTimer > 0 && (this.hintTimer -= real) <= 0) this.hint(null);
      if (world.over) {
        this.leavePlay('ending');
        this.endingFor = world.over === 'won' ? 2 : 1.3;
      } else if (world.choices > 0) {
        void this.levelUp();
      }
    } else if (this.mode === 'ending') {
      dt = real * this.speed;
      if ((this.endingFor -= real) <= 0) this.finish();
    } else if (this.mode === 'title') {
      dt = real;
    }

    this.renderer.draw(world, dt, real, {
      mode: this.mode === 'title' ? 'title' : 'play',
      controls,
      runes: this.owned.map((id) => ({ id, shape: this.book.shape(id) })),
      hud: this.mode === 'play' || this.mode === 'ending',
      slow: this.mode === 'play' && stroke ? 1 - this.speed : 0,
    });
  };

  /** Turn what happened in the world into sound, light and hints. */
  private hear(): void {
    const { world, sound, renderer } = this;
    for (const e of world.events) {
      renderer.handle(e, world, (id) => this.book.shape(id));
      switch (e.type) {
        case 'spark':
          sound.spark();
          break;
        case 'hit':
          sound.hit();
          break;
        case 'kill':
          sound.kill();
          break;
        case 'orb':
          sound.orb();
          break;
        case 'level':
          sound.level();
          break;
        case 'hurt':
          sound.hurt();
          this.buzz(45);
          break;
        case 'blocked':
          sound.blocked();
          break;
        case 'hex':
          sound.hex();
          break;
        case 'land':
        case 'slam':
        case 'impact':
          sound.slam();
          break;
        case 'fell':
          this.hint('Land clear of the wells', undefined, 2.5);
          break;
        case 'windup':
          sound.windup();
          if (e.kind === 'golem') this.once('wave', 'Jump over the wave', 'jump');
          if (e.kind === 'hexer') this.once('bolt', 'Dash straight through its magic', 'dash');
          break;
        case 'boss':
          sound.boss();
          this.hint('The Hollow King has come', undefined, 3.5);
          break;
        case 'revive':
          sound.level();
          this.hint('The phoenix lifts you up', undefined, 2.5);
          break;
        case 'end':
          sound.end(e.won);
          this.buzz(120);
          break;
      }
    }
    world.events.length = 0;
  }
}

const start = (): void => {
  const game = new Game();
  // For poking at a run from the console or a test; not in the built game.
  if (import.meta.env.DEV) Object.assign(window, { game });
};
// Numbers and names on the canvas need their font ready before the first frame.
void Promise.race([document.fonts.load('600 16px Grenze'), new Promise((done) => setTimeout(done, 1200))]).then(start, start);
