import { toShape, type Point, type Shape } from './recognizer';

/** Ready-made strokes, offered as suggestions so nobody faces a blank page. */

const line = (...xy: number[]): Point[] => {
  const out: Point[] = [];
  for (let i = 0; i < xy.length; i += 2) out.push({ x: xy[i], y: xy[i + 1] });
  return out;
};

const curve = (n: number, f: (t: number) => [number, number]): Point[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const [x, y] = f(i / n);
    return { x, y };
  });

const TAU = Math.PI * 2;

export const STROKES = {
  tap: line(50, 50),
  flickRight: line(5, 50, 95, 50),
  flickLeft: line(95, 50, 5, 50),
  flickUp: line(50, 95, 50, 5),
  flickDown: line(50, 5, 50, 95),
  circle: curve(40, (t) => [50 + 45 * Math.sin(t * TAU), 50 - 45 * Math.cos(t * TAU)]),
  triangle: line(50, 8, 95, 90, 5, 90, 50, 8),
  zigzag: line(10, 10, 90, 10, 10, 90, 90, 90),
  caret: line(5, 90, 50, 10, 95, 90),
  vee: line(5, 10, 50, 90, 95, 10),
  hook: line(20, 5, 20, 90, 95, 90),
  spiral: curve(60, (t) => {
    const a = t * TAU * 2;
    const r = 6 + 42 * t;
    return [50 + r * Math.cos(a), 50 + r * Math.sin(a)];
  }),
  infinity: curve(60, (t) => {
    const a = t * TAU + Math.PI / 2;
    const d = 1 + Math.sin(a) ** 2;
    return [50 + (48 * Math.cos(a)) / d, 50 + (60 * Math.sin(a) * Math.cos(a)) / d];
  }),
  wave: curve(50, (t) => [5 + 90 * t, 50 - 32 * Math.sin(t * TAU)]),
} satisfies Record<string, Point[]>;

export type StrokeName = keyof typeof STROKES;

export const suggestedShape = (name: StrokeName): Shape => toShape(STROKES[name]);
