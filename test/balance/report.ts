import { it } from 'vitest';
import { embersEarned, type BoonLevels } from '../../src/game/sanctum';
import { playRun } from '../bot';

const RUNS = 40;

/** Each setup and skill is its own file, so vitest plays them side by side. */
export function report(name: string, boons: BoonLevels): void {
  it(name, () => {
    for (const skill of [0.1, 0.5, 0.9]) {
      const runs = Array.from({ length: RUNS }, (_, i) => playRun(i + 1, skill, boons));
      const times = runs.map((w) => w.time).sort((a, b) => a - b);
      const mean = (f: (w: (typeof runs)[number]) => number) => runs.reduce((s, w) => s + f(w), 0) / RUNS;
      console.log(
        [
          name.padEnd(15),
          `skill ${skill}`,
          `survives ${times[RUNS * 0.1].toFixed(0)}-${times[RUNS / 2].toFixed(0)}-${times[RUNS * 0.9].toFixed(0)} s (p10-p50-p90)`,
          `reaches king ${mean((w) => (w.boss ? 100 : 0)).toFixed(0)}%`,
          `wins ${mean((w) => (w.over === 'won' ? 100 : 0)).toFixed(0)}%`,
          `level ${mean((w) => w.level).toFixed(1)}`,
          `kills ${mean((w) => w.kills).toFixed(0)}`,
          `embers ${mean((w) => embersEarned(w.time, w.kills, w.over === 'won', boons)).toFixed(0)}`,
        ].join(' | '),
      );
    }
  });
}
