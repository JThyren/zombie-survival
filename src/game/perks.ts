import { CORE_RUNES, MAX_FOUND_RUNES, MAX_RUNE_LEVEL, RUNE_IDS, RUNES, type RuneId } from './runes';

/** Upgrades picked during a run and lost at the end of it. */
export const PERK_IDS = [
  'might',
  'haste',
  'split',
  'pierce',
  'swift',
  'vigor',
  'focus',
  'reach',
  'afterburn',
  'landing',
  'harvest',
] as const;
export type PerkId = (typeof PERK_IDS)[number];

export interface PerkInfo {
  name: string;
  blurb: string;
  max: number;
}

export const PERKS: Record<PerkId, PerkInfo> = {
  might: { name: 'Might', blurb: 'Everything you do hits 20% harder.', max: 5 },
  haste: { name: 'Quick hands', blurb: 'Your sparks fly 18% faster.', max: 5 },
  split: { name: 'Split spark', blurb: 'Throw one more spark each time.', max: 3 },
  pierce: { name: 'Needle spark', blurb: 'Sparks pass through one more monster.', max: 2 },
  swift: { name: 'Light feet', blurb: 'Move 8% faster.', max: 3 },
  vigor: { name: 'Vigour', blurb: '25 more health, and heal 25 now.', max: 4 },
  focus: { name: 'Focus', blurb: 'Runes recharge 12% faster.', max: 4 },
  reach: { name: 'Beckon', blurb: 'Pull in soul light from much further away.', max: 2 },
  afterburn: { name: 'Afterburn', blurb: 'Dash leaves a burning trail.', max: 2 },
  landing: { name: 'Heavy landing', blurb: 'Jump lands with a wider, harder slam.', max: 3 },
  harvest: { name: 'Harvest', blurb: 'Every kill heals you a little.', max: 2 },
};

export type Offer = { kind: 'rune'; id: RuneId; level: number } | { kind: 'perk'; id: PerkId; level: number };

export type RuneLevels = Partial<Record<RuneId, number>>;
export type PerkLevels = Partial<Record<PerkId, number>>;

/** Pick the upgrades to choose between on level-up. */
export function makeOffers(
  random: () => number,
  runes: RuneLevels,
  perks: PerkLevels,
  unlocked: ReadonlySet<RuneId>,
  count = 3,
): Offer[] {
  const found = RUNE_IDS.filter((id) => !CORE_RUNES.includes(id) && runes[id]);
  const pool: { offer: Offer; weight: number }[] = [];

  for (const id of RUNE_IDS) {
    if (CORE_RUNES.includes(id)) continue;
    const level = runes[id] ?? 0;
    if (level === 0) {
      if (found.length >= MAX_FOUND_RUNES || (RUNES[id].locked && !unlocked.has(id))) continue;
      // Runes are the heart of the game: the first choice is always between runes.
      pool.push({ offer: { kind: 'rune', id, level: 1 }, weight: found.length === 0 ? 1000 : 2.6 });
    } else if (level < MAX_RUNE_LEVEL) {
      pool.push({ offer: { kind: 'rune', id, level: level + 1 }, weight: 1.5 });
    }
  }
  for (const id of PERK_IDS) {
    const level = perks[id] ?? 0;
    if (level < PERKS[id].max) pool.push({ offer: { kind: 'perk', id, level: level + 1 }, weight: 1 });
  }

  const picks: Offer[] = [];
  while (picks.length < count && pool.length) {
    let roll = random() * pool.reduce((sum, p) => sum + p.weight, 0);
    let i = 0;
    while (i < pool.length - 1 && (roll -= pool[i].weight) > 0) i++;
    picks.push(pool.splice(i, 1)[0].offer);
  }
  return picks;
}
