import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector2,
  Vector3,
} from 'three';
import type { Rig } from '../motion/rig';
import { inAir } from './night/air';
import clothUrl from '../assets/runner/cloth.webp?inline';
import clothNormalUrl from '../assets/runner/cloth-normal.webp?inline';
import shoesUrl from '../assets/runner/shoes.webp?inline';
import skinUrl from '../assets/runner/skin.webp?inline';
import dataUrl from '../assets/runner/runner.bin?inline';

/**
 * A clothed human body hung on the rig. The rig only knows where joints are,
 * so each bone is given a full turn here: it points along the limb, and its
 * sideways axis is the hinge of the elbow or knee. Upper arms, forearms and
 * thighs are split in two bones, so a twist spreads out along the sleeve
 * instead of pinching at the joint.
 */

interface Header {
  vertices: number;
  indices: number;
  low: [number, number, number];
  high: [number, number, number];
  groups: [string, number, number][];
  bones: string[];
  joints: Record<'upperleg01' | 'lowerleg01' | 'foot' | 'upperarm01' | 'lowerarm01' | 'wrist' | 'neck01' | 'head', [number, number, number]>;
}

function decode(url: string): ArrayBuffer {
  const text = atob(url.slice(url.indexOf(',') + 1));
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes.buffer;
}

function readBody(): { head: Header; geometry: BufferGeometry } {
  const data = decode(dataUrl);
  const length = new DataView(data).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length))) as Header;
  let at = 4 + length;
  const take = <T>(make: new (b: ArrayBuffer, o: number, n: number) => T, count: number, size: number): T => {
    const part = new make(data, at, count);
    at += Math.ceil((count * size) / 4) * 4;
    return part;
  };
  const n = head.vertices;
  const packed = take(Uint16Array, n * 3, 2);
  const normal = take(Int8Array, n * 3, 1);
  const uv = take(Uint16Array, n * 2, 2);
  const bone = take(Uint8Array, n * 4, 1);
  const weight = take(Uint8Array, n * 4, 1);
  const index = take(Uint16Array, head.indices, 2);
  const position = new Float32Array(n * 3);
  for (let i = 0; i < position.length; i++) {
    const k = i % 3;
    position[i] = head.low[k] + (packed[i] / 65535) * (head.high[k] - head.low[k]);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3, true));
  geometry.setAttribute('uv', new BufferAttribute(uv, 2, true));
  geometry.setAttribute('skinIndex', new BufferAttribute(bone, 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(weight, 4, true));
  geometry.setIndex(new BufferAttribute(index, 1));
  head.groups.forEach(([, start, count], i) => geometry.addGroup(start, count, i));
  return { head, geometry };
}

const X = new Vector3(1, 0, 0);
const flip = (v: Vector3): Vector3 => new Vector3(-v.x, v.y, v.z);

/** A place and a turn: `along` is where the bone points, `hinge` its sideways axis. */
function frame(out: Matrix4, at: Vector3, along: Vector3, hinge: Vector3, stretch = 1): Matrix4 {
  const y = along.clone().normalize();
  const x = hinge.clone().addScaledVector(y, -hinge.dot(y)).normalize();
  const z = new Vector3().crossVectors(x, y);
  return out.makeBasis(x, y.multiplyScalar(stretch), z).setPosition(at);
}

export class Body {
  readonly mesh: SkinnedMesh;
  readonly ready: Promise<unknown>;
  private readonly rest: Record<string, Matrix4> = {};
  private readonly lengths: Record<'thigh' | 'shin' | 'arm' | 'fore', number>;
  private readonly bones: Record<string, Bone> = {};
  private readonly skeleton: Skeleton;

  constructor(private readonly rig: Rig) {
    const { head, geometry } = readBody();
    const loader = new TextureLoader();
    const loads: Promise<unknown>[] = [];
    const picture = (url: string, color = true): Texture => {
      let done: () => void = () => {};
      loads.push(new Promise<void>((resolve) => (done = resolve)));
      const t = loader.load(url, () => done(), undefined, () => done());
      if (color) t.colorSpace = SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    };
    const materials = [
      new MeshStandardMaterial({ map: picture(clothUrl), normalMap: picture(clothNormalUrl, false), normalScale: new Vector2(1.3, 1.3), roughness: 0.42, side: 2 }),
      new MeshStandardMaterial({ map: picture(skinUrl), roughness: 0.45 }),
      new MeshStandardMaterial({ map: picture(shoesUrl), roughness: 0.5 }),
    ];
    materials.forEach((m, i) => inAir(m, undefined, `body${i}`));
    this.ready = Promise.all(loads);

    const j = Object.fromEntries(Object.entries(head.joints).map(([k, v]) => [k, new Vector3(...v)])) as Record<keyof Header['joints'], Vector3>;
    // The rig's ankles sit closer to the ground than real ones.
    j.foot.y = 0.07;
    this.lengths = {
      thigh: j.upperleg01.distanceTo(j.lowerleg01),
      shin: j.lowerleg01.distanceTo(j.foot),
      arm: j.upperarm01.distanceTo(j.lowerarm01),
      fore: j.lowerarm01.distanceTo(j.wrist),
    };
    const list = head.bones.map((name) => {
      const b = new Bone();
      b.name = name;
      b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false;
      this.bones[name] = b;
      return b;
    });
    this.restPose(j);
    this.skeleton = new Skeleton(
      list,
      list.map((b) => this.rest[b.name].clone().invert()),
    );
    this.mesh = new SkinnedMesh(geometry, materials);
    this.mesh.bind(this.skeleton, new Matrix4());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  private restPose(j: Record<keyof Header['joints'], Vector3>): void {
    const up = new Vector3(0, 1, 0);
    const set = (name: string, at: Vector3, along: Vector3, hinge: Vector3): void => {
      this.rest[name] = frame(new Matrix4(), at, along, hinge);
    };
    const pelvis = new Vector3(0, j.upperleg01.y + 0.03, j.upperleg01.z);
    const chest = pelvis.clone().setY(pelvis.y + 0.3);
    const neck = pelvis.clone().setY(pelvis.y + 0.53);
    set('pelvis', pelvis, up, X);
    set('spine', pelvis.clone().lerp(chest, 0.5), up, X);
    set('chest', chest, up, X);
    set('neck', neck, up, X);
    set('head', neck.clone().setY(neck.y + 0.2), up, X);
    for (const side of ['L', 'R'] as const) {
      const at = (v: Vector3): Vector3 => (side === 'L' ? v.clone() : flip(v));
      const hip = at(j.upperleg01);
      const knee = at(j.lowerleg01);
      const ankle = at(j.foot);
      const shoulder = at(j.upperarm01);
      const elbow = at(j.lowerarm01);
      const wrist = at(j.wrist);
      const thigh = knee.clone().sub(hip);
      const shin = ankle.clone().sub(knee);
      set('thighA' + side, hip, thigh, X);
      set('thighB' + side, hip, thigh, X);
      set('shin' + side, knee, shin, X);
      set('foot' + side, ankle, new Vector3(0, 0, 1), X);
      set('toe' + side, ankle.clone().add(new Vector3(0, -0.045, 0.155)), new Vector3(0, 0, 1), X);
      const upper = elbow.clone().sub(shoulder);
      const fore = wrist.clone().sub(elbow);
      const hinge = new Vector3().crossVectors(upper, fore);
      set('collar' + side, shoulder, up, X);
      set('armA' + side, shoulder, upper, hinge);
      set('armB' + side, shoulder, upper, hinge);
      set('foreA' + side, elbow, fore, hinge);
      set('foreB' + side, elbow, fore, hinge);
      set('hand' + side, wrist, fore, hinge);
    }
  }

  /** Move the body to where the rig is now. */
  update(): void {
    const { rig, bones, lengths } = this;
    const j = rig.joints;
    const { pelvis, chest } = rig.turns;
    const q = new Quaternion();
    const one = new Vector3(1, 1, 1);
    const v = new Vector3();
    const put = (name: string, at: Vector3, turn: Quaternion): void => {
      bones[name].matrixWorld.compose(at, turn, one);
    };
    put('pelvis', j.pelvis, pelvis);
    put('spine', v.lerpVectors(j.pelvis, j.chest, 0.5), q.slerpQuaternions(pelvis, chest, 0.5));
    put('chest', j.chest, chest);
    put('neck', j.neck, q.slerpQuaternions(chest, rig.gaze, 0.45));
    // The rig's head joint is the middle of the head; turn it about the top of the neck.
    v.set(0, 0.13, 0).applyQuaternion(q).add(j.neck);
    v.add(new Vector3(0, 0.07, 0).applyQuaternion(rig.gaze));
    put('head', v, rig.gaze);

    for (const side of ['L', 'R'] as const) {
      const hip = j[`hip${side}`];
      const knee = j[`knee${side}`];
      const foot = j[`foot${side}`];
      const toe = j[`toe${side}`];
      const thigh = knee.clone().sub(hip);
      const shin = foot.clone().sub(knee);
      const wide = X.clone().applyQuaternion(pelvis);
      // A straight leg has no hinge of its own, so it borrows the hips' sideways axis.
      const hinge = new Vector3().crossVectors(thigh, shin).multiplyScalar(1 / (thigh.length() * shin.length()));
      hinge.addScaledVector(wide, 0.22);
      frame(bones['thighA' + side].matrixWorld, hip, thigh, hinge.clone().lerp(wide, 0.5), thigh.length() / lengths.thigh);
      frame(bones['thighB' + side].matrixWorld, hip, thigh, hinge, thigh.length() / lengths.thigh);
      frame(bones['shin' + side].matrixWorld, knee, shin, hinge, shin.length() / lengths.shin);
      const sole = toe.clone().sub(foot);
      frame(bones['foot' + side].matrixWorld, foot, sole, hinge);
      const ball = new Vector3(0, 0.155, 0).applyMatrix4(bones['foot' + side].matrixWorld);
      const down = new Vector3().setFromMatrixColumn(bones['foot' + side].matrixWorld, 2);
      ball.addScaledVector(down, 0.045);
      // On tiptoe the toes stay flat on the ground.
      const flat = sole.clone().normalize();
      if (flat.y < -0.15 && rig.grounded) flat.y *= 0.2;
      frame(bones['toe' + side].matrixWorld, ball, flat, hinge);

      const shoulder = j[`shoulder${side}`];
      const elbow = j[`elbow${side}`];
      const hand = j[`hand${side}`];
      const upper = elbow.clone().sub(shoulder);
      const fore = hand.clone().sub(elbow);
      const across = X.clone().negate().applyQuaternion(chest);
      const bend = new Vector3().crossVectors(upper, fore).multiplyScalar(1 / (upper.length() * fore.length()));
      bend.addScaledVector(across, 0.2);
      put('collar' + side, shoulder, chest);
      frame(bones['armA' + side].matrixWorld, shoulder, upper, bend.clone().lerp(across, 0.5), upper.length() / lengths.arm);
      frame(bones['armB' + side].matrixWorld, shoulder, upper, bend, upper.length() / lengths.arm);
      frame(bones['foreA' + side].matrixWorld, elbow, fore, bend, fore.length() / lengths.fore);
      bones['foreB' + side].matrixWorld.copy(bones['foreA' + side].matrixWorld);
      frame(bones['hand' + side].matrixWorld, hand, fore, bend);
    }
  }
}
