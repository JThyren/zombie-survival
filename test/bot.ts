import type { Offer } from '../src/game/perks';
import { rng } from '../src/game/rng';
import type { RuneId } from '../src/game/runes';
import type { BoonLevels } from '../src/game/sanctum';
import { World, type Move } from '../src/game/world';

/**
 * A stand-in player for balancing. `skill` runs from 0 to 1: how often it
 * reacts to danger in time, how soon it casts, and how sensibly it moves.
 */
export function playRun(seed: number, skill: number, boons: BoonLevels = {}, limit = 480): World {
  const world = new World(seed, boons);
  const random = rng(seed * 7919 + 1);
  const step = 1 / 60;
  let think = 0;
  let move: Move = { x: 0, y: 0 };
  const seen = new WeakSet<object>();
  const willDodge = new WeakSet<object>();
  /** Drawing takes time: one rune at a time, slower for clumsy hands. */
  let handBusy = 0;

  const draw = (id: RuneId): void => {
    if (handBusy > 0) return;
    if (world.cast(id) === 'cast') handBusy = id === 'dash' || id === 'jump' ? 0.25 : 0.9 - 0.4 * skill;
  };

  while (!world.over && world.time < limit) {
    while (world.choices > 0) world.take(choose(world.offers(), random));
    const p = world.player;
    handBusy -= step;

    if ((think -= step) <= 0) {
      think = 0.32 - 0.22 * skill;
      let fx = 0;
      let fy = 0;
      for (const e of world.enemies) {
        const dx = p.x - e.x;
        const dy = p.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        const reach = 150 + e.r * 2;
        if (d < reach) {
          const f = ((reach - d) / reach) ** 1.5 * 3;
          fx += (dx / d) * f;
          fy += (dy / d) * f;
        }
      }
      for (const b of world.bolts) {
        if (!b.hostile) continue;
        const dx = p.x - b.x;
        const dy = p.y - b.y;
        if (Math.hypot(dx, dy) < 130) {
          const side = Math.sign(b.vx * dy - b.vy * dx) || 1;
          fx += (-b.vy / 185) * side * skill;
          fy += (b.vx / 185) * side * skill;
        }
      }
      let orb = null;
      let near = 420;
      for (const o of world.orbs) {
        const d = Math.hypot(o.x - p.x, o.y - p.y);
        if (d < near) {
          near = d;
          orb = o;
        }
      }
      if (orb) {
        fx += ((orb.x - p.x) / near) * 0.55;
        fy += ((orb.y - p.y) / near) * 0.55;
      }
      const home = Math.hypot(p.x, p.y);
      if (home > 520) {
        fx -= (p.x / home) * ((home - 520) / 130);
        fy -= (p.y / home) * ((home - 520) / 130);
      }
      const wobble = (1 - skill) * 0.9;
      fx += (random() - 0.5) * wobble;
      fy += (random() - 0.5) * wobble;
      const len = Math.hypot(fx, fy);
      move = len < 0.1 ? { x: 0, y: 0 } : { x: fx / len, y: fy / len };
    }

    for (const ring of world.rings) {
      const gap = Math.hypot(ring.x - p.x, ring.y - p.y) - ring.r;
      if (gap > 0 && gap < 55) {
        if (!seen.has(ring)) {
          seen.add(ring);
          if (random() < 0.25 + 0.7 * skill) willDodge.add(ring);
        }
        if (willDodge.has(ring)) draw('jump');
      }
    }
    const crowd = world.enemies.filter((e) => Math.hypot(e.x - p.x, e.y - p.y) < 130).length;
    const wide = world.enemies.filter((e) => Math.hypot(e.x - p.x, e.y - p.y) < 220).length;
    const eager = random() < 0.02 + 0.1 * skill;
    if (eager) {
      if (crowd >= 3) draw('nova');
      if (wide >= 2) draw('chain');
      if (wide >= 5) draw('frost');
      if (wide >= 4) draw('ward');
      if (wide >= 3) draw('meteor');
      if (crowd >= 2) draw('wisps');
      if (crowd >= 3) draw('dash');
      if (world.boss) draw('meteor');
      if (world.boss) draw('chain');
    }
    world.update(step, move);
    world.events.length = 0;
  }
  return world;
}

function choose(offers: Offer[], random: () => number): Offer {
  const fresh = offers.filter((o) => o.kind === 'rune' && o.level === 1);
  if (fresh.length && random() < 0.7) return fresh[Math.floor(random() * fresh.length)];
  return offers[Math.floor(random() * offers.length)];
}
