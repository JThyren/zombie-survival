import type { RuneInfo } from '../gestures/runebook';
import type { Command } from '../motion/runner';

export const MOVES: readonly Command[] = ['jump', 'dash', 'slide'];

export const MOVE_INFO: Record<Command, RuneInfo> = {
  jump: {
    name: 'Jump',
    blurb: 'Again in the air to flip. On a wall to kick off it.',
    color: '#8ff5dc',
    suggestions: ['flickUp', 'caret', 'tap'],
  },
  dash: {
    name: 'Dash',
    blurb: 'A burst of speed where you steer. Homes in on lanterns.',
    color: '#5ff0ff',
    suggestions: ['flickRight', 'flickLeft', 'wave'],
  },
  slide: {
    name: 'Slide',
    blurb: 'Under beams and down ramps. In the air, a dive.',
    color: '#ffb45e',
    suggestions: ['flickDown', 'vee', 'hook'],
  },
};

export const KEYS: Record<string, Command> = {
  ' ': 'jump',
  shift: 'dash',
  k: 'dash',
  c: 'slide',
  l: 'slide',
};
