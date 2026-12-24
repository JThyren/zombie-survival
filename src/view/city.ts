import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { rng } from '../game/rng';
import type { Level } from '../motion/level';
import { PALETTE } from './palette';

/**
 * The city around the course. None of it can be touched: it is there for
 * height, speed and mood. Everything is a handful of batches whose windows,
 * signs and traffic are worked out on the graphics chip, so it costs little.
 */

/** Streets run along a square grid, with one building plot between each pair. */
const PITCH = 26;
const STREET = 9;
const STREET_LEVEL = -74;
const X0 = -170;
const X1 = 270;
const Z0 = -330;
const Z1 = 190;

/** Shared by every material, so that everything sinks into the same haze. */
export const cityUniforms = {
  time: { value: 0 },
  mist: { value: PALETTE.mist },
  depths: { value: PALETTE.depths },
};

/** Distance fades to the night haze, and height to the glow of the streets. */
export const HAZE = /* glsl */ `
uniform vec3 mist;
uniform vec3 depths;
vec3 haze(vec3 c, vec3 at) {
  float down = 1.0 - smoothstep(-66.0, -3.0, at.y);
  c = mix(c, depths, down * down * 0.93);
  float far = clamp((distance(at, cameraPosition) - 34.0) / 235.0, 0.0, 1.0);
  return mix(c, mix(mist, depths, down * 0.7), 1.0 - pow(1.0 - far, 1.7));
}
`;

export const WINDOWS = /* glsl */ `
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
/* Lit windows on a wall. Far away they melt into an even glow instead of flickering. */
float windows(vec2 at, vec2 pitch, float seed, float lit) {
  vec2 g = at / pitch;
  vec2 w = fwidth(g);
  vec2 id = floor(g);
  vec2 f = fract(g);
  float busy = 0.55 + 0.9 * hash(vec2(id.y, seed));
  float on = step(1.0 - lit * busy, hash(id + seed * 17.0)) * (0.35 + 0.65 * hash(id.yx + seed * 5.0));
  vec2 a = smoothstep(vec2(0.14, 0.22) - w, vec2(0.14, 0.22) + w, f) * (1.0 - smoothstep(vec2(0.86, 0.74) - w, vec2(0.86, 0.74) + w, f));
  return mix(on * a.x * a.y, lit * busy * 0.22, smoothstep(0.25, 0.8, max(w.x, w.y)));
}
/* A tube of light at distance d, with its glow. */
float neon(float d, float width) {
  float w = fwidth(d);
  return (1.0 - smoothstep(width, width + max(w, 0.012), d)) + 0.32 * exp(-max(0.0, d - width) * 3.2);
}
`;

const NEON = ['#ff3d9a', '#35e6ff', '#8b5bff', '#ff8a3d', '#38ffb0'].map((c) => new Color(c));
const LIGHTS = ['#ffd9a0', '#9fe8ff', '#ffc27a', '#d0b4ff'].map((c) => new Color(c));

const pick = <T>(list: readonly T[], k: number): T => list[Math.floor(k * list.length) % list.length];

/** Gap between a box and everything on the course, flying routes included. */
function clearance(level: Level, x: number, z: number, hx: number, hz: number): number {
  let best = Infinity;
  const against = (bx: number, bz: number, bw: number, bd: number): void => {
    const dx = Math.max(0, Math.abs(x - bx) - hx - bw);
    const dz = Math.max(0, Math.abs(z - bz) - hz - bd);
    best = Math.min(best, Math.hypot(dx, dz));
  };
  for (const b of level.blocks) {
    const c = Math.abs(Math.cos(b.yaw));
    const s = Math.abs(Math.sin(b.yaw));
    against(b.x, b.z, b.hx * c + b.hz * s, b.hx * s + b.hz * c);
  }
  for (const p of [...level.lanterns, ...level.motes]) against(p.x, p.z, 1, 1);
  return best;
}

interface Tower {
  x: number;
  z: number;
  w: number;
  d: number;
  top: number;
  /** Where the full width ends, if the building steps in towards the top. */
  shoulder: number;
  gap: number;
}

export class City {
  readonly group = new Group();
  private readonly sky: Mesh;

  constructor(level: Level) {
    const random = rng(2077);
    const towers = this.plan(level, random);
    this.sky = this.buildSky();
    this.group.add(this.sky, this.buildTowers(towers, random), this.buildSigns(level, towers, random), this.buildTraffic(level, random), this.buildStreets());
  }

  update(time: number, eye: Vector3): void {
    cityUniforms.time.value = time;
    this.sky.position.copy(eye);
  }

  /** One building per plot. Next to the course they are slimmer, so the way ahead stays open. */
  private plan(level: Level, random: () => number): Tower[] {
    const towers: Tower[] = [];
    const room = PITCH - STREET;
    for (let gx = X0; gx < X1; gx += PITCH) {
      for (let gz = Z0; gz < Z1; gz += PITCH) {
        for (let attempt = 0; attempt < 7; attempt++) {
          const slim = attempt / 7;
          const w = room * (1 - 0.62 * slim) * (0.72 + 0.28 * random());
          const d = room * (1 - 0.62 * slim) * (0.72 + 0.28 * random());
          const x = gx + PITCH / 2 + (random() - 0.5) * (room - w);
          const z = gz + PITCH / 2 + (random() - 0.5) * (room - d);
          const gap = clearance(level, x, z, w / 2, d / 2);
          if (gap < 8.5) continue;
          const tall = random();
          const top = -14 + 30 * tall + 52 * tall ** 5 + Math.min(16, gap * 0.12);
          towers.push({ x, z, w, d, gap, top, shoulder: random() < 0.55 ? top - 5 - random() * 14 : top });
          break;
        }
      }
    }
    return towers;
  }

  private buildTowers(towers: Tower[], random: () => number): InstancedMesh {
    const boxes: { x: number; z: number; w: number; d: number; from: number; to: number; tint: Color; neon: Color; seed: number; edge: number }[] = [];
    for (const t of towers) {
      const look = { tint: pick(LIGHTS, random()), neon: pick(NEON, random()), seed: random() };
      const edge = random() < 0.42 ? 1 : 0;
      boxes.push({ x: t.x, z: t.z, w: t.w, d: t.d, from: STREET_LEVEL - 2, to: t.shoulder, ...look, edge });
      if (t.shoulder < t.top) {
        const k = 0.5 + random() * 0.28;
        boxes.push({ x: t.x, z: t.z, w: t.w * k, d: t.d * k, from: t.shoulder, to: t.top, ...look, edge });
      }
      if (random() < 0.5) {
        const mast = 5 + random() * 10;
        boxes.push({ x: t.x, z: t.z, w: 0.35, d: 0.35, from: t.top, to: t.top + mast, ...look, edge: 2 });
      }
    }
    const geometry = new BoxGeometry(1, 1, 1);
    const tint = new Float32Array(boxes.length * 3);
    const neon = new Float32Array(boxes.length * 3);
    const look = new Float32Array(boxes.length * 2);
    const mesh = new InstancedMesh(
      geometry,
      new ShaderMaterial({
        uniforms: cityUniforms,
        vertexShader: /* glsl */ `
          attribute vec3 aTint;
          attribute vec3 aNeon;
          attribute vec2 aLook;
          varying vec3 vAt;
          varying vec3 vIn;
          varying vec3 vSize;
          varying vec3 vFace;
          varying vec3 vTint;
          varying vec3 vNeon;
          flat varying vec2 vLook;
          void main() {
            vSize = vec3(instanceMatrix[0].x, instanceMatrix[1].y, instanceMatrix[2].z);
            vIn = (position + 0.5) * vSize;
            vFace = normal;
            vTint = aTint;
            vNeon = aNeon;
            vLook = aLook;
            vec4 at = instanceMatrix * vec4(position, 1.0);
            vAt = at.xyz;
            gl_Position = projectionMatrix * viewMatrix * at;
          }`,
        fragmentShader: /* glsl */ `
          uniform float time;
          ${HAZE}
          ${WINDOWS}
          varying vec3 vAt;
          varying vec3 vIn;
          varying vec3 vSize;
          varying vec3 vFace;
          varying vec3 vTint;
          varying vec3 vNeon;
          flat varying vec2 vLook;
          void main() {
            float seed = vLook.x;
            bool roof = abs(vFace.y) > 0.5;
            bool side = abs(vFace.x) > 0.5;
            vec2 at = side ? vIn.zy : vIn.xy;
            float wide = side ? vSize.z : vSize.x;
            vec3 c = vec3(0.022, 0.024, 0.062) * (roof ? 1.7 : side ? 1.0 : 1.5);
            if (vLook.y > 1.5) {
              // A mast, with a slow red light on top.
              c = vec3(0.03) + vec3(1.0, 0.1, 0.12) * smoothstep(vSize.y - 0.7, vSize.y, vIn.y) * (0.35 + 0.65 * step(0.5, fract(time * 0.45 + seed)));
            } else if (!roof) {
              vec2 pitch = vec2(1.1 + 1.3 * fract(seed * 7.0), 2.6 + 1.2 * fract(seed * 13.0));
              c += vTint * windows(vec2(at.x, vAt.y), pitch, seed, 0.2 + 0.32 * fract(seed * 29.0)) * 0.85;
              float corner = min(at.x, wide - at.x);
              if (vLook.y > 0.5) c += vNeon * neon(min(corner, vSize.y - vIn.y), 0.13);
            } else if (vLook.y > 0.5) {
              c += vNeon * 0.5 * neon(min(min(vIn.x, vSize.x - vIn.x), min(vIn.z, vSize.z - vIn.z)), 0.13);
            }
            gl_FragColor = vec4(haze(c, vAt), 1.0);
            #include <colorspace_fragment>
          }`,
      }),
      boxes.length,
    );
    const m = new Matrix4();
    boxes.forEach((b, i) => {
      mesh.setMatrixAt(i, m.makeScale(b.w, b.to - b.from, b.d).setPosition(b.x, (b.from + b.to) / 2, b.z));
      b.tint.toArray(tint, i * 3);
      b.neon.toArray(neon, i * 3);
      look.set([b.seed, b.edge], i * 2);
    });
    geometry.setAttribute('aTint', new InstancedBufferAttribute(tint, 3));
    geometry.setAttribute('aNeon', new InstancedBufferAttribute(neon, 3));
    geometry.setAttribute('aLook', new InstancedBufferAttribute(look, 2));
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Signs hang on the buildings nearest the course, turned towards it. */
  private buildSigns(level: Level, towers: Tower[], random: () => number): InstancedMesh {
    const near = towers.filter((t) => t.gap < 34 && t.shoulder > 0);
    const geometry = new PlaneGeometry(1, 1);
    const cells = new Float32Array(near.length * 2 * 4);
    const tint = new Float32Array(near.length * 2 * 3);
    const mesh = new InstancedMesh(
      geometry,
      new ShaderMaterial({
        uniforms: { ...cityUniforms, map: { value: signTexture() } },
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
          attribute vec4 aCell;
          attribute vec3 aTint;
          varying vec2 vUv;
          varying vec2 vLocal;
          varying vec3 vAt;
          varying vec3 vTint;
          varying float vSeed;
          void main() {
            vLocal = uv;
            // Tall signs use the full height of the texture.
            vUv = aCell.y < 0.0 ? vec2(aCell.x + uv.x * aCell.z, uv.y) : aCell.xy + uv * vec2(aCell.z, 0.25);
            vSeed = aCell.w;
            vTint = aTint;
            vec4 at = instanceMatrix * vec4(position, 1.0);
            vAt = at.xyz;
            gl_Position = projectionMatrix * viewMatrix * at;
          }`,
        fragmentShader: /* glsl */ `
          uniform float time;
          uniform sampler2D map;
          ${HAZE}
          varying vec2 vUv;
          varying vec2 vLocal;
          varying vec3 vAt;
          varying vec3 vTint;
          varying float vSeed;
          void main() {
            float ink = texture2D(map, vUv).r;
            // One sign in six has a bad tube.
            float bad = step(0.84, fract(vSeed * 91.7));
            float power = 1.0 - bad * 0.75 * step(0.6, fract(sin(floor(time * 11.0) + vSeed * 40.0) * 43758.5));
            vec2 rim = min(vLocal, 1.0 - vLocal);
            float scan = 0.88 + 0.12 * sin(vLocal.y * 160.0);
            vec3 c = vec3(0.01, 0.008, 0.03) + vTint * 0.08;
            c += (vTint * 1.1 + 0.45 * ink) * ink * power * scan;
            c += vTint * power * 0.8 * (1.0 - smoothstep(0.012, 0.028, min(rim.x, rim.y)));
            gl_FragColor = vec4(haze(c, vAt), 0.94);
            #include <colorspace_fragment>
          }`,
      }),
      near.length * 2,
    );
    const m = new Matrix4();
    const q = new Quaternion();
    const up = new Vector3(0, 1, 0);
    let n = 0;
    for (const t of near) {
      // Which side looks at the course?
      let best = Infinity;
      let to = { x: 0, z: 0 };
      for (const b of level.blocks) {
        const d = Math.hypot(b.x - t.x, b.z - t.z);
        if (d < best) {
          best = d;
          to = b;
        }
      }
      const dx = to.x - t.x;
      const dz = to.z - t.z;
      const alongX = Math.abs(dx) > Math.abs(dz);
      const faces = [alongX ? Math.sign(dx) * (Math.PI / 2) : dz > 0 ? 0 : Math.PI, alongX ? (dz > 0 ? 0 : Math.PI) : Math.sign(dx || 1) * (Math.PI / 2)];
      faces.forEach((yaw, i) => {
        if (i && random() < 0.45) return;
        const onX = Math.abs(Math.sin(yaw)) > 0.5;
        const wide = onX ? t.d : t.w;
        const out = (onX ? t.w : t.d) / 2 + 0.25;
        const tall = random() < 0.62;
        const width = tall ? Math.min(3.6, wide * 0.32) : wide * (0.62 + random() * 0.25);
        const height = tall ? width * 4 : width / 2;
        const y = Math.min(t.shoulder - height / 2 - 1.5, -2 + random() * 16);
        const slide = tall ? (random() < 0.5 ? -1 : 1) * (wide / 2 - width / 2 - 0.6) : 0;
        const x = t.x + Math.sin(yaw) * out + Math.cos(yaw) * slide;
        const z = t.z + Math.cos(yaw) * out - Math.sin(yaw) * slide;
        mesh.setMatrixAt(n, m.compose(new Vector3(x, y, z), q.setFromAxisAngle(up, yaw), new Vector3(width, height, 1)));
        // The texture has tall signs in its left half and wide ones in its right.
        const k = Math.floor(random() * 8);
        if (tall) cells.set([k / 16, -1, 1 / 16, random()], n * 4);
        else cells.set([0.5 + (k % 2) * 0.25, Math.floor(k / 2) * 0.25, 0.25, random()], n * 4);
        pick(NEON, random()).toArray(tint, n * 3);
        n++;
      });
    }
    mesh.count = n;
    geometry.setAttribute('aCell', new InstancedBufferAttribute(cells, 4));
    geometry.setAttribute('aTint', new InstancedBufferAttribute(tint, 3));
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Flying cars in lanes along the streets, moved entirely by the vertex shader. */
  private buildTraffic(level: Level, random: () => number): InstancedMesh {
    const lanes: { x: number; z: number; y: number; along: 'x' | 'z'; way: number }[] = [];
    for (let i = 0; i < 400 && lanes.length < 34; i++) {
      const along = random() < 0.5 ? 'x' : 'z';
      const way = random() < 0.5 ? 1 : -1;
      const low = random() < 0.62;
      const y = low ? -16 - random() * 34 : 17 + random() * 22;
      const range = along === 'x' ? [Z0, Z1] : [X0, X1];
      const street = range[0] + PITCH * Math.round((random() * (range[1] - range[0])) / PITCH) + way * 1.9;
      // Under the course, only use streets that no building of the course stands in.
      const blockedBy = level.blocks.some((b) => b.bottom < y && b.top > y - 2 && Math.abs((along === 'x' ? b.z : b.x) - street) < b.hx + b.hz + 2);
      if (blockedBy) continue;
      lanes.push(along === 'x' ? { x: 0, z: street, y, along, way } : { x: street, z: 0, y, along, way });
    }
    const each = 9;
    const geometry = new BoxGeometry(1, 0.34, 0.9);
    const start = new Float32Array(lanes.length * each * 4);
    const go = new Float32Array(lanes.length * each * 4);
    lanes.forEach((lane, i) => {
      const speed = 17 + random() * 20;
      for (let k = 0; k < each; k++) {
        const n = (i * each + k) * 4;
        start.set([lane.x, lane.y + (random() - 0.5) * 0.8, lane.z, (k + random() * 0.7) / each], n);
        go.set([lane.along === 'x' ? 1 : 0, lane.way, speed, 2.6 + random() * 1.6], n);
      }
    });
    const mesh = new InstancedMesh(
      geometry,
      new ShaderMaterial({
        uniforms: cityUniforms,
        vertexShader: /* glsl */ `
          uniform float time;
          attribute vec4 aStart;
          attribute vec4 aGo;
          varying vec3 vAt;
          varying float vNose;
          void main() {
            float from = aGo.x > 0.5 ? ${X0.toFixed(1)} : ${Z0.toFixed(1)};
            float reach = aGo.x > 0.5 ? ${(X1 - X0).toFixed(1)} : ${(Z1 - Z0).toFixed(1)};
            float s = from + reach * fract(aStart.w + aGo.y * time * aGo.z / reach);
            vec3 p = vec3(position.x * aGo.w * aGo.y, position.y, position.z);
            vec3 at = aGo.x > 0.5 ? vec3(s + p.x, aStart.y + p.y, aStart.z + p.z) : vec3(aStart.x + p.z, aStart.y + p.y, s + p.x);
            vNose = position.x + 0.5;
            vAt = at;
            gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          ${HAZE}
          varying vec3 vAt;
          varying float vNose;
          void main() {
            vec3 c = vec3(0.03, 0.035, 0.08);
            c += vec3(0.75, 0.95, 1.0) * smoothstep(0.86, 0.97, vNose) * 1.4;
            c += vec3(1.0, 0.08, 0.25) * (1.0 - smoothstep(0.03, 0.2, vNose)) * 1.3;
            gl_FragColor = vec4(haze(c, vAt), 1.0);
            #include <colorspace_fragment>
          }`,
        side: DoubleSide,
      }),
      lanes.length * each,
    );
    geometry.setAttribute('aStart', new InstancedBufferAttribute(start, 4));
    geometry.setAttribute('aGo', new InstancedBufferAttribute(go, 4));
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Far below: streets full of light. */
  private buildStreets(): Mesh {
    const mesh = new Mesh(
      new PlaneGeometry(X1 - X0 + 300, Z1 - Z0 + 300).rotateX(-Math.PI / 2),
      new ShaderMaterial({
        uniforms: cityUniforms,
        vertexShader: /* glsl */ `
          varying vec3 vAt;
          void main() {
            vec4 at = modelMatrix * vec4(position, 1.0);
            vAt = at.xyz;
            gl_Position = projectionMatrix * viewMatrix * at;
          }`,
        fragmentShader: /* glsl */ `
          uniform float time;
          ${HAZE}
          varying vec3 vAt;
          float flow(float across, float along, float way) {
            float lane = exp(-pow((across - way * 1.6) / 0.9, 2.0));
            float cars = smoothstep(0.55, 1.0, sin(along * 0.42 - way * time * 7.0) * 0.5 + 0.5);
            return lane * (0.35 + cars);
          }
          void main() {
            vec2 g = mod(vAt.xz - vec2(${X0.toFixed(1)}, ${Z0.toFixed(1)}) + ${(PITCH / 2).toFixed(1)}, ${PITCH.toFixed(1)}) - ${(PITCH / 2).toFixed(1)};
            vec3 c = depths * 0.55;
            c += vec3(1.0, 0.45, 0.35) * (flow(g.x, vAt.z, 1.0) + flow(g.y, vAt.x, 1.0));
            c += vec3(0.4, 0.8, 1.0) * (flow(g.x, vAt.z, -1.0) + flow(g.y, vAt.x, -1.0));
            c += vec3(0.7, 0.2, 0.55) * (exp(-abs(g.x) * 0.35) + exp(-abs(g.y) * 0.35)) * 0.5;
            float far = clamp((distance(vAt, cameraPosition) - 60.0) / 210.0, 0.0, 1.0);
            gl_FragColor = vec4(mix(mix(depths, c, 0.5), mix(mist, depths, 0.7), far), 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    mesh.position.set((X0 + X1) / 2, STREET_LEVEL, (Z0 + Z1) / 2);
    return mesh;
  }

  /** Night, a low moon ahead of the first stretch, and the city's glow on the haze. */
  private buildSky(): Mesh {
    const mesh = new Mesh(
      new SphereGeometry(400, 32, 24),
      new ShaderMaterial({
        uniforms: { ...cityUniforms, top: { value: PALETTE.skyTop }, low: { value: PALETTE.skyLow }, dusk: { value: PALETTE.dusk }, moon: { value: new Vector3(0.2, 0.225, -0.95).normalize() } },
        side: BackSide,
        depthWrite: false,
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 mist;
          uniform vec3 depths;
          uniform vec3 top;
          uniform vec3 low;
          uniform vec3 dusk;
          uniform vec3 moon;
          varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir);
            float h = d.y;
            vec3 c = mix(mist, low, smoothstep(0.0, 0.2, h));
            c = mix(c, top, smoothstep(0.08, 0.62, h));
            c = mix(c, mix(mist, depths, 0.7), smoothstep(0.0, -0.25, h));
            vec2 flatDir = normalize(d.xz + 1e-5);
            float towards = max(0.0, dot(flatDir, normalize(moon.xz)));
            c = mix(c, dusk, 0.62 * pow(towards, 2.5) * exp(-pow((h - 0.02) * 5.2, 2.0)));
            // The moon, cut by bands of haze near its foot.
            float a = distance(d, moon);
            float disc = 1.0 - smoothstep(0.128, 0.1305, a);
            float bands = smoothstep(-0.35, 0.05, sin(h * 250.0) + (h - 0.16) * 26.0);
            vec3 face = mix(vec3(1.0, 0.32, 0.5), vec3(1.0, 0.86, 0.7), smoothstep(0.1, 0.33, h));
            c = mix(c, face, disc * bands * 0.94);
            c += dusk * 0.3 * exp(-max(0.0, a - 0.128) * 9.0);
            // A few stars, high up.
            vec3 s = floor(d * 110.0);
            float star = step(0.9975, fract(sin(dot(s, vec3(12.99, 78.23, 37.72))) * 43758.5));
            c += star * smoothstep(0.25, 0.6, h) * 0.35 * (1.0 - disc);
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    mesh.renderOrder = -1;
    mesh.frustumCulled = false;
    return mesh;
  }
}

const TALL = ['HOTEL', 'RAMEN', 'ARCADE', 'SYNTH', 'NOODLE', 'METRO', 'KARAOKE', 'TEA 24'];
const WIDE = ['SKYLINE', 'NIGHT\nMARKET', 'OPEN 24H', 'LUCKY 88', 'ROOF\nCLUB', 'AIR TAXI', 'DREAMS', 'LEVEL 90'];

/** All sign lettering in one texture: eight tall signs on the left, eight wide on the right. */
function signTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  const draw = (): void => {
    c.fillStyle = '#000';
    c.fillRect(0, 0, 1024, 1024);
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    // Tall cells are 64 by 1024 and shown 1:4, so letters are drawn stretched to come out right.
    TALL.forEach((word, i) => {
      const letters = [...word];
      const step = 940 / letters.length;
      letters.forEach((letter, k) => {
        c.save();
        c.translate(i * 64 + 32, 42 + step * (k + 0.5));
        c.scale(1, 4);
        c.font = '700 52px "Chakra Petch", sans-serif';
        c.scale(Math.min(1, 46 / c.measureText(letter).width), Math.min(1, step / 4 / 46));
        c.fillText(letter, 0, 2);
        c.restore();
      });
    });
    // Wide cells are 256 square and shown 2:1.
    WIDE.forEach((words, i) => {
      const rows = words.split('\n');
      rows.forEach((word, k) => {
        c.save();
        c.translate(512 + (i % 2) * 256 + 128, 1024 - Math.floor(i / 2) * 256 - 128 + (k - (rows.length - 1) / 2) * 108);
        c.scale(1, 2);
        c.font = `700 ${rows.length > 1 ? 50 : 62}px "Chakra Petch", sans-serif`;
        c.scale(Math.min(1, 214 / c.measureText(word).width), 1);
        c.fillText(word, 0, 2);
        c.restore();
      });
    });
    texture.needsUpdate = true;
  };
  draw();
  // The font may still be loading; draw again once it is here.
  void document.fonts?.load('700 52px "Chakra Petch"').then(draw, () => {});
  return texture;
}

/** A column of light over the next checkpoint, to find the way by. */
export function beaconMaterial(color: Color): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { ...cityUniforms, color: { value: color }, strength: { value: 1 } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform float strength;
      uniform float time;
      varying vec2 vUv;
      void main() {
        float rise = pow(1.0 - vUv.y, 1.6);
        float bands = 0.75 + 0.25 * sin(vUv.y * 90.0 - time * 7.0);
        gl_FragColor = vec4(color * rise * bands * strength, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
