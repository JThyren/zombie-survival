import { Color, type Material, Vector3, Vector4 } from 'three';

/**
 * The rainy air everything is seen through. All materials share it, so near
 * roofs, far towers and the street sink into the same wet haze.
 */
export const air = {
  time: { value: 0 },
  /** The haze up here, and the glow that rises from the streets. */
  mist: { value: new Color(0.044, 0.068, 0.1) },
  glow: { value: new Color(0.46, 0.21, 0.12) },
  cloud: { value: new Color(0.062, 0.066, 0.092) },
  /** Big coloured lights: position with reach, and colour. They tint walls and air. */
  neonAt: { value: Array.from({ length: 6 }, () => new Vector4(0, -999, 0, 1)) },
  neonColor: { value: Array.from({ length: 6 }, () => new Vector3()) },
  /** 0 while the mirror image of the city is drawn. */
  wet: { value: 1 },
};

export const AIR = /* glsl */ `
uniform float time;
uniform vec3 mist;
uniform vec3 glow;
uniform vec3 cloud;
uniform vec4 neonAt[6];
uniform vec3 neonColor[6];

float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec2 hash22(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  return vnoise(p) * 0.5 + vnoise(p * 2.03 + 7.1) * 0.27 + vnoise(p * 4.1 + 3.7) * 0.15 + vnoise(p * 8.3) * 0.08;
}
/** Colour of the haze looking at a point: warm near the streets, cold up here, sooty cloud above. */
vec3 airColor(float y) {
  vec3 c = mix(mist, glow, exp(-max(0.0, y + 74.0) / 26.0));
  return mix(c, cloud, smoothstep(40.0, 130.0, y));
}
/** What the haze fades into very far away, looking up or down by this much. */
vec3 horizon(float y) {
  return mix(airColor(6.0) * 1.3, airColor(-74.0), (1.0 - smoothstep(-0.2, 0.0, y)));
}
vec3 throughAir(vec3 c, vec3 at) {
  vec3 ray = at - cameraPosition;
  float d = length(ray);
  // Thicker towards the ground and in the clouds.
  float middle = (at.y + cameraPosition.y) * 0.5;
  float thick = 0.0052 + 0.0075 * exp(-max(0.0, middle + 74.0) / 30.0) + 0.012 * smoothstep(55.0, 150.0, at.y);
  float seen = exp(-d * thick);
  vec3 veil = mix(airColor(at.y), horizon(ray.y / max(d, 0.001)), smoothstep(180.0, 620.0, d));
  // Strong lights bloom in the rain between here and there.
  vec3 dir = ray / max(d, 0.001);
  for (int i = 0; i < 6; i++) {
    vec3 to = neonAt[i].xyz - cameraPosition;
    float along = clamp(dot(to, dir), 0.0, d);
    vec3 miss = to - dir * along;
    float near = neonAt[i].w;
    c += neonColor[i] * 0.05 * near / (near * 0.35 + dot(miss, miss)) * (1.0 - exp(-along * 0.05));
  }
  return c * seen + veil * (1.0 - seen);
}
`;

/** Make a built-in material sit in the same air. The hook can change the shader further. */
export function inAir(material: Material, hook?: (shader: { vertexShader: string; fragmentShader: string; uniforms: Record<string, { value: unknown }> }) => void, key = ''): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, air);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt;\nvarying vec3 vFaceUp;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvFaceUp = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vAt;\nvarying vec3 vFaceUp;\n${AIR}`)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = throughAir(gl_FragColor.rgb, vAt);');
    hook?.(shader);
  };
  material.customProgramCacheKey = () => `air-${key}`;
}
