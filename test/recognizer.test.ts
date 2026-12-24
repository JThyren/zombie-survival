import { describe, expect, it } from 'vitest';
import {
  CAST_THRESHOLD,
  CONFLICT_THRESHOLD,
  bestMatch,
  recognize,
  similarity,
  toShape,
} from '../src/gestures/recognizer';
import { STROKES, suggestedShape, type StrokeName } from '../src/gestures/shapes';
import { rng } from '../src/game/rng';
import { sloppy } from './sloppy';

const names = Object.keys(STROKES) as StrokeName[];
const runes = names.map((id) => ({ id, samples: [suggestedShape(id)] }));

describe('recognizer', () => {
  it('scores a shape against itself as a perfect match', () => {
    for (const id of names) expect(similarity(suggestedShape(id), suggestedShape(id))).toBeCloseTo(1, 5);
  });

  it('keeps every suggested shape distinct from the others', () => {
    for (const a of names) {
      for (const b of names) {
        if (a === b) continue;
        // The one pair that really is too alike; the game never suggests both.
        if ([a, b].sort().join() === 'circle,triangle') continue;
        expect(similarity(suggestedShape(a), suggestedShape(b)), `${a} vs ${b}`).toBeLessThan(CONFLICT_THRESHOLD);
      }
    }
  });

  it.each([
    ['hurried', 1, 0.995, 0.002],
    ['very messy', 1.8, 0.97, 0.01],
  ])('recognises %s redraws and almost never casts the wrong rune', (_, amount, minRight, maxWrong) => {
    const random = rng(7);
    let right = 0;
    let wrong = 0;
    let total = 0;
    const misses: Record<string, number> = {};
    for (const id of names) {
      if (id === 'tap') continue;
      for (let i = 0; i < 300; i++) {
        total++;
        const got: { id: string } | null = recognize(toShape(sloppy(STROKES[id], random, amount)), runes);
        if (got?.id === id) right++;
        else {
          misses[`${id}->${got?.id ?? 'nothing'}`] = (misses[`${id}->${got?.id ?? 'nothing'}`] ?? 0) + 1;
          if (got) wrong++;
        }
      }
    }
    const report = JSON.stringify({ right: right / total, wrong: wrong / total, misses });
    expect(right / total, report).toBeGreaterThan(minRight);
    expect(wrong / total, report).toBeLessThan(maxWrong);
  });

  it('tells flick directions apart', () => {
    const flick = (deg: number) => {
      const a = (deg * Math.PI) / 180;
      return toShape([
        { x: 0, y: 0 },
        { x: 60 * Math.cos(a), y: 60 * Math.sin(a) },
      ]);
    };
    expect(recognize(flick(0), runes)?.id).toBe('flickRight');
    expect(recognize(flick(20), runes)?.id).toBe('flickRight');
    expect(recognize(flick(-90), runes)?.id).toBe('flickUp');
    expect(recognize(flick(-70), runes)?.id).toBe('flickUp');
    expect(recognize(flick(180), runes)?.id).toBe('flickLeft');
  });

  it('matches a circle from any starting point, either way round', () => {
    for (let start = 0; start < 6; start++) {
      for (const dir of [1, -1]) {
        const pts = Array.from({ length: 30 }, (_, i) => {
          const a = start + (dir * i * Math.PI * 2) / 29;
          return { x: 80 * Math.cos(a), y: 80 * Math.sin(a) };
        });
        expect(recognize(toShape(pts), runes)?.id).toBe('circle');
      }
    }
  });

  it('treats a barely moving touch as a tap', () => {
    const tap = toShape([
      { x: 10, y: 10 },
      { x: 13, y: 12 },
    ]);
    expect(tap.tap).toBe(true);
    expect(recognize(tap, runes)?.id).toBe('tap');
    expect(similarity(tap, suggestedShape('circle'))).toBe(0);
  });

  it('rejects scribbles', () => {
    const random = rng(3);
    let cast = 0;
    for (let i = 0; i < 2000; i++) {
      const pts = Array.from({ length: 12 }, () => ({ x: random() * 200, y: random() * 200 }));
      if (recognize(toShape(pts), runes)) cast++;
    }
    expect(cast / 2000).toBeLessThan(0.02);
  });

  it('flags a triangle as too close to a circle', () => {
    expect(similarity(suggestedShape('triangle'), suggestedShape('circle'))).toBeGreaterThan(CONFLICT_THRESHOLD);
  });

  it('returns the closest rune even below the cast threshold', () => {
    const match = bestMatch(toShape(STROKES.wave), [{ id: 'flickRight', samples: [suggestedShape('flickRight')] }]);
    expect(match?.id).toBe('flickRight');
    expect(match!.score).toBeLessThan(CAST_THRESHOLD);
  });
});
