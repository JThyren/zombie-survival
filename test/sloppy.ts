import type { Point } from '../src/gestures/recognizer';

/** Redraw a stroke the way a thumb in a hurry would. */
export function sloppy(points: Point[], random: () => number, amount = 1): Point[] {
  const tilt = (random() - 0.5) * 0.44 * amount; // up to about 12 degrees
  const size = 0.6 + random() * 1.6;
  const stretch = 1 + (random() - 0.5) * 0.35 * amount;
  const lumps = [random() * 6, random() * 6, 1 + random() * 2, 1 + random() * 2];
  // Interpolate so that corners get rounded and the wobble has points to act on.
  const dense: Point[] = [];
  for (let i = 1; i < points.length; i++) {
    for (let k = 0; k < 8; k++) {
      const t = k / 8;
      dense.push({
        x: points[i - 1].x + (points[i].x - points[i - 1].x) * t,
        y: points[i - 1].y + (points[i].y - points[i - 1].y) * t,
      });
    }
  }
  dense.push(points[points.length - 1]);
  return dense.map((p, i) => {
    const t = i / dense.length;
    const wx = 4 * amount * Math.sin(lumps[0] + t * lumps[2] * 6) + (random() - 0.5) * 2;
    const wy = 4 * amount * Math.sin(lumps[1] + t * lumps[3] * 6) + (random() - 0.5) * 2;
    const x = (p.x - 50 + wx) * stretch;
    const y = p.y - 50 + wy;
    return {
      x: 200 + size * (x * Math.cos(tilt) - y * Math.sin(tilt)),
      y: 300 + size * (x * Math.sin(tilt) + y * Math.cos(tilt)),
    };
  });
}
