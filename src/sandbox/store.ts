import type { Bindings } from '../gestures/runebook';
import { suggestedShape } from '../gestures/shapes';
import { DEFAULT_FEEL, type Command, type Feel } from '../motion/runner';
import type { View } from '../view/camera';

export interface SandboxSave {
  version: 1;
  moves: Bindings<Command>;
  feel: Feel;
  view: View;
  distance: number;
  stick: 'left' | 'right';
  sound: boolean;
  /** Fastest run over the two roofs. */
  bestRoofs: number;
}

const KEY = 'rune-game.sandbox';

export const freshMoves = (): Bindings<Command> => ({
  jump: [suggestedShape('flickUp')],
  dash: [suggestedShape('flickRight')],
  slide: [suggestedShape('flickDown')],
});

export function load(): SandboxSave {
  const fresh: SandboxSave = {
    version: 1,
    moves: freshMoves(),
    feel: { ...DEFAULT_FEEL },
    view: 'chase',
    distance: 1,
    stick: 'left',
    sound: true,
    bestRoofs: 0,
  };
  try {
    const data = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<SandboxSave> | null;
    if (data?.version !== 1) return fresh;
    return { ...fresh, ...data, moves: { ...fresh.moves, ...data.moves }, feel: { ...fresh.feel, ...data.feel } };
  } catch {
    return fresh;
  }
}

export function store(save: SandboxSave): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    // Storage can be blocked; the settings then last for the visit.
  }
}
