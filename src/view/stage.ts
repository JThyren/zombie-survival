import {
  AdditiveBlending,
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  RingGeometry,
  type ShaderMaterial,
  Scene,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  Vector3,
} from 'three';
import type { BlockKind, Level } from '../motion/level';
import type { Runner } from '../motion/runner';
import { beaconMaterial, City, cityUniforms, HAZE, WINDOWS } from './city';
import { BLOCK_COLORS, PALETTE } from './palette';

const KINDS: readonly BlockKind[] = ['floor', 'wall', 'hurdle', 'ledge', 'beam', 'ramp'];

/** What the course is built of: rooftops, screens and signs, with lights along every edge. */
function courseMaterial(): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true, fog: false });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, cityUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aFace;
        attribute vec3 aEdge;
        attribute vec2 aKind;
        varying vec4 vFace4;
        varying vec3 vEdge;
        varying vec2 vKind;
        varying vec3 vAt;`,
      )
      .replace('#include <project_vertex>', '#include <project_vertex>\nvAt = transformed; vFace4 = aFace; vEdge = aEdge; vKind = aKind;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float time;
        varying vec4 vFace4;
        varying vec3 vEdge;
        varying vec2 vKind;
        varying vec3 vAt;
        ${HAZE}
        ${WINDOWS}
        /* Arrowheads marching along +y, softened with distance. */
        float arrows(vec2 p, float size, float speed) {
          float v = (p.y + abs(fract(p.x / (size * 1.6)) - 0.5) * size * -1.1) / size - time * speed;
          float w = fwidth(p.y / size) * 1.5 + 0.02;
          float f = abs(fract(v) - 0.5) * 2.0;
          return mix(1.0 - smoothstep(0.34 - w, 0.34 + w, f), 0.34, smoothstep(0.4, 1.2, w));
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          vec2 at = vFace4.xy;
          vec2 size = vFace4.zw;
          bool top = vKind.y > 0.5;
          int kind = int(vKind.x + 0.5);
          vec2 rim = min(at, size - at);
          vec3 light = vec3(0.0);
          if (top) {
            // One-metre squares, so distances can be read off the roof.
            vec2 g = abs(fract(at - 0.5) - 0.5);
            vec2 w = fwidth(at);
            vec2 l = 1.0 - smoothstep(vec2(0.012), vec2(0.012) + w * 1.4, g);
            float lines = max(l.x, l.y) * (1.0 - smoothstep(0.15, 0.6, max(w.x, w.y)));
            float every = step(0.5, fract(floor(at.x * 0.5) * 0.5 + floor(at.y * 0.5) * 0.5));
            diffuseColor.rgb *= 0.86 + 0.14 * every;
            light += vEdge * lines * 0.1;
            // Wet roofs catch the glow of the sky at a shallow angle.
            float skim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 4.0);
            light += mix(mist, vec3(1.0, 0.31, 0.56), 0.35) * skim * 0.5;
          }
          if (kind == 1 && !top) {
            // Walls to run along are screens, with light racing both ways.
            float row = floor(at.y / 0.5);
            float way = mod(row, 2.0) * 2.0 - 1.0;
            float w = fwidth(at.y);
            float tube = 1.0 - smoothstep(0.05, 0.05 + w, abs(mod(at.y, 0.5) - 0.25));
            tube = mix(tube, 0.2, smoothstep(0.1, 0.4, w));
            float run = pow(0.5 + 0.5 * sin(at.x * 0.55 + way * time * 5.0 + row * 1.9), 5.0);
            light += mix(vEdge, vec3(1.0, 0.2, 0.6), 0.5 + 0.5 * sin(row * 0.7)) * tube * (0.14 + 0.9 * run);
          } else if (kind == 2) {
            float w = fwidth(at.x + at.y);
            float f = abs(fract((at.x + at.y) * 0.9) - 0.5) * 2.0;
            light += vEdge * 0.42 * smoothstep(0.5 - w * 1.8, 0.5 + w * 1.8, f);
          } else if (kind == 3 && !top) {
            light += vEdge * 0.3 * arrows(vec2(at.x, -at.y), 1.5, 0.9) * exp(-at.y * 0.12);
          } else if (kind == 4 && !top) {
            light += vEdge * 0.5 * arrows(vec2(at.x, at.y), 1.4, 1.1);
          } else if (kind == 5 && top) {
            light += vEdge * 0.45 * arrows(vec2(at.x, at.y * vKind.y), 2.6, 1.6);
          }
          // Below the roofs, these are buildings like any other.
          if (!top && (kind == 0 || kind == 5 || (kind == 3 && at.y > 12.0)) && at.y > 1.4) {
            float seed = fract(floor(size.x * 4.0 + 0.5) * 0.317);
            light += vec3(1.0, 0.78, 0.5) * windows(vec2(at.x, vAt.y), vec2(1.6, 3.1), seed, 0.42) * 0.6 * smoothstep(1.4, 3.5, at.y + float(kind == 0) * 2.0);
          }
          light += vEdge * neon(top ? min(rim.x, rim.y) : min(rim.x, min(rim.y, 1e3)), 0.055) * (top ? 1.0 : 0.8);
          totalEmissiveRadiance += light;
        }`,
      )
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = haze(gl_FragColor.rgb, vAt);');
  };
  return material;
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

/** All blocks in one mesh. Each corner knows its place on its face, which the material draws from. */
function blockMesh(level: Level): Mesh {
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const face: number[] = [];
  const edges: number[] = [];
  const kinds: number[] = [];

  for (const b of level.blocks) {
    const shades = BLOCK_COLORS[b.kind];
    const side = new Color(shades.side);
    const top = new Color(shades.top);
    const edge = new Color(shades.edge);
    const kind = KINDS.indexOf(b.kind);
    const cos = Math.cos(b.yaw);
    const sin = Math.sin(b.yaw);
    const at = (lx: number, y: number, lz: number): Vector3 => new Vector3(b.x + lx * cos + lz * sin, y, b.z - lx * sin + lz * cos);
    const near = b.top;
    const far = b.top + b.rise;
    // Corners: [x sign, z sign]
    const t = [at(-b.hx, near, -b.hz), at(b.hx, near, -b.hz), at(b.hx, far, b.hz), at(-b.hx, far, b.hz)];
    const u = [at(-b.hx, b.bottom, -b.hz), at(b.hx, b.bottom, -b.hz), at(b.hx, b.bottom, b.hz), at(-b.hx, b.bottom, b.hz)];
    const quad = (p: Vector3[], places: [number, number][], size: [number, number], c: Color, isTop: boolean): void => {
      const n = new Vector3().subVectors(p[1], p[0]).cross(new Vector3().subVectors(p[2], p[0])).normalize();
      for (const i of [0, 1, 2, 0, 2, 3]) {
        position.push(p[i].x, p[i].y, p[i].z);
        normal.push(n.x, n.y, n.z);
        color.push(c.r, c.g, c.b);
        face.push(places[i][0], places[i][1], size[0], size[1]);
        edges.push(edge.r, edge.g, edge.b);
        kinds.push(kind, isTop ? 1 : 0);
      }
    };
    const W = b.hx * 2;
    const D = Math.hypot(b.hz * 2, b.rise);
    // On a ramp the arrows should run downhill.
    const down = b.rise > 0;
    const low = down ? D : 0;
    const high = down ? 0 : D;
    quad([t[3], t[2], t[1], t[0]], [[0, high], [W, high], [W, low], [0, low]], [W, D], top, true);
    if (b.bottom > -30) quad([u[0], u[1], u[2], u[3]], [[0, 0], [W, 0], [W, D], [0, D]], [W, D], side, false);
    for (let i = 0; i < 4; i++) {
      const k = (i + 1) % 4;
      const length = (i % 2 ? b.hz : b.hx) * 2;
      const a = t[i].y - b.bottom;
      const z = t[k].y - b.bottom;
      // Sides that go all the way down have no lower edge to light.
      const height = b.bottom > -30 ? Math.max(a, z) : 1e4;
      quad([t[i], t[k], u[k], u[i]], [[0, 0], [length, 0], [length, z], [0, a]], [length, height], side, false);
    }
  }
  const geometry = new BufferGeometry();
  const set = (name: string, data: number[], size: number): void => void geometry.setAttribute(name, new BufferAttribute(new Float32Array(data), size));
  set('position', position, 3);
  set('normal', normal, 3);
  set('color', color, 3);
  set('aFace', face, 4);
  set('aEdge', edges, 3);
  set('aKind', kinds, 2);
  const mesh = new Mesh(geometry, courseMaterial());
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}

export class Stage {
  readonly scene = new Scene();
  private readonly sun = new DirectionalLight('#cfd8ff', 2.6);
  private readonly city: City;
  private readonly lanterns: { core: Group; glow: Sprite; pulse: number }[] = [];
  private readonly motes: InstancedMesh;
  private readonly gates: { ring: Mesh<RingGeometry, MeshBasicMaterial>; beam: Mesh<CylinderGeometry, ShaderMaterial> }[] = [];
  private readonly shadow: Mesh;
  private readonly landing: Mesh<RingGeometry, MeshBasicMaterial>;
  private time = 0;

  constructor(
    private readonly level: Level,
    shadows: boolean,
  ) {
    const { scene } = this;
    scene.fog = new Fog(PALETTE.mist, 40, 240);
    scene.background = PALETTE.mist;
    this.city = new City(level);
    scene.add(this.city.group);

    scene.add(new HemisphereLight('#9fb4ff', '#a03a8c', 1.5), new AmbientLight('#6f7bd0', 0.7));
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

    const glow = glowTexture();
    for (const l of level.lanterns) {
      // A drone: a bright eye inside two turning rings.
      const core = new Group();
      const metal = new MeshLambertMaterial({ color: '#e8ecff', emissive: '#ff8a3d', emissiveIntensity: 0.55 });
      const tilted = new Mesh(new TorusGeometry(0.62, 0.05, 8, 28), metal);
      tilted.rotation.x = Math.PI / 2.6;
      core.add(new Mesh(new OctahedronGeometry(0.34, 1), new MeshBasicMaterial({ color: '#fff1cf', fog: false })), new Mesh(new TorusGeometry(0.5, 0.045, 8, 28), metal), tilted);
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
      const color = last ? PALETTE.mote : PALETTE.left;
      const ring = new Mesh(new RingGeometry(last ? 2.1 : 1.5, last ? 2.35 : 1.62, 40), new MeshBasicMaterial({ color, transparent: true, opacity: 0.85 }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(g.x, g.y + 0.03, g.z);
      const beam = new Mesh(new CylinderGeometry(0.22, 0.22, 26, 12, 1, true), beaconMaterial(color));
      beam.position.set(g.x, g.y + 13, g.z);
      this.gates.push({ ring, beam });
      scene.add(ring, beam);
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
    this.city.update(t, eye);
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

    this.gates.forEach(({ ring, beam }, i) => {
      const passed = runner.gate >= i + 1;
      const next = runner.gate === i;
      const pulse = next ? 1 + 0.07 * Math.sin(t * 5) : 1;
      ring.scale.set(pulse, pulse, 1);
      ring.material.opacity = passed ? 0.18 : next ? 0.95 : 0.4;
      // Fade out up close, where it would fill the screen.
      const away = Math.hypot(ring.position.x - x, ring.position.z - z);
      beam.visible = next && away > 4;
      beam.material.uniforms.strength.value = Math.min(0.55, (away - 4) * 0.05);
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
