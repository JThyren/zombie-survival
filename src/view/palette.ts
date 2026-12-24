import { Color } from 'three';
import type { BlockKind } from '../motion/level';

/** Night over a city of the future. Things you can use glow; the rest stays dark. */
export const PALETTE = {
  skyTop: new Color('#070618'),
  skyLow: new Color('#1d1550'),
  /** The city's light on the clouds. */
  dusk: new Color('#ff4f8f'),
  /** Where the distance fades to. */
  mist: new Color('#43277c'),
  /** Where the depths fade to: light rising from the streets. */
  depths: new Color('#9a2f80'),
  bone: new Color('#f4fbff'),
  left: new Color('#5ff0ff'),
  right: new Color('#ffc861'),
  scarf: new Color('#ff6a2b'),
  lantern: new Color('#ffb24a'),
  mote: new Color('#ffe08a'),
  dash: new Color('#5ff0ff'),
} as const;

/** A block's colour says what it is for. */
export const BLOCK_COLORS: Record<BlockKind, { side: string; top: string; edge: string }> = {
  floor: { side: '#1c2348', top: '#46548c', edge: '#35e6ff' },
  wall: { side: '#3b2a86', top: '#5a45b8', edge: '#a479ff' },
  hurdle: { side: '#7a4a10', top: '#a86d1c', edge: '#ffbf3d' },
  ledge: { side: '#14493f', top: '#2c7a66', edge: '#38ffb0' },
  beam: { side: '#6b1430', top: '#8a2245', edge: '#ff3f6b' },
  ramp: { side: '#1c2348', top: '#2456a8', edge: '#5aa9ff' },
};
