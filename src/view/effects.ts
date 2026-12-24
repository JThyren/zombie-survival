import { AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Points, PointsMaterial, Quaternion, RingGeometry, Vector3, type PerspectiveCamera } from 'three';
import type { Runner } from '../motion/runner';
import { NOT_MIRRORED } from './night/lens';

const COUNT = 260;
const RINGS = 10;
const LINES = 30;
const WATER = '#8fa3b5';

function softDot(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d')!;
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}

/** Water thrown up by feet, rings in the puddles, sparks, speed lines, and the shade under the runner. */
export class Effects {
  readonly group = new Group();
  private readonly pools: Record<'drop' | 'mist' | 'spark', Pool>;
  private readonly rings: { mesh: Mesh<RingGeometry, MeshBasicMaterial>; life: number; total: number; size: number; bright: number }[] = [];
  private nextRing = 0;
  private readonly shade: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly lines: InstancedMesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly streaks = Array.from({ length: LINES }, () => ({ a: 0, r: 0, d: 0, l: 0 }));

  constructor() {
    const map = softDot();
    const points = (size: number, opacity: number): Pool => new Pool(new PointsMaterial({ map, size, vertexColors: true, transparent: true, opacity, depthWrite: false, blending: AdditiveBlending }));
    this.pools = { drop: points(0.085, 0.9), mist: points(0.75, 0.11), spark: points(0.34, 1) };
    for (const p of Object.values(this.pools)) this.group.add(p.points);
    for (let i = 0; i < RINGS; i++) {
      const mesh = new Mesh(new RingGeometry(0.93, 1, 40), new MeshBasicMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide }));
      mesh.visible = false;
      this.rings.push({ mesh, life: 0, total: 1, size: 1, bright: 1 });
      this.group.add(mesh);
    }
    this.shade = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map, color: '#000000', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    this.shade.renderOrder = 5;
    this.lines = new InstancedMesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ color: '#8d9cab', transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending, side: DoubleSide }), LINES);
    this.lines.frustumCulled = false;
    this.group.add(this.shade, this.lines);
    this.group.traverse((o) => o.layers.set(NOT_MIRRORED));
    for (const s of this.streaks) this.restart(s, Math.random() * 26);
  }

  private restart(s: { a: number; r: number; d: number; l: number }, d: number): void {
    s.a = Math.random() * Math.PI * 2;
    s.r = 2.6 + Math.random() * 4.5;
    s.d = d;
    s.l = 1.6 + Math.random() * 3;
  }

  /** Water splashing up where something hits the wet roof. */
  splash(x: number, y: number, z: number, n: number, speed: number, vx = 0, vz = 0): void {
    for (let i = 0; i < n * 2; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.25 + Math.random() * 0.75);
      this.pools.drop.add(x, y + 0.03, z, vx + Math.cos(a) * v, 0.9 + Math.random() * (0.8 + speed * 0.6), vz + Math.sin(a) * v, 0.22 + Math.random() * 0.3, WATER, -11);
      if (i % 4 === 0) this.pools.mist.add(x, y + 0.1, z, (vx + Math.cos(a) * v) * 0.6, 0.5 + Math.random() * 0.7, (vz + Math.sin(a) * v) * 0.6, 0.35 + Math.random() * 0.35, WATER, -1);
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
  ring(x: number, y: number, z: number, nx: number, ny: number, nz: number, size: number, bright = 0.3, time = 0.45): void {
    const r = this.rings[this.nextRing++ % RINGS];
    r.life = r.total = time;
    r.size = size;
    r.mesh.position.set(x, y, z);
    r.mesh.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(nx, ny, nz).normalize());
    r.bright = bright;
    r.mesh.material.color.set(WATER);
    r.mesh.visible = true;
  }

  update(dt: number, runner: Runner, at: { x: number; z: number }, camera: PerspectiveCamera): void {
    for (const p of Object.values(this.pools)) p.update(dt);
    const high = runner.y - runner.below;
    this.shade.visible = high < 6 && runner.mode !== 'gone';
    this.shade.position.set(at.x, runner.below + 0.015, at.z);
    this.shade.scale.setScalar(1.15 + high * 0.12);
    this.shade.material.opacity = 0.62 * (1 - high / 6);
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      const k = 1 - Math.max(0, r.life / r.total);
      r.mesh.scale.setScalar(r.size * (1 - (1 - k) ** 3) + 0.01);
      r.mesh.material.opacity = r.bright * (1 - k) ** 1.5;
      r.mesh.visible = r.life > 0;
    }

    // Speed lines rush past the edges of the view once a sprint becomes more than that.
    const velocity = new Vector3(runner.vx, runner.vy * 0.6, runner.vz);
    const speed = velocity.length();
    const want = runner.mode === 'gone' ? 0 : Math.min(0.3, Math.max(0, speed - 11.5) * 0.03);
    const m = this.lines.material;
    m.opacity += (want - m.opacity) * (1 - Math.exp(-8 * dt));
    this.lines.visible = m.opacity > 0.01;
    if (!this.lines.visible || speed < 1) return;
    velocity.divideScalar(speed);
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), velocity);
    const matrix = new Matrix4();
    const x = new Vector3();
    const y = new Vector3();
    const spot = new Vector3();
    this.streaks.forEach((s, i) => {
      s.d -= speed * 1.25 * dt;
      if (s.d < -4) this.restart(s, 20 + Math.random() * 8);
      spot.set(Math.cos(s.a) * s.r, Math.sin(s.a) * s.r, s.d).applyQuaternion(q).add(camera.position);
      x.subVectors(camera.position, spot).cross(velocity).normalize();
      y.crossVectors(velocity, x);
      matrix.makeBasis(x.multiplyScalar(0.012), velocity.clone().multiplyScalar(s.l), y).setPosition(spot);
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
