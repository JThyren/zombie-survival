import type { Point } from '../gestures/recognizer';
import { strokeLight, tracePath } from '../render/strokes';

/** A canvas to draw a single stroke on, used for binding and practising runes. */
export class Pad {
  points: Point[] = [];
  color = '#ffe2a0';
  /** Drawn underneath the stroke, with the origin at the centre. */
  under: (c: CanvasRenderingContext2D, w: number, h: number, time: number) => void = () => {};
  onStroke: (points: Point[]) => void = () => {};
  onStart: () => void = () => {};

  private pointer = -1;
  private running = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    canvas.addEventListener('pointerdown', (e) => {
      if (this.pointer !== -1) return;
      this.pointer = e.pointerId;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Already released.
      }
      this.color = '#ffe2a0';
      this.points = [this.at(e)];
      this.onStart();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.pointer) return;
      const all = e.getCoalescedEvents?.() ?? [];
      for (const raw of all.length ? all : [e]) this.points.push(this.at(raw));
    });
    canvas.addEventListener('pointerup', (e) => {
      if (e.pointerId !== this.pointer) return;
      this.pointer = -1;
      this.onStroke(this.points);
    });
    canvas.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== this.pointer) return;
      this.pointer = -1;
      this.points = [];
    });
  }

  get drawing(): boolean {
    return this.pointer !== -1;
  }

  start(): void {
    this.points = [];
    this.pointer = -1;
    if (this.running) return;
    this.running = true;
    requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
  }

  private at(e: PointerEvent): Point {
    const box = this.canvas.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  }

  private readonly frame = (now: number): void => {
    if (!this.running) return;
    const { canvas } = this;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const c = canvas.getContext('2d')!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    c.save();
    c.translate(w / 2, h / 2);
    this.under(c, w, h, now / 1000);
    c.restore();
    if (this.points.length) strokeLight(c, tracePath(this.points), this.color, 5);
    requestAnimationFrame(this.frame);
  };
}
