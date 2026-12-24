import { toShape, type Shape } from '../gestures/recognizer';
import type { Runebook } from '../gestures/runebook';
import { fitShape, strokeLight, tracePath } from '../render/strokes';
import { $ } from './dom';
import { Pad } from './pad';

/** The heart of the game: the player invents the shape that casts a rune. */
export class BindScreen<Id extends string> {
  private readonly pad = new Pad($<HTMLCanvasElement>('bind-pad'));
  private id!: Id;
  private first: Shape | null = null;
  private suggestion!: Shape;
  private finish: ((bound: boolean) => void) | null = null;
  private done = 0;

  constructor(
    private readonly book: Runebook<Id>,
    private readonly onBound: () => void,
    private readonly onMiss: () => void,
  ) {
    this.pad.under = (c, w, h, time) => this.drawGuide(c, w, h, time);
    this.pad.onStroke = (points) => {
      if (this.finish && !this.done) this.judge(toShape(points));
    };
    $('bind-suggest').onclick = () => {
      if (this.finish && !this.done) this.accept([this.suggestion]);
    };
    $('bind-cancel').onclick = () => this.close(false);
  }

  /** Ask for a rune's shape. Resolves true once one is chosen. */
  open(id: Id): Promise<boolean> {
    this.id = id;
    this.first = null;
    this.done = 0;
    this.suggestion = this.book.suggestion(id);
    $('bind-title').textContent = `Draw a shape for ${this.book.info[id].name}`;
    $('bind-blurb').textContent = this.book.info[id].blurb;
    $('bind-cancel').hidden = !this.book.has(id);
    this.say('Draw any shape you like in one stroke, or trace this one.');
    $('bind').hidden = false;
    this.pad.start();
    return new Promise((resolve) => (this.finish = resolve));
  }

  private say(text: string): void {
    $('bind-status').textContent = text;
  }

  private judge(shape: Shape): void {
    if (this.first) {
      if (this.book.matches(this.first, shape)) {
        this.accept([this.first, shape]);
      } else {
        this.first = null;
        this.pad.color = '#ff6f97';
        this.onMiss();
        this.say('Those two looked different. Start over with one you can repeat.');
      }
      return;
    }
    const clash = this.book.conflict(shape, this.id);
    if (clash) {
      this.pad.color = '#ff6f97';
      this.onMiss();
      this.say(`Too close to your ${this.book.info[clash].name}. Try another shape.`);
      return;
    }
    this.first = shape;
    this.pad.color = this.book.info[this.id].color;
    this.say(shape.tap ? 'A tap. Tap once more to seal it.' : 'Good. Draw it once more to seal it.');
  }

  private accept(samples: Shape[]): void {
    this.book.bind(this.id, samples);
    this.first = samples[0];
    this.done = performance.now() / 1000;
    this.pad.points = [];
    this.say(`${this.book.info[this.id].name} is yours.`);
    this.onBound();
    setTimeout(() => this.close(true), 750);
  }

  private close(bound: boolean): void {
    const finish = this.finish;
    if (!finish) return;
    this.finish = null;
    this.pad.stop();
    $('bind').hidden = true;
    finish(bound);
  }

  private drawGuide(c: CanvasRenderingContext2D, w: number, h: number, time: number): void {
    const color = this.book.info[this.id].color;
    const size = Math.min(w * 0.6, h * 0.42, 260);
    const shape = this.first ?? this.suggestion;
    const pts = fitShape(shape, size);
    if (this.done) {
      const k = Math.min(1, (time - this.done) / 0.7);
      c.scale(1 + k * 0.25, 1 + k * 0.25);
      strokeLight(c, tracePath(pts), color, 7 + 6 * (1 - k), 1 - k * 0.5);
      return;
    }
    if (this.pad.drawing) {
      strokeLight(c, tracePath(pts), color, 4, 0.12);
      return;
    }
    // The shape writes itself, to show which way it goes.
    const t = (time % 2.6) / 1.2;
    strokeLight(c, tracePath(pts), color, 4, 0.28);
    if (shape.tap) {
      const pulse = (time % 1.2) / 1.2;
      c.strokeStyle = color;
      c.globalAlpha = 1 - pulse;
      c.lineWidth = 3;
      c.beginPath();
      c.arc(0, 0, 8 + pulse * 46, 0, Math.PI * 2);
      c.stroke();
      c.globalAlpha = 1;
    } else if (t < 1.4) {
      strokeLight(c, tracePath(pts.slice(0, Math.max(2, Math.ceil(pts.length * Math.min(1, t))))), color, 5);
    }
  }
}
