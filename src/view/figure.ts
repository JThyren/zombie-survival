import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { BONES, JOINTS, type Joint, type Rig } from '../motion/rig';
import type { Runner } from '../motion/runner';
import { PALETTE } from './palette';

const UP = new Vector3(0, 1, 0);
const JOINT_SIZE: Partial<Record<Joint, number>> = {
  pelvis: 0.095,
  chest: 0.085,
  head: 0.001,
  neck: 0.055,
  handL: 0.062,
  handR: 0.062,
  footL: 0.06,
  footR: 0.06,
  toeL: 0.05,
  toeR: 0.05,
};

const tint = (name: string): Color => (name.endsWith('L') ? PALETTE.left : name.endsWith('R') ? PALETTE.right : PALETTE.bone);

/** Bones and joints drawn as two batches, reused for the after-images. */
class Sticks {
  readonly group = new Group();
  private readonly bones: InstancedMesh;
  private readonly balls: InstancedMesh;
  readonly head: Mesh;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly at = new Vector3();
  private readonly dir = new Vector3();
  private readonly scale = new Vector3();

  constructor(material: MeshLambertMaterial | MeshBasicMaterial, headMaterial: MeshLambertMaterial | MeshBasicMaterial, colored: boolean) {
    this.bones = new InstancedMesh(new CylinderGeometry(1, 1, 1, 10, 1, true), material, BONES.length);
    this.balls = new InstancedMesh(new SphereGeometry(1, 12, 9), material, JOINTS.length);
    this.head = new Mesh(new SphereGeometry(0.135, 18, 14).scale(0.92, 1.12, 1), headMaterial);
    if (colored) {
      BONES.forEach(([, b], i) => this.bones.setColorAt(i, tint(b)));
      JOINTS.forEach((j, i) => this.balls.setColorAt(i, tint(j)));
    }
    for (const mesh of [this.bones, this.balls]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
    }
    this.group.add(this.bones, this.balls, this.head);
  }

  shadows(on: boolean): void {
    this.bones.castShadow = this.balls.castShadow = this.head.castShadow = on;
  }

  set(joints: Record<Joint, Vector3>, gaze: Quaternion): void {
    BONES.forEach(([a, b, r], i) => {
      this.dir.subVectors(joints[b], joints[a]);
      const length = this.dir.length() || 1e-3;
      this.at.addVectors(joints[a], joints[b]).multiplyScalar(0.5);
      this.q.setFromUnitVectors(UP, this.dir.divideScalar(length));
      this.bones.setMatrixAt(i, this.m.compose(this.at, this.q, this.scale.set(r * 0.82, length, r * 0.82)));
    });
    JOINTS.forEach((j, i) => {
      const r = JOINT_SIZE[j] ?? 0.06;
      this.balls.setMatrixAt(i, this.m.compose(joints[j], this.q.identity(), this.scale.set(r, r, r)));
    });
    this.bones.instanceMatrix.needsUpdate = true;
    this.balls.instanceMatrix.needsUpdate = true;
    this.head.position.copy(joints.head);
    this.head.quaternion.copy(gaze);
  }
}

/** A strip of cloth or light that follows a point. */
class Ribbon {
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial | MeshLambertMaterial>;
  readonly points: Vector3[];
  private readonly position: BufferAttribute;
  private readonly color: BufferAttribute;

  constructor(
    readonly count: number,
    material: MeshBasicMaterial | MeshLambertMaterial,
  ) {
    const geometry = new BufferGeometry();
    this.position = new BufferAttribute(new Float32Array(count * 6), 3).setUsage(DynamicDrawUsage);
    this.color = new BufferAttribute(new Float32Array(count * 6), 3).setUsage(DynamicDrawUsage);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('color', this.color);
    const index: number[] = [];
    for (let i = 0; i < count - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    geometry.setIndex(index);
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.points = Array.from({ length: count }, () => new Vector3());
  }

  /** Lay the strip through its points, turned to face the camera. */
  build(eye: Vector3, width: (k: number) => number, color: Color, glow: (k: number) => number): void {
    const along = new Vector3();
    const view = new Vector3();
    const wide = new Vector3();
    for (let i = 0; i < this.count; i++) {
      const k = i / (this.count - 1);
      const p = this.points[i];
      along.subVectors(this.points[Math.min(i + 1, this.count - 1)], this.points[Math.max(i - 1, 0)]);
      wide.crossVectors(along, view.subVectors(eye, p));
      if (wide.lengthSq() < 1e-10) wide.set(0, 1, 0);
      wide.setLength(width(k) / 2);
      this.position.setXYZ(i * 2, p.x + wide.x, p.y + wide.y, p.z + wide.z);
      this.position.setXYZ(i * 2 + 1, p.x - wide.x, p.y - wide.y, p.z - wide.z);
      const g = glow(k);
      for (const v of [i * 2, i * 2 + 1]) this.color.setXYZ(v, color.r * g, color.g * g, color.b * g);
    }
    this.position.needsUpdate = true;
    this.color.needsUpdate = true;
  }
}

interface Ghost {
  sticks: Sticks;
  material: MeshBasicMaterial;
  life: number;
}

const GHOSTS = 7;
const GHOST_LIFE = 0.34;

/** The stick figure and everything attached to it. */
export class Figure {
  readonly group = new Group();
  private readonly sticks: Sticks;
  private readonly ghosts: Ghost[] = [];
  private nextGhost = 0;
  private ghostWait = 0;
  private readonly tails: { ribbon: Ribbon; was: Vector3[]; seed: number }[] = [];
  private readonly trails: { ribbon: Ribbon; joint: Joint; heat: number }[] = [];
  private time = 0;
  private fresh = true;

  constructor(
    private readonly rig: Rig,
    private readonly runner: Runner,
  ) {
    this.sticks = new Sticks(
      new MeshLambertMaterial({ emissive: '#5d6b66', emissiveIntensity: 0.55 }),
      new MeshLambertMaterial({ color: PALETTE.bone, emissive: '#5d6b66', emissiveIntensity: 0.55 }),
      true,
    );
    this.sticks.shadows(true);
    // A visor shows at a glance which way the head is turned.
    const visor = new Mesh(new SphereGeometry(0.128, 18, 6, Math.PI * 0.16, Math.PI * 0.68, Math.PI * 0.4, Math.PI * 0.15), new MeshBasicMaterial({ color: '#0b2530' }));
    visor.scale.set(1, 1.12, 1.12);
    this.sticks.head.add(visor);
    this.group.add(this.sticks.group);

    for (let i = 0; i < GHOSTS; i++) {
      const material = new MeshBasicMaterial({ color: PALETTE.dash, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending });
      const sticks = new Sticks(material, material, false);
      sticks.group.visible = false;
      this.ghosts.push({ sticks, material, life: 0 });
      this.group.add(sticks.group);
    }

    const cloth = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, emissive: PALETTE.scarf, emissiveIntensity: 0.35 });
    for (const seed of [0, 1]) {
      const ribbon = new Ribbon(seed ? 9 : 12, cloth);
      ribbon.mesh.castShadow = true;
      this.tails.push({ ribbon, was: ribbon.points.map((p) => p.clone()), seed });
      this.group.add(ribbon.mesh);
    }
    const light = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, transparent: true, depthWrite: false, blending: AdditiveBlending });
    for (const joint of ['handL', 'handR', 'footL', 'footR'] as const) {
      const ribbon = new Ribbon(16, light);
      this.trails.push({ ribbon, joint, heat: 0 });
      this.group.add(ribbon.mesh);
    }
  }

  reset(): void {
    this.fresh = true;
    for (const g of this.ghosts) {
      g.life = 0;
      g.sticks.group.visible = false;
    }
  }

  update(dt: number, eye: Vector3): void {
    const { rig, runner } = this;
    this.time += dt;
    this.sticks.set(rig.joints, rig.gaze);
    this.group.visible = runner.mode !== 'gone';

    // After-images in a dash, and whenever speed goes past a sprint.
    this.ghostWait -= dt;
    const burst = runner.mode === 'dash' || (runner.speed > 15 && runner.mode === 'air');
    if (burst && this.ghostWait <= 0 && dt > 0) {
      const g = this.ghosts[this.nextGhost++ % GHOSTS];
      g.life = GHOST_LIFE;
      g.sticks.set(rig.joints, rig.gaze);
      this.ghostWait = runner.mode === 'dash' ? 0.03 : 0.06;
    }
    for (const g of this.ghosts) {
      g.life = Math.max(0, g.life - dt);
      g.sticks.group.visible = g.life > 0;
      g.material.opacity = 0.34 * (g.life / GHOST_LIFE) ** 1.4;
    }

    this.updateScarf(dt, eye);
    this.updateTrails(dt, eye);
    this.fresh = false;
  }

  private updateScarf(dt: number, eye: Vector3): void {
    const { rig, runner } = this;
    const back = new Vector3(0, 0, -1).applyAxisAngle(UP, runner.yaw);
    const steps = 3;
    const h = Math.min(dt, 1 / 30) / steps;
    for (const { ribbon, was, seed } of this.tails) {
      const p = ribbon.points;
      const link = 0.115;
      // The two ends hang from either side of the knot, so they don't hide the spine.
      const across = seed ? -0.07 : 0.07;
      const root = rig.joints.neck.clone().addScaledVector(back, 0.06);
      root.x += back.z * across;
      root.z -= back.x * across;
      if (this.fresh) {
        p.forEach((q, i) => {
          q.copy(root).addScaledVector(back, i * link * 0.7).y -= i * link * 0.7;
          was[i].copy(q);
        });
      }
      for (let s = 0; s < steps && h > 0; s++) {
        for (let i = 1; i < p.length; i++) {
          const q = p[i];
          const vx = (q.x - was[i].x) * 0.965;
          const vy = (q.y - was[i].y) * 0.965;
          const vz = (q.z - was[i].z) * 0.965;
          was[i].copy(q);
          const flutter = Math.sin(this.time * (15 + seed * 4) + i * 0.9 + seed * 2) * (6 + runner.speed * 1.5);
          q.x += vx + (back.x * 2 + back.z * flutter) * h * h;
          q.y += vy + (-9 + Math.cos(this.time * 12 + i) * 3) * h * h;
          q.z += vz + (back.z * 2 - back.x * flutter) * h * h;
        }
        for (let pass = 0; pass < 4; pass++) {
          p[0].copy(root);
          for (let i = 1; i < p.length; i++) {
            const d = new Vector3().subVectors(p[i], p[i - 1]);
            const over = d.length() - link;
            if (over <= 0) continue;
            d.setLength(over);
            if (i === 1) p[i].sub(d);
            else {
              p[i].addScaledVector(d, -0.5);
              p[i - 1].addScaledVector(d, 0.5);
            }
          }
        }
        for (const q of p) q.y = Math.max(q.y, runner.below > q.y - 2 ? runner.below + 0.04 : -Infinity);
      }
      ribbon.build(eye, (k) => (0.085 + 0.05 * Math.sin(k * 3)) * (1 - 0.35 * k), PALETTE.scarf, (k) => 1 - 0.35 * k);
    }
  }

  private updateTrails(dt: number, eye: Vector3): void {
    const { runner, rig } = this;
    const m = runner.mode;
    const hot = m === 'dash' || m === 'vault' || m === 'wallrun' || runner.flipping < 0.55 || runner.rolling > 0 || runner.diving || runner.longJump;
    const glow = hot ? 1 : Math.max(0, (runner.flow - 0.5) * 0.6);
    for (const t of this.trails) {
      const p = t.ribbon.points;
      const at = rig.joints[t.joint];
      if (this.fresh) for (const q of p) q.copy(at);
      if (dt > 0) {
        // Older points catch up with newer ones, so the trail has the same length at any frame rate.
        const k = 1 - Math.exp(-dt * 62);
        for (let i = p.length - 1; i > 0; i--) p[i].lerp(p[i - 1], k);
        p[0].copy(at);
        t.heat += (glow - t.heat) * (1 - Math.exp(-dt * (glow > t.heat ? 20 : 7)));
      }
      t.ribbon.mesh.visible = t.heat > 0.02;
      const color = t.joint.endsWith('L') ? PALETTE.left : PALETTE.right;
      t.ribbon.build(eye, (k) => 0.05 * (1 - k), color, (k) => 0.5 * t.heat * (1 - k) ** 1.6);
    }
  }
}
