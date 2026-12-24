import {
  AdditiveBlending,
  AmbientLight,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  RepeatWrapping,
  RingGeometry,
  Scene,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
  type Material,
} from 'three';
import { rng } from '../game/rng';
import type { Level } from '../motion/level';
import type { Runner } from '../motion/runner';
import { BLOCK_COLORS, PALETTE } from './palette';

/** Blocks fade into the mist below, so a crevice looks bottomless. */
function sinkIntoMist(material: Material): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.mist = { value: PALETTE.mist };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vWorldY;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWorldY = (modelMatrix * vec4(transformed, 1.0)).y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vWorldY;\nuniform vec3 mist;')
      .replace('#include <fog_fragment>', '#include <fog_fragment>\ngl_FragColor.rgb = mix(mist, gl_FragColor.rgb, smoothstep(-19.0, -3.0, vWorldY));');
  };
}

/** One-metre squares, so distances can be read off the ground. */
function gridTexture(): CanvasTexture {
  const n = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#e9e9e9';
  c.fillRect(0, 0, n, n);
  c.fillStyle = '#f4f4f4';
  c.fillRect(0, 0, n / 2, n / 2);
  c.fillRect(n / 2, n / 2, n / 2, n / 2);
  c.strokeStyle = '#ffffff';
  c.lineWidth = 3;
  c.strokeRect(0, 0, n, n);
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(n / 2, 0);
  c.lineTo(n / 2, n);
  c.moveTo(0, n / 2);
  c.lineTo(n, n / 2);
  c.stroke();
  const t = new CanvasTexture(canvas);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = SRGBColorSpace;
  return t;
}

export function glowTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d')!;
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.2, 'rgba(255,255,255,.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}

/** All blocks in one mesh, with grid squares the same size on every face. */
function blockMesh(level: Level): Group {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const lines: number[] = [];
  const lineColor: number[] = [];

  for (const b of level.blocks) {
    const shades = BLOCK_COLORS[b.kind];
    const side = new Color(shades.side);
    const top = new Color(shades.top);
    const edge = new Color(shades.edge);
    const cos = Math.cos(b.yaw);
    const sin = Math.sin(b.yaw);
    const at = (lx: number, y: number, lz: number): Vector3 => new Vector3(b.x + lx * cos + lz * sin, y, b.z - lx * sin + lz * cos);
    const near = b.top;
    const far = b.top + b.rise;
    // Corners: [x sign, z sign]
    const t = [at(-b.hx, near, -b.hz), at(b.hx, near, -b.hz), at(b.hx, far, b.hz), at(-b.hx, far, b.hz)];
    const u = [at(-b.hx, b.bottom, -b.hz), at(b.hx, b.bottom, -b.hz), at(b.hx, b.bottom, b.hz), at(-b.hx, b.bottom, b.hz)];
    const quad = (p: Vector3[], uvs: [number, number][], c: Color): void => {
      const n = new Vector3().subVectors(p[1], p[0]).cross(new Vector3().subVectors(p[2], p[0])).normalize();
      for (const i of [0, 1, 2, 0, 2, 3]) {
        position.push(p[i].x, p[i].y, p[i].z);
        normal.push(n.x, n.y, n.z);
        uv.push(uvs[i][0], uvs[i][1]);
        color.push(c.r, c.g, c.b);
      }
    };
    const W = b.hx * 2;
    const D = Math.hypot(b.hz * 2, b.rise);
    const S = 0.5; // the texture holds two metres
    quad([t[3], t[2], t[1], t[0]], [[0, D * S], [W * S, D * S], [W * S, 0], [0, 0]], top);
    if (b.bottom > -30) quad([u[0], u[1], u[2], u[3]], [[0, 0], [W * S, 0], [W * S, D * S], [0, D * S]], side);
    for (let i = 0; i < 4; i++) {
      const k = (i + 1) % 4;
      const length = (i % 2 ? b.hz : b.hx) * 2 * S;
      quad([t[i], t[k], u[k], u[i]], [[0, t[i].y * S], [length, t[k].y * S], [length, b.bottom * S], [0, b.bottom * S]], side);
      for (const [p, q] of [[t[i], t[k]], [t[i], u[i]]]) {
        lines.push(p.x, p.y + 0.012, p.z, q.x, q.y + 0.012, q.z);
        for (let v = 0; v < 2; v++) lineColor.push(edge.r, edge.g, edge.b);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
  const material = new MeshLambertMaterial({ vertexColors: true, map: gridTexture() });
  sinkIntoMist(material);
  const mesh = new Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = true;

  const outline = new BufferGeometry();
  outline.setAttribute('position', new BufferAttribute(new Float32Array(lines), 3));
  outline.setAttribute('color', new BufferAttribute(new Float32Array(lineColor), 3));
  const lineMaterial = new LineBasicMaterial({ vertexColors: true });
  sinkIntoMist(lineMaterial);
  const group = new Group();
  group.add(mesh, new LineSegments(outline, lineMaterial));
  return group;
}

export class Stage {
  readonly scene = new Scene();
  private readonly sun = new DirectionalLight('#fff0d2', 2.5);
  private readonly sky: Mesh;
  private readonly lanterns: { core: Mesh; glow: Sprite; pulse: number }[] = [];
  private readonly motes: InstancedMesh;
  private readonly gates: Group[] = [];
  private readonly shadow: Mesh;
  private readonly landing: Mesh<RingGeometry, MeshBasicMaterial>;
  private time = 0;

  constructor(
    private readonly level: Level,
    shadows: boolean,
  ) {
    const { scene } = this;
    scene.fog = new Fog(PALETTE.mist, 34, 135);
    scene.background = PALETTE.mist;

    const dome = new SphereGeometry(300, 48, 40);
    const shades: number[] = [];
    const p = dome.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const h = p.getY(i) / 300;
      const c = PALETTE.mist.clone();
      if (h > 0) c.lerp(PALETTE.skyLow, Math.min(1, h * 4)).lerp(PALETTE.skyTop, Math.min(1, Math.max(0, h - 0.08) * 1.9));
      // The last of the day glows low in one corner of the sky.
      const flat = Math.hypot(p.getX(i), p.getZ(i)) || 1;
      const towards = Math.max(0, (p.getX(i) * 0.5 - p.getZ(i) * 0.86) / flat);
      c.lerp(PALETTE.dusk, 0.75 * towards ** 3 * Math.exp(-((h - 0.05) ** 2) * 16));
      shades.push(c.r, c.g, c.b);
    }
    dome.setAttribute('color', new BufferAttribute(new Float32Array(shades), 3));
    this.sky = new Mesh(dome, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false }));
    this.sky.renderOrder = -1;
    scene.add(this.sky);

    scene.add(new HemisphereLight('#bfeaf2', '#2a5a66', 1.7), new AmbientLight('#89b6c4', 0.5));
    this.sun.position.set(-14, 26, 10);
    if (shadows) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(1024, 1024);
      const cam = this.sun.shadow.camera;
      cam.left = cam.bottom = -15;
      cam.right = cam.top = 15;
      cam.near = 1;
      cam.far = 70;
      this.sun.shadow.bias = -0.0008;
      this.sun.shadow.normalBias = 0.03;
    }
    scene.add(this.sun, this.sun.target);
    scene.add(blockMesh(level));
    scene.add(this.distantPillars());

    const glow = glowTexture();
    for (const l of level.lanterns) {
      const core = new Mesh(new OctahedronGeometry(0.42), new MeshBasicMaterial({ color: '#fff1cf', fog: false }));
      const halo = new Sprite(new SpriteMaterial({ map: glow, color: PALETTE.lantern, blending: AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
      core.position.set(l.x, l.y, l.z);
      halo.position.copy(core.position);
      this.lanterns.push({ core, glow: halo, pulse: 0 });
      scene.add(core, halo);
    }

    this.motes = new InstancedMesh(new OctahedronGeometry(0.13), new MeshBasicMaterial({ color: PALETTE.mote }), level.motes.length);
    this.motes.frustumCulled = false;
    scene.add(this.motes);

    level.gates.forEach((g, i) => {
      if (i === 0) return;
      const last = i === level.gates.length - 1;
      const gate = new Group();
      const material = new MeshBasicMaterial({ color: last ? PALETTE.mote : PALETTE.left, transparent: true, opacity: 0.85 });
      const ring = new Mesh(new RingGeometry(last ? 2.1 : 1.5, last ? 2.35 : 1.62, 40), material);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(g.x, g.y + 0.03, g.z);
      gate.add(ring);
      this.gates.push(gate);
      scene.add(gate);
    });

    this.shadow = new Mesh(
      new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ map: glow, color: '#000000', transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    this.landing = new Mesh(
      new RingGeometry(0.42, 0.5, 32).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }),
    );
    scene.add(this.shadow, this.landing);
  }

  /** Dim shapes far off in the mist, so speed and height have something to move against. */
  private distantPillars(): InstancedMesh {
    const random = rng(9);
    const count = 90;
    const material = new MeshLambertMaterial({ color: '#3c7480' });
    sinkIntoMist(material);
    const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), material, count);
    const m = new Matrix4();
    for (let i = 0; i < count; i++) {
      let x = 0;
      let z = 0;
      do {
        x = 40 + (random() - 0.5) * 270;
        z = -42 + (random() - 0.5) * 300;
      } while (this.level.blocks.some((b) => Math.hypot(b.x - x, b.z - z) < 26 + Math.max(b.hx, b.hz)));
      const w = 4 + random() * 9;
      const top = -6 + random() ** 2 * 46;
      m.makeRotationY(random() * 3).scale(new Vector3(w, top + 40, w * (0.6 + random() * 0.6))).setPosition(x, (top - 40) / 2, z);
      mesh.setMatrixAt(i, m);
    }
    return mesh;
  }

  /** A lantern was hit: let it flash as it goes out. */
  flash(x: number, z: number): void {
    const i = this.level.lanterns.findIndex((l) => l.x === x && l.z === z);
    if (i >= 0) this.lanterns[i].pulse = 1;
  }

  get shadows(): boolean {
    return this.sun.castShadow;
  }
  set shadows(on: boolean) {
    this.sun.castShadow = on;
  }

  update(dt: number, runner: Runner, eye: Vector3, x: number, y: number, z: number): void {
    this.time += dt;
    const t = this.time;
    this.sky.position.copy(eye);
    this.sun.target.position.set(x, y, z);
    this.sun.position.set(x - 14, y + 26, z + 10);

    this.level.lanterns.forEach((l, i) => {
      const { core, glow } = this.lanterns[i];
      const lit = l.out > 0 ? Math.max(0, 1 - l.out / 0.4) : 1;
      this.lanterns[i].pulse = Math.max(0, this.lanterns[i].pulse - dt * 4);
      core.scale.setScalar(Math.max(0.001, lit));
      core.rotation.y = t * 1.6 + i;
      core.position.y = l.y + Math.sin(t * 2 + i) * 0.12;
      glow.position.y = core.position.y;
      glow.scale.setScalar(lit * (3 + 0.3 * Math.sin(t * 5 + i)) + this.lanterns[i].pulse * 8);
      glow.material.opacity = l.out > 0 && this.lanterns[i].pulse <= 0 ? 0 : 0.9;
    });

    const m = new Matrix4();
    this.level.motes.forEach((mote, i) => {
      if (mote.taken) m.makeScale(0, 0, 0);
      else m.makeRotationY(t * 2 + i * 0.5).setPosition(mote.x, mote.y + Math.sin(t * 2.6 + i * 0.6) * 0.08, mote.z);
      this.motes.setMatrixAt(i, m);
    });
    this.motes.instanceMatrix.needsUpdate = true;

    this.gates.forEach((g, i) => {
      const passed = runner.gate >= i + 1;
      const next = runner.gate === i;
      const pulse = next ? 1 + 0.07 * Math.sin(t * 5) : 1;
      g.children[0].scale.set(pulse, pulse, 1);
      ((g.children[0] as Mesh).material as MeshBasicMaterial).opacity = passed ? 0.18 : next ? 0.95 : 0.4;
    });

    // The shadow straight below is what makes a jump readable, so it is always drawn.
    const ground = runner.below;
    const height = y - ground;
    const visible = Number.isFinite(ground) && height < 16 && runner.mode !== 'gone';
    this.shadow.visible = visible;
    this.landing.visible = visible && height > 0.5;
    if (visible) {
      const size = 1.5 + Math.min(1.4, height * 0.12);
      this.shadow.position.set(x, ground + 0.02, z);
      this.shadow.scale.setScalar(size);
      (this.shadow.material as MeshBasicMaterial).opacity = Math.max(0.28, 0.75 - height * 0.05);
      this.landing.position.set(x, ground + 0.03, z);
      this.landing.scale.setScalar(1 + height * 0.05);
      this.landing.material.opacity = Math.min(0.75, (height - 0.5) * 0.6);
    }
  }
}
