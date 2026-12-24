import { AdditiveBlending, BufferAttribute, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending, ShaderMaterial, Vector3 } from 'three';
import { rng } from '../../game/rng';
import { AIR, air } from './air';

/** Falling rain around the camera, and the small splashes it makes on the roofs. */
export class Rain {
  readonly group = new Group();
  private readonly wind = { value: new Vector3(0.9, -11.5, 0.5) };
  /** How the camera moves, which slants the rain against it. */
  readonly drift = { value: new Vector3() };

  constructor(drops: number, splashes: number, roofs: { x: number; z: number; w: number; d: number; y: number }[]) {
    const random = rng(77);
    const quad = (n: number, seeds: (i: number) => number[]): InstancedBufferGeometry => {
      const g = new InstancedBufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      const a = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) a.set(seeds(i), i * 4);
      g.setAttribute('aSeed', new InstancedBufferAttribute(a, 4));
      g.instanceCount = n;
      return g;
    };
    const uniforms = { ...air, wind: this.wind, drift: this.drift };
    const streaks = new Mesh(
      quad(drops, () => [random(), random(), random(), random()]),
      new ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute vec4 aSeed;
          uniform vec3 wind;
          uniform vec3 drift;
          varying float vAlong;
          varying float vSide;
          varying float vFade;
          varying vec3 vAt;
          uniform float time;
          void main() {
            vec3 box = vec3(26.0, 17.0, 26.0);
            vec3 fall = wind * (0.85 + 0.3 * aSeed.w);
            vec3 p = aSeed.xyz * box + fall * time;
            p = mod(p - cameraPosition + box * 0.5, box) - box * 0.5 + cameraPosition;
            vec3 along = normalize(fall - drift);
            float length2 = 0.24 + 0.3 * aSeed.w;
            vec3 eye = p - cameraPosition;
            float d = length(eye);
            vec3 side = normalize(cross(along, eye));
            float thin = max(0.0022, d * 0.00085);
            vAlong = position.y;
            vSide = position.x;
            vFade = smoothstep(0.7, 2.2, d) * (1.0 - smoothstep(9.0, 13.0, d)) * 0.0022 / thin;
            vAt = p + along * (position.y - 0.5) * length2 + side * position.x * thin;
            gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying float vAlong;
          varying float vSide;
          varying float vFade;
          varying vec3 vAt;
          ${AIR}
          void main() {
            // Drops carry the light of whatever sign is near.
            vec3 lit = vec3(0.42, 0.48, 0.58);
            for (int i = 0; i < 6; i++) {
              vec3 to = neonAt[i].xyz - vAt;
              lit += neonColor[i] * neonAt[i].w * neonAt[i].w / (dot(to, to) + 14.0) * 0.55;
            }
            // Thin streaks are sampled outside their edges, so keep this from going below zero.
            float k = clamp(vAlong, 0.0, 1.0);
            float shape = 4.0 * k * (1.0 - k) * max(0.0, 1.0 - vSide * vSide);
            gl_FragColor = vec4(lit * shape * vFade * 0.95, 1.0);
          }`,
      }),
    );
    const area = roofs.reduce((n, r) => n + r.w * r.d, 0);
    const pick = (): number[] => {
      let k = random() * area;
      for (const r of roofs) {
        k -= r.w * r.d;
        if (k <= 0) return [r.x + (random() - 0.5) * r.w, r.y, r.z + (random() - 0.5) * r.d, random()];
      }
      return [0, -999, 0, 0];
    };
    const crowns = new Mesh(
      quad(splashes, pick),
      new ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: NormalBlending,
        vertexShader: /* glsl */ `
          attribute vec4 aSeed;
          uniform float time;
          varying vec2 vOn;
          varying float vAge;
          varying vec3 vAt;
          float h(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
          void main() {
            float beat = time * 3.1 + aSeed.w * 9.0;
            float turn = floor(beat);
            vAge = fract(beat) * 2.2;
            vec3 p = aSeed.xyz + vec3(h(vec2(turn, aSeed.w * 77.0)) - 0.5, 0.0, h(vec2(aSeed.w * 51.0, turn)) - 0.5) * 1.6;
            float d = distance(p, cameraPosition);
            vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), p - cameraPosition));
            float size = (0.022 + 0.045 * vAge) * step(vAge, 1.0) * (1.0 - smoothstep(12.0, 17.0, d));
            vOn = vec2(position.x, position.y);
            vAt = p + side * position.x * size + vec3(0.0, position.y * size * 1.5, 0.0);
            gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec2 vOn;
          varying float vAge;
          varying vec3 vAt;
          ${AIR}
          void main() {
            // A little crown: thin walls that lean outwards and fall apart.
            float wall = abs(abs(vOn.x) - 0.35 - 0.5 * vOn.y);
            float drops = step(0.35, vnoise(vOn * 7.0 + vAt.xz));
            float a = (1.0 - smoothstep(0.0, 0.24, wall)) * (1.0 - vOn.y) * drops * (1.0 - vAge) * 0.55;
            vec3 lit = vec3(0.24, 0.27, 0.32);
            for (int i = 0; i < 6; i++) {
              vec3 to = neonAt[i].xyz - vAt;
              lit += neonColor[i] * neonAt[i].w * neonAt[i].w / (dot(to, to) + 10.0) * 0.5;
            }
            gl_FragColor = vec4(lit, a);
          }`,
      }),
    );
    streaks.frustumCulled = crowns.frustumCulled = false;
    streaks.renderOrder = 20;
    crowns.renderOrder = 10;
    this.group.add(streaks, crowns);
  }
}
