import {
  CanvasTexture,
  CubeCamera,
  Group,
  HalfFloatType,
  Mesh,
  PMREMGenerator,
  PointLight,
  Scene,
  SpotLight,
  Vector3,
  WebGLCubeRenderTarget,
  type WebGLRenderer,
} from 'three';
import { rng } from '../../game/rng';
import type { Level } from '../../motion/level';
import { air } from './air';
import { Kit, type Surface } from './kit';
import { NOT_MIRRORED } from './lens';
import { Rain } from './rain';
import { buildScreen, buildSign, buildSky, buildSteam, buildStreets, buildTowers, buildTraffic, type Tower } from './skyline';
import { floorUniforms, makeSurfaces } from './surfaces';

/**
 * Two rooftops with an alley between them, on a rainy night. This is the
 * look the whole course is to be rebuilt in.
 */

const A = { x0: -9, x1: 9, z0: -24, z1: 0 };
const B = { x0: -10, x1: 11, z0: 5.6, z1: 34 };

export function twoRoofs(): Level {
  const block = (r: typeof A, bottom = -75) => ({ kind: 'floor' as const, x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, hx: (r.x1 - r.x0) / 2, hz: (r.z1 - r.z0) / 2, yaw: 0, top: 0, rise: 0, bottom });
  return {
    blocks: [
      block(A),
      block(B),
      { kind: 'hurdle', x: 0.6, z: 17.5, hx: 1.5, hz: 0.55, yaw: 0, top: 0.95, rise: 0, bottom: 0 },
    ],
    lanterns: [],
    motes: [],
    gates: [{ x: 0, y: 0, z: -20, yaw: 0, hint: '' }],
    floor: -30,
  };
}

const WARM = '#ffb469';

export class Rooftops {
  readonly scene = new Scene();
  readonly rain: Rain;
  private readonly kit = new Kit();

  constructor(gl: WebGLRenderer) {
    const { scene, kit } = this;
    const city = new Group();
    city.add(buildSky(), buildStreets(), buildTowers(this.towers()));
    scene.add(city);
    this.signs(city);
    city.add(buildScreen(new Vector3(12, 13.2, 58.6), Math.PI, 9.6, 18));
    scene.add(buildTraffic(90));
    scene.add(buildSteam([[3.2, 0.9, 10.6, 0.8], [-2.9, 1.1, 21.4, 1], [-3.6, 0.7, -4.2, 0.8], [-6.3, 1.8, 12.2, 1.3]]));

    this.edge(A, '#8a8d90');
    this.edge(B, '#9b8f86');
    this.near();
    this.far();

    const surfaces = makeSurfaces();
    this.shade();
    for (const surface of kit.batches.keys()) {
      const mesh = new Mesh(kit.geometry(surface as Surface)!, surfaces[surface]);
      mesh.castShadow = surface !== 'glow' && surface !== 'roof';
      mesh.receiveShadow = surface !== 'glow';
      if (surface === 'roof') mesh.layers.set(NOT_MIRRORED);
      scene.add(mesh);
    }

    // Soft light from everywhere is the city itself, photographed once from above the roofs.
    const around = new WebGLCubeRenderTarget(128, { type: HalfFloatType });
    const eye = new CubeCamera(1, 1200, around);
    const alone = new Scene();
    alone.add(city);
    eye.position.set(0, 4, 8);
    eye.update(gl, alone);
    scene.add(city);
    const pmrem = new PMREMGenerator(gl);
    scene.environment = pmrem.fromCubemap(around.texture).texture;
    scene.environmentIntensity = 2.1;

    this.lights();
    this.rain = new Rain(5200, 700, [
      { x: 0, z: -7, w: 17, d: 14, y: 0.01 },
      { x: 0.5, z: 15, w: 19, d: 19, y: 0.01 },
    ]);
    this.rain.group.traverse((o) => o.layers.set(NOT_MIRRORED));
    scene.add(this.rain.group);
  }

  // --- City -----------------------------------------------------------------------------

  private towers(): Tower[] {
    const mid = (r: typeof A) => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, w: r.x1 - r.x0 - 0.3, d: r.z1 - r.z0 - 0.3 });
    const list: Tower[] = [
      { ...mid(A), top: -0.75, style: 1, seed: 3, lit: 0.3, bare: true },
      { ...mid(B), top: -0.75, style: 1, seed: 11, lit: 0.42, bare: true },
      // The ones close by, picked by hand to frame the jump.
      { x: -33, z: 20, w: 17, d: 26, top: 27, style: 1, seed: 21, lit: 0.42 },
      { x: 34, z: 24, w: 18, d: 24, top: 46, style: 0, seed: 5, lit: 0.55 },
      { x: 33, z: -14, w: 17, d: 22, top: 9, style: 1, seed: 9, lit: 0.35 },
      { x: -32, z: -16, w: 16, d: 22, top: 20, style: 2, seed: 14, lit: 0.4 },
      { x: -8, z: 74, w: 20, d: 22, top: 71, style: 0, seed: 31, lit: 0.5 },
      { x: 12, z: 66, w: 15, d: 14, top: 24, style: 1, seed: 17, lit: 0.45 },
      { x: -34, z: 70, w: 18, d: 22, top: 44, style: 2, seed: 26, lit: 0.45 },
      { x: 36, z: 72, w: 20, d: 20, top: 58, style: 1, seed: 40, lit: 0.4 },
    ];
    const r = rng(2077);
    for (let i = -7; i <= 7; i++) {
      for (let k = -4; k <= 9; k++) {
        const cx = i * 38;
        const cz = 28.75 + k * 52;
        if (Math.abs(i) <= 1 && k >= -1 && k <= 1) continue;
        const far = Math.hypot(cx, cz - 10) / 100;
        const lots = far > 2.2 ? 1 : 2;
        for (let n = 0; n < lots; n++) {
          const d = lots === 1 ? 30 + 8 * r() : 15 + 4 * r();
          const tall = r();
          list.push({
            x: cx + (r() - 0.5) * 3,
            z: cz + (lots === 1 ? 0 : n ? 10.5 : -10.5),
            w: 17 + 5 * r(),
            d,
            top: -22 + 42 * tall + 60 * tall ** 4 + 10 * far,
            style: ([0, 1, 1, 2] as const)[Math.floor(r() * 4)],
            lit: 0.25 + 0.35 * r(),
            seed: i * 31 + k * 7 + n * 3 + 400,
          });
        }
      }
    }
    return list;
  }

  private signs(city: Group): void {
    const put = (i: number, s: Parameters<typeof buildSign>[0], reach: number, strength: number, off = 0): void => {
      const sign = buildSign(s);
      city.add(sign);
      if (i < 0) return;
      const at = s.at.clone().add(new Vector3(0, 0, off).applyAxisAngle(new Vector3(0, 1, 0), s.turn));
      air.neonAt.value[i].set(at.x, at.y, at.z, reach);
      const c = sign.userData.hue as [number, number, number];
      air.neonColor.value[i].set(c[0], c[1], c[2]).multiplyScalar(strength);
    };
    const back = Math.PI;
    put(0, { text: 'SKYLINE', color: '#ff2a6a', height: 3.4, at: new Vector3(-2.2, 7.1, 33.2), turn: back, power: 7 }, 4, 1.1, 1.5);
    put(1, { text: 'HOTEL', tall: true, panel: true, color: '#18c8ff', height: 15, at: new Vector3(22.8, 9, 15.5), turn: back + 0.12, power: 5 }, 5, 0.9, 1.5);
    put(2, { text: 'ARCADE', tall: true, panel: true, color: '#ff9a2e', height: 13, at: new Vector3(-22.6, 6, 17), turn: back - 0.1, power: 5 }, 4, 0.55, 1.5);
    put(3, { text: 'NIGHT MARKET', color: '#34ffb0', height: 2.6, at: new Vector3(-9, 17, 62.7), turn: back, power: 4 }, 3, 0.35, 1);
    put(4, { text: 'KARAOKE', tall: true, panel: true, color: '#c04bff', height: 20, at: new Vector3(-24.5, 24, 58.5), turn: back, power: 4 }, 5, 0.5, 1);
    put(5, { text: 'RAMEN', panel: true, color: '#ff4a2a', height: 4, at: new Vector3(-24.2, -20, 14), turn: Math.PI / 2, power: 4 }, 4, 0.5, 1);
    put(-1, { text: 'METRO', panel: true, color: '#2a7bff', height: 4, at: new Vector3(36, 40, 61.8), turn: back, power: 4 }, 0, 0);
  }

  private lights(): void {
    const { scene } = this;
    const point = (color: string, power: number, x: number, y: number, z: number, reach: number): void => {
      const l = new PointLight(color, power, reach, 1.8);
      l.position.set(x, y, z);
      scene.add(l);
    };
    point('#ff2f6e', 260, -2.2, 6.2, 31, 40);
    point('#38c4ff', 420, 20, 8, 13, 50);
    point('#ff8f6a', 160, 10, 10, 50, 60);
    point(WARM, 34, 6.4, 2.75, 18.1, 16);
    point('#ff9d48', 240, -20, 6, 14, 40);
    // A work light on the first roof: it shows the runner's back and throws long shadows ahead.
    const flood = new SpotLight('#ffe2bd', 1100, 60, 0.62, 0.7, 1.7);
    flood.position.set(6.6, 5.6, -21);
    flood.target.position.set(-1, 0.6, 6);
    flood.castShadow = true;
    flood.shadow.mapSize.set(2048, 2048);
    flood.shadow.camera.near = 2;
    flood.shadow.camera.far = 60;
    flood.shadow.bias = -0.0004;
    flood.shadow.normalBias = 0.03;
    flood.shadow.radius = 3;
    scene.add(flood, flood.target);
  }

  // --- Roofs ----------------------------------------------------------------------------

  /** The top of a building: felt, a parapet with a metal cap along the sides, a low lip where you jump. */
  private edge(r: typeof A, tint: string): void {
    const { kit } = this;
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    const cx = (r.x0 + r.x1) / 2;
    const cz = (r.z0 + r.z1) / 2;
    kit.box('roof', cx, -0.3, cz, w - 0.1, 0.3, d - 0.1, { bevel: 0 });
    kit.box('concrete', cx, -0.95, cz, w + 0.24, 0.62, d + 0.24, { tint, bevel: 0.03, open: false, ground: 0.6 });
    kit.box('concrete', cx, -1.15, cz, w + 0.06, 0.2, d + 0.06, { tint, ground: 0.4, open: false });
    for (const [x, turn] of [[r.x0, 1], [r.x1, -1]]) {
      kit.box('concrete', x + turn * 0.13, -0.33, cz, 0.24, 0.8, d + 0.1, { tint, ground: 0.5 });
      kit.box('metal', x + turn * 0.13, 0.47, cz, 0.34, 0.045, d + 0.2, { tint: '#8b9299', bevel: 0.008 });
      for (let z = r.z0 + 1.5; z < r.z1; z += 2.4) kit.box('metal', x + turn * 0.13, 0.512, z, 0.35, 0.006, 0.07, { tint: '#6c7278', bevel: 0 });
      kit.stand(x + turn * 0.13, cz, 0.3, d);
    }
    for (const z of [r.z0, r.z1]) {
      kit.box('metal', cx, -0.33, z, w + 0.2, 0.37, 0.16, { tint: '#7d848a', bevel: 0.012 });
      for (let x = r.x0 + 1.1; x < r.x1; x += 2.1) kit.box('metal', x, -0.325, z, 0.05, 0.372, 0.175, { tint: '#5d6369', bevel: 0.004 });
    }
  }

  /** An air-conditioning unit: louvred sides, a fan on top, feet, and pipes into the roof. */
  private cooler(x: number, z: number, w: number, h: number, d: number, turn = 0, fans = 1, tint = '#a9aeb0'): void {
    const { kit } = this;
    kit.at(x, 0, z, turn, () => {
      kit.stand(0, 0, w, d);
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) kit.box('concrete', a * (w / 2 - 0.12), 0, b * (d / 2 - 0.12), 0.2, 0.1, 0.2, { ground: 0.4 });
      kit.box('paint', 0, 0.1, 0, w, h - 0.1, d, { tint, bevel: 0.025, ground: 0.45 });
      kit.box('paint', 0, h - 0.02, 0, w + 0.05, 0.035, d + 0.05, { tint, bevel: 0.01 });
      const slat = (px: number, pz: number, pw: number, face: number): void => {
        kit.at(px, 0, pz, face, () => {
          kit.box('paint', 0, 0.2, 0.004, pw + 0.06, h - 0.36, 0.03, { tint: '#6f7476', bevel: 0.008 });
          const n = Math.max(3, Math.floor((h - 0.44) / 0.085));
          for (let i = 0; i < n; i++) kit.box('metal', 0, 0.25 + i * 0.085, 0.022, pw, 0.05, 0.03, { tint: '#565b60', bevel: 0.006, ground: 0.25, open: false });
        });
      };
      slat(-w * 0.21, -d / 2, w * 0.36, Math.PI);
      slat(w * 0.22, -d / 2, w * 0.36, Math.PI);
      slat(-w / 2, 0, d * 0.76, -Math.PI / 2);
      slat(w / 2, 0, d * 0.76, Math.PI / 2);
      slat(0, d / 2, w * 0.8, 0);
      const r = Math.min(d * 0.4, (w / fans) * 0.4);
      for (let i = 0; i < fans; i++) {
        const fx = ((i + 0.5) / fans - 0.5) * w;
        kit.turned('metal', fx, h, 0, [[r + 0.05, 0], [r + 0.04, 0.12], [r, 0.13], [r - 0.02, 0.02]], { tint: '#6a7076' }, 24);
        kit.turned('paint', fx, h + 0.015, 0, [[r, 0], [0, 0.001]], { tint: '#0a0b0c' }, 24);
        for (let k = 0; k < 5; k++) kit.at(fx, h + 0.05, 0, k * 1.257 + x, () => kit.box('metal', r * 0.5, 0, 0, r * 0.86, 0.02, r * 0.34, { tint: '#3b3f43', bevel: 0.004 }));
        for (const k of [0.98, 0.72, 0.46, 0.2]) kit.turned('metal', fx, h + 0.125, 0, [[r * k, 0], [r * k - 0.012, 0.008], [r * k - 0.02, 0]], { tint: '#7f868c' }, 24);
        for (let k = 0; k < 4; k++) kit.at(fx, h + 0.125, 0, (k * Math.PI) / 4, () => kit.box('metal', 0, 0, 0, r * 2, 0.012, 0.014, { tint: '#7f868c', bevel: 0.002 }));
      }
      kit.pipe('metal', [[w / 2 - 0.02, 0.32, d * 0.3], [w / 2 + 0.3, 0.32, d * 0.3], [w / 2 + 0.3, -0.05, d * 0.3]], 0.04, { tint: '#a67b5b' });
      kit.pipe('paint', [[w / 2 - 0.02, 0.5, d * 0.4], [w / 2 + 0.42, 0.5, d * 0.4], [w / 2 + 0.42, -0.05, d * 0.4]], 0.055, { tint: '#22252a' });
    });
  }

  private vent(x: number, z: number, h: number, r: number): void {
    const { kit } = this;
    kit.stand(x, z, r * 2.4, r * 2.4);
    kit.turned('metal', x, 0, z, [[r * 1.7, 0], [r * 1.5, 0.05], [r, 0.09], [r, h]], { ground: 0.4 }, 18);
    kit.turned('metal', x, h - 0.06, z, [[r * 1.25, 0], [r * 1.9, 0.05], [r * 1.85, 0.09], [r * 1.1, 0.24], [0, 0.29]], {}, 18);
  }

  /** A run of pipes along the roof, on little stands. */
  private pipes(x: number, z0: number, z1: number, radii: number[], tints: string[]): void {
    const { kit } = this;
    let off = 0;
    radii.forEach((r, i) => {
      off += r;
      kit.pipe(i % 2 ? 'metal' : 'paint', [[x + off, -0.1, z0], [x + off, 0.24 + r, z0], [x + off, 0.24 + r, z1], [x + off, -0.1, z1]], r, { tint: tints[i] }, 12);
      off += r + 0.07;
    });
    for (let z = z0 + 0.7; z < z1; z += 2.1) {
      kit.box('concrete', x + off / 2, 0, z, off + 0.2, 0.1, 0.16, { ground: 0.4 });
      kit.box('metal', x + off / 2, 0.1, z, off + 0.12, 0.13, 0.05, { tint: '#5b6066' });
    }
    kit.stand(x + off / 2, (z0 + z1) / 2, off, z1 - z0);
  }

  private lamp(x: number, y: number, z: number, turn: number): void {
    const { kit } = this;
    kit.at(x, y, z, turn, () => {
      kit.box('metal', 0, -0.05, 0.03, 0.2, 0.26, 0.05, { tint: '#4a4f54' });
      kit.box('metal', 0, 0.16, 0.14, 0.24, 0.035, 0.26, { tint: '#4a4f54' });
      kit.turned('glow', 0, -0.02, 0.15, [[0, 0], [0.055, 0.03], [0.062, 0.1], [0.05, 0.165]], { tint: WARM }, 12);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        kit.pipe('metal', [[Math.sin(a) * 0.085, 0.16, 0.15 + Math.cos(a) * 0.085], [Math.sin(a) * 0.085, -0.04, 0.15 + Math.cos(a) * 0.085], [0, -0.07, 0.15]], 0.005, { tint: '#33373b' }, 5);
      }
    });
  }

  /** The brick hut over the stairs, with a steel door. */
  private stairs(x: number, z: number): void {
    const { kit } = this;
    kit.at(x, 0, z, 0, () => {
      const [w, h, d] = [4.4, 3.05, 5];
      kit.stand(0, 0, w, d);
      kit.box('brick', 0, 0, 0, w, h, d, { bevel: 0.01, ground: 0.45 });
      kit.box('concrete', 0, 0, 0, w + 0.08, 0.22, d + 0.08, { ground: 0.4 });
      kit.box('concrete', 0, h, 0, w + 0.36, 0.16, d + 0.36, { tint: '#8c8d8e', open: false });
      kit.box('metal', 0, h + 0.15, 0, w + 0.42, 0.05, d + 0.42, { tint: '#767c82', bevel: 0.01 });
      // Door, frame, handle, step.
      const f = -d / 2;
      kit.box('concrete', -0.3, 0, f - 0.35, 1.5, 0.12, 0.75, { ground: 0.5 });
      kit.box('metal', -0.3, 0.1, f - 0.02, 1.16, 2.24, 0.1, { tint: '#3d4247' });
      kit.box('paint', -0.3, 0.12, f - 0.055, 0.98, 2.12, 0.08, { tint: '#24505a', bevel: 0.012, ground: 0.5 });
      kit.box('paint', -0.3, 1.42, f - 0.1, 0.42, 0.5, 0.015, { tint: '#0c1113', bevel: 0.003 });
      for (let i = 0; i < 5; i++) kit.box('metal', -0.3, 0.32 + i * 0.075, f - 0.1, 0.6, 0.04, 0.02, { tint: '#1a3a42', bevel: 0.004 });
      kit.pipe('metal', [[-0.7, 1.14, f - 0.09], [-0.7, 1.14, f - 0.16], [-0.58, 1.14, f - 0.16]], 0.012, { tint: '#c9ced2' }, 6);
      this.lamp(-0.3, 2.62, f, Math.PI);
      // Meter box and conduits.
      kit.box('paint', 1.25, 1.05, f - 0.09, 0.5, 0.75, 0.18, { tint: '#7c8078', ground: 0.6 });
      kit.pipe('metal', [[1.15, 1.8, f - 0.06], [1.15, h + 0.02, f - 0.06]], 0.02, { tint: '#8d9398' }, 6);
      kit.pipe('metal', [[1.35, 1.8, f - 0.06], [1.35, 2.7, f - 0.06], [0.05, 2.7, f - 0.06]], 0.016, { tint: '#8d9398' }, 6);
      kit.pipe('metal', [[1.25, 1.06, f - 0.07], [1.25, 0, f - 0.07]], 0.028, { tint: '#8d9398' }, 6);
      // Ladder on the side that faces the runner's path.
      for (const s of [-0.21, 0.21]) kit.pipe('metal', [[-w / 2 - 0.16, 0.2, s - 0.6], [-w / 2 - 0.16, h + 0.9, s - 0.6]], 0.02, { tint: '#8a6a4a' }, 6);
      for (let y = 0.45; y < h + 0.8; y += 0.3) kit.pipe('metal', [[-w / 2 - 0.16, y, -0.81], [-w / 2 - 0.16, y, -0.39]], 0.013, { tint: '#8a6a4a' }, 5);
      // Things on top.
      this.dish(1.2, h + 0.2, -1.2, 2.6, 0.5);
      kit.pipe('metal', [[-1.4, h + 0.15, 1.4], [-1.4, h + 5.4, 1.4]], 0.035, { tint: '#6d7379' }, 6);
      for (let i = 0; i < 5; i++) kit.pipe('metal', [[-1.4 - 0.55 + i * 0.05, h + 3.4 + i * 0.35, 1.4], [-1.4 + 0.55 - i * 0.05, h + 3.4 + i * 0.35, 1.4]], 0.012, { tint: '#8a9096' }, 5);
      kit.turned('glow', -1.4, h + 5.4, 1.4, [[0.03, 0], [0.06, 0.05], [0.03, 0.12], [0, 0.13]], { tint: '#ff1a10' }, 10);
    });
  }

  private dish(x: number, y: number, z: number, turn: number, r: number): void {
    const { kit } = this;
    kit.at(x, y, z, turn, () => {
      kit.pipe('metal', [[0, 0, 0], [0, 0.55, 0], [0, 0.72, 0.12]], 0.03, { tint: '#7b8187' }, 8);
      // Tilted bowl, built from rings.
      const rings: [number, number][] = [[0.02, 0], [r * 0.5, r * 0.07], [r * 0.85, r * 0.2], [r, r * 0.3], [r * 0.98, r * 0.31], [r * 0.5, r * 0.09], [0, r * 0.02]];
      kit.turned('paint', 0, 0.72, 0.2, rings, { tint: '#b9bcbc' }, 22);
      kit.pipe('metal', [[r * 0.8, 0.9, 0.2], [0, 1.2, 0.2], [-r * 0.8, 0.9, 0.2]], 0.01, { tint: '#8d9398' }, 5);
    });
  }

  /** A wooden-hooped tank would be New York; this one is steel, on a braced frame. */
  private tank(x: number, z: number): void {
    const { kit } = this;
    kit.at(x, 0, z, 0.2, () => {
      const s = 1.25;
      const y = 2.5;
      kit.stand(0, 0, 3.2, 3.2);
      const iron = '#4c5156';
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        kit.box('concrete', a * s, 0, b * s, 0.45, 0.16, 0.45, { ground: 0.4 });
        kit.box('metal', a * s, 0.16, b * s, 0.13, y - 0.16, 0.13, { tint: iron, bevel: 0.01 });
      }
      for (const [a, b, c, d] of [[-s, -s, s, -s], [s, -s, s, s], [s, s, -s, s], [-s, s, -s, -s]]) {
        kit.pipe('metal', [[a, 0.3, b], [c, y - 0.25, d]], 0.022, { tint: iron }, 6);
        kit.pipe('metal', [[c, 0.3, d], [a, y - 0.25, b]], 0.022, { tint: iron }, 6);
        kit.pipe('metal', [[a, y - 0.12, b], [c, y - 0.12, d]], 0.06, { tint: iron }, 6);
      }
      kit.box('metal', 0, y - 0.05, 0, 3, 0.07, 3, { tint: '#41464a', open: false });
      const r = 1.42;
      kit.turned('corrugated', 0, y + 0.02, 0, [[r, 0], [r, 2.35]], { tint: '#8f8880', ground: 0.55 }, 36);
      kit.turned('metal', 0, y + 2.3, 0, [[r, 0], [r + 0.12, 0.02], [r + 0.12, 0.07], [0.22, 0.62], [0.2, 0.74], [0, 0.78]], { tint: '#6c7175' }, 36);
      for (const h of [0.35, 1.15, 1.95]) kit.turned('metal', 0, y + h, 0, [[r + 0.005, 0], [r + 0.03, 0.01], [r + 0.03, 0.06], [r + 0.005, 0.07]], { tint: '#53585d' }, 36);
      kit.pipe('metal', [[0.5, y, -0.4], [0.5, 1.2, -0.4], [2.1, 1.2, -0.4], [2.1, -0.1, -0.4]], 0.07, { tint: '#7c5b45' });
    });
  }

  /** Steel frame that carries the big sign at the back of the second roof. */
  private frame(x: number, z: number, w: number, y0: number, y1: number): void {
    const { kit } = this;
    const iron = '#454a50';
    for (let i = 0; i <= 5; i++) {
      const px = x - w / 2 + (w * i) / 5;
      kit.box('metal', px, 0, z, 0.12, y1, 0.12, { tint: iron, bevel: 0.01 });
      kit.pipe('metal', [[px, y1 * 0.72, z], [px, 0.05, z + 0.5]], 0.035, { tint: iron }, 6);
      if (i < 5) {
        const nx = px + w / 5;
        kit.pipe('metal', [[px, i % 2 ? y0 : 0.4, z], [nx, i % 2 ? 0.4 : y0, z]], 0.028, { tint: iron }, 6);
      }
    }
    for (const y of [y0 - 0.1, (y0 + y1) / 2, y1]) kit.box('metal', x, y, z, w + 0.3, 0.09, 0.09, { tint: iron, bevel: 0.01 });
    kit.box('grille', x, y0 - 0.32, z - 0.45, w + 0.3, 0.04, 0.8, { bevel: 0, open: false });
    kit.stand(x, z, w, 0.5);
  }

  private skylight(x: number, z: number, w: number, d: number): void {
    const { kit } = this;
    kit.at(x, 0, z, 0, () => {
      kit.stand(0, 0, w, d);
      kit.box('concrete', 0, 0, 0, w, 0.34, d, { ground: 0.45 });
      kit.box('glow', 0, 0.335, 0, w - 0.24, 0.012, d - 0.24, { tint: '#3a2410', bevel: 0 });
      const n = Math.round(d / 0.62);
      for (let i = 0; i <= n; i++) kit.box('metal', 0, 0.34, -d / 2 + 0.1 + ((d - 0.2) * i) / n, w - 0.1, 0.04, 0.045, { tint: '#2d3135', bevel: 0.006 });
      for (const s of [-1, 0, 1]) kit.box('metal', (s * (w - 0.16)) / 2, 0.34, 0, 0.055, 0.045, d - 0.1, { tint: '#2d3135', bevel: 0.006 });
    });
  }

  /** What stands on the first roof, around the camera. */
  private near(): void {
    const { kit } = this;
    this.cooler(-6.2, -8.6, 2.6, 1.55, 1.7, 0.02, 2);
    this.cooler(-6.3, -13.4, 2.2, 1.4, 1.6, 0, 1, '#9a9f98');
    this.vent(5.6, -5.4, 0.85, 0.14);
    this.vent(6.5, -4.7, 0.6, 0.1);
    this.vent(-3.6, -4.2, 0.55, 0.11);
    this.pipes(7.3, -20, -1.1, [0.1, 0.06, 0.13], ['#6e3b2c', '#9aa1a7', '#8d9091']);
    this.skylight(4.4, -12, 2.2, 3.8);
    // The mast of the work light.
    kit.box('concrete', 6.6, 0, -21.3, 0.7, 0.2, 0.7, { ground: 0.4 });
    kit.pipe('metal', [[6.6, 0.1, -21.3], [6.6, 5.7, -21.3]], 0.05, { tint: '#5b6167' }, 8);
    kit.box('metal', 6.6, 5.4, -21.15, 0.6, 0.42, 0.2, { tint: '#3a3f44' });
    kit.box('glow', 6.6, 5.45, -21.04, 0.5, 0.32, 0.02, { tint: '#ffe2bd', bevel: 0 });
    // Cables across the alley.
    for (const [x, sag] of [[-7.4, 0.7], [-7.0, 0.9], [7.9, 0.8]]) {
      const path: [number, number, number][] = [];
      for (let i = 0; i <= 12; i++) path.push([x + i * 0.06, 2.4 - sag * 4 * (i / 12) * (1 - i / 12) + i * 0.05, -2 + i * 0.95]);
      kit.pipe('paint', path, 0.013, { tint: '#0c0d0f' }, 5);
    }
    kit.pipe('metal', [[-7.2, 0, -2], [-7.2, 2.6, -2]], 0.045, { tint: '#5b6167' }, 8);
    kit.pipe('metal', [[8.0, 0.4, -2], [8.0, 2.6, -2]], 0.04, { tint: '#5b6167' }, 8);
  }

  /** What stands on the second roof, ahead. */
  private far(): void {
    const { kit } = this;
    this.cooler(0.6, 17.5, 3, 0.95, 1.1, 0, 2, '#b3b5ad');
    this.cooler(-6.3, 12.2, 3, 1.75, 2, 0, 2);
    this.cooler(-6.2, 16.6, 2.6, 1.6, 1.9, 0, 1, '#979d9b');
    this.tank(-6, 24.5);
    this.stairs(6.9, 20.6);
    this.vent(3.2, 10.6, 0.7, 0.13);
    this.vent(-2.9, 21.4, 0.95, 0.16);
    this.vent(8.6, 11.2, 0.6, 0.12);
    this.pipes(-9.3, 7, 30, [0.09, 0.12], ['#5e6a5c', '#8f969b']);
    this.pipes(9.6, 7, 16.4, [0.07, 0.07], ['#8d9091', '#6e3b2c']);
    this.frame(-2.2, 33.3, 15, 5.2, 9.1);
    this.skylight(4.6, 13.6, 1.8, 3);
    // A square duct from the coolers to the hut.
    kit.at(0, 0, 0, 0, () => {
      const y = 0.32;
      kit.box('metal', -1.1, y, 26.6, 6.6, 0.62, 0.62, { tint: '#aab0b5', bevel: 0.012, ground: 0.5, open: false });
      for (let x = -4.2; x < 2.2; x += 1.25) kit.box('metal', x, y - 0.03, 26.6, 0.05, 0.68, 0.68, { tint: '#8b9196', bevel: 0.006 });
      kit.stand(-1.1, 26.6, 6.6, 0.8);
      for (const x of [-3.6, -0.8, 1.7]) kit.box('concrete', x, 0, 26.6, 0.3, y, 0.7, { ground: 0.4 });
    });
    kit.pipe('metal', [[8.4, 0.4, 9.4], [8.4, 2.9, 9.4]], 0.04, { tint: '#5b6167' }, 8);
    kit.pipe('metal', [[-6.6, 0.4, 9.4], [-6.6, 3.1, 9.4]], 0.045, { tint: '#5b6167' }, 8);
  }

  /** Soft darkness where things meet the roof, as a picture seen from above. */
  private shade(): void {
    const size = 1024;
    const [x0, z0, w, d] = [-12, -26, 25, 62];
    const canvas = document.createElement('canvas');
    canvas.width = size / 2;
    canvas.height = size;
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#ff0000';
    c.fillRect(0, 0, canvas.width, size);
    const sx = canvas.width / w;
    const sz = size / d;
    for (const [grow, blur, alpha] of [[0.35, 9, 0.35], [0.08, 4, 0.6]]) {
      c.filter = `blur(${blur}px)`;
      c.fillStyle = `rgba(0,0,0,${alpha})`;
      for (const f of this.kit.footprints) {
        c.save();
        c.translate((f.x - x0) * sx, (f.z - z0) * sz);
        c.scale(sx, sz);
        c.rotate(-f.turn);
        c.fillRect(-f.w / 2 - grow, -f.d / 2 - grow, f.w + grow * 2, f.d + grow * 2);
        c.restore();
      }
    }
    const t = new CanvasTexture(canvas);
    t.flipY = false;
    floorUniforms.shade.value = t;
    floorUniforms.shadeAt.value.set(x0, z0, w, d);
  }

  update(time: number): void {
    air.time.value = time;
  }
}
