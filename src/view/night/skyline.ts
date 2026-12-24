import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { rng } from '../../game/rng';
import { AIR, air } from './air';

/**
 * Skyscrapers. A tower is only a few boxes; the windows, the rooms behind
 * them, frames, stains and reflections are worked out per pixel, so a street
 * of offices costs no more than plain walls.
 */

export const STREET_LEVEL = -74;

export interface Tower {
  x: number;
  z: number;
  w: number;
  d: number;
  turn?: number;
  top: number;
  bottom?: number;
  /** 0 glass offices, 1 concrete flats, 2 dark steel with ribbon windows. */
  style: 0 | 1 | 2;
  /** No machine room on top: something else is built there. */
  bare?: boolean;
  /** Share of rooms with the light on. */
  lit?: number;
  seed: number;
}

const facade = new ShaderMaterial({
  uniforms: air,
  vertexShader: /* glsl */ `
    attribute vec2 aOn;
    attribute vec3 aTangent;
    attribute vec4 aLook;
    varying vec2 vOn;
    varying vec3 vAt;
    varying vec3 vN;
    varying vec3 vT;
    flat varying vec4 vLook;
    void main() {
      vOn = aOn;
      vAt = position;
      vN = normal;
      vT = aTangent;
      vLook = aLook;
      gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    varying vec2 vOn;
    varying vec3 vAt;
    varying vec3 vN;
    varying vec3 vT;
    flat varying vec4 vLook; // seed, style, share lit, width
    ${AIR}

    vec3 lampColor(float r) {
      if (r < 0.42) return vec3(1.0, 0.66, 0.34);
      if (r < 0.72) return vec3(1.0, 0.82, 0.6);
      if (r < 0.95) return vec3(0.72, 0.88, 1.0);
      return vec3(0.75, 0.4, 1.0);
    }

    /** A furnished room behind the window, seen from this angle. */
    vec3 room(vec2 at, vec2 size, float deep, vec3 dir, vec2 id, float style) {
      vec3 far = vec3(dir.x > 0.0 ? size.x - at.x : -at.x, dir.y > 0.0 ? size.y - at.y : -at.y, deep) / vec3(abs(dir.x) < 1e-4 ? 1e-4 : dir.x, abs(dir.y) < 1e-4 ? 1e-4 : dir.y, dir.z);
      // At the very edge of a room the nearest wall can end up behind the eye.
      far = max(far, vec3(0.0));
      float t = min(min(far.x, far.y), far.z);
      vec3 hit = vec3(at, 0.0) + dir * t;
      float r = hash12(id + 3.1);
      vec3 wall = mix(vec3(0.42, 0.40, 0.37), vec3(0.34, 0.38, 0.42), r) * mix(0.8, 1.1, hash12(id + 8.0));
      vec3 c;
      if (t == far.y) {
        if (dir.y > 0.0) {
          // Ceiling with its lamps.
          vec2 g = abs(fract(hit.xz / vec2(1.5, 1.7)) - 0.5);
          c = wall * 0.75 + vec3(5.0) * step(g.x, 0.14) * step(g.y, 0.34);
        } else c = wall * 0.22;
      } else {
        vec2 on = t == far.z ? hit.xy : hit.zy;
        c = wall * (0.55 + 0.45 * on.y / size.y);
        // Shelves, desks, screens and people-sized things as dark and light blocks.
        vec2 b = floor(on * vec2(1.6, 2.2) + id * 7.0);
        float thing = hash12(b);
        float low = 1.0 - smoothstep(0.9, 2.3, on.y + thing * 0.7);
        c *= mix(1.0, 0.18 + 0.5 * thing, low * step(0.35, thing));
        if (style < 0.5 && thing > 0.9 && on.y > 0.7 && on.y < 1.6) c += vec3(0.25, 0.5, 0.9) * 1.2;
      }
      return c * exp(-hit.z * 0.12);
    }

    void main() {
      float seed = vLook.x;
      float style = vLook.y;
      vec3 V = normalize(vAt - cameraPosition);
      vec3 N = normalize(vN);
      float dist = distance(vAt, cameraPosition);
      vec3 c;

      // Light that reaches the outside walls: the sky, the streets, the signs.
      vec3 light = vec3(0.062, 0.074, 0.10) * (0.65 + 0.35 * N.y) + glow * 1.5 * exp(-max(0.0, vAt.y + 74.0) / 24.0) * (1.0 - max(0.0, N.y));
      for (int i = 0; i < 6; i++) {
        vec3 to = neonAt[i].xyz - vAt;
        float d2 = dot(to, to);
        light += neonColor[i] * max(0.0, dot(N, to) / sqrt(d2) * 0.75 + 0.25) * neonAt[i].w * neonAt[i].w / (d2 + 6.0) * 0.55;
      }

      if (N.y > 0.5) {
        float wet = fbm(vAt.xz * 0.35);
        c = vec3(0.10, 0.105, 0.115) * light * (0.5 + wet) + airColor(60.0) * 0.12 * smoothstep(0.5, 0.6, wet);
        gl_FragColor = vec4(throughAir(c, vAt), 1.0);
        return;
      }

      vec2 bay = style < 0.5 ? vec2(1.55, 3.7) : style < 1.5 ? vec2(3.1, 3.05) : vec2(5.4, 3.5);
      // A whole number of bays on every side.
      bay.x = vLook.w / max(1.0, floor(vLook.w / bay.x + 0.5));
      vec2 grid = vOn / bay;
      vec2 cell = floor(grid);
      vec2 on = fract(grid) * bay;
      vec2 id = cell + seed * vec2(131.0, 71.0) + floor(N.xz * 3.0 + 0.5) * 19.0;

      // The opening in the wall.
      vec4 hole = style < 0.5 ? vec4(0.05, 0.55, bay.x - 0.05, bay.y - 0.08) : style < 1.5 ? vec4(0.62, 0.85, bay.x - 0.62, bay.y - 0.42) : vec4(0.12, 0.95, bay.x - 0.12, bay.y - 0.55);
      if (style > 0.5 && style < 1.5 && hash12(vec2(cell.x, seed)) > 0.72) hole = vec4(0.95, 1.25, bay.x - 0.95, bay.y - 0.5);

      vec3 dir = vec3(dot(V, vT), V.y, max(0.03, -dot(V, N)));
      float inset = style < 0.5 ? 0.07 : style < 1.5 ? 0.26 : 0.16;
      vec2 behind = on + dir.xy / dir.z * inset;
      bool open = on.x > hole.x && on.x < hole.z && on.y > hole.y && on.y < hole.w;
      bool glass = open && behind.x > hole.x && behind.x < hole.z && behind.y > hole.y && behind.y < hole.w;

      // Which rooms are lit: offices light up floor by floor, flats one by one.
      float wide = style < 0.5 ? 4.0 : style < 1.5 ? 1.0 : 2.0;
      vec2 suite = vec2(floor(cell.x / wide), cell.y) + seed * vec2(131.0, 71.0) + floor(N.xz * 3.0 + 0.5) * 19.0;
      float busy = mix(hash12(suite), hash12(vec2(seed * 91.0, cell.y)), style < 1.5 && style > 0.5 ? 0.15 : 0.5);
      float on2 = step(1.0 - vLook.z, busy);
      float mood = hash12(suite + 5.5);
      vec3 lamp = lampColor(style < 0.5 ? 0.42 + mood * 0.5 : mood) * mix(0.5, 1.5, hash12(suite + 2.2));

      // Concrete, stained by years of rain, or dark steel.
      float runs = fbm(vec2(vOn.x * 1.7 + seed * 40.0, vOn.y * 0.09));
      float spots = fbm(vOn * 0.8 + seed * 13.0);
      vec3 skin = style < 0.5 ? vec3(0.085, 0.09, 0.10) : style < 1.5 ? mix(vec3(0.34, 0.33, 0.32), vec3(0.30, 0.25, 0.22), fract(seed * 7.3)) : vec3(0.13, 0.135, 0.15);
      skin *= mix(0.45, 1.15, runs * 0.65 + spots * 0.4);
      float slab = (1.0 - smoothstep(0.0, 0.05, abs(on.y - 0.03))) + (1.0 - smoothstep(0.0, 0.04, abs(on.y - 0.34))) * 0.5;
      skin *= 1.0 - 0.45 * min(1.0, slab);
      if (style < 1.5 && style > 0.5) skin *= 1.0 - 0.45 * smoothstep(0.0, 0.5, hole.y - on.y) * step(hole.x, on.x) * step(on.x, hole.z) * runs;
      vec3 outside = skin * light * 3.0;
      // Wet walls catch a little of the sky at a glance.
      float graze = pow(1.0 - clamp(-dot(V, N), 0.0, 1.0), 4.0);
      outside += airColor(vAt.y + 20.0) * graze * 0.35;

      vec3 inside = vec3(0.0);
      if (glass) {
        vec2 at = vec2(mod(cell.x, wide) * bay.x + behind.x, behind.y);
        vec2 size = vec2(wide * bay.x, bay.y);
        vec3 seen = room(at, size, style < 0.5 ? 7.0 : 4.2, normalize(dir), suite, style) * lamp;
        // Blinds and curtains, pulled to different heights.
        float pull = hash12(id + 1.7);
        float drop = hole.w - (hole.w - hole.y) * (pull > 0.5 ? (pull - 0.5) * 1.9 : 0.0);
        if (behind.y > drop) {
          float slat = style < 0.5 ? 0.75 + 0.25 * sin(behind.y * 70.0) : 0.8 + 0.2 * sin(behind.x * 26.0 + sin(behind.y * 2.0));
          seen = lamp * vec3(0.34, 0.31, 0.27) * slat;
        }
        inside = mix(seen * 0.012, seen * 1.15, on2);
        // Glass mirrors the clouds above and the streets below.
        vec3 R = reflect(V, N);
        float f = 0.05 + 0.95 * pow(1.0 - clamp(-dot(V, N), 0.0, 1.0), 5.0);
        vec3 sky = airColor(vAt.y + R.y * 90.0) * (0.8 + 0.9 * fbm(vec2(R.x * 6.0 + seed * 9.0 + cell.x * 0.02, R.y * 9.0)));
        inside = inside * (1.0 - f) + sky * f * 1.6;
        // Frames across the glass.
        float bar = min(min(behind.x - hole.x, hole.z - behind.x), min(behind.y - hole.y, hole.w - behind.y));
        if (style > 1.5) bar = min(bar, abs(mod(behind.x, 1.35) - 0.675 + 0.0) );
        if (style > 0.5 && style < 1.5) bar = min(bar, abs(behind.x - bay.x * 0.5));
        inside = mix(vec3(0.03) * light * 3.0, inside, smoothstep(0.03, 0.045, bar));
        // Drops on the pane.
        float bead = smoothstep(0.86, 1.0, vnoise(vOn * 24.0)) * (1.0 - smoothstep(8.0, 26.0, dist));
        inside += bead * (inside + airColor(vAt.y)) * 0.8;
      } else if (open) {
        // The side of the opening, lit by its own room.
        inside = skin * light * 1.2 + lamp * on2 * 0.10;
      }
      c = open ? inside : outside;

      // From far away single windows would flicker, so they melt into their average.
      vec2 px = fwidth(vOn) / bay;
      float melt = smoothstep(0.28, 0.8, max(px.x, px.y));
      vec2 span = (hole.zw - hole.xy) / bay;
      float share = clamp(span.x * span.y, 0.0, 1.0);
      vec3 average = mix(outside, lamp * 0.34 * on2 + airColor(vAt.y) * 0.1, share * 0.85);
      c = mix(c, average, melt);
      gl_FragColor = vec4(throughAir(c, vAt), 1.0);
    }`,
});

/** All towers in one mesh. */
export function buildTowers(towers: Tower[]): Mesh {
  const position: number[] = [];
  const normal: number[] = [];
  const tangent: number[] = [];
  const on: number[] = [];
  const look: number[] = [];
  const index: number[] = [];
  const block = (x: number, z: number, w: number, d: number, turn: number, y0: number, y1: number, t: Tower): void => {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const spin = (a: number, b: number): [number, number] => [a * cos + b * sin, -a * sin + b * cos];
    const seed = (t.seed * 0.61803) % 1;
    const quad = (p: [number, number, number][], n: [number, number, number], tan: [number, number, number], uv: [number, number][], wide: number): void => {
      const base = position.length / 3;
      p.forEach((q, i) => {
        position.push(...q);
        normal.push(...n);
        tangent.push(...tan);
        on.push(...uv[i]);
        look.push(seed, t.style, t.lit ?? 0.35, wide);
      });
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    for (const [nx, nz, half, wide] of [[0, 1, d / 2, w], [1, 0, w / 2, d], [0, -1, d / 2, w], [-1, 0, w / 2, d]]) {
      const [ax, az] = spin(nx, nz);
      // Tangent runs to the right when looking at the wall from outside.
      const [tx, tz] = spin(nz, -nx);
      const cx = x + ax * half;
      const cz = z + az * half;
      const h = wide / 2;
      quad(
        [[cx - tx * h, y0, cz - tz * h], [cx + tx * h, y0, cz + tz * h], [cx + tx * h, y1, cz + tz * h], [cx - tx * h, y1, cz - tz * h]],
        [ax, 0, az],
        [tx, 0, tz],
        // Measured down from the top, so every roof ends with a whole floor.
        [[0, y0 - y1 + 400 * 3.7], [wide, y0 - y1 + 400 * 3.7], [wide, 400 * 3.7], [0, 400 * 3.7]].map(([u, v]) => [u, v]) as [number, number][],
        wide,
      );
    }
    const c = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => spin((a * w) / 2, (b * d) / 2));
    quad(c.map(([a, b]) => [x + a, y1, z + b]) as [number, number, number][], [0, 1, 0], [1, 0, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], w);
  };
  for (const t of towers) {
    const y0 = t.bottom ?? STREET_LEVEL;
    const turn = t.turn ?? 0;
    const r = rng(t.seed * 977 + 13);
    const tall = t.top - y0;
    if (!t.bare && tall > 70 && r() < 0.65) {
      // Step in towards the top, like the old towers do.
      const cut = t.top - tall * (0.12 + 0.2 * r());
      block(t.x, t.z, t.w, t.d, turn, y0, cut, t);
      block(t.x, t.z, t.w * 0.74, t.d * 0.74, turn, cut, t.top, t);
      block(t.x, t.z, t.w * 0.3, t.d * 0.3, turn, t.top, t.top + 4.5, { ...t, lit: 0 });
    } else {
      block(t.x, t.z, t.w, t.d, turn, y0, t.top, t);
      if (!t.bare) block(t.x + (r() - 0.5) * t.w * 0.4, t.z + (r() - 0.5) * t.d * 0.4, t.w * 0.35, t.d * 0.35, turn, t.top, t.top + 3.5, { ...t, lit: 0 });
    }
  }
  const g = new BufferGeometry();
  const set = (name: string, list: number[], n: number): void => {
    g.setAttribute(name, new BufferAttribute(new Float32Array(list), n));
  };
  set('position', position, 3);
  set('normal', normal, 3);
  set('aTangent', tangent, 3);
  set('aOn', on, 2);
  set('aLook', look, 4);
  g.setIndex(index);
  const mesh = new Mesh(g, facade);
  mesh.frustumCulled = false;
  return mesh;
}

/** Low, sooty clouds that catch the light of the city. */
export function buildSky(): Mesh {
  const mesh = new Mesh(
    new SphereGeometry(700, 32, 20),
    new ShaderMaterial({
      uniforms: air,
      side: BackSide,
      depthWrite: false,
      vertexShader: 'varying vec3 vDir;\nvoid main() { vDir = position; gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        ${AIR}
        void main() {
          vec3 d = normalize(vDir);
          float y = max(0.0, d.y);
          vec2 p = d.xz / (y + 0.22) * 1.3 + time * 0.006;
          float n = fbm(p) * 0.65 + fbm(p * 2.7 + 5.0) * 0.35;
          vec3 c = mix(cloud * 0.55, cloud * 2.1 + glow * 0.18, smoothstep(0.32, 0.72, n));
          c = mix(horizon(d.y), c, smoothstep(0.0, 0.34, y));
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/** Wet asphalt far below, with lamps, crossings and slow lines of traffic. */
export function buildStreets(): Mesh {
  const mesh = new Mesh(
    new PlaneGeometry(1800, 1800).rotateX(-Math.PI / 2).translate(0, STREET_LEVEL, 0),
    new ShaderMaterial({
      uniforms: air,
      vertexShader: 'varying vec3 vAt;\nvoid main() { vAt = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vAt;
        ${AIR}
        vec3 road(float across, float along, float seed) {
          float lane = floor(across / 3.1);
          float inLane = fract(across / 3.1) - 0.5;
          float way = lane < 0.0 ? 1.0 : -1.0;
          if (abs(across) > 6.2) return vec3(0.0);
          float s = (along + way * time * (7.0 + 3.0 * hash12(vec2(lane, seed)))) / 11.0;
          float car = step(0.35, hash12(vec2(floor(s), lane * 7.0 + seed)));
          float x = (fract(s) - 0.5) * 11.0;
          float beam = exp(-abs(x) * 0.55) * exp(-inLane * inLane * 22.0);
          vec3 lampy = way > 0.0 ? vec3(1.0, 0.9, 0.72) * 2.4 : vec3(1.0, 0.08, 0.04) * 1.6;
          return lampy * beam * car;
        }
        void main() {
          vec2 p = vAt.xz;
          vec3 c = vec3(0.02, 0.018, 0.02);
          vec2 g = vec2(mod(p.x, 38.0) - 19.0, mod(p.y + 23.25, 52.0) - 26.0);
          c += road(g.x, p.y, floor(p.x / 38.0));
          c += road(g.y, p.x, floor((p.y + 23.25) / 52.0) + 50.0);
          // Shop fronts spill colour on the pavements.
          float edge = min(abs(abs(g.x) - 8.0), abs(abs(g.y) - 8.0));
          vec3 shop = 0.5 + 0.5 * cos(6.28 * (hash12(floor(p / 7.0)) + vec3(0.0, 0.25, 0.55)));
          c += mix(shop, vec3(1.0, 0.62, 0.3), 0.5) * exp(-edge * 0.7) * 0.5;
          gl_FragColor = vec4(throughAir(c, vAt), 1.0);
        }`,
    }),
  );
  mesh.frustumCulled = false;
  return mesh;
}

export interface Sign {
  text: string;
  /** Stand the letters on top of each other. */
  tall?: boolean;
  color: string;
  height: number;
  at: Vector3;
  turn: number;
  /** Bare tubes on a frame, or a lit panel. */
  panel?: boolean;
  power?: number;
}

/** Bent glass tubes: a white-hot middle, a coloured edge, and a dark box or frame behind. */
export function buildSign(s: Sign): Group {
  const group = new Group();
  const letters = [...s.text];
  const size = 200;
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d')!;
  const font = `700 ${size}px 'Chakra Petch', 'Arial Narrow', sans-serif`;
  c.font = font;
  const pad = 70;
  const w = s.tall ? size * 0.95 + pad * 2 : c.measureText(s.text).width + pad * 2;
  const h = s.tall ? letters.length * size * 0.98 + pad * 2 : size + pad * 1.6;
  canvas.width = w;
  canvas.height = h;
  c.font = font;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  const write = (paint: (t: string, x: number, y: number) => void): void => {
    if (s.tall) letters.forEach((t, i) => paint(t, w / 2, pad + size * (0.52 + i * 0.98)));
    else paint(s.text, w / 2, h / 2 + size * 0.05);
  };
  const hue = new Color(s.color);
  const css = (k: number, a: number): string => `rgba(${[hue.r, hue.g, hue.b].map((v) => Math.round(255 * Math.min(1, v + k))).join()},${a})`;
  c.fillStyle = '#000';
  c.fillRect(0, 0, w, h);
  c.shadowColor = css(0, 1);
  for (const [line, blur, style] of [[16, 60, css(0, 0.55)], [13, 22, css(0, 1)], [6.5, 6, css(0.55, 1)], [3, 0, '#ffffff']] as const) {
    c.lineWidth = line;
    c.shadowBlur = blur;
    c.strokeStyle = style;
    write((t, x, y) => c.strokeText(t, x, y));
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const high = s.height;
  const wide = (high * w) / h;
  const material = new ShaderMaterial({
    uniforms: { ...air, map: { value: map }, power: { value: s.power ?? 5 }, flicker: { value: s.text.length * 1.7 }, panel: { value: s.panel ? 1 : 0 } },
    side: DoubleSide,
    transparent: !s.panel,
    depthWrite: !!s.panel,
    blending: s.panel ? 1 : AdditiveBlending,
    vertexShader: 'varying vec2 vUv;\nvarying vec3 vAt;\nvoid main() { vUv = uv; vec4 p = modelMatrix * vec4(position, 1.0); vAt = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform float power;
      uniform float flicker;
      uniform float panel;
      varying vec2 vUv;
      varying vec3 vAt;
      ${AIR}
      void main() {
        vec3 c = texture2D(map, vUv).rgb;
        c *= c * power * (0.94 + 0.06 * sin(time * 47.0 + flicker) * step(0.9, fract(time * 0.31 + flicker)));
        if (panel > 0.5) {
          vec2 e = min(vUv, 1.0 - vUv);
          c += vec3(0.012, 0.012, 0.016);
        }
        float d = distance(vAt, cameraPosition);
        gl_FragColor = vec4(panel > 0.5 ? throughAir(c, vAt) : c * exp(-d * 0.0045), 1.0);
      }`,
  });
  const face = new Mesh(new PlaneGeometry(wide, high), material);
  group.add(face);
  group.position.copy(s.at);
  group.rotation.y = s.turn;
  group.userData.hue = [hue.r, hue.g, hue.b];
  return group;
}

/** A wall-sized screen that plays an advert nobody watches. */
export function buildScreen(at: Vector3, turn: number, w: number, h: number): Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, 512, 1024);
  c.fillStyle = '#fff';
  c.textAlign = 'center';
  c.font = "700 118px 'Chakra Petch', sans-serif";
  c.fillText('ABOVE', 256, 742);
  c.fillText('IT ALL', 256, 856);
  c.font = "600 40px 'Chakra Petch', sans-serif";
  c.fillText('AIR TAXI  24H', 256, 936);
  const map = new CanvasTexture(canvas);
  const mesh = new Mesh(
    new PlaneGeometry(w, h),
    new ShaderMaterial({
      uniforms: { ...air, map: { value: map }, size: { value: new Vector3(w, h, 0) } },
      vertexShader: 'varying vec2 vUv;\nvarying vec3 vAt;\nvoid main() { vUv = uv; vec4 p = modelMatrix * vec4(position, 1.0); vAt = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        uniform vec3 size;
        varying vec2 vUv;
        varying vec3 vAt;
        ${AIR}
        void main() {
          vec2 u = vUv;
          // A slow sunrise behind drifting cloud, as seen from above the weather.
          vec2 p = (u - vec2(0.5, 0.62)) * vec2(size.x / size.y, 1.0);
          float sun = (1.0 - smoothstep(0.16, 0.17, length(p)));
          float band = fbm(vec2(u.x * 2.4 + time * 0.05, u.y * 9.0));
          vec3 c = mix(vec3(0.95, 0.22, 0.32), vec3(0.05, 0.32, 0.75), smoothstep(0.45, 1.0, u.y + band * 0.12));
          c = mix(c, vec3(1.0, 0.78, 0.42) * 1.7, sun * (1.0 - 0.75 * smoothstep(0.45, 0.6, band) * step(u.y, 0.62)));
          c = mix(c, vec3(0.10, 0.05, 0.20) + vec3(0.8, 0.3, 0.4) * band * 0.7, (1.0 - smoothstep(0.42, 0.52, u.y + (band - 0.5) * 0.25)));
          c += texture2D(map, u).r * vec3(1.6);
          // Panels, pixels, and a line of dead ones.
          vec2 tile = abs(fract(u * size.xy / 1.6) - 0.5);
          c *= 1.0 - 0.5 * smoothstep(0.485, 0.5, max(tile.x, tile.y));
          c *= 0.82 + 0.18 * sin(u.y * size.y * 60.0) * (1.0 - smoothstep(20.0, 60.0, distance(vAt, cameraPosition)));
          c *= 0.95 + 0.05 * sin(time * 9.0 + u.y * 40.0);
          vec2 e = min(u, 1.0 - u) * size.xy;
          c *= smoothstep(0.12, 0.2, min(e.x, e.y));
          gl_FragColor = vec4(throughAir(c * 1.5, vAt), 1.0);
        }`,
    }),
  );
  mesh.position.copy(at);
  mesh.rotation.y = turn;
  return mesh;
}

/** Air taxis on their lanes between the towers: a dark hull, white light ahead, red behind. */
export function buildTraffic(count: number): Mesh {
  const random = rng(404);
  const g = new InstancedBufferGeometry();
  // A flat, long body with a cabin; z points ahead.
  const hull = [[-0.9, 0, -2.3], [0.9, 0, -2.3], [0.75, 0.1, 2.4], [-0.75, 0.1, 2.4], [-0.7, 0.85, -1.4], [0.7, 0.85, -1.4], [0.5, 0.75, 0.6], [-0.5, 0.75, 0.6]];
  const faces = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [1, 2, 6, 5], [0, 4, 7, 3]];
  const position: number[] = [];
  const face: number[] = [];
  const index: number[] = [];
  faces.forEach((f, k) => {
    const base = position.length / 3;
    for (const i of f) {
      position.push(...hull[i]);
      face.push(k);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('aFace', new BufferAttribute(new Float32Array(face), 1));
  g.setIndex(index);
  const lane = new Float32Array(count * 4);
  const go = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const along = random() < 0.6;
    const which = Math.floor(random() * 7) - 3;
    const level = Math.floor(random() * 5);
    const way = random() < 0.5 ? 1 : -1;
    // Lanes sit over the streets, one direction on each side.
    lane.set([along ? 1 : 0, (along ? 19 + 38 * which : 2.75 + 52 * which) + way * 3, -34 + level * 13 + random() * 2, random() * 600], i * 4);
    go.set([way * (13 + random() * 7), random()], i * 2);
  }
  g.setAttribute('aLane', new InstancedBufferAttribute(lane, 4));
  g.setAttribute('aGo', new InstancedBufferAttribute(go, 2));
  g.instanceCount = count;
  const mesh = new Mesh(
    g,
    new ShaderMaterial({
      uniforms: air,
      side: DoubleSide,
      vertexShader: /* glsl */ `
        attribute float aFace;
        attribute vec4 aLane;
        attribute vec2 aGo;
        uniform float time;
        varying vec3 vAt;
        varying vec3 vOn;
        flat varying float vFace;
        void main() {
          float s = mod(aLane.w + aGo.x * time, 600.0) - 300.0;
          vec3 p = position;
          vOn = p;
          vFace = aFace;
          if (aGo.x < 0.0) p.xz = -p.xz;
          p.y += sin(time * 1.3 + aLane.w) * 0.12;
          vAt = aLane.x > 0.5 ? vec3(aLane.y + p.x, aLane.z + p.y, s + p.z) : vec3(s + p.z, aLane.z + p.y, aLane.y - p.x);
          gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vAt;
        varying vec3 vOn;
        flat varying float vFace;
        ${AIR}
        void main() {
          vec3 c = vec3(0.03, 0.034, 0.042);
          if (vFace == 1.0) c = vec3(0.05, 0.06, 0.08);
          if (vFace == 3.0) c += vec3(7.0, 7.4, 8.0) * step(0.32, abs(vOn.x)) * step(vOn.y, 0.42);
          if (vFace == 2.0) c += vec3(9.0, 0.35, 0.2) * step(0.16, vOn.y) * step(vOn.y, 0.42);
          if (vFace >= 4.0) c += vec3(1.0, 0.72, 0.4) * 0.8 * step(0.5, vOn.y) * step(-1.0, vOn.z) * step(vOn.z, 0.4);
          if (vFace == 0.0) c += vec3(0.15, 0.6, 1.0) * 2.5 * step(0.5, abs(vOn.x));
          gl_FragColor = vec4(throughAir(c, vAt), 1.0);
        }`,
    }),
  );
  mesh.frustumCulled = false;
  return mesh;
}

/** Steam from the roof vents, lit by whatever sign is near. */
export function buildSteam(sources: [number, number, number, number][]): Mesh {
  const each = 14;
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const at = new Float32Array(sources.length * each * 4);
  const seed = new Float32Array(sources.length * each * 2);
  sources.forEach((s, i) => {
    for (let k = 0; k < each; k++) {
      at.set(s, (i * each + k) * 4);
      seed.set([k / each, (i * 7.3 + k * 1.7) % 10], (i * each + k) * 2);
    }
  });
  g.setAttribute('aAt', new InstancedBufferAttribute(at, 4));
  g.setAttribute('aSeed', new InstancedBufferAttribute(seed, 2));
  g.instanceCount = sources.length * each;
  const mesh = new Mesh(
    g,
    new ShaderMaterial({
      uniforms: air,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 aAt;
        attribute vec2 aSeed;
        uniform float time;
        varying vec2 vOn;
        varying float vAge;
        varying float vSeed;
        varying vec3 vAt;
        void main() {
          vAge = fract(time * 0.16 + aSeed.x);
          vSeed = aSeed.y;
          vOn = position.xy;
          vec3 p = aAt.xyz + vec3(0.9, 0.0, 0.5) * vAge * vAge * 2.2 * aAt.w + vec3(0.0, (1.0 - (1.0 - vAge) * (1.0 - vAge)) * 2.6 * aAt.w, 0.0);
          p.x += sin(vAge * 5.0 + aSeed.y) * 0.16 * vAge;
          float size = (0.14 + 0.85 * vAge) * aAt.w;
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vAt = p + (right * position.x + up * position.y) * size;
          gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vOn;
        varying float vAge;
        varying float vSeed;
        varying vec3 vAt;
        ${AIR}
        void main() {
          float r = length(vOn);
          float puff = (1.0 - smoothstep(0.1, 1.0, r + (fbm(vOn * 1.7 + vSeed * 9.0 + vAge * 1.5) - 0.5) * 1.1));
          vec3 lit = vec3(0.16, 0.18, 0.22);
          for (int i = 0; i < 6; i++) {
            vec3 to = neonAt[i].xyz - vAt;
            lit += neonColor[i] * neonAt[i].w * neonAt[i].w / (dot(to, to) + 12.0) * 1.1;
          }
          gl_FragColor = vec4(throughAir(lit, vAt), puff * 0.22 * smoothstep(0.0, 0.08, vAge) * (1.0 - vAge));
        }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 15;
  return mesh;
}
