import type { RuneId } from './runes';

/** Permanent upgrades, bought between runs with embers. */
export const BOON_IDS = ['vitality', 'power', 'stride', 'clarity', 'fortune', 'memory', 'starfall', 'wisps', 'phoenix'] as const;
export type BoonId = (typeof BOON_IDS)[number];
export type BoonLevels = Partial<Record<BoonId, number>>;

export interface BoonInfo {
  name: string;
  blurb: string;
  costs: readonly number[];
  unlocks?: RuneId;
}

export const BOONS: Record<BoonId, BoonInfo> = {
  vitality: { name: 'Vitality', blurb: 'Start with 10 more health per level.', costs: [30, 60, 110, 180, 280] },
  power: { name: 'Power', blurb: 'Deal 6% more damage per level.', costs: [40, 80, 140, 220, 320] },
  stride: { name: 'Stride', blurb: 'Move 3% faster per level.', costs: [40, 90, 160] },
  clarity: { name: 'Clarity', blurb: 'Runes recharge 4% faster per level.', costs: [50, 100, 170, 260] },
  fortune: { name: 'Fortune', blurb: 'Bring home 15% more embers per level.', costs: [60, 130, 220] },
  memory: { name: 'Memory', blurb: 'Begin each run by choosing a rune.', costs: [150] },
  starfall: { name: 'Rune of Starfall', blurb: 'Starfall can appear during runs.', costs: [80], unlocks: 'meteor' },
  wisps: { name: 'Rune of Wisps', blurb: 'Wisps can appear during runs.', costs: [120], unlocks: 'wisps' },
  phoenix: { name: 'Phoenix', blurb: 'Once per run, rise again at half health.', costs: [350] },
};

export const nextCost = (id: BoonId, boons: BoonLevels): number | null => BOONS[id].costs[boons[id] ?? 0] ?? null;

export function unlockedRunes(boons: BoonLevels): Set<RuneId> {
  const out = new Set<RuneId>();
  for (const id of BOON_IDS) {
    const rune = BOONS[id].unlocks;
    if (rune && boons[id]) out.add(rune);
  }
  return out;
}

export function embersEarned(seconds: number, kills: number, won: boolean, boons: BoonLevels): number {
  const base = seconds / 6 + kills * 0.15 + (won ? 100 : 0);
  return Math.floor(base * (1 + 0.15 * (boons.fortune ?? 0)));
}
