import { CanvasTexture, Color, DataTexture, MeshStandardMaterial, NoColorSpace, RepeatWrapping, SRGBColorSpace, type Texture, TextureLoader, Vector2, Vector4 } from 'three';
import brickUrl from '../../assets/surfaces/brick.webp?inline';
import brickNormalUrl from '../../assets/surfaces/brick-normal.webp?inline';
import concreteUrl from '../../assets/surfaces/concrete.webp?inline';
import concreteNormalUrl from '../../assets/surfaces/concrete-normal.webp?inline';
import roofUrl from '../../assets/surfaces/roof.webp?inline';
import roofNormalUrl from '../../assets/surfaces/roof-normal.webp?inline';
import { inAir } from './air';
import type { Surface } from './kit';

/** Photographed concrete, brick and plaster, plus metal sheets worked out here. All of it is wet. */

const pending: Promise<unknown>[] = [];
export const surfacesReady = (): Promise<unknown> => Promise.all(pending);

function photo(url: string, metres: number, color: boolean): Texture {
  let done = (): void => {};
  pending.push(new Promise<void>((resolve) => (done = resolve)));
  const t = new TextureLoader().load(url, () => done(), undefined, () => done());
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(1 / metres, 1 / metres);
  t.anisotropy = 8;
  t.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  return t;
}

/** Turn a height field into a normal map that repeats. */
function relief(size: number, metres: number, strength: number, height: (u: number, v: number) => number): Texture {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = height(x / size, y / size);
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number): number => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const dy = (at(x, y - 1) - at(x, y + 1)) * strength;
      const l = Math.hypot(dx, dy, 1);
      data.set([(dx / l) * 127 + 128, (dy / l) * 127 + 128, 127 / l + 128, 255], (y * size + x) * 4);
    }
  }
  const t = new DataTexture(data, size, size);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(1 / metres, 1 / metres);
  t.generateMipmaps = true;
  t.minFilter = 1008;
  t.magFilter = 1006;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function painted(size: number, metres: number, draw: (c: CanvasRenderingContext2D, s: number) => void): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d')!, size);
  const t = new CanvasTexture(canvas);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(1 / metres, 1 / metres);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Shared by the roof floors: the mirrored picture of the city, and where things stand. */
export const floorUniforms = {
  mirror: { value: null as Texture | null },
  screen: { value: new Vector2(1, 1) },
  shade: { value: null as Texture | null },
  /** Where the shade picture lies: x, z, width, depth. */
  shadeAt: { value: new Vector4(0, 0, 1, 1) },
};

/** Streaks and damp patches on things that stand in the rain. */
const RUN = /* glsl */ `
  float streak = fbm(vec2((vAt.x + vAt.z) * 2.6, vAt.y * 0.22));
  float stain = fbm(vAt.xz * 0.7 + vAt.y * 0.9);
  diffuseColor.rgb *= mix(0.62, 1.12, streak * 0.6 + stain * 0.55);
`;

export function makeSurfaces(): Record<Surface, MeshStandardMaterial> {
  const metal = { metalness: 0.75, roughness: 0.42, vertexColors: true };
  const slats = relief(128, 0.12, 5, (_, v) => {
    const k = (v * 2) % 1;
    return k < 0.72 ? k / 0.72 : 1 - (k - 0.72) / 0.28;
  });
  const waves = relief(128, 0.4, 6, (u) => 0.5 + 0.5 * Math.sin(u * Math.PI * 8));
  const bars = painted(128, 0.1, (c, s) => {
    c.fillStyle = '#060708';
    c.fillRect(0, 0, s, s);
    c.strokeStyle = '#8b9096';
    c.lineWidth = s * 0.09;
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      c.moveTo(0, ((i + 0.5) * s) / 4);
      c.lineTo(s, ((i + 0.5) * s) / 4);
      c.stroke();
    }
    c.lineWidth = s * 0.05;
    c.beginPath();
    c.moveTo(s / 2, 0);
    c.lineTo(s / 2, s);
    c.stroke();
  });

  const all: Record<Surface, MeshStandardMaterial> = {
    roof: new MeshStandardMaterial({ map: photo(roofUrl, 3.1, true), normalMap: photo(roofNormalUrl, 3.1, false), roughness: 0.5, vertexColors: true }),
    concrete: new MeshStandardMaterial({ map: photo(concreteUrl, 2.4, true), normalMap: photo(concreteNormalUrl, 2.4, false), roughness: 0.5, vertexColors: true, color: '#8d9094' }),
    brick: new MeshStandardMaterial({ map: photo(brickUrl, 1.05, true), normalMap: photo(brickNormalUrl, 1.05, false), normalScale: new Vector2(1.4, 1.4), roughness: 0.55, vertexColors: true, color: '#a2938c' }),
    metal: new MeshStandardMaterial({ ...metal, color: '#8f979e' }),
    paint: new MeshStandardMaterial({ metalness: 0.1, roughness: 0.38, vertexColors: true, color: '#ffffff' }),
    louvre: new MeshStandardMaterial({ ...metal, color: '#7d848b', normalMap: slats, normalScale: new Vector2(1.5, 1.5) }),
    grille: new MeshStandardMaterial({ map: bars, metalness: 0.5, roughness: 0.5, vertexColors: true }),
    corrugated: new MeshStandardMaterial({ ...metal, color: '#70777d', normalMap: waves, normalScale: new Vector2(1.2, 1.2) }),
    glow: new MeshStandardMaterial({ color: '#000000', emissive: new Color(1, 1, 1), vertexColors: true }),
  };

  for (const [name, material] of Object.entries(all) as [Surface, MeshStandardMaterial][]) {
    if (name === 'roof') wetFloor(material);
    else if (name === 'glow') {
      inAir(material, (s) => {
        s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= vColor.rgb * 9.0;');
      }, name);
    } else {
      inAir(material, (s) => {
        s.fragmentShader = s.fragmentShader
          .replace('#include <color_fragment>', `#include <color_fragment>\n${RUN}`)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * mix(0.6, 1.25, stain) - 0.22 * smoothstep(0.5, 1.0, vFaceUp.y), 0.08, 1.0);');
      }, name);
    }
  }
  return all;
}

/** Roofing felt in the rain: seams, damp, puddles with ripples, and the city mirrored in them. */
function wetFloor(material: MeshStandardMaterial): void {
  inAir(material, (s) => {
    Object.assign(s.uniforms, floorUniforms);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
uniform sampler2D mirror;
uniform sampler2D shade;
uniform vec4 shadeAt;
uniform vec2 screen;`)
      .replace('void main() {', /* glsl */ `
/** Rings from falling drops: the slope they give the water. */
vec2 ripples(vec2 p) {
  vec2 slope = vec2(0.0);
  for (int layer = 0; layer < 3; layer++) {
    float size = 0.17 + 0.08 * float(layer);
    vec2 q = p / size + float(layer) * 17.3;
    vec2 cell = floor(q);
    float beat = time * 1.35 + hash12(cell + float(layer) * 5.0);
    vec2 drop = 0.25 + 0.5 * hash22(cell + floor(beat) * 7.7);
    vec2 d = fract(q) - drop;
    float r = length(d);
    float age = fract(beat);
    float ring = r - age * 0.55;
    float wave = sin(ring * 40.0) * exp(-ring * ring * 190.0) * (1.0 - age) * (1.0 - age) * (1.0 - smoothstep(0.32, 0.5, max(abs(d.x), abs(d.y))));
    slope += d / max(r, 0.001) * wave;
  }
  return slope;
}
void main() {`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
  float up = smoothstep(0.7, 0.95, vFaceUp.y);
  // Strips of felt, each a slightly different age, with a tarred overlap between them.
  float strip = vAt.x / 1.05;
  float lane = floor(strip);
  float seam = abs(fract(strip) - 0.5) * 1.05;
  float cross2 = abs(fract((vAt.z + hash12(vec2(lane, 3.0)) * 8.0) / 7.5) - 0.5) * 7.5;
  float tar = max(smoothstep(0.46, 0.5, seam + 0.012 * vnoise(vAt.xz * 9.0)), smoothstep(3.69, 3.735, cross2)) * up;
  float wear = fbm(vAt.xz * 0.45);
  float grit = vnoise(vAt.xz * 95.0) * 0.6 + vnoise(vAt.xz * 41.0) * 0.4;
  vec3 felt = diffuseColor.rgb * vec3(0.40, 0.445, 0.50) * (0.78 + 0.3 * hash12(vec2(lane, 9.0))) * mix(0.65, 1.3, wear) * mix(0.72, 1.28, grit);
  felt = mix(felt, vec3(0.016), tar * 0.8);
  vec2 inShade = (vAt.xz - shadeAt.xy) / shadeAt.zw;
  vec4 stood = texture2D(shade, inShade);
  float low = fbm(vAt.xz * 0.19 + 4.2) * 0.72 + fbm(vAt.xz * 0.83 + 1.7) * 0.28 + stood.g * 0.16;
  float puddle = smoothstep(0.525, 0.56, low) * up;
  float damp = smoothstep(0.38, 0.54, low) * up;
  felt *= mix(1.0, 0.55, damp) * mix(1.0, 0.62, puddle);
  diffuseColor.rgb = mix(diffuseColor.rgb * 0.4, felt, up);
  float dark = mix(1.0, stood.r, up);
  diffuseColor.rgb *= dark;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(0.62, 0.36, damp), 0.07, puddle);')
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
  float wobbleNear = 1.0 - smoothstep(9.0, 26.0, distance(vAt, cameraPosition));
  vec2 wave2 = ripples(vAt.xz) * wobbleNear * 0.4 + (vec2(vnoise(vAt.xz * 5.0 + time * 1.7), vnoise(vAt.xz * 5.0 - time * 1.5 + 9.0)) - 0.5) * 0.035;
  vec2 rough2 = (vec2(vnoise(vAt.xz * 60.0), vnoise(vAt.xz * 60.0 + 31.0)) - 0.5) * 0.22 * (1.0 - smoothstep(6.0, 30.0, distance(vAt, cameraPosition)));
  vec2 lie = mix(rough2 + vec2(tar * sign(fract(strip) - 0.5) * 0.12, 0.0), wave2, puddle) * up;
  vec3 wn = normalize(vec3(lie.x, 1.0, lie.y));
  normal = normalize(mix(normal, (viewMatrix * vec4(wn, 0.0)).xyz, up));`)
      .replace('#include <opaque_fragment>', /* glsl */ `
  // The mirrored city: sharp in puddles, drawn out into long streaks on merely wet felt.
  vec3 look = normalize(cameraPosition - vAt);
  float facing = clamp(dot(look, wn), 0.0, 1.0);
  float fresnel = 0.025 + 0.975 * pow(1.0 - facing, 5.0);
  // The mirror camera sees the world flipped from left to right.
  vec2 onScreen = vec2(1.0 - gl_FragCoord.x / screen.x, gl_FragCoord.y / screen.y);
  vec2 bend = lie * vec2(0.10, 0.16) * mix(0.5, 1.0, puddle);
  vec3 seen = vec3(0.0);
  float reach = mix(0.055, 0.006, puddle);
  float blur = mix(3.4, 0.6, puddle);
  for (int i = -2; i <= 2; i++) {
    vec2 at = onScreen + bend + vec2(0.0, float(i) * reach);
    seen += textureLod(mirror, clamp(at, 0.002, 0.998), blur + abs(float(i)) * 0.35).rgb * (i == 0 ? 0.32 : 0.17);
  }
  float shine = mix(0.34 * damp + 0.10, 1.0, puddle) * mix(1.0, dark, 0.55);
  outgoingLight += seen * fresnel * shine * up * 1.15;
#include <opaque_fragment>`);
  }, 'floor');
  material.envMapIntensity = 0.35;
}
