import { Color } from 'three';
import type { BlockKind } from '../motion/level';

/** A block's colour says what it is for. */
export const PALETTE = {
  skyTop: new Color('#071521'),
  skyLow: new Color('#1b4a5a'),
  dusk: new Color('#f0a068'),
  mist: new Color('#2c6f7c'),
  bone: new Color('#f6fff0'),
  left: new Color('#8ff5dc'),
  right: new Color('#ffd79a'),
  scarf: new Color('#ff7a3c'),
  lantern: new Color('#ffb24a'),
  mote: new Color('#ffe08a'),
  dash: new Color('#5ff0ff'),
} as const;

export const BLOCK_COLORS: Record<BlockKind, { side: string; top: string; edge: string }> = {
  floor: { side: '#33616b', top: '#5c939a', edge: '#a5efe2' },
  wall: { side: '#5a55a0', top: '#7d78c9', edge: '#cbc4ff' },
  hurdle: { side: '#a8792f', top: '#d9a94e', edge: '#ffe6a8' },
  ledge: { side: '#3f7d63', top: '#67b18c', edge: '#c0ffd9' },
  beam: { side: '#9a4a63', top: '#c46a83', edge: '#ffc4d2' },
  ramp: { side: '#33616b', top: '#4aa3b8', edge: '#a5efff' },
};
