import type { Point, Shape } from '../gestures/recognizer';

/** Points of a shape fitted inside a box centred on the origin. */
export function fitShape(shape: Shape, size: number): Point[] {
  if (shape.tap) return [{ x: 0, y: 0 }];
  const pts: Point[] = [];
  for (let i = 0; i < shape.pos.length; i += 2) pts.push({ x: shape.pos[i], y: shape.pos[i + 1] });
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const k = size / Math.max(x1 - x0, y1 - y0, 1e-6);
  return pts.map((p) => ({ x: (p.x - (x0 + x1) / 2) * k, y: (p.y - (y0 + y1) / 2) * k }));
}

export function tracePath(points: readonly Point[], close = false): Path2D {
  const p = new Path2D();
  if (points.length === 1) {
    p.arc(points[0].x, points[0].y, 4, 0, Math.PI * 2);
    return p;
  }
  p.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    p.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
  }
  const last = points[points.length - 1];
  p.lineTo(last.x, last.y);
  if (close) p.closePath();
  return p;
}

/** A line of light, cheap enough to draw every frame: no blur, just layers. */
export function strokeLight(c: CanvasRenderingContext2D, p: Path2D, color: string, width: number, alpha = 1): void {
  c.save();
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.globalCompositeOperation = 'lighter';
  c.strokeStyle = color;
  for (const [w, a] of [
    [5.5, 0.1],
    [3.2, 0.2],
    [1.7, 0.6],
  ]) {
    c.lineWidth = width * w;
    c.globalAlpha = a * alpha;
    c.stroke(p);
  }
  c.strokeStyle = '#ffffff';
  c.lineWidth = width * 0.7;
  c.globalAlpha = 0.9 * alpha;
  c.stroke(p);
  c.restore();
}

/** Draw a rune on a small canvas for cards and lists, with a dot where it starts. */
export function drawRuneIcon(canvas: HTMLCanvasElement, shape: Shape, color: string, size: number): void {
  const dpr = Math.min(3, devicePixelRatio || 1);
  canvas.width = canvas.height = size * dpr;
  canvas.style.width = canvas.style.height = `${size}px`;
  const c = canvas.getContext('2d')!;
  c.scale(dpr, dpr);
  c.translate(size / 2, size / 2);
  const pts = fitShape(shape, size * 0.56);
  strokeLight(c, tracePath(pts), color, size * 0.032);
  if (!shape.tap && !shape.closed) {
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(pts[0].x, pts[0].y, size * 0.045, 0, Math.PI * 2);
    c.fill();
  }
}
