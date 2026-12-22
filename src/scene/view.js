import { ACESFilmicToneMapping, HalfFloatType, PCFShadowMap, Vector2, WebGLRenderTarget, WebGLRenderer } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const isTouch = matchMedia('(pointer: coarse)').matches;

/** Grain, vignette, a little lens fringe, and the player's eyelids. */
const LensShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uLid: { value: 1 },
    uFade: { value: 0 },
    uDread: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform float uTime, uLid, uFade, uDread;
    float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    void main(){
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 fringe = c * r2 * (0.010 + uDread * 0.012);
      vec3 col = vec3(texture2D(tDiffuse, vUv + fringe).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - fringe).b);
      col *= mix(1.0, smoothstep(0.86 - uDread * 0.12, 0.14, length(c * vec2(1.0, 0.92))), 0.88 + uDread * 0.12);
      // Print it like film: crushed blacks, cold shadows, warm lamplight.
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, 0.9 - uDread * 0.12);
      col *= mix(vec3(0.80, 0.98, 1.12), vec3(1.06, 1.0, 0.94), smoothstep(0.04, 0.55, luma));
      col = max(col - 0.012, 0.0) * 1.012;
      float g = hash(gl_FragCoord.xy * 0.71 + fract(uTime * 7.3) * 91.7) - 0.5;
      col += g * (0.030 + 0.03 * dot(col, vec3(0.333)));

      // Lids meet just below centre, curved like the real thing.
      float curve = 1.0 - pow(abs(c.x) * 1.7, 2.0) * 0.55;
      float open = 1.0 - uLid;
      float upper = open * 0.72 * curve - 0.10 * uLid;
      float lower = open * 0.66 * curve + 0.06 * uLid;
      float soft = 0.02 + open * 0.10;
      float inside = smoothstep(0.0, soft, upper - c.y) * smoothstep(0.0, soft, lower + c.y);
      col *= mix(inside, 1.0, smoothstep(0.04, 0.0, uLid));
      col *= 1.0 - smoothstep(0.93, 1.0, uLid);
      gl_FragColor = vec4(max(col, 0.0) * (1.0 - uFade), 1.0);
    }`,
};

export class View {
  constructor(canvas, scene, camera) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.7;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new Vector2(256, 256), 0.55, 0.75, 0.8);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.lens = new ShaderPass(LensShader);
    this.composer.addPass(this.lens);
    this.maxRatio = Math.min(window.devicePixelRatio || 1, isTouch ? 1.5 : 2);
    this.ratio = this.maxRatio;
    this.slow = 0;
    this.frames = 0;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(this.ratio);
    this.composer.setSize(width, height);
  }

  /** @param {{ lid: number, fade: number, dread: number, time: number }} eye */
  render({ lid, fade, dread, time }) {
    const u = this.lens.uniforms;
    u.uLid.value = lid;
    u.uFade.value = fade;
    u.uDread.value = dread;
    u.uTime.value = time;
    this.composer.render();
  }

  /** Trades resolution for frame rate on slow machines, so blinks stay responsive. */
  adapt(dt) {
    this.slow += dt;
    if (++this.frames < 45) return;
    const average = this.slow / this.frames;
    this.slow = 0;
    this.frames = 0;
    if (average > 1 / 38 && this.ratio > 0.6) {
      this.ratio = Math.max(0.6, this.ratio * 0.8);
      this.resize(this.width, this.height);
    }
  }
}
