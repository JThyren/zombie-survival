import { describe, expect, it } from 'vitest';
import { Caster } from '../src/gestures/caster';
import type { Point } from '../src/gestures/recognizer';
import { suggestedShape, type StrokeName } from '../src/gestures/shapes';

const book = (runes: Record<string, StrokeName>): Caster<string> => {
  const caster = new Caster<string>();
  caster.learn(Object.entries(runes).map(([id, name]) => ({ id, samples: [suggestedShape(name)] })));
  return caster;
};
const basic = { jump: 'flickUp', dash: 'flickRight', slide: 'flickDown' } as const;

/** Drag a finger through these corners, a few pixels at a time, and report what was cast and when. */
function draw(caster: Caster<string>, corners: [number, number][], speed = 700, rest = 0): { cast: string; at: number }[] {
  const stroke = { points: [{ x: corners[0][0], y: corners[0][1] }] as Point[] };
  const out: { cast: string; at: number }[] = [];
  let now = 0;
  let travelled = 0;
  const poll = (): void => {
    for (const c of caster.update(stroke, now)) out.push({ cast: c.id, at: travelled });
  };
  for (let i = 1; i < corners.length; i++) {
    const [ax, ay] = corners[i - 1];
    const [bx, by] = corners[i];
    const d = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.round(d / (speed / 60)));
    for (let k = 1; k <= n; k++) {
      now += 1 / 60;
      travelled += d / n;
      stroke.points.push({ x: ax + ((bx - ax) * k) / n + Math.sin(now * 90) * 0.7, y: ay + ((by - ay) * k) / n });
      poll();
    }
    for (let t = 0; t < rest; t += 1 / 60) {
      now += 1 / 60;
      poll();
    }
  }
  for (const c of caster.finish(stroke, now).casts) out.push({ cast: c.id, at: Infinity });
  return out;
}

describe('caster', () => {
  it('casts a flick before the finger lifts', () => {
    const [first, ...rest] = draw(book(basic), [[200, 300], [200, 180]]);
    expect(first.cast).toBe('jump');
    expect(first.at).toBeLessThan(45);
    expect(rest).toEqual([]);
  });

  it('chains moves in one stroke', () => {
    expect(draw(book(basic), [[200, 300], [200, 210], [300, 212]]).map((c) => c.cast)).toEqual(['jump', 'dash']);
    expect(draw(book(basic), [[200, 300], [290, 300], [290, 390]]).map((c) => c.cast)).toEqual(['dash', 'slide']);
  });

  it('ignores the curl at the end of a flick', () => {
    expect(draw(book(basic), [[200, 300], [205, 210], [222, 196], [240, 200]]).map((c) => c.cast)).toEqual(['jump']);
  });

  it('casts the same move again after a rest, without lifting', () => {
    expect(draw(book(basic), [[200, 400], [200, 320], [200, 240]], 700, 0.25).map((c) => c.cast)).toEqual(['jump', 'jump']);
  });

  it('does not cast from a finger drifting while it holds', () => {
    expect(draw(book(basic), [[200, 400], [200, 320], [200, 319], [212, 300], [214, 280]], 60, 0.2).filter((c) => c.cast !== 'jump')).toEqual([]);
    expect(draw(book(basic), [[200, 400], [200, 320]], 700, 0.3).length).toBe(1);
  });

  it('waits for the lift when another shape begins the same way', () => {
    const caster = book({ slide: 'flickDown', blast: 'hook' });
    expect(caster.instant('slide')).toBe(false);
    expect(draw(caster, [[200, 200], [200, 300]])).toEqual([{ cast: 'slide', at: Infinity }]);
    expect(book(basic).instant('jump')).toBe(true);
  });

  it('takes slanted flicks, and settles near-diagonals on the lift', () => {
    expect(draw(book(basic), [[200, 300], [240, 210]]).map((c) => c.cast)).toEqual(['jump']);
    expect(draw(book(basic), [[200, 300], [276, 208]]).map((c) => c.cast)).toEqual(['jump']);
  });

  it('casts drawn shapes too', () => {
    const caster = book({ jump: 'flickUp', dash: 'zigzag', slide: 'triangle' });
    expect(draw(caster, [[200, 200], [270, 210], [205, 260], [275, 275]]).map((c) => c.cast)).toEqual(['dash']);
  });
});
