import {
  ShaderProgram,
  createArrayBuffer,
  createElementBuffer,
  drawUnitQuad,
  joinGlsl,
  setAdditiveBlending,
  setNormalBlending,
  type GLContext,
} from './gl';
import { MOUSE_DISPLACE_GLSL, NOISE_GLSL } from './glslNoise';
import {
  createMat4,
  createRgbColor,
  makeModelMatrix,
  multiplyMat4,
  type Mat4,
  type RgbColor,
  type Vec2,
  type Vec3,
} from './math';
import type { SkyRenderState } from './skyRenderer';
import type { WindFrame } from './windSystem';

export interface PhenomenaLevels {
  hail: number;
  dust: number;
  glass: number;
  frost: number;
}

export interface SharedUniforms {
  uTime: number;
  uResolution: Vec2;
  uPixelRatio: number;
  uSunDirection: Vec3;
  uMoonDirection: Vec3;
  uMoonPhase: number;
  uMoonAltitude: number;
  uSunAltitude: number;
  uPalette0: RgbColor;
  uPalette1: RgbColor;
  uPalette2: RgbColor;
  uPalette3: RgbColor;
  uCloudCover: number;
  uOpacity: number;
  uSunScreenDir: Vec2;
  uWindOffset: Vec2;
  uWarpClock: number;
  uWindNorm: number;
  uCloudShade: number;
  uStormDark: number;
  uWhiteout: number;
  uAurora: number;
  uDust: number;
  uRainbow: number;
  uHeatHaze: number;
  uGlassIntensity: number;
  uFrostIntensity: number;
  uOvercast: number;
  uCloudSeed: Vec2;
  uMouseUv: Vec2;
  uMouseVel: Vec2;
  uMouseSpeed: number;
  uMouse: Vec2;
  uFlash: number;
  uFlashPos: Vec2;
  uMist: number;
}

/**
 * GPU weather layer: wind-slanted rain streaks and depth-sorted snow are
 * stateless `Points` shaders (positions derived from uTime on the GPU),
 * fog is a rising FBM sheet, and lightning combines a fractal bolt with a
 * sheet-lightning flash envelope shared with the sky/cloud shaders.
 */

const MAX_RAIN = 1600;
const MAX_SNOW = 900;
const MAX_DUST = 500;
const MAX_BOLT_VERTICES = 1024;
const MAX_BOLT_INDICES = 4096;

// World-space cursor position at a particle's depth (camera at z=8, fov 55).
const CURSOR_WORLD_GLSL = /* glsl */ `
uniform vec2 uMouseUv;
uniform vec2 uMouseVel;
uniform float uMouseSpeed;
uniform vec2 uResolution;

vec2 cursorWorldAt(float z) {
  float dist = max(8.0 - z, 1.0);
  float halfH = 0.520569 * dist;
  float halfW = halfH * (uResolution.x / max(uResolution.y, 1.0));
  return vec2((uMouseUv.x * 2.0 - 1.0) * halfW, (uMouseUv.y * 2.0 - 1.0) * halfH);
}
`;

const RAIN_VERTEX = joinGlsl(
  /* glsl */ `
attribute vec3 position;
attribute float aScale;
attribute float aSpeed;

uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform float uRainClock;
uniform float uGustAmt;
uniform float uHailMix;
uniform float uWindSlant;
uniform float uPixelRatio;

varying float vAlpha;
varying float vSlant;
varying float vHalfW;
`,
  CURSOR_WORLD_GLSL,
  /* glsl */ `
void main() {
  vec3 p = position;
  p.y = mod(p.y - uRainClock * (24.0 * aSpeed) * (1.0 + uHailMix * 0.7) + 20.0, 40.0) - 20.0;
  p.x += uWindSlant * (20.0 - p.y) * 0.22;
  p.x = mod(p.x + 36.0, 72.0) - 36.0;
  // Rain only trembles near the cursor: a small nudge plus slant wobble,
  // no bouncing (drops are too fast for physical deflection).
  vec2 cWorld = cursorWorldAt(p.z);
  vec2 toDrop = p.xy - cWorld;
  float cRadius = 0.146 * max(8.0 - p.z, 1.0);
  float cPush = 1.0 - smoothstep(0.0, cRadius, length(toDrop));
  cPush *= cPush;
  float cursorSlant = 0.0;
  if (cPush > 0.001 && uMouseSpeed > 0.001) {
    p.x += uMouseVel.x * cPush * uMouseSpeed * 0.6;
    cursorSlant = uMouseVel.x * cPush * uMouseSpeed * 1.1;
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float dist = max(-mv.z, 1.0);
  gl_PointSize = clamp((22.0 * aScale) * (12.0 / dist) * (1.0 + uGustAmt * 0.5) * (1.0 - uHailMix * 0.55) * uPixelRatio, 4.0 * uPixelRatio, 40.0 * uPixelRatio);
  // Half-width of the streak in point-coord units (~0.75 device px), so the
  // rendered line stays ~1.5px thick at any point size / DPI.
  vHalfW = clamp((0.75 * uPixelRatio) / max(gl_PointSize, 1.0), 0.01, 0.45);
  vAlpha = smoothstep(2.5, 6.0, dist) * (1.0 - smoothstep(26.0, 34.0, dist) * 0.6);
  vSlant = uWindSlant + cursorSlant;
  gl_Position = projectionMatrix * mv;
}
`);

const RAIN_FRAGMENT = /* glsl */ `
uniform float uAlpha;
uniform float uHailMix;
uniform float uOvercast;
varying float vAlpha;
varying float vSlant;
varying float vHalfW;

void main() {
  vec2 pc = gl_PointCoord;
  float slant = vSlant * 0.9;
  float d = abs((pc.x - 0.5) + (pc.y - 0.5) * slant) / sqrt(1.0 + slant * slant);
  float column = 1.0 - smoothstep(vHalfW * 0.35, vHalfW, d);
  float yFade = pow(max(sin(3.14159 * pc.y), 0.0), 1.5);
  float a = column * yFade * vAlpha * uAlpha * 0.32 * (1.0 + uHailMix * 0.5) * (1.0 + uOvercast * 0.8);
  if (a < 0.003) discard;
  vec3 colr = mix(vec3(0.72, 0.82, 0.98), vec3(0.96, 0.98, 1.0), uHailMix);
  // On bright overcast backgrounds near-white streaks vanish; shift toward
  // a darker slate/silver so the rain stays legible.
  colr = mix(colr, vec3(0.30, 0.36, 0.46), uOvercast * 0.8);
  gl_FragColor = vec4(linearToSrgb(colr), a);
}
`;

const SNOW_VERTEX = joinGlsl(
  /* glsl */ `
attribute vec3 position;
attribute float aScale;
attribute float aSeed;

uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform float uTime;
uniform float uSnowClock;
uniform float uWindSpeed;
uniform float uGust;
uniform float uWindDrift;
uniform float uPixelRatio;

varying float vAlpha;
varying float vNear;
`,
  CURSOR_WORLD_GLSL,
  /* glsl */ `
void main() {
  vec3 p = position;
  p.y = mod(p.y - uSnowClock * (1.2 + aScale * 1.1) + 20.0, 40.0) - 20.0;
  // Regimes: calm = gentle vertical sway, breezy = diagonal drift with
  // growing turbulence, storm = gust-driven sideways swirl.
  float regime = smoothstep(2.0, 7.0, uWindSpeed);
  float swayAmp = mix(0.5 + aScale * 0.8, 1.6 + aScale * 2.2, regime);
  p.x += sin(uTime * (0.5 + aSeed * 1.4) + aSeed * 43.7) * swayAmp;
  p.x += sin(uTime * (1.7 + aSeed * 2.9) + aSeed * 91.0) * regime * (0.8 + aScale * 1.4) * (0.5 + uGust);
  p.x += uWindDrift * (20.0 - p.y) * (0.06 + regime * 0.10);
  p.x = mod(p.x + 36.0, 72.0) - 36.0;
  // Cursor parting: flakes inside the cursor radius are pushed away and
  // swept along the cursor velocity, then relax as speed decays to zero.
  vec2 cWorld = cursorWorldAt(p.z);
  vec2 toFlake = p.xy - cWorld;
  float cDist = length(toFlake);
  float cRadius = 0.146 * max(8.0 - p.z, 1.0);
  float cPush = 1.0 - smoothstep(0.0, cRadius, cDist);
  cPush *= cPush;
  if (cPush > 0.001 && uMouseSpeed > 0.001) {
    vec2 away = cDist > 0.001 ? toFlake / cDist : vec2(0.0, 1.0);
    p.xy += (away * 1.9 + uMouseVel * 2.6) * cPush * uMouseSpeed;
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float dist = max(-mv.z, 1.0);
  gl_PointSize = clamp((16.0 * aScale) * (10.0 / dist) * uPixelRatio, 1.5 * uPixelRatio, 54.0 * uPixelRatio);
  vNear = 1.0 - smoothstep(6.0, 16.0, dist);
  // Far flakes read as small soft dots; near flakes bloom into faint bokeh.
  vAlpha = mix(0.62, 0.34, vNear) * (1.0 - smoothstep(28.0, 36.0, dist) * 0.5);
  gl_Position = projectionMatrix * mv;
}
`);

const SNOW_FRAGMENT = /* glsl */ `
uniform float uAlpha;
varying float vAlpha;
varying float vNear;

void main() {
  // 1:1 circular bokeh mask: far flakes are small crisp dots, near flakes
  // melt out to the sprite edge with no hard rim.
  float d = length(gl_PointCoord - 0.5);
  float inner = mix(0.06, 0.22, vNear);
  float outer = mix(0.30, 0.50, vNear);
  float a = (1.0 - smoothstep(inner, outer, d)) * vAlpha * uAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(linearToSrgb(vec3(0.96, 0.98, 1.0)), a);
}
`;

const FOG_VERTEX = /* glsl */ `
attribute vec3 position;
attribute vec2 uv;

uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;

varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FOG_FRAGMENT = joinGlsl(
  /* glsl */ `
varying vec2 vUv;
uniform float uAlpha;
uniform vec3 uColor;
uniform float uFlash;
uniform vec2 uWindOffset;
uniform float uWindNorm;
uniform float uFogClock;
uniform vec2 uResolution;
`,
  NOISE_GLSL,
  MOUSE_DISPLACE_GLSL,
  /* glsl */ `
void main() {
  // Cursor refraction pushes the fog layer aside locally; the cursor trail
  // also thins density by up to ~22%, refilling as mouse speed decays.
  vec2 duv = mouseDisplace(vUv);
  // Strong wind stretches the noise horizontally (wispy tearing) and the
  // accumulated wind offset scrolls it sideways without jumps.
  float dens = fbm(vec2(
    duv.x * mix(2.6, 1.4, uWindNorm) - uWindOffset.x * 1.3 + uFogClock * 0.006,
    duv.y * 1.4 - uFogClock * 0.004 + uWindOffset.y * 0.25));
  float fAspect = uResolution.x / max(uResolution.y, 1.0);
  float mDist = length((duv - uMouseUv) * vec2(fAspect, 1.0));
  float mFall = (1.0 - smoothstep(0.0, 0.16, mDist)) * uMouseSpeed;
  dens *= 1.0 - mFall * 0.22;
  float shape = smoothstep(0.32, 0.72, dens);
  float vertical = pow(clamp(1.0 - duv.y, 0.0, 1.0), 1.35);
  float edges = smoothstep(0.0, 0.18, duv.x) * (1.0 - smoothstep(0.82, 1.0, duv.x));
  float a = shape * vertical * edges * uAlpha * 0.85;
  if (a < 0.003) discard;
  vec3 col = uColor + vec3(0.62, 0.72, 1.0) * uFlash * 0.35;
  gl_FragColor = vec4(linearToSrgb(col), a);
}
`);

const DUST_VERTEX = /* glsl */ `
attribute vec3 position;
attribute float aSeed;

uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform float uTime;
uniform float uDustAlpha;
uniform float uPixelRatio;
uniform vec2 uWindOffset;

varying float vAlpha;

void main() {
  vec3 p = position;
  p.x = mod(p.x + uWindOffset.x * 160.0 + 36.0, 72.0) - 36.0;
  p.y += sin(uTime * (0.4 + aSeed * 0.8) + aSeed * 40.0) * 0.35;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float dist = max(-mv.z, 1.0);
  gl_PointSize = clamp((2.2 + aSeed * 2.0) * (14.0 / dist) * uPixelRatio, 1.0 * uPixelRatio, 5.0 * uPixelRatio);
  vAlpha = uDustAlpha * (0.35 + 0.65 * aSeed);
  gl_Position = projectionMatrix * mv;
}
`;

const DUST_FRAGMENT = /* glsl */ `
varying float vAlpha;

void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = (1.0 - smoothstep(0.08, 0.5, d)) * vAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(linearToSrgb(vec3(0.85, 0.68, 0.42)), a);
}
`;

// Foreground glass: lifecycle droplets (birth -> dwell -> slide -> despawn,
// max 7 slots) + corner frost. No permanent static droplets.
const GLASS_FRAGMENT = joinGlsl(
  /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform vec2 uResolution;
uniform float uGlassIntensity;
uniform float uFrostIntensity;
uniform float uOvercast;
`,
  NOISE_GLSL,
  /* glsl */ `
float dropHash(float a, float b) {
  return fract(sin(a * 127.1 + b * 311.7) * 43758.5453);
}

// One droplet's soft body + pinpoint specular + thin rim.
float dropletShape(vec2 uv, float aspect, vec2 pos, float r) {
  vec2 d = (uv - pos) * vec2(aspect, 1.0);
  float dist = length(d);
  float body = 1.0 - smoothstep(r * 0.55, r, dist);
  float spec = 1.0 - smoothstep(0.0, r * 0.45, length(d - vec2(-r * 0.35, r * 0.35)));
  float rim = smoothstep(r * 0.82, r, dist) * (1.0 - smoothstep(r, r * 1.12, dist));
  return body * 0.20 + spec * 0.36 + rim * 0.12;
}

// Full lifecycle for one droplet slot, stateless from uTime:
//   birth 0-0.15s (scale 0.2->1, opacity in) -> dwell under surface
//   tension -> slide 1.6-3.0s with lateral zigzag, intermittent
//   accel/decel and shrinking radius -> fade out and despawn.
float lifecycleDrop(vec2 uv, float aspect, float slot) {
  float period = 4.6 + dropHash(slot, 3.7) * 1.6;
  float cyc = uTime / period + slot * 0.6180339;
  float lt = fract(cyc) * period;
  float cycIdx = floor(cyc);
  float h1 = dropHash(slot, cycIdx);
  float h2 = dropHash(slot + 11.0, cycIdx);
  float h3 = dropHash(slot + 23.0, cycIdx);
  float h4 = dropHash(slot + 37.0, cycIdx);
  float x0 = 0.06 + h1 * 0.88;
  float y0 = 0.55 + h2 * 0.40;
  float dwellEnd = 0.7 + h3 * 0.6;
  float slideDur = 1.6 + h4 * 1.4;
  float travel = 0.38 + h2 * 0.30;

  float p = clamp((lt - dwellEnd) / slideDur, 0.0, 1.0);
  float pE = clamp(
    p + sin(p * 18.85 + h3 * 40.0) * 0.035 * sin(3.14159 * p), 0.0, 1.0);
  float zig = sin(p * 25.0 + h1 * 43.0) * 0.0045 * p;
  vec2 pos = vec2(x0 + zig, y0 - pE * travel);

  float appear = smoothstep(0.0, 0.15, lt);
  float fade = 1.0 - smoothstep(period - 0.7, period - 0.12, lt);
  float slideFade = 1.0 - smoothstep(0.78, 1.0, p) * step(0.001, p);
  float env = appear * fade * slideFade;
  if (env <= 0.001) return 0.0;

  float scaleBirth = mix(0.2, 1.0, appear);
  float shrink = 1.0 - 0.45 * pE;
  float r = (0.010 + h3 * 0.007) * scaleBirth * shrink;
  float alpha = dropletShape(uv, aspect, pos, r);

  // Residual beads: 2 ghosts at path positions 0.35s / 0.7s ago, fading
  // within ~1.4s (older = higher = more faded, so the trail evaporates
  // top-down instead of leaving a straight bar).
  if (p > 0.02) {
    for (int k = 1; k <= 2; k++) {
      float age = 0.35 * float(k);
      float ltG = lt - age;
      float pg = clamp((ltG - dwellEnd) / slideDur, 0.0, 1.0);
      if (pg > 0.001 && ltG >= 0.0) {
        float pgE = clamp(
          pg + sin(pg * 18.85 + h3 * 40.0) * 0.035 * sin(3.14159 * pg), 0.0, 1.0);
        float zigG = sin(pg * 25.0 + h1 * 43.0) * 0.0045 * pg;
        vec2 posG = vec2(x0 + zigG, y0 - pgE * travel);
        float rG = r * mix(0.5, 0.3, float(k)) * (1.0 - age * 0.35);
        float fadeG = (1.0 - age / 1.4) * env;
        alpha += dropletShape(uv, aspect, posG, max(rG, 0.0012)) * fadeG * 0.55;
      }
    }
  }
  return alpha * env;
}

void main() {
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 cuv = vUv * vec2(aspect, 1.0);
  // Max 7 lifecycle slots; at most ~7 droplets alive at once.
  float drops = 0.0;
  for (int i = 0; i < 7; i++) {
    drops += lifecycleDrop(vUv, aspect, float(i));
  }
  // Clock zone (bottom-left hero readout): dim droplets to <=38% strength
  // so text stays legible.
  float czX = 1.0 - smoothstep(0.36, 0.52, vUv.x);
  float czY = 1.0 - smoothstep(0.36, 0.52, vUv.y);
  drops *= 1.0 - 0.62 * czX * czY;
  float glassA = drops * uGlassIntensity;

  float cxL = 1.0 - smoothstep(0.0, 0.15, vUv.x);
  float cxR = smoothstep(0.85, 1.0, vUv.x);
  float cyB = 1.0 - smoothstep(0.0, 0.15, vUv.y);
  float cyT = smoothstep(0.85, 1.0, vUv.y);
  float corners = clamp(cxL * cyB + cxR * cyB + cxL * cyT + cxR * cyT, 0.0, 1.0);
  vec2 logoD = (vUv - vec2(0.08, 0.93)) * vec2(aspect, 1.0);
  corners *= smoothstep(0.10, 0.22, length(logoD));
  float cryst = fbm(cuv * 22.0);
  // Every corner gets a faint base veil; crystalline patches build on it.
  float frost = corners * mix(0.38, 1.0, smoothstep(0.28, 0.58, cryst));
  float frostA = frost * uFrostIntensity * 0.44;

  float a = clamp((glassA + frostA) * (1.0 + uOvercast * 0.3), 0.0, 1.0);
  if (a < 0.004) discard;
  vec3 col = mix(vec3(0.78, 0.88, 1.0), vec3(0.86, 0.93, 1.0), clamp(frost * 2.0, 0.0, 1.0));
  // Bright overcast glass: pale droplets vanish on a pale sky — deepen
  // toward slate so drops (and their runners) stay legible.
  col = mix(col, vec3(0.52, 0.60, 0.70), uOvercast * 0.6 * (1.0 - clamp(frost * 2.0, 0.0, 1.0)));
  gl_FragColor = vec4(linearToSrgb(col), a);
}
`);

const BOLT_VERTEX = /* glsl */ `
attribute vec3 position;
attribute vec3 color;

uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;

varying vec3 vColor;

void main() {
  vColor = color;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const BOLT_FRAGMENT = /* glsl */ `
uniform float uOpacity;
varying vec3 vColor;

void main() {
  gl_FragColor = vec4(linearToSrgb(vColor), uOpacity);
}
`;

interface BoltPoint {
  x: number;
  y: number;
}

export class WeatherSystem {
  /** Current sheet-lightning envelope (0..~1.4), shared into sky/cloud shaders. */
  public flashIntensity = 0;

  private readonly rainProgram: ShaderProgram;
  private readonly rainPosBuf: WebGLBuffer;
  private readonly rainScaleBuf: WebGLBuffer;
  private readonly rainSpeedBuf: WebGLBuffer;
  private rainVisible = false;
  private rainCount = 0;
  private rainWindSlant = 0.2;
  private rainClock = 0;
  private rainGustAmt = 0;
  private rainHailMix = 0;
  private rainAlpha = 0;

  private readonly snowProgram: ShaderProgram;
  private readonly snowPosBuf: WebGLBuffer;
  private readonly snowScaleBuf: WebGLBuffer;
  private readonly snowSeedBuf: WebGLBuffer;
  private snowVisible = false;
  private snowCount = 0;
  private snowClock = 0;
  private snowWindSpeed = 0;
  private snowGust = 0;
  private snowWindDrift = 0;
  private snowAlpha = 0;

  private readonly fogProgram: ShaderProgram;
  private readonly fogModel = createMat4();
  private fogVisible = false;
  private fogAlpha = 0;
  private fogClock = 0;
  private readonly fogColor = createRgbColor('#dbe7f2');

  private readonly dustProgram: ShaderProgram;
  private readonly dustPosBuf: WebGLBuffer;
  private readonly dustSeedBuf: WebGLBuffer;
  private dustVisible = false;
  private dustAlpha = 0;

  private readonly glassProgram: ShaderProgram;
  private readonly glassModel = createMat4();
  private glassVisible = false;

  private readonly boltProgram: ShaderProgram;
  private readonly boltPosBuf: WebGLBuffer;
  private readonly boltColorBuf: WebGLBuffer;
  private readonly boltIndexBuf: WebGLBuffer;
  private readonly boltPositions = new Float32Array(MAX_BOLT_VERTICES * 3);
  private readonly boltColors = new Float32Array(MAX_BOLT_VERTICES * 3);
  private readonly boltIndex = new Uint16Array(MAX_BOLT_INDICES);
  private boltVisible = false;
  private boltIndexCount = 0;
  private boltOpacity = 0;

  private readonly tmpMv = createMat4();
  private flashAge = 10;
  private autoTimer = 2.5;
  private boltWidth = 40;
  private boltHeight = 24;

  constructor(
    private readonly gl: GLContext,
    private readonly quadBuf: WebGLBuffer,
    private readonly shared: SharedUniforms,
  ) {
    // --- Rain (GPU-stateless streak points) ---
    {
      const pos = new Float32Array(MAX_RAIN * 3);
      const scale = new Float32Array(MAX_RAIN);
      const speed = new Float32Array(MAX_RAIN);
      for (let i = 0; i < MAX_RAIN; i++) {
        pos[i * 3] = (Math.random() - 0.5) * 72;
        pos[i * 3 + 1] = (Math.random() - 0.5) * 40;
        pos[i * 3 + 2] = -3 - Math.random() * 25;
        scale[i] = 0.6 + Math.random() * 1.0;
        speed[i] = 0.75 + Math.random() * 0.7;
      }
      this.rainPosBuf = createArrayBuffer(gl, pos, gl.STATIC_DRAW);
      this.rainScaleBuf = createArrayBuffer(gl, scale, gl.STATIC_DRAW);
      this.rainSpeedBuf = createArrayBuffer(gl, speed, gl.STATIC_DRAW);
      this.rainProgram = new ShaderProgram(gl, RAIN_VERTEX, RAIN_FRAGMENT);
    }

    // --- Snow (GPU-stateless soft points with sine turbulence) ---
    {
      const pos = new Float32Array(MAX_SNOW * 3);
      const scale = new Float32Array(MAX_SNOW);
      const seed = new Float32Array(MAX_SNOW);
      for (let i = 0; i < MAX_SNOW; i++) {
        pos[i * 3] = (Math.random() - 0.5) * 72;
        pos[i * 3 + 1] = (Math.random() - 0.5) * 40;
        pos[i * 3 + 2] = -3 - Math.random() * 25;
        scale[i] = 0.6 + Math.random() * 1.8;
        seed[i] = Math.random();
      }
      this.snowPosBuf = createArrayBuffer(gl, pos, gl.STATIC_DRAW);
      this.snowScaleBuf = createArrayBuffer(gl, scale, gl.STATIC_DRAW);
      this.snowSeedBuf = createArrayBuffer(gl, seed, gl.STATIC_DRAW);
      this.snowProgram = new ShaderProgram(gl, SNOW_VERTEX, SNOW_FRAGMENT);
    }

    // --- Fog sheet ---
    this.fogProgram = new ShaderProgram(gl, FOG_VERTEX, FOG_FRAGMENT);

    // --- Dust motes (warm specks scrolling with the accumulated wind) ---
    {
      const pos = new Float32Array(MAX_DUST * 3);
      const seed = new Float32Array(MAX_DUST);
      for (let i = 0; i < MAX_DUST; i++) {
        pos[i * 3] = (Math.random() - 0.5) * 72;
        pos[i * 3 + 1] = (Math.random() - 0.5) * 40;
        pos[i * 3 + 2] = -3 - Math.random() * 25;
        seed[i] = Math.random();
      }
      this.dustPosBuf = createArrayBuffer(gl, pos, gl.STATIC_DRAW);
      this.dustSeedBuf = createArrayBuffer(gl, seed, gl.STATIC_DRAW);
      this.dustProgram = new ShaderProgram(gl, DUST_VERTEX, DUST_FRAGMENT);
    }

    // --- Foreground glass (droplets + corner frost, below the HUD) ---
    this.glassProgram = new ShaderProgram(gl, FOG_VERTEX, GLASS_FRAGMENT);

    // --- Lightning bolt: one continuous ribbon mesh per strike (Uint16Array
    // indices for WebGL1 compatibility without OES_element_index_uint). ---
    this.boltPosBuf = createArrayBuffer(gl, this.boltPositions, gl.DYNAMIC_DRAW);
    this.boltColorBuf = createArrayBuffer(gl, this.boltColors, gl.DYNAMIC_DRAW);
    this.boltIndexBuf = createElementBuffer(gl, this.boltIndex, gl.DYNAMIC_DRAW);
    this.boltProgram = new ShaderProgram(gl, BOLT_VERTEX, BOLT_FRAGMENT);
  }

  public setGlassLayout(width: number, height: number): void {
    makeModelMatrix(0, 0, -2, width * 1.05, height * 1.05, 1, this.glassModel);
  }

  /** Frustum sizes (world units) at the fog and bolt planes, for layout. */
  public setLayout(fogWidth: number, fogHeight: number, boltWidth: number, boltHeight: number): void {
    makeModelMatrix(0, -fogHeight * 0.19, -7, fogWidth * 1.25, fogHeight * 0.74, 1, this.fogModel);
    this.boltWidth = boltWidth;
    this.boltHeight = boltHeight;
  }

  public triggerLightning(clientX?: number, canvasWidthPx?: number): void {
    let ndcX: number;
    if (typeof clientX === 'number' && canvasWidthPx && canvasWidthPx > 0) {
      ndcX = (clientX / canvasWidthPx) * 2 - 1;
      ndcX = Math.max(-0.85, Math.min(0.85, ndcX));
    } else {
      ndcX = (Math.random() - 0.5) * 1.4;
    }
    this.buildBolt(ndcX);
    this.flashAge = 0;
  }

  private subdivideBolt(a: BoltPoint, b: BoltPoint, depth: number, amount: number): BoltPoint[] {
    const out: BoltPoint[] = [a];
    const rec = (p: BoltPoint, q: BoltPoint, d: number, amt: number): void => {
      if (d <= 0) {
        out.push(q);
        return;
      }
      const mid: BoltPoint = {
        x: (p.x + q.x) / 2 + (Math.random() - 0.5) * amt,
        y: (p.y + q.y) / 2 + (Math.random() - 0.5) * amt * 0.35,
      };
      rec(p, mid, d - 1, amt * 0.54);
      rec(mid, q, d - 1, amt * 0.54);
    };
    rec(a, b, depth, amount);
    return out;
  }

  private buildBolt(ndcX: number): void {
    const topY = this.boltHeight * 0.5;
    const bottomY = -this.boltHeight * 0.08;
    const startX = ndcX * (this.boltWidth / 2);
    const endX = startX + (Math.random() - 0.5) * this.boltWidth * 0.14;

    interface Channel {
      pts: BoltPoint[];
      width0: number;
      width1: number;
      bright0: number;
      bright1: number;
    }
    const start: BoltPoint = { x: startX, y: topY };
    const main = this.subdivideBolt(start, { x: endX, y: bottomY }, 6, this.boltWidth * 0.06);
    const channels: Channel[] = [
      { pts: main, width0: 0.17, width1: 0.045, bright0: 1, bright1: 0.5 },
    ];

    // Branches get the same midpoint-displacement subdivision as the main
    // channel, angled away from it, tapering in width and brightness.
    const branchCount = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < branchCount; i++) {
      const fromIdx = 3 + Math.floor(Math.random() * Math.max(1, main.length - 6));
      const from = main[fromIdx];
      if (!from) continue;
      const prev = main[Math.max(0, fromIdx - 1)] ?? from;
      const next = main[Math.min(main.length - 1, fromIdx + 1)] ?? from;
      const baseAngle = Math.atan2(next.y - prev.y, next.x - prev.x);
      const side = Math.random() < 0.5 ? -1 : 1;
      const angle = baseAngle + side * (0.45 + Math.random() * 0.35);
      const len = this.boltHeight * (0.16 + Math.random() * 0.14);
      const end: BoltPoint = {
        x: from.x + Math.cos(angle) * len,
        y: Math.max(from.y + Math.sin(angle) * len, bottomY),
      };
      const branchPts = this.subdivideBolt(from, end, 4, this.boltWidth * 0.02);
      channels.push({ pts: branchPts, width0: 0.075, width1: 0.008, bright0: 0.62, bright1: 0.05 });
    }

    // One continuous ribbon per channel: shared vertices along the path
    // (miter-scaled offsets), so no per-segment caps or sprites overlap.
    let vCursor = 0;
    let iCursor = 0;
    for (const ch of channels) {
      const { pts } = ch;
      if (pts.length < 2 || vCursor / 3 + pts.length * 2 > MAX_BOLT_VERTICES) break;
      const base = vCursor / 3;
      for (let i = 0; i < pts.length; i++) {
        const pt = pts[i];
        if (!pt) break;
        const prev = pts[Math.max(0, i - 1)] ?? pt;
        const next = pts[Math.min(pts.length - 1, i + 1)] ?? pt;
        let dx = next.x - prev.x;
        let dy = next.y - prev.y;
        const dLen = Math.hypot(dx, dy) || 1;
        dx /= dLen;
        dy /= dLen;
        const perpX = -dy;
        const perpY = dx;
        // Miter scale from the turn angle at this point (clamped bevel).
        let miter = 1;
        if (i > 0 && i < pts.length - 1) {
          const ax = pt.x - prev.x;
          const ay = pt.y - prev.y;
          const bx = next.x - pt.x;
          const by = next.y - pt.y;
          const aLen = Math.hypot(ax, ay) || 1;
          const bLen = Math.hypot(bx, by) || 1;
          const cosTurn = (ax / aLen) * (bx / bLen) + (ay / aLen) * (by / bLen);
          miter = Math.min(1.55, 1 / Math.max(0.65, Math.sqrt(Math.max(0, (1 + cosTurn) / 2))));
        }
        const t = pts.length > 1 ? i / (pts.length - 1) : 0;
        const halfW = ((ch.width0 + (ch.width1 - ch.width0) * t) / 2) * miter;
        const bright = ch.bright0 + (ch.bright1 - ch.bright0) * t;
        const cr = 0.82 * bright;
        const cg = 0.9 * bright;
        const cb = 1.0 * bright;
        this.boltPositions[vCursor] = pt.x + perpX * halfW;
        this.boltPositions[vCursor + 1] = pt.y + perpY * halfW;
        this.boltPositions[vCursor + 2] = -9;
        this.boltColors[vCursor] = cr;
        this.boltColors[vCursor + 1] = cg;
        this.boltColors[vCursor + 2] = cb;
        vCursor += 3;
        this.boltPositions[vCursor] = pt.x - perpX * halfW;
        this.boltPositions[vCursor + 1] = pt.y - perpY * halfW;
        this.boltPositions[vCursor + 2] = -9;
        this.boltColors[vCursor] = cr;
        this.boltColors[vCursor + 1] = cg;
        this.boltColors[vCursor + 2] = cb;
        vCursor += 3;
      }
      for (let i = 0; i < pts.length - 1; i++) {
        if (iCursor + 6 > MAX_BOLT_INDICES) break;
        const a = base + i * 2;
        this.boltIndex[iCursor++] = a;
        this.boltIndex[iCursor++] = a + 1;
        this.boltIndex[iCursor++] = a + 2;
        this.boltIndex[iCursor++] = a + 1;
        this.boltIndex[iCursor++] = a + 3;
        this.boltIndex[iCursor++] = a + 2;
      }
    }

    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.boltPosBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.boltPositions.subarray(0, vCursor));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.boltColorBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.boltColors.subarray(0, vCursor));
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.boltIndexBuf);
    gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, this.boltIndex.subarray(0, iCursor));

    this.boltIndexCount = iCursor;
    this.boltVisible = iCursor > 0;
    this.shared.uFlashPos.set(ndcX * 0.5 + 0.5, 0.78);
  }

  private envelope(t: number): number {
    if (t > 1.2) return 0;
    let v = Math.exp(-t * 6.5);
    if (t > 0.09) v += Math.exp(-(t - 0.09) * 9) * 0.8;
    if (t < 0.35 && Math.sin(t * 110) > 0.55) v += 0.22;
    return Math.min(v, 1.4);
  }

  public update(
    dt: number,
    state: SkyRenderState,
    wind: WindFrame,
    phenom: PhenomenaLevels,
  ): void {
    const { condition, intensity } = state;
    const windSign = Math.sin((state.windDirectionDeg * Math.PI) / 180) >= 0 ? 1 : -1;
    const effWind = wind.effectiveSpeed;
    const rainGust = wind.gust * Math.min(1, wind.smoothedSpeed / 6);

    // Rain + storm share the streak system. Slant angle grows with the
    // effective (gust-inclusive) wind: ~3° calm, ~40° in storm gusts.
    const raining = condition === 'rain' || condition === 'thunderstorm';
    this.rainVisible = raining;
    if (raining) {
      this.rainCount =
        intensity === 'heavy'
          ? MAX_RAIN
          : intensity === 'moderate'
            ? Math.round(MAX_RAIN * 0.7)
            : Math.round(MAX_RAIN * 0.42);
      const slantDeg = Math.max(2, Math.min(42, 2 + effWind * 2.4));
      this.rainWindSlant =
        ((windSign * Math.tan((slantDeg * Math.PI) / 180)) / 0.9) * (1 - phenom.hail * 0.55);
      this.rainClock = wind.rainClock;
      this.rainGustAmt = rainGust;
      this.rainHailMix = phenom.hail;
      this.rainAlpha = intensity === 'heavy' ? 1 : intensity === 'moderate' ? 0.8 : 0.55;
    }

    const snowing = condition === 'snow';
    this.snowVisible = snowing;
    if (snowing) {
      this.snowCount =
        intensity === 'heavy'
          ? MAX_SNOW
          : intensity === 'moderate'
            ? Math.round(MAX_SNOW * 0.66)
            : Math.round(MAX_SNOW * 0.4);
      this.snowClock = wind.snowFallClock;
      this.snowWindSpeed = effWind;
      this.snowGust = wind.gust;
      this.snowWindDrift = windSign * effWind * 0.35;
      this.snowAlpha = intensity === 'heavy' ? 1 : intensity === 'moderate' ? 0.9 : 0.7;
    }

    const foggy = condition === 'fog';
    this.fogVisible = foggy;
    if (foggy) {
      const windFade = 1 - Math.min(1, effWind / 16) * 0.45;
      this.fogAlpha = (intensity === 'heavy' ? 0.95 : intensity === 'moderate' ? 0.7 : 0.45) * windFade;
      this.fogClock = wind.fogClock;
      const p1 = this.shared.uPalette1;
      // Linear lerp toward white (1, 1, 1) by 0.35 with zero allocations.
      this.fogColor[0] = p1[0] + (1 - p1[0]) * 0.35;
      this.fogColor[1] = p1[1] + (1 - p1[1]) * 0.35;
      this.fogColor[2] = p1[2] + (1 - p1[2]) * 0.35;
    }

    this.dustVisible = phenom.dust > 0.02;
    if (this.dustVisible) {
      this.dustAlpha = phenom.dust * 0.55;
    }
    this.glassVisible = phenom.glass > 0.02 || phenom.frost > 0.02;

    // Automatic strikes while a UI thunderstorm is active.
    if (condition === 'thunderstorm') {
      this.autoTimer -= dt;
      if (this.autoTimer <= 0) {
        this.triggerLightning();
        const base = intensity === 'heavy' ? 2.2 : intensity === 'moderate' ? 3.8 : 5.5;
        this.autoTimer = base + Math.random() * base * 0.8;
      }
    }

    this.flashAge += dt;
    this.flashIntensity = this.envelope(this.flashAge);
    this.shared.uFlash = this.flashIntensity * 0.85;
    this.boltOpacity = Math.min(1, this.flashIntensity * 1.15);
    if (this.flashIntensity < 0.02) {
      this.boltVisible = false;
    }
  }

  private drawPoints(
    prog: ShaderProgram,
    count: number,
    posBuf: WebGLBuffer,
    attr1Name: string,
    attr1Buf: WebGLBuffer,
    attr2Name?: string,
    attr2Buf?: WebGLBuffer,
  ): void {
    const gl = this.gl;
    const l0 = prog.attrib('position');
    const l1 = prog.attrib(attr1Name);
    const l2 = attr2Name ? prog.attrib(attr2Name) : -1;
    if (l0 >= 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.enableVertexAttribArray(l0);
      gl.vertexAttribPointer(l0, 3, gl.FLOAT, false, 0, 0);
    }
    if (l1 >= 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, attr1Buf);
      gl.enableVertexAttribArray(l1);
      gl.vertexAttribPointer(l1, 1, gl.FLOAT, false, 0, 0);
    }
    if (l2 >= 0 && attr2Buf) {
      gl.bindBuffer(gl.ARRAY_BUFFER, attr2Buf);
      gl.enableVertexAttribArray(l2);
      gl.vertexAttribPointer(l2, 1, gl.FLOAT, false, 0, 0);
    }
    gl.drawArrays(gl.POINTS, 0, count);
    if (l0 >= 0) gl.disableVertexAttribArray(l0);
    if (l1 >= 0) gl.disableVertexAttribArray(l1);
    if (l2 >= 0) gl.disableVertexAttribArray(l2);
  }

  /** Renders all weather layers in exact renderOrder: fog (9), rain (10), snow & dust (11), bolt (12), glass (20). */
  public render(viewMatrix: Mat4, projectionMatrix: Mat4): void {
    const gl = this.gl;
    const s = this.shared;

    // Pass 3: fogMesh (renderOrder 9)
    if (this.fogVisible) {
      setNormalBlending(gl);
      const prog = this.fogProgram;
      prog.use();
      multiplyMat4(viewMatrix, this.fogModel, this.tmpMv);
      prog.setMat4('modelViewMatrix', this.tmpMv);
      prog.setMat4('projectionMatrix', projectionMatrix);
      prog.set1f('uAlpha', this.fogAlpha);
      prog.setColor('uColor', this.fogColor);
      prog.set1f('uFlash', s.uFlash);
      prog.setVec2('uWindOffset', s.uWindOffset);
      prog.set1f('uWindNorm', s.uWindNorm);
      prog.set1f('uFogClock', this.fogClock);
      prog.setCursor(s.uResolution, s.uMouseUv, s.uMouseVel, s.uMouseSpeed);
      drawUnitQuad(gl, this.quadBuf, prog);
    }

    // Pass 4: rain (renderOrder 10)
    if (this.rainVisible && this.rainCount > 0) {
      setNormalBlending(gl);
      const prog = this.rainProgram;
      prog.use();
      prog.setMat4('modelViewMatrix', viewMatrix);
      prog.setMat4('projectionMatrix', projectionMatrix);
      prog.set1f('uRainClock', this.rainClock);
      prog.set1f('uGustAmt', this.rainGustAmt);
      prog.set1f('uHailMix', this.rainHailMix);
      prog.set1f('uOvercast', s.uOvercast);
      prog.set1f('uWindSlant', this.rainWindSlant);
      prog.set1f('uPixelRatio', s.uPixelRatio);
      prog.set1f('uAlpha', this.rainAlpha);
      prog.setCursor(s.uResolution, s.uMouseUv, s.uMouseVel, s.uMouseSpeed);
      this.drawPoints(prog, this.rainCount, this.rainPosBuf, 'aScale', this.rainScaleBuf, 'aSpeed', this.rainSpeedBuf);
    }

    // Pass 5: snow (renderOrder 11)
    if (this.snowVisible && this.snowCount > 0) {
      setNormalBlending(gl);
      const prog = this.snowProgram;
      prog.use();
      prog.setMat4('modelViewMatrix', viewMatrix);
      prog.setMat4('projectionMatrix', projectionMatrix);
      prog.set1f('uTime', s.uTime);
      prog.set1f('uSnowClock', this.snowClock);
      prog.set1f('uWindSpeed', this.snowWindSpeed);
      prog.set1f('uGust', this.snowGust);
      prog.set1f('uWindDrift', this.snowWindDrift);
      prog.set1f('uPixelRatio', s.uPixelRatio);
      prog.set1f('uAlpha', this.snowAlpha);
      prog.setCursor(s.uResolution, s.uMouseUv, s.uMouseVel, s.uMouseSpeed);
      this.drawPoints(prog, this.snowCount, this.snowPosBuf, 'aScale', this.snowScaleBuf, 'aSeed', this.snowSeedBuf);
    }

    // Pass 6: dust (renderOrder 11)
    if (this.dustVisible) {
      setNormalBlending(gl);
      const prog = this.dustProgram;
      prog.use();
      prog.setMat4('modelViewMatrix', viewMatrix);
      prog.setMat4('projectionMatrix', projectionMatrix);
      prog.set1f('uTime', s.uTime);
      prog.set1f('uDustAlpha', this.dustAlpha);
      prog.set1f('uPixelRatio', s.uPixelRatio);
      prog.setVec2('uWindOffset', s.uWindOffset);
      this.drawPoints(prog, MAX_DUST, this.dustPosBuf, 'aSeed', this.dustSeedBuf);
    }

    // Pass 7: bolt (renderOrder 12, additive blending SRC_ALPHA / ONE, no backface culling)
    if (this.boltVisible && this.boltIndexCount > 0) {
      setAdditiveBlending(gl);
      gl.disable(gl.CULL_FACE);
      const prog = this.boltProgram;
      prog.use();
      prog.setMat4('modelViewMatrix', viewMatrix);
      prog.setMat4('projectionMatrix', projectionMatrix);
      prog.set1f('uOpacity', this.boltOpacity);

      const posLoc = prog.attrib('position');
      const colorLoc = prog.attrib('color');
      if (posLoc >= 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.boltPosBuf);
        gl.enableVertexAttribArray(posLoc);
        gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);
      }
      if (colorLoc >= 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.boltColorBuf);
        gl.enableVertexAttribArray(colorLoc);
        gl.vertexAttribPointer(colorLoc, 3, gl.FLOAT, false, 0, 0);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.boltIndexBuf);
      gl.drawElements(gl.TRIANGLES, this.boltIndexCount, gl.UNSIGNED_SHORT, 0);
      if (posLoc >= 0) gl.disableVertexAttribArray(posLoc);
      if (colorLoc >= 0) gl.disableVertexAttribArray(colorLoc);
    }

    // Pass 8: glassMesh (renderOrder 20)
    if (this.glassVisible) {
      setNormalBlending(gl);
      const prog = this.glassProgram;
      prog.use();
      multiplyMat4(viewMatrix, this.glassModel, this.tmpMv);
      prog.setMat4('modelViewMatrix', this.tmpMv);
      prog.setMat4('projectionMatrix', projectionMatrix);
      prog.set1f('uTime', s.uTime);
      prog.setVec2('uResolution', s.uResolution);
      prog.set1f('uGlassIntensity', s.uGlassIntensity);
      prog.set1f('uFrostIntensity', s.uFrostIntensity);
      prog.set1f('uOvercast', s.uOvercast);
      drawUnitQuad(gl, this.quadBuf, prog);
    }
  }

  public dispose(): void {
    const gl = this.gl;
    gl.deleteBuffer(this.rainPosBuf);
    gl.deleteBuffer(this.rainScaleBuf);
    gl.deleteBuffer(this.rainSpeedBuf);
    this.rainProgram.dispose();

    gl.deleteBuffer(this.snowPosBuf);
    gl.deleteBuffer(this.snowScaleBuf);
    gl.deleteBuffer(this.snowSeedBuf);
    this.snowProgram.dispose();

    this.fogProgram.dispose();

    gl.deleteBuffer(this.dustPosBuf);
    gl.deleteBuffer(this.dustSeedBuf);
    this.dustProgram.dispose();

    this.glassProgram.dispose();

    gl.deleteBuffer(this.boltPosBuf);
    gl.deleteBuffer(this.boltColorBuf);
    gl.deleteBuffer(this.boltIndexBuf);
    this.boltProgram.dispose();
  }
}
