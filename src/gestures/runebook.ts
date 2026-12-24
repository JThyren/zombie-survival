import { CONFIRM_THRESHOLD, CONFLICT_THRESHOLD, similarity, type Rune, type Shape } from './recognizer';
import { STROKES, suggestedShape, type StrokeName } from './shapes';

export type Bindings<Id extends string = string> = Partial<Record<Id, Shape[]>>;

/** What a rune is called and which ready-made shapes suit it. */
export interface RuneInfo {
  name: string;
  blurb: string;
  color: string;
  suggestions: readonly StrokeName[];
}

/** The player's own runes: which shape casts what. */
export class Runebook<Id extends string = string> {
  constructor(
    private readonly bindings: Bindings<Id>,
    readonly info: Record<Id, RuneInfo>,
  ) {}

  has(id: Id): boolean {
    return !!this.bindings[id]?.length;
  }

  /** The drawing to show for a rune: the player's own, or else the suggestion. */
  shape(id: Id): Shape {
    return this.bindings[id]?.[0] ?? this.suggestion(id);
  }

  /** Another rune this shape would be mixed up with, if any. */
  conflict(shape: Shape, id: Id): Id | null {
    let worst: Id | null = null;
    let score = CONFLICT_THRESHOLD;
    for (const other of Object.keys(this.bindings) as Id[]) {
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
  suggestion(id: Id): Shape {
    const names: StrokeName[] = [...this.info[id].suggestions, ...(Object.keys(STROKES) as StrokeName[])];
    const free = names.find((name) => !this.conflict(suggestedShape(name), id));
    return suggestedShape(free ?? names[0]);
  }

  matches(first: Shape, second: Shape): boolean {
    return similarity(first, second) >= CONFIRM_THRESHOLD;
  }

  bind(id: Id, samples: Shape[]): void {
    this.bindings[id] = samples;
  }

  known(ids: readonly Id[]): Rune<Id>[] {
    return ids.filter((id) => this.has(id)).map((id) => ({ id, samples: this.bindings[id]! }));
  }
}
