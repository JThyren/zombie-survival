import { bestMatch, CAST_THRESHOLD, pathLength, recognize, SAMPLES, similarity, TAP_LENGTH, toShape, type Point, type Rune, type Shape } from './recognizer';

/** Finger travel, in CSS pixels, before a stroke may cast without being lifted. */
const EAGER_LENGTH = 28;
const EAGER_CURVED = 70;
const EAGER_SCORE = 0.86;
const EAGER_MARGIN = 0.12;
/** Follow-on strokes must be more deliberate, because a flick often ends in a little curl. */
const CHAIN_LENGTH = 44;
const CHAIN_SCORE = 0.9;
/** How far to look back along the finger's path to see which way it is going. */
const LOOK_BACK = 16;
const TURN = Math.cos((55 * Math.PI) / 180);
const REST = 0.12;
const REST_WINDOW = 0.18;

export interface Cast<Id extends string> {
  id: Id;
  /** The part of the stroke that made it, for drawing. */
  points: Point[];
}

interface Drawing {
  points: Point[];
}

/**
 * Turns a finger's path into moves while it is still being drawn.
 *
 * Waiting for the finger to lift would be too late for a jump. So a move is
 * cast as soon as the line so far can only mean one thing, and the finger can
 * carry straight on into the next one: up, then right, is a jump and a dash.
 */
export class Caster<Id extends string> {
  private runes: Rune<Id>[] = [];
  /** Runes that another rune begins with. They have to wait for the lift. */
  private readonly waits = new Set<Id>();
  private drawing: Drawing | null = null;
  private times: number[] = [];
  private from = 0;
  private checked = 0;
  private spent: { x: number; y: number; at: number } | null = null;
  private casts = 0;
  private resting = false;

  learn(runes: Rune<Id>[]): void {
    this.runes = runes;
    this.waits.clear();
    for (const rune of runes) {
      const others = runes.filter((r) => r.id !== rune.id).flatMap((r) => r.samples);
      if (rune.samples.some((s) => s.tap || others.some((o) => startsLike(o, s)))) this.waits.add(rune.id);
    }
  }

  /** Whether a move happens mid-stroke, rather than when the finger lifts. */
  instant(id: Id): boolean {
    return !this.waits.has(id);
  }

  /** Length of the line that hasn't become a move yet. */
  pending(drawing: Drawing | null): number {
    if (!drawing || drawing !== this.drawing || this.spent) return 0;
    return pathLength(drawing.points.slice(this.from));
  }

  /** Read whatever has been drawn since last time. */
  update(drawing: Drawing, now: number): Cast<Id>[] {
    if (drawing !== this.drawing) this.begin(drawing);
    const { points } = drawing;
    const casts: Cast<Id>[] = [];
    for (let i = this.times.length; i < points.length; i++) {
      this.times.push(now);
      if (this.spent) this.watchForTurn(points, i);
      if (this.spent) continue;
      if (this.resting) while (now - this.times[this.from] > REST_WINDOW && this.from < i) this.from++;
      const cast = this.tryNow(points, i);
      if (cast) casts.push(cast);
    }
    // A finger held still is ready to flick again without lifting.
    const last = this.times.length - 1;
    if (this.spent && now - this.times[last] > REST) {
      this.spent = null;
      this.resting = true;
      this.from = this.checked = last;
    }
    return casts;
  }

  /** The finger lifted: anything left over is cast now, or fizzles. */
  finish(drawing: Drawing, now: number): { casts: Cast<Id>[]; fizzled: boolean } {
    const casts = this.update(drawing, now);
    if (!this.spent) {
      const points = drawing.points.slice(this.from);
      const length = pathLength(points);
      if (!this.casts || length > CHAIN_LENGTH) {
        const match = recognize(toShape(points), this.runes);
        if (match && (!this.casts || match.score > CAST_THRESHOLD)) {
          this.casts++;
          casts.push({ id: match.id, points });
        }
      }
    }
    const fizzled = this.casts === 0 && pathLength(drawing.points) > TAP_LENGTH;
    this.drawing = null;
    return { casts, fizzled };
  }

  private begin(drawing: Drawing): void {
    this.drawing = drawing;
    this.times = [];
    this.from = this.checked = this.casts = 0;
    this.spent = null;
    this.resting = false;
  }

  private tryNow(points: Point[], i: number): Cast<Id> | null {
    const p = points[i];
    const seen = points[this.checked];
    if (Math.hypot(p.x - seen.x, p.y - seen.y) < 5) return null;
    this.checked = i;
    const line = points.slice(this.from, i + 1);
    const length = pathLength(line);
    const chained = this.casts > 0;
    if (length < (chained ? CHAIN_LENGTH : EAGER_LENGTH)) return null;
    const match = bestMatch(toShape(line), this.runes);
    if (!match || this.waits.has(match.id) || match.score < (chained ? CHAIN_SCORE : EAGER_SCORE) || match.margin < EAGER_MARGIN) return null;
    const rune = this.runes.find((r) => r.id === match.id)!;
    if (length < EAGER_CURVED && !rune.samples.some(straight)) return null;
    const first = line[0];
    const d = Math.hypot(p.x - first.x, p.y - first.y) || 1;
    this.spent = { x: (p.x - first.x) / d, y: (p.y - first.y) / d, at: i };
    this.casts++;
    this.resting = false;
    return { id: match.id, points: line };
  }

  /** After a cast the rest of the flick is ignored, until the finger sets off another way. */
  private watchForTurn(points: Point[], i: number): void {
    const { x, y, at } = this.spent!;
    const p = points[i];
    for (let a = i - 1; a >= at; a--) {
      const dx = p.x - points[a].x;
      const dy = p.y - points[a].y;
      const d = Math.hypot(dx, dy);
      if (d < LOOK_BACK) continue;
      if ((dx * x + dy * y) / d < TURN) {
        this.spent = null;
        this.from = this.checked = a;
      }
      return;
    }
  }
}

const at = (s: Shape, i: number): Point => ({ x: s.pos[i * 2], y: s.pos[i * 2 + 1] });

function straight(s: Shape): boolean {
  if (s.tap) return false;
  const a = at(s, 0);
  const b = at(s, SAMPLES - 1);
  let length = 0;
  for (let i = 1; i < SAMPLES; i++) length += Math.hypot(at(s, i).x - at(s, i - 1).x, at(s, i).y - at(s, i - 1).y);
  return Math.hypot(b.x - a.x, b.y - a.y) > length * 0.94;
}

/** Could the first part of `whole` be mistaken for `part`? Loops can start anywhere, so any side counts. */
function startsLike(whole: Shape, part: Shape): boolean {
  if (whole.tap || part.tap) return false;
  for (let start = 0; start < (whole.closed ? SAMPLES : 1); start += 4) {
    for (let n = 6; n < SAMPLES; n += 3) {
      for (const way of whole.closed ? [1, -1] : [1]) {
        const points: Point[] = [];
        // Scaled up, so that thinning out close points doesn't apply.
        for (let i = 0; i < n; i++) {
          const p = at(whole, (((start + i * way) % SAMPLES) + SAMPLES) % SAMPLES);
          points.push({ x: p.x * 900, y: p.y * 900 });
        }
        if (similarity(toShape(points), part) > EAGER_SCORE - 0.04) return true;
      }
    }
  }
  return false;
}
