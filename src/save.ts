import type { BoonLevels } from './game/sanctum';
import type { RuneId } from './game/runes';
import type { Shape } from './gestures/recognizer';

export interface Settings {
  stick: 'left' | 'right';
  sound: boolean;
  buzz: boolean;
}

export interface Save {
  version: 1;
  runes: Partial<Record<RuneId, Shape[]>>;
  embers: number;
  boons: BoonLevels;
  settings: Settings;
  /** One-off lessons already given. */
  taught: string[];
  best: number;
  wins: number;
  runs: number;
}

const KEY = 'rune-game.save';

export const freshSave = (): Save => ({
  version: 1,
  runes: {},
  embers: 0,
  boons: {},
  settings: { stick: 'left', sound: true, buzz: true },
  taught: [],
  best: 0,
  wins: 0,
  runs: 0,
});

/** Storage can be missing or blocked, in which case progress lasts for the visit. */
export function loadSave(): Save {
  const fresh = freshSave();
  try {
    const data = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Save> | null;
    if (!data || data.version !== 1) return fresh;
    return { ...fresh, ...data, settings: { ...fresh.settings, ...data.settings } };
  } catch {
    return fresh;
  }
}

export function storeSave(save: Save): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    // Nothing to do: keep playing without it.
  }
}
