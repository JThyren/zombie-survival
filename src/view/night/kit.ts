import { BufferAttribute, BufferGeometry, Color, type ColorRepresentation, Matrix3, Matrix4, Vector3 } from 'three';

/**
 * Builds the solid parts of a rooftop out of bevelled boxes, pipes and turned
 * shapes. Everything with the same surface ends up in one mesh, and texture
 * coordinates are in metres, so nothing is ever stretched.
 */

export type Surface = 'roof' | 'concrete' | 'brick' | 'metal' | 'paint' | 'louvre' | 'grille' | 'corrugated' | 'glow';

class Batch {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly uv: number[] = [];
  readonly color: number[] = [];
  readonly index: number[] = [];
}

interface Look {
  tint?: ColorRepresentation;
  bevel?: number;
  /** How dark the bottom edge is, where less light gets in. */
  ground?: number;
  /** Leave out the underside. */
  open?: boolean;
}

export interface Footprint {
  x: number;
  z: number;
  w: number;
  d: number;
  turn: number;
  y: number;
}

const color = new Color();

export class Kit {
  readonly batches = new Map<Surface, Batch>();
  /** Where things stand on the roof, for the dark, dry-looking edge around them. */
  readonly footprints: Footprint[] = [];
  private readonly m = new Matrix4();
  private readonly n = new Matrix3();
  private turn = 0;
  private origin = new Vector3();

  /** Work in a place of its own: everything inside is moved and turned together. */
  at(x: number, y: number, z: number, turn: number, build: () => void): void {
    const before = this.m.clone();
    const wasTurn = this.turn;
    const wasOrigin = this.origin.clone();
    this.m.multiply(new Matrix4().makeRotationY(turn).setPosition(x, y, z));
    this.turn += turn;
    this.origin.setFromMatrixPosition(this.m);
    this.n.setFromMatrix4(this.m);
    build();
    this.m.copy(before);
    this.turn = wasTurn;
    this.origin.copy(wasOrigin);
    this.n.setFromMatrix4(this.m);
  }

  private batch(surface: Surface): Batch {
    let b = this.batches.get(surface);
    if (!b) this.batches.set(surface, (b = new Batch()));
    return b;
  }

  private readonly p = new Vector3();

  private vertex(b: Batch, at: Vector3, normal: Vector3, u: number, v: number, shade: number): number {
    this.p.copy(at).applyMatrix4(this.m);
    b.position.push(this.p.x, this.p.y, this.p.z);
    this.p.copy(normal).applyMatrix3(this.n).normalize();
    b.normal.push(this.p.x, this.p.y, this.p.z);
    b.uv.push(u, v);
    b.color.push(color.r * shade, color.g * shade, color.b * shade);
    return b.position.length / 3 - 1;
  }

  /** A box centred on x and z, standing on y, with its edges taken off. */
  box(surface: Surface, x: number, y: number, z: number, w: number, h: number, d: number, look: Look = {}): void {
    const b = this.batch(surface);
    color.set(look.tint ?? '#ffffff');
    const c = Math.min(look.bevel ?? 0.015, w / 3, h / 3, d / 3);
    const half = [w / 2, h / 2, d / 2];
    const middle = new Vector3(x, y + h / 2, z);
    const low = look.ground ?? 1;
    const at = new Vector3();
    const normal = new Vector3();
    const ring: number[][] = [];
    for (let axis = 0; axis < 3; axis++) {
      const a1 = (axis + 1) % 3;
      const a2 = (axis + 2) % 3;
      for (const s of [1, -1]) {
        const face: number[] = [];
        for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const e = [0, 0, 0];
          e[axis] = s * half[axis];
          e[a1] = i * (half[a1] - c);
          e[a2] = j * (half[a2] - c);
          at.fromArray(e).add(middle);
          normal.set(0, 0, 0).setComponent(axis, s);
          const uv = axis === 1 ? [at.x, at.z] : axis === 0 ? [at.z, at.y] : [at.x, at.y];
          face.push(this.vertex(b, at, normal, uv[0], uv[1], e[1] < 0 ? low : 1));
        }
        ring.push(face);
        if (axis === 1 && s < 0 && look.open !== false) continue;
        if (s > 0) b.index.push(face[0], face[1], face[2], face[0], face[2], face[3]);
        else b.index.push(face[0], face[2], face[1], face[0], face[3], face[2]);
      }
    }
    if (c < 0.004) return;
    // The bevels share the faces' corners, so light rolls softly over the edges.
    const corner = (axis: number, signs: number[]): number => {
      const face = ring[axis * 2 + (signs[axis] > 0 ? 0 : 1)];
      const i = signs[(axis + 1) % 3];
      const j = signs[(axis + 2) % 3];
      return face[j < 0 ? (i < 0 ? 0 : 1) : i > 0 ? 2 : 3];
    };
    for (let axis = 0; axis < 3; axis++) {
      const a1 = (axis + 1) % 3;
      const a2 = (axis + 2) % 3;
      for (const i of [-1, 1]) {
        for (const j of [-1, 1]) {
          const s0 = [0, 0, 0];
          s0[axis] = -1;
          s0[a1] = i;
          s0[a2] = j;
          const s1 = [...s0];
          s1[axis] = 1;
          const q = [corner(a1, s0), corner(a1, s1), corner(a2, s1), corner(a2, s0)];
          if (i * j < 0) q.reverse();
          b.index.push(q[0], q[2], q[1], q[0], q[3], q[2]);
        }
      }
    }
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        for (const sz of [-1, 1]) {
          const s = [sx, sy, sz];
          const t = [corner(0, s), corner(1, s), corner(2, s)];
          if (sx * sy * sz < 0) t.reverse();
          b.index.push(...t);
        }
  }

  /** Remember that something stands here. */
  stand(x: number, z: number, w: number, d: number): void {
    const p = new Vector3(x, 0, z).applyMatrix4(this.m);
    this.footprints.push({ x: p.x, z: p.z, w, d, turn: this.turn, y: p.y });
  }

  /** A round pipe through these points, with short bends at the corners. */
  pipe(surface: Surface, points: [number, number, number][], r: number, look: Look = {}, sides = 10): void {
    const path: Vector3[] = [];
    const raw = points.map((p) => new Vector3(...p));
    raw.forEach((p, i) => {
      const a = raw[i - 1];
      const c = raw[i + 1];
      if (!a || !c) {
        path.push(p);
        return;
      }
      const cut = Math.min(r * 2.6, p.distanceTo(a) / 2, p.distanceTo(c) / 2);
      const from = p.clone().add(a.clone().sub(p).setLength(cut));
      const to = p.clone().add(c.clone().sub(p).setLength(cut));
      for (let k = 0; k <= 4; k++) {
        const t = k / 4;
        path.push(from.clone().multiplyScalar((1 - t) ** 2).addScaledVector(p, 2 * t * (1 - t)).addScaledVector(to, t * t));
      }
    });
    const b = this.batch(surface);
    color.set(look.tint ?? '#ffffff');
    const side = new Vector3();
    const up = new Vector3();
    const along = new Vector3();
    const normal = new Vector3();
    let length = 0;
    let last: number[] = [];
    path.forEach((p, i) => {
      along.subVectors(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)]).normalize();
      if (i === 0) side.set(0, 1, 0).cross(along);
      if (side.lengthSq() < 0.01) side.set(1, 0, 0);
      side.addScaledVector(along, -side.dot(along)).normalize();
      up.crossVectors(along, side);
      if (i) length += p.distanceTo(path[i - 1]);
      const now: number[] = [];
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        normal.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
        now.push(this.vertex(b, p.clone().addScaledVector(normal, r), normal, (k / sides) * r * 6.28, length, 1));
      }
      if (i) for (let k = 0; k < sides; k++) b.index.push(last[k], last[k + 1], now[k], last[k + 1], now[k + 1], now[k]);
      last = now;
    });
  }

  /** A shape turned on a lathe: pairs of radius and height, from the bottom up. */
  turned(surface: Surface, x: number, y: number, z: number, profile: [number, number][], look: Look = {}, sides = 20): void {
    const b = this.batch(surface);
    color.set(look.tint ?? '#ffffff');
    const normal = new Vector3();
    const at = new Vector3();
    let run = 0;
    for (let i = 0; i < profile.length - 1; i++) {
      const [r0, h0] = profile[i];
      const [r1, h1] = profile[i + 1];
      const step = Math.hypot(r1 - r0, h1 - h0);
      if (step < 1e-6) continue;
      const rows: number[][] = [[], []];
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        normal.set(Math.sin(a) * (h1 - h0), r0 - r1, Math.cos(a) * (h1 - h0)).normalize();
        [[r0, h0, run], [r1, h1, run + step]].forEach(([r, h, v], row) => {
          at.set(x + Math.sin(a) * r, y + h, z + Math.cos(a) * r);
          rows[row].push(this.vertex(b, at, normal, (k / sides) * 6.28 * Math.max(r0, r1), v, i === 0 && row === 0 ? (look.ground ?? 1) : 1));
        });
      }
      for (let k = 0; k < sides; k++) b.index.push(rows[0][k], rows[0][k + 1], rows[1][k], rows[0][k + 1], rows[1][k + 1], rows[1][k]);
      run += step;
    }
  }

  geometry(surface: Surface): BufferGeometry | null {
    const b = this.batches.get(surface);
    if (!b) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(b.position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(b.normal), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(b.uv), 2));
    g.setAttribute('color', new BufferAttribute(new Float32Array(b.color), 3));
    g.setIndex(b.index);
    return g;
  }
}
