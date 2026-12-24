import type { StrokeName } from '../gestures/shapes';

export const RUNE_IDS = ['dash', 'jump', 'nova', 'chain', 'frost', 'ward', 'meteor', 'wisps'] as const;
export type RuneId = (typeof RUNE_IDS)[number];

/** Runes the player always has. The rest are found during a run. */
export const CORE_RUNES: readonly RuneId[] = ['dash', 'jump'];
export const MAX_FOUND_RUNES = 4;
export const MAX_RUNE_LEVEL = 3;

export interface RuneInfo {
  name: string;
  color: string;
  /** What it does, in one line. */
  blurb: string;
  /** What levels 2 and 3 add. */
  upgrades: readonly string[];
  cooldown: number;
  /** Shapes to suggest, best first; the first that doesn't clash is offered. */
  suggestions: readonly StrokeName[];
  /** Has to be unlocked in the Sanctum before it can appear. */
  locked?: boolean;
}

export const RUNES: Record<RuneId, RuneInfo> = {
  dash: {
    name: 'Dash',
    color: '#4df3ff',
    blurb: 'Streak forward, straight through monsters and their magic.',
    upgrades: [],
    cooldown: 1.1,
    suggestions: ['flickRight', 'flickLeft', 'flickDown', 'wave'],
  },
  jump: {
    name: 'Jump',
    color: '#c4ff4d',
    blurb: 'Leap over shockwaves, wells and monsters, and land hard.',
    upgrades: [],
    cooldown: 1.3,
    suggestions: ['flickUp', 'flickDown', 'tap', 'caret'],
  },
  nova: {
    name: 'Nova',
    color: '#ffd24d',
    blurb: 'A burst of light that throws back everything around you.',
    upgrades: ['Wider and stronger.', 'Wider still, and it bursts twice.'],
    cooldown: 5,
    suggestions: ['circle', 'infinity', 'spiral', 'vee'],
  },
  chain: {
    name: 'Chain bolt',
    color: '#b49bff',
    blurb: 'Lightning that leaps from monster to monster.',
    upgrades: ['Leaps to 6 monsters and hits harder.', 'Leaps to 9 monsters and hits harder.'],
    cooldown: 4.5,
    suggestions: ['zigzag', 'wave', 'hook', 'caret'],
  },
  frost: {
    name: 'Frost',
    color: '#a8ecff',
    blurb: 'Freeze everything nearby. Frozen monsters take more damage.',
    upgrades: ['Reaches further and lasts longer.', 'Frozen monsters shatter when they die.'],
    cooldown: 9,
    suggestions: ['caret', 'vee', 'hook', 'wave'],
  },
  ward: {
    name: 'Ward',
    color: '#6dffc4',
    blurb: 'A shield that swallows the next hit and bursts.',
    upgrades: ['Swallows 2 hits.', 'Swallows 3 hits, and each burst is stronger.'],
    cooldown: 12,
    suggestions: ['vee', 'hook', 'infinity', 'zigzag'],
  },
  meteor: {
    name: 'Starfall',
    color: '#ffa552',
    blurb: 'Call a star down on the thickest crowd.',
    upgrades: ['Two stars fall.', 'Three stars fall, and they hit harder.'],
    cooldown: 8,
    suggestions: ['spiral', 'hook', 'infinity', 'wave'],
    locked: true,
  },
  wisps: {
    name: 'Wisps',
    color: '#8dff8a',
    blurb: 'Spirits circle you, burning what they touch.',
    upgrades: ['Four wisps that burn hotter.', 'Six wisps that burn hotter.'],
    cooldown: 13,
    suggestions: ['infinity', 'wave', 'spiral', 'hook'],
    locked: true,
  },
};
