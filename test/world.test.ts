import { describe, expect, it } from 'vitest';
import { MAX_FOUND_RUNES } from '../src/game/runes';
import { BOSS_TIME, World } from '../src/game/world';

const STILL = { x: 0, y: 0 };
const STEP = 1 / 60;

function quietWorld(): World {
  const w = new World(1);
  w.calm = true;
  w.player.shot = Infinity; // no sparks unless a test wants them
  return w;
}

function run(w: World, seconds: number, move = STILL): void {
  for (let t = 0; t < seconds; t += STEP) w.update(STEP, move);
}

const types = (w: World) => w.events.map((e) => e.type);

describe('world', () => {
  it('dashes the way the player last moved, then recharges', () => {
    const w = quietWorld();
    run(w, 0.05, { x: 0, y: -1 });
    const before = w.player.y;
    expect(w.cast('dash')).toBe('cast');
    expect(w.cast('dash')).toBe('recharging');
    run(w, 0.3);
    expect(w.player.y).toBeLessThan(before - 130);
    run(w, 1.2);
    expect(w.cast('dash')).toBe('cast');
  });

  it('cannot cast a rune it has not found', () => {
    expect(quietWorld().cast('nova')).toBe('unknown');
  });

  const wave = (w: World) =>
    w.rings.push({ x: w.player.x + 100, y: w.player.y, r: 20, max: 400, speed: 250, damage: 14, spent: false });

  it('is hit by a shockwave when standing, and when dashing', () => {
    const standing = quietWorld();
    wave(standing);
    run(standing, 1);
    expect(standing.player.hp).toBe(86);

    const dashing = quietWorld();
    wave(dashing);
    run(dashing, 0.2);
    dashing.cast('dash');
    run(dashing, 1);
    expect(dashing.player.hp).toBe(86);
  });

  it('clears a shockwave by jumping', () => {
    const w = quietWorld();
    wave(w);
    run(w, 0.1);
    w.cast('jump');
    run(w, 1);
    expect(w.player.hp).toBe(100);
  });

  it('dashes through a hostile bolt', () => {
    const shot = (w: World) =>
      w.bolts.push({ x: 60, y: 0, vx: -185, vy: 0, life: 3, r: 9, damage: 10, hostile: true, pierce: 0, hits: [] });
    const hit = quietWorld();
    shot(hit);
    run(hit, 1);
    expect(hit.player.hp).toBe(90);

    const dodged = quietWorld();
    shot(dodged);
    dodged.cast('dash');
    run(dodged, 1);
    expect(dodged.player.hp).toBe(100);
  });

  it('blocks walking into a well but lets a jump cross it', () => {
    const w = quietWorld();
    w.wells.length = 0;
    w.wells.push({ x: 150, y: 0, r: 60 });
    run(w, 2, { x: 1, y: 0 });
    expect(w.player.x).toBeLessThan(90);
    w.cast('jump');
    run(w, 0.8, { x: 1, y: 0 });
    expect(w.player.x).toBeGreaterThan(210);
    expect(w.player.hp).toBe(100);
  });

  it('loses a ward instead of health', () => {
    const w = quietWorld();
    w.runes.ward = 1;
    w.cast('ward');
    wave(w);
    run(w, 1);
    expect(w.player.hp).toBe(100);
    expect(w.player.shield).toBe(0);
    expect(types(w)).toContain('blocked');
  });

  it('freezes monsters in place', () => {
    const w = quietWorld();
    w.runes.frost = 1;
    const shade = w.add('shade', 120, 0);
    w.cast('frost');
    const x = shade.x;
    run(w, 1);
    expect(shade.x).toBe(x);
    run(w, 2);
    expect(shade.x).toBeLessThan(x);
  });

  it('turns kills into soul light, and soul light into choices', () => {
    const w = quietWorld();
    w.runes.nova = 1;
    for (let i = 0; i < 6; i++) w.add('shade', 60, i * 4);
    w.cast('nova');
    run(w, 1.5, { x: 1, y: 0 });
    expect(w.kills).toBe(6);
    expect(w.level).toBe(2);
    expect(w.choices).toBe(1);
  });

  it('offers only runes first, and stops offering new ones when full', () => {
    const w = quietWorld();
    expect(w.offers().every((o) => o.kind === 'rune')).toBe(true);
    // Locked runes stay out until bought.
    for (let i = 0; i < 50; i++) expect(w.offers().some((o) => o.id === 'meteor' || o.id === 'wisps')).toBe(false);
    Object.assign(w.runes, { nova: 1, chain: 1, frost: 1, ward: 1 });
    expect(Object.keys(w.runes).length - 2).toBe(MAX_FOUND_RUNES);
    const open = new World(1, { starfall: 1, wisps: 1 });
    Object.assign(open.runes, w.runes);
    for (let i = 0; i < 50; i++) expect(open.offers().some((o) => o.id === 'meteor' || o.id === 'wisps')).toBe(false);
  });

  it('brings the king, and wins when he falls', () => {
    const w = new World(1);
    w.time = BOSS_TIME;
    w.update(STEP, STILL);
    expect(w.boss?.kind).toBe('king');
    w.boss!.hp = 1;
    w.boss!.x = 60;
    w.boss!.y = 0;
    w.runes.nova = 1;
    w.cast('nova');
    expect(w.over).toBe('won');
  });

  it('ends the run at zero health, unless the phoenix is bought', () => {
    const lose = (w: World) => {
      w.calm = true;
      w.player.hp = 5;
      wave(w);
      run(w, 1);
      return w;
    };
    expect(lose(new World(1)).over).toBe('lost');
    const saved = lose(new World(1, { phoenix: 1 }));
    expect(saved.over).toBeNull();
    expect(saved.player.hp).toBe(50);
  });
});
