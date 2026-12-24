import { RUNES, type RuneId } from '../game/runes';
import { CONFIRM_THRESHOLD, CONFLICT_THRESHOLD, similarity, type Rune, type Shape } from './recognizer';
import { STROKES, suggestedShape, type StrokeName } from './shapes';

export type Bindings = Partial<Record<RuneId, Shape[]>>;

/** The player's own runes: which shape casts what. */
export class Runebook {
  constructor(private readonly bindings: Bindings) {}

  has(id: RuneId): boolean {
    return !!this.bindings[id]?.length;
  }

  /** The drawing to show for a rune: the player's own, or else the suggestion. */
  shape(id: RuneId): Shape {
    return this.bindings[id]?.[0] ?? this.suggestion(id);
  }

  /** Another rune this shape would be mixed up with, if any. */
  conflict(shape: Shape, id: RuneId): RuneId | null {
    let worst: RuneId | null = null;
    let score = CONFLICT_THRESHOLD;
    for (const other of Object.keys(this.bindings) as RuneId[]) {
      if (other === id) continue;
      for (const sample of this.bindings[other] ?? []) {
        const s = similarity(shape, sample);
        if (s >= score) {
          score = s;
          worst = other;
        }
      }
    }
    return worst;
  }

  /** A ready-made shape that doesn't clash with what the player already uses. */
  suggestion(id: RuneId): Shape {
    const names: StrokeName[] = [...RUNES[id].suggestions, ...(Object.keys(STROKES) as StrokeName[])];
    const free = names.find((name) => !this.conflict(suggestedShape(name), id));
    return suggestedShape(free ?? names[0]);
  }

  matches(first: Shape, second: Shape): boolean {
    return similarity(first, second) >= CONFIRM_THRESHOLD;
  }

  bind(id: RuneId, samples: Shape[]): void {
    this.bindings[id] = samples;
  }

  known(ids: readonly RuneId[]): Rune<RuneId>[] {
    return ids.filter((id) => this.has(id)).map((id) => ({ id, samples: this.bindings[id]! }));
  }
}
