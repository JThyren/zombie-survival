import type { Block, BlockKind, Gate, Lantern, Level, Mote } from './level';

/**
 * The sandbox: a plaza to start from, a yard of loose toys behind it, and a
 * looping course that asks for each move in turn and then mixes them.
 */

const DEEP = -40;
const NORTH = Math.PI;
const EAST = Math.PI / 2;
const SOUTH = 0;
const WEST = -Math.PI / 2;

/** Where the free yard behind the plaza begins. */
export const YARD = { x: 0, y: 0, z: 19, yaw: 0 };

export function buildCourse(): Level {
  const blocks: Block[] = [];
  const lanterns: Lantern[] = [];
  const motes: Mote[] = [];

  /** A block given by its edges: x from/to, z from/to, top, bottom. */
  const add = (kind: BlockKind, x0: number, x1: number, z0: number, z1: number, top: number, bottom = DEEP): void => {
    blocks.push({ kind, x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: Math.abs(x1 - x0) / 2, hz: Math.abs(z1 - z0) / 2, yaw: 0, top, rise: 0, bottom });
  };
  const turned = (kind: BlockKind, x: number, z: number, hx: number, hz: number, yaw: number, top: number, bottom = DEEP, rise = 0): void => {
    blocks.push({ kind, x, z, hx, hz, yaw, top, rise, bottom });
  };
  const lantern = (x: number, y: number, z: number): void => {
    lanterns.push({ x, y, z, out: 0 });
  };
  const line = (n: number, a: [number, number, number], b: [number, number, number], arc = 0): void => {
    for (let i = 0; i < n; i++) {
      const k = n === 1 ? 0.5 : i / (n - 1);
      motes.push({
        x: a[0] + (b[0] - a[0]) * k,
        y: a[1] + (b[1] - a[1]) * k + Math.sin(k * Math.PI) * arc,
        z: a[2] + (b[2] - a[2]) * k,
        taken: false,
      });
    }
  };

  // --- Plaza -------------------------------------------------------------------
  add('floor', -13, 13, -13, 13, 0);

  // --- North: hurdles, then gaps that grow -----------------------------------------
  add('floor', -3.5, 3.5, -36, -13, 0);
  add('hurdle', -2.6, 2.6, -19.25, -18.75, 0.9, 0);
  add('hurdle', -2.6, 2.6, -24.75, -24.25, 0.9, 0);
  add('hurdle', -2.6, 2.6, -30.5, -29.7, 1.1, 0);
  add('floor', -3.5, 3.5, -49, -40.5, 0);
  line(5, [0, 1, -36], [0, 1, -40.5], 1.7);
  add('floor', -3.5, 3.5, -62, -54, 0.8);
  line(5, [0, 1, -49], [0, 1.8, -54], 1.8);
  add('floor', -4, 4, -82, -70.5, 1);
  line(8, [0, 1.8, -62], [0, 2, -70.5], 3);

  // --- One wall, then two -------------------------------------------------------------
  add('wall', -4, -3.2, -97, -82.5, 8, -9);
  line(6, [-2.4, 3, -84], [-2.4, 3.2, -96], 0.7);
  add('floor', -4, 4, -108, -97, 1);
  add('wall', -3.4, -2.6, -121, -109, 8, -9);
  add('wall', 2.6, 3.4, -131, -118.5, 9, -9);
  line(4, [-1.9, 3, -111], [-1.9, 3.3, -119], 0.4);
  line(4, [1.9, 3.6, -122], [1.9, 3.6, -130], 0.4);
  add('floor', -6, 14, -154, -131, 1);

  // --- East: up the blocks, down the ramp ------------------------------------------------
  add('ledge', 14, 19, -143, -132, 3);
  add('ledge', 19, 24, -143, -132, 6.2);
  add('ledge', 24, 32, -143, -132, 8.2);
  turned('ramp', 43, -137.5, 5.5, 11, EAST, 8.2, DEEP, -8);
  line(7, [35, 7.9, -137.5], [53, 1.4, -137.5]);
  add('floor', 54, 68, -143, -132, 0.2);
  add('beam', 57, 57.7, -143.5, -131.5, 5.5, 1.35);
  add('beam', 61, 61.7, -143.5, -131.5, 5.5, 1.35);
  add('floor', 79, 100, -146, -130, 0.2);
  line(7, [68, 1.4, -137.5], [79, 1.4, -137.5], 2);

  // --- South: up the chimney, across the lanterns, off the edge ---------------------------
  add('wall', 81, 91, -130.4, -129.6, 11, 2.7);
  add('ledge', 80, 92, -126, -112, 9);
  add('floor', 80, 92, -130, -126, 0.2);
  line(4, [86, 2.5, -127.8], [86, 8, -127.8]);
  lantern(86, 10.8, -105);
  lantern(86, 11.2, -96.5);
  lantern(86, 10.4, -88.5);
  add('floor', 80, 92, -82, -66, 6);
  add('floor', 79, 93, -62, -38, -3);
  line(5, [86, 6.4, -65], [86, -1, -56], 1);

  // --- West: light feet, then everything at once ----------------------------------------------
  turned('floor', 71.5, -43, 2, 2, 0.3, -2.4);
  turned('floor', 63, -39.5, 2, 2, 0.8, -1.9);
  turned('floor', 54.5, -36, 2, 2, 0.2, -1.4);
  line(4, [79, -1.8, -45], [71.5, -1.2, -43], 1.4);
  line(4, [70.5, -1.4, -42.6], [63, -0.7, -39.5], 1.4);
  line(4, [62, -0.9, -39.1], [54.5, -0.2, -36], 1.4);
  add('floor', 22, 46, -39, -27, -0.8);
  add('hurdle', 39.2, 39.8, -37.5, -28.5, 0.15, -0.8);
  add('hurdle', 33.7, 34.3, -37.5, -28.5, 0.15, -0.8);
  add('floor', 22, 34, -27, -2, -0.8);
  add('beam', 21.5, 34.5, -19.6, -19, 3.4, 0.35);
  line(6, [22, 0.6, -7], [13, 1, -7], 1.4);

  // --- The yard behind the plaza: nothing to finish, just things to throw yourself at -----------
  add('floor', -24, 24, 17.5, 62, 0);
  line(4, [0, 1, 13], [0, 1, 17.5], 1.7);
  for (let i = 0; i < 5; i++) turned('hurdle', -14 + i * 0.4, 24 + i * 5, 2.2, 0.25, 0.12 * i, 0.85, 0);
  add('wall', 15, 15.8, 22, 46, 8, 0);
  add('wall', 20.4, 21.2, 22, 46, 8, 0);
  add('ledge', 5, 9, 30, 34, 1.8, 0);
  add('ledge', 5, 9, 34, 38, 3.6, 0);
  add('ledge', 5, 9, 38, 42, 5.4, 0);
  turned('ramp', 7, 49, 2, 7, NORTH, 0.02, 0, 5.38);
  turned('wall', -4, 34, 0.4, 7, 0.35, 5, 0);
  turned('wall', 0.6, 46, 0.4, 7, -0.4, 5, 0);
  lantern(-8, 4.2, 50);
  lantern(-15, 6, 54);
  lantern(-20, 7.6, 47);
  lantern(-14, 8.6, 41);
  add('ledge', -22, -17, 36, 42, 6.5, 0);

  const gates: Gate[] = [
    { x: 0, y: 0, z: 2, yaw: NORTH, hint: 'Run at the hurdles. At speed you vault them by yourself.' },
    { x: 0, y: 0, z: -33, yaw: NORTH, hint: '{jump} over the gaps. Keep your finger down to float further.' },
    { x: 0, y: 0.8, z: -57, yaw: NORTH, hint: 'Wide gap. {jump}, then {jump} again in the air to flip.' },
    { x: 0, y: 1, z: -75, yaw: NORTH, hint: '{jump} at the wall on the left and you will run along it.' },
    { x: 0, y: 1, z: -102, yaw: NORTH, hint: 'Wall to wall. {jump} while running to kick across.' },
    { x: 1, y: 1, z: -137.5, yaw: EAST, hint: 'Run straight at the blocks to climb them.' },
    { x: 28, y: 8.2, z: -137.5, yaw: EAST, hint: '{slide} down the ramp under the beams, then {jump}.' },
    { x: 86, y: 0.2, z: -138, yaw: SOUTH, hint: 'Run up the wall, then {jump} to kick from side to side.' },
    { x: 86, y: 9, z: -121, yaw: SOUTH, hint: '{jump}, then {dash} at each lantern. Every one gives your dash back.' },
    { x: 86, y: 6, z: -76, yaw: SOUTH, hint: 'Long drop. {jump}, then {slide} in the air to dive and roll out of it.' },
    { x: 86, y: -3, z: -47, yaw: WEST, hint: '{jump} from pillar to pillar. Keep moving.' },
    { x: 43.5, y: -0.8, z: -33, yaw: WEST, hint: '{slide} under the beam, then {dash} and {jump} over the last gap.' },
    { x: 5, y: 0, z: -7, yaw: WEST, hint: '' },
  ];

  return { blocks, lanterns, motes, gates, floor: -14 };
}
