import type { Point } from '../gestures/recognizer';
import type { Controls } from '../input/controls';
import { strokeLight, tracePath } from '../render/strokes';

/** The joystick and the drawn lines, on a flat layer above the 3D view. */
export class Overlay {
  private readonly c: CanvasRenderingContext2D;
  private pops: { points: Point[]; color: string; life: number }[] = [];
  private dirty = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.c = canvas.getContext('2d')!;
  }

  pop(points: Point[], color: string): void {
    this.pops.push({ points, color, life: 1 });
  }

  draw(controls: Controls, dt: number): void {
    const { c, canvas } = this;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const { stick, stroke } = controls;
    const busy = !!stick || !!stroke || this.pops.length > 0;
    if (!busy && !this.dirty) return;
    this.dirty = busy;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);

    if (stick) {
      c.lineWidth = 2;
      c.strokeStyle = 'rgba(214,255,243,.5)';
      c.fillStyle = 'rgba(4,20,26,.25)';
      c.beginPath();
      c.arc(stick.ox, stick.oy, 52, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.fillStyle = 'rgba(214,255,243,.85)';
      c.beginPath();
      c.arc(stick.x, stick.y, 21, 0, Math.PI * 2);
      c.fill();
    }
    if (stroke && stroke.points.length > 1) {
      // Only the newest part: with chained moves the whole path would be a tangle.
      strokeLight(c, tracePath(stroke.points.slice(-26)), '#ffe2a0', 4, 0.8);
    }
    for (const p of this.pops) {
      p.life -= dt * 3.4;
      if (p.life > 0 && p.points.length > 1) strokeLight(c, tracePath(p.points), p.color, 4 + (1 - p.life) * 9, p.life);
    }
    this.pops = this.pops.filter((p) => p.life > 0);
  }
}
