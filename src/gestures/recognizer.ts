/**
 * Single-stroke shape recogniser.
 *
 * Players invent their own runes, so there is nothing to train ahead of time:
 * a rune is one or two example strokes, and a new stroke is scored against
 * them. It is related to the "$1" / Protractor family of recognisers, with
 * three changes that matter for this game:
 *
 *  - Direction counts. A flick up and a flick right are different runes, so
 *    strokes are only allowed to rotate a little, and rotating costs score.
 *  - Closed shapes (circle, triangle...) match wherever you start them and
 *    whichever way round you go, because under pressure nobody remembers.
 *  - Both the position and the heading of the line are compared. Position
 *    alone can't tell a triangle from a circle; heading can.
 */

export interface Point {
  x: number;
  y: number;
}

/** A stroke reduced to a comparable form. */
export interface Shape {
  /** A tap has no direction or form; it only matches other taps. */
  tap: boolean;
  closed: boolean;
  /** SAMPLES points, centred on the origin, scaled to unit size. x0,y0,x1,y1... */
  pos: number[];
}

export const SAMPLES = 32;
/** Strokes shorter than this (CSS pixels) are taps. */
export const TAP_LENGTH = 16;

// Measured with test/sloppy.ts: different shapes score at most about 0.78
// against each other (circle and triangle, at 0.93, are the exception), while
// hurried redraws of the same shape score 0.83 and up.

/** A stroke scoring this well always casts. */
export const CAST_THRESHOLD = 0.8;
/** A messier stroke still casts if no other rune comes close to it. */
export const LOOSE_THRESHOLD = 0.7;
export const LOOSE_MARGIN = 0.15;
/** Two runes scoring above this against each other are too alike to coexist. */
export const CONFLICT_THRESHOLD = 0.85;
/** The second drawing must match the first at least this well when binding. */
export const CONFIRM_THRESHOLD = 0.78;

const MAX_ROTATION = (22 * Math.PI) / 180;
const ROTATION_COST = 0.22; // score lost per radian of rotation
const CLOSED_GAP = 0.2; // start/end gap, relative to path length
const HEADING_SPAN = 2;
const MIN_SPACING = 3; // CSS pixels

export function pathLength(points: readonly Point[]): number {
  let d = 0;
  for (let i = 1; i < points.length; i++) {
    d += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return d;
}

function resample(points: readonly Point[], n: number): Point[] {
  const total = pathLength(points);
  const step = total / (n - 1);
  const out: Point[] = [{ ...points[0] }];
  let travelled = 0;
  let next = step;
  for (let i = 1; i < points.length && out.length < n; i++) {
    const a = points[i - 1];
    const b = points[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    while (seg > 0 && travelled + seg >= next && out.length < n) {
      const t = (next - travelled) / seg;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      next += step;
    }
    travelled += seg;
  }
  const last = points[points.length - 1];
  while (out.length < n) out.push({ ...last });
  return out;
}

/**
 * Drop points that barely moved. A slow finger jitters in place, which would
 * otherwise add path length there and skew where the samples fall.
 */
function thin(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= MIN_SPACING) out.push(p);
  }
  return out;
}

export function toShape(raw: readonly Point[]): Shape {
  const points = thin(raw);
  const length = pathLength(points);
  if (points.length < 2 || length < TAP_LENGTH) {
    return { tap: true, closed: false, pos: [] };
  }
  const pts = resample(points, SAMPLES);
  const first = pts[0];
  const last = pts[pts.length - 1];
  const closed = Math.hypot(last.x - first.x, last.y - first.y) < CLOSED_GAP * length;

  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
  }
  cx /= pts.length;
  cy /= pts.length;
  let sq = 0;
  for (const p of pts) sq += (p.x - cx) ** 2 + (p.y - cy) ** 2;
  const size = Math.sqrt(sq) || 1;
  const pos: number[] = [];
  for (const p of pts) pos.push((p.x - cx) / size, (p.y - cy) / size);
  return { tap: false, closed, pos };
}

/** Unit heading along the stroke at each sample. */
function headings(pos: readonly number[], closed: boolean): number[] {
  const n = pos.length / 2;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    let a = i - HEADING_SPAN;
    let b = i + HEADING_SPAN;
    if (closed) {
      a = (a + n) % n;
      b = b % n;
    } else {
      a = Math.max(0, a);
      b = Math.min(n - 1, b);
    }
    const dx = pos[b * 2] - pos[a * 2];
    const dy = pos[b * 2 + 1] - pos[a * 2 + 1];
    const len = Math.hypot(dx, dy) || 1;
    out.push(dx / len, dy / len);
  }
  return out;
}

function reversed(pos: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = pos.length / 2 - 1; i >= 0; i--) out.push(pos[i * 2], pos[i * 2 + 1]);
  return out;
}

function shifted(pos: readonly number[], by: number): number[] {
  const k = by * 2;
  return [...pos.slice(k), ...pos.slice(0, k)];
}

/** Similarity of two aligned strokes, allowing a small rotation. */
function compareAligned(a: readonly number[], b: readonly number[], closed: boolean): number {
  let dot = 0;
  let cross = 0;
  for (let i = 0; i < a.length; i += 2) {
    dot += a[i] * b[i] + a[i + 1] * b[i + 1];
    cross += a[i] * b[i + 1] - a[i + 1] * b[i];
  }
  // Angle that best rotates a onto b, kept within limits.
  const angle = Math.max(-MAX_ROTATION, Math.min(MAX_ROTATION, Math.atan2(cross, dot)));
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const position = dot * cos + cross * sin;

  const ha = headings(a, closed);
  const hb = headings(b, closed);
  let hd = 0;
  let hc = 0;
  for (let i = 0; i < ha.length; i += 2) {
    hd += ha[i] * hb[i] + ha[i + 1] * hb[i + 1];
    hc += ha[i] * hb[i + 1] - ha[i + 1] * hb[i];
  }
  const heading = (hd * cos + hc * sin) / (ha.length / 2);
  return 0.5 * position + 0.5 * heading - ROTATION_COST * Math.abs(angle);
}

/** How alike two shapes are: 1 is identical, 0 or below is unrelated. */
export function similarity(a: Shape, b: Shape): number {
  if (a.tap || b.tap) return a.tap && b.tap ? 1 : 0;
  let best = compareAligned(a.pos, b.pos, false);
  if (a.closed && b.closed) {
    for (const candidate of [a.pos, reversed(a.pos)]) {
      for (let s = 0; s < SAMPLES; s += 2) {
        best = Math.max(best, compareAligned(shifted(candidate, s), b.pos, true));
      }
    }
  }
  return best;
}

export interface Rune<Id extends string = string> {
  id: Id;
  samples: Shape[];
}

export interface Match<Id extends string = string> {
  id: Id;
  score: number;
  /** How far ahead of the next-best rune this is. */
  margin: number;
}

/** Best-matching rune for a stroke, whatever the score; null if there are none. */
export function bestMatch<Id extends string>(shape: Shape, runes: readonly Rune<Id>[]): Match<Id> | null {
  let best: Match<Id> | null = null;
  for (const rune of runes) {
    const score = Math.max(...rune.samples.map((sample) => similarity(shape, sample)));
    if (!best) best = { id: rune.id, score, margin: score };
    else if (score > best.score) best = { id: rune.id, score, margin: score - best.score };
    else best.margin = Math.min(best.margin, best.score - score);
  }
  return best;
}

/** The rune a stroke casts, or null if it doesn't look enough like any of them. */
export function recognize<Id extends string>(shape: Shape, runes: readonly Rune<Id>[]): Match<Id> | null {
  const match = bestMatch(shape, runes);
  if (!match) return null;
  const clear = match.score >= CAST_THRESHOLD;
  const onlyCandidate = match.score >= LOOSE_THRESHOLD && match.margin >= LOOSE_MARGIN;
  return clear || onlyCandidate ? match : null;
}
