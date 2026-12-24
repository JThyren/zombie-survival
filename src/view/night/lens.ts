import {
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  OrthographicCamera,
  type PerspectiveCamera,
  Plane,
  PlaneGeometry,
  type Scene,
  type TextureDataType,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { floorUniforms } from './surfaces';

/** Layer for things the puddles do not mirror: the floors themselves, and rain. */
export const NOT_MIRRORED = 1;

const pass = (fragmentShader: string, uniforms: Record<string, { value: unknown }>): ShaderMaterial =>
  new ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader });

/**
 * The camera's eye: draws the mirrored city for the puddles, then the scene
 * with real light strengths, lets bright things bleed like they do through a
 * wet lens, and develops the result into screen colours.
 */
export class Lens {
  private readonly scene: WebGLRenderTarget;
  private readonly mirror: WebGLRenderTarget;
  private readonly levels: WebGLRenderTarget[] = [];
  private readonly quad = new Mesh(new PlaneGeometry(2, 2));
  private readonly flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly down = pass(/* glsl */ `
    uniform sampler2D map; uniform vec2 texel; uniform float first; varying vec2 vUv;
    vec3 t(vec2 o) { vec3 c = texture2D(map, vUv + o * texel).rgb; if (first < 0.5) return c; if (!(c.r >= 0.0 && c.g >= 0.0 && c.b >= 0.0)) return vec3(0.0); c = min(c, vec3(24.0)); return c / (1.0 + max(c.r, max(c.g, c.b)) * 0.06); }
    void main() {
      vec3 c = t(vec2(0.0)) * 0.125;
      c += (t(vec2(-1.0, -1.0)) + t(vec2(1.0, -1.0)) + t(vec2(-1.0, 1.0)) + t(vec2(1.0, 1.0))) * 0.125;
      c += (t(vec2(-2.0, 0.0)) + t(vec2(2.0, 0.0)) + t(vec2(0.0, -2.0)) + t(vec2(0.0, 2.0))) * 0.0625;
      c += (t(vec2(-2.0, -2.0)) + t(vec2(2.0, -2.0)) + t(vec2(-2.0, 2.0)) + t(vec2(2.0, 2.0))) * 0.03125;
      gl_FragColor = vec4(c, 1.0);
    }`, { map: { value: null }, texel: { value: new Vector2() }, first: { value: 0 } });
  private readonly up = pass(/* glsl */ `
    uniform sampler2D map; uniform sampler2D over; uniform vec2 texel; uniform float mixIn; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(map, vUv).rgb * 4.0;
      for (int i = 0; i < 4; i++) { vec2 o = vec2(i < 2 ? 1.0 : -1.0, i % 2 == 0 ? 1.0 : -1.0); c += texture2D(map, vUv + o * texel).rgb; c += texture2D(map, vUv + vec2(i == 0 ? 1.0 : i == 1 ? -1.0 : 0.0, i == 2 ? 1.0 : i == 3 ? -1.0 : 0.0) * texel).rgb * 2.0; }
      gl_FragColor = vec4(mix(texture2D(over, vUv).rgb, c / 16.0, mixIn), 1.0);
    }`, { map: { value: null }, over: { value: null }, texel: { value: new Vector2() }, mixIn: { value: 0.6 } });
  private readonly develop = pass(/* glsl */ `
    uniform sampler2D map; uniform sampler2D bloom; uniform float time; uniform float exposure; uniform vec2 size; varying vec2 vUv;
    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    vec3 film(vec3 x) {
      // Stephen Hill's fit of the ACES film response.
      x = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * x;
      x = (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.4329510) + 0.238081);
      return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * x, 0.0, 1.0);
    }
    void main() {
      vec2 off = vUv - 0.5;
      vec3 c = mix(texture2D(map, vUv).rgb, texture2D(bloom, vUv).rgb, 0.13);
      c *= exposure * (1.0 - 0.75 * dot(off, off));
      c = film(c);
      // Cold shadows, slightly warm lights.
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(c * vec3(0.94, 1.0, 1.09), c * vec3(1.03, 1.0, 0.96), smoothstep(0.05, 0.6, l));
      c = mix(vec3(l), c, 1.08);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.28);
      c = pow(max(c, 0.0), vec3(1.0 / 2.2));
      c += (hash(vUv * size + fract(time) * 91.0) - 0.5) * 0.028 * (1.0 - l * 0.7);
      gl_FragColor = vec4(c, 1.0);
    }`, { map: { value: null }, bloom: { value: null }, time: { value: 0 }, exposure: { value: 1 }, size: { value: new Vector2() } });

  exposure = 1.85;
  private readonly type: TextureDataType;

  constructor(private readonly gl: WebGLRenderer, samples = 4) {
    const deep = gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float');
    this.type = deep ? HalfFloatType : UnsignedByteType;
    const soft = { type: this.type, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false };
    this.scene = new WebGLRenderTarget(2, 2, { ...soft, depthBuffer: true, samples });
    this.mirror = new WebGLRenderTarget(2, 2, { ...soft, depthBuffer: true, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
    for (let i = 0; i < 6; i++) this.levels.push(new WebGLRenderTarget(2, 2, soft));
    this.quad.frustumCulled = false;
  }

  setSize(width: number, height: number, mirrorScale = 0.5): void {
    this.scene.setSize(width, height);
    this.mirror.setSize(Math.round(width * mirrorScale), Math.round(height * mirrorScale));
    this.levels.forEach((t, i) => t.setSize(Math.max(2, width >> (i + 1)), Math.max(2, height >> (i + 1))));
    floorUniforms.screen.value.set(width, height);
    this.develop.uniforms.size.value.set(width, height);
  }

  private run(material: ShaderMaterial, to: WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.gl.setRenderTarget(to);
    this.gl.render(this.quad, this.flat);
  }

  render(scene: Scene, camera: PerspectiveCamera, waterLevel: number, time: number): void {
    const { gl } = this;
    const shadows = gl.shadowMap.autoUpdate;
    camera.updateMatrixWorld();
    camera.layers.enable(NOT_MIRRORED);
    if (camera.getWorldPosition(new Vector3()).y > waterLevel) {
      const seen = mirrored(camera, waterLevel);
      seen.layers.set(0);
      gl.setRenderTarget(this.mirror);
      gl.render(scene, seen);
      gl.shadowMap.autoUpdate = false;
    }
    floorUniforms.mirror.value = this.mirror.texture;
    gl.setRenderTarget(this.scene);
    gl.render(scene, camera);
    gl.shadowMap.autoUpdate = shadows;

    let from = this.scene;
    this.levels.forEach((to, i) => {
      this.down.uniforms.map.value = from.texture;
      this.down.uniforms.texel.value.set(1 / from.width, 1 / from.height);
      this.down.uniforms.first.value = i === 0 ? 1 : 0;
      this.run(this.down, to);
      from = to;
    });
    // Back up, each level laid over the sharper one below it, in place.
    for (let i = this.levels.length - 2; i >= 0; i--) {
      const wide = this.levels[i + 1];
      const spare = this.spare(i);
      this.up.uniforms.map.value = wide.texture;
      this.up.uniforms.over.value = this.levels[i].texture;
      this.up.uniforms.texel.value.set(1 / wide.width, 1 / wide.height);
      this.run(this.up, spare);
      this.spares[i] = this.levels[i];
      this.levels[i] = spare;
    }
    const d = this.develop.uniforms;
    d.map.value = this.scene.texture;
    d.bloom.value = this.levels[0].texture;
    d.time.value = time;
    d.exposure.value = this.exposure;
    this.run(this.develop, null);
  }

  private readonly spares: WebGLRenderTarget[] = [];
  private spare(i: number): WebGLRenderTarget {
    const like = this.levels[i];
    const t = (this.spares[i] ??= new WebGLRenderTarget(like.width, like.height, { type: this.type, depthBuffer: false }));
    if (t.width !== like.width || t.height !== like.height) t.setSize(like.width, like.height);
    return t;
  }
}

/** The camera as seen in a level sheet of water, cut off at the surface. */
function mirrored(camera: PerspectiveCamera, level: number): PerspectiveCamera {
  const eye = new Vector3().setFromMatrixPosition(camera.matrixWorld);
  const ahead = new Vector3(0, 0, -1).transformDirection(camera.matrixWorld);
  const up = new Vector3(0, 1, 0).transformDirection(camera.matrixWorld);
  const m = camera.clone();
  m.position.set(eye.x, 2 * level - eye.y, eye.z);
  m.up.set(up.x, -up.y, up.z);
  m.lookAt(m.position.x + ahead.x, m.position.y - ahead.y, m.position.z + ahead.z);
  m.updateMatrixWorld();
  m.projectionMatrix.copy(camera.projectionMatrix);
  // Bend the near plane onto the water, so nothing below it gets in the picture (Lengyel's trick).
  const plane = new Plane(new Vector3(0, 1, 0), -level + 0.02).applyMatrix4(new Matrix4().copy(m.matrixWorld).invert());
  const clip = new Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
  const e = m.projectionMatrix.elements;
  const q = new Vector4((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
  clip.multiplyScalar(2 / clip.dot(q));
  e[2] = clip.x;
  e[6] = clip.y;
  e[10] = clip.z + 1;
  e[14] = clip.w;
  m.projectionMatrixInverse.copy(m.projectionMatrix).invert();
  return m;
}
