import { describe, expect, it } from 'vitest';
import { RUNE_IDS, RUNES, type RuneId } from '../src/game/runes';
import { recognize } from '../src/gestures/recognizer';
import { Runebook } from '../src/gestures/runebook';
import { suggestedShape } from '../src/gestures/shapes';

describe('runebook', () => {
  it('lets someone accept every suggestion, in any order, without a clash', () => {
    for (const order of [[...RUNE_IDS], [...RUNE_IDS].reverse()]) {
      const book = new Runebook<RuneId>({}, RUNES);
      for (const id of order) {
        const shape = book.suggestion(id);
        expect(book.conflict(shape, id), id).toBeNull();
        book.bind(id, [shape]);
      }
      for (const id of order) expect(recognize(book.shape(id), book.known(order))?.id).toBe(id);
    }
  });

  it('suggests something else when the usual shape is taken', () => {
    const book = new Runebook<RuneId>({}, RUNES);
    book.bind('dash', [suggestedShape('circle')]);
    const nova = book.suggestion('nova');
    expect(book.conflict(nova, 'nova')).toBeNull();
    expect(nova).not.toEqual(suggestedShape('circle'));
  });

  it('names the rune a new shape clashes with, but never the one being redrawn', () => {
    const book = new Runebook<RuneId>({}, RUNES);
    book.bind('dash', [suggestedShape('flickRight')]);
    expect(book.conflict(suggestedShape('flickRight'), 'jump')).toBe<RuneId>('dash');
    expect(book.conflict(suggestedShape('flickRight'), 'dash')).toBeNull();
  });
});
