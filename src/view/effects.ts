import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Points, PointsMaterial, Quaternion, RingGeometry, Vector3, type PerspectiveCamera } from 'three';
import type { Runner } from '../motion/runner';
import { glowTexture } from './stage';

const COUNT = 220;
const RINGS = 8;
const LINES = 34;

/** Dust, sparks, shock rings and speed lines. */
export class Effects {
  readonly group = new Group();
  private readonly pools: Record<'dust' | 'spark', Pool>;
  private readonly rings: { mesh: Mesh<RingGeometry, MeshBasicMaterial>; life: number; total: number; size: number }[] = [];
  private nextRing = 0;
  private readonly lines: InstancedMesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly streaks = Array.from({ length: LINES }, () => ({ a: 0, r: 0, d: 0, l: 0 }));

  constructor() {
    const map = glowTexture();
    this.pools = {
      dust: new Pool(new PointsMaterial({ map, size: 0.55, vertexColors: true, transparent: true, opacity: 0.4, depthWrite: false, blending: AdditiveBlending })),
      spark: new Pool(new PointsMaterial({ map, size: 0.34, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending })),
    };
    this.group.add(this.pools.dust.points, this.pools.spark.points);
    for (let i = 0; i < RINGS; i++) {
      const mesh = new Mesh(new RingGeometry(0.86, 1, 40), new MeshBasicMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide }));
      mesh.visible = false;
      this.rings.push({ mesh, life: 0, total: 1, size: 1 });
      this.group.add(mesh);
    }
    this.lines = new InstancedMesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ color: '#d8fff6', transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, fog: false }), LINES);
    this.lines.frustumCulled = false;
    this.group.add(this.lines);
    for (const s of this.streaks) this.restart(s, Math.random() * 26);
  }

  private restart(s: { a: number; r: number; d: number; l: number }, d: number): void {
    s.a = Math.random() * Math.PI * 2;
    s.r = 2.6 + Math.random() * 4.5;
    s.d = d;
    s.l = 1.6 + Math.random() * 3;
  }

  dust(x: number, y: number, z: number, n: number, speed: number, vx = 0, vz = 0): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.7);
      this.pools.dust.add(x, y + 0.08, z, vx + Math.cos(a) * v, 0.4 + Math.random() * 1.5, vz + Math.sin(a) * v, 0.35 + Math.random() * 0.35, '#b9b8ff', -1.5);
    }
  }

  sparks(x: number, y: number, z: number, n: number, speed: number, color: string): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const b = Math.acos(Math.random() * 2 - 1);
      const v = speed * (0.35 + Math.random() * 0.65);
      this.pools.spark.add(x, y, z, Math.sin(b) * Math.cos(a) * v, Math.cos(b) * v, Math.sin(b) * Math.sin(a) * v, 0.3 + Math.random() * 0.45, color, -9);
    }
  }

  /** A ring that opens outwards, lying across the given direction. */
  ring(x: number, y: number, z: number, nx: number, ny: number, nz: number, size: number, color: string, time = 0.4): void {
    const r = this.rings[this.nextRing++ % RINGS];
    r.life = r.total = time;
    r.size = size;
    r.mesh.position.set(x, y, z);
    r.mesh.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(nx, ny, nz).normalize());
    r.mesh.material.color.set(color);
    r.mesh.visible = true;
  }

  update(dt: number, runner: Runner, camera: PerspectiveCamera): void {
    this.pools.dust.update(dt);
    this.pools.spark.update(dt);
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      const k = 1 - Math.max(0, r.life / r.total);
      r.mesh.scale.setScalar(r.size * (1 - (1 - k) ** 3) + 0.01);
      r.mesh.material.opacity = (1 - k) ** 1.5;
      r.mesh.visible = r.life > 0;
    }

    // Speed lines rush past the edges of the view once a sprint becomes more than that.
    const velocity = new Vector3(runner.vx, runner.vy * 0.6, runner.vz);
    const speed = velocity.length();
    const want = runner.mode === 'gone' ? 0 : Math.min(0.5, Math.max(0, speed - 11.5) * 0.045);
    const m = this.lines.material;
    m.opacity += (want - m.opacity) * (1 - Math.exp(-8 * dt));
    this.lines.visible = m.opacity > 0.01;
    if (!this.lines.visible || speed < 1) return;
    velocity.divideScalar(speed);
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), velocity);
    const matrix = new Matrix4();
    const x = new Vector3();
    const y = new Vector3();
    const at = new Vector3();
    this.streaks.forEach((s, i) => {
      s.d -= speed * 1.25 * dt;
      if (s.d < -4) this.restart(s, 20 + Math.random() * 8);
      at.set(Math.cos(s.a) * s.r, Math.sin(s.a) * s.r, s.d).applyQuaternion(q).add(camera.position);
      x.subVectors(camera.position, at).cross(velocity).normalize();
      y.crossVectors(velocity, x);
      matrix.makeBasis(x.multiplyScalar(0.022), velocity.clone().multiplyScalar(s.l), y).setPosition(at);
      this.lines.setMatrixAt(i, matrix);
    });
    this.lines.instanceMatrix.needsUpdate = true;
  }
}

class Pool {
  readonly points: Points;
  private readonly position = new BufferAttribute(new Float32Array(COUNT * 3), 3).setUsage(DynamicDrawUsage);
  private readonly color = new BufferAttribute(new Float32Array(COUNT * 3), 3).setUsage(DynamicDrawUsage);
  private readonly items = Array.from({ length: COUNT }, () => ({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, life: 0, total: 1, color: new Color(), fall: 0 }));
  private next = 0;

  constructor(material: PointsMaterial) {
    const g = new BufferGeometry();
    g.setAttribute('position', this.position);
    g.setAttribute('color', this.color);
    this.points = new Points(g, material);
    this.points.frustumCulled = false;
  }

  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, color: string, fall: number): void {
    const p = this.items[this.next++ % COUNT];
    Object.assign(p, { x, y, z, vx, vy, vz, life, total: life, fall });
    p.color.set(color);
  }

  update(dt: number): void {
    const drag = Math.exp(-3 * dt);
    this.items.forEach((p, i) => {
      if (p.life <= 0) {
        this.position.setXYZ(i, 0, -999, 0);
        return;
      }
      p.life -= dt;
      p.vx *= drag;
      p.vz *= drag;
      p.vy = p.vy * drag + p.fall * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const k = Math.max(0, p.life / p.total);
      this.position.setXYZ(i, p.x, p.y, p.z);
      this.color.setXYZ(i, p.color.r * k, p.color.g * k, p.color.b * k);
    });
    this.position.needsUpdate = true;
    this.color.needsUpdate = true;
  }
}
