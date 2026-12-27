import { Gl, type ShaderMaterialSpec, type Texture2D } from './gl';
import { drawObject } from './glAdapter';
import { Color, Mat4, Vec2, Vec3, frustumHeightAt, perspectiveMatrix } from './math';
import { Scene, Mesh, PlaneGeometry } from './compat';
import { overcastFor, type WeatherCondition, type WeatherIntensity } from '../skyPalette';
import { getMoonPhase } from '../solar';
import { createSkyMaterial } from './skyShader';
import { createCloudMaterial } from './cloudShader';
import { clamp01 } from './shaderCommon';
import { isCoarsePointer } from '../../utils/device';
import { createCloudNoiseLut } from './cloudNoiseLut';
import { WeatherSystem } from './weatherSystem';
import { WindSystem } from './windSystem';
import { dprCapForTier, type QualityTier } from '../../utils/qualityTier';

/** Half-resolution cloud render target scale (4× fewer cloud fragments). */
const CLOUD_RT_SCALE = 0.5;

const CLOUD_COMPOSITE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const CLOUD_COMPOSITE_FRAGMENT = /* glsl */ `
uniform sampler2D uCloudTex;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uCloudTex, vUv);
  if (c.a < 0.003) discard;
  gl_FragColor = c;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Per-frame state pushed from the main loop. */
export interface SkyRenderState {
  hourFloat: number;
  sunriseHour: number;
  sunsetHour: number;
  solarElevationDeg: number;
  shaderSunAltitudeDeg?: number;
  sunAzimuthDeg?: number;
  condition: WeatherCondition;
  intensity: WeatherIntensity;
  cloudCover: number; // 0..100
  windSpeedMs: number;
  windDirectionDeg: number;
  paletteStops?: readonly string[];
  latitude?: number;
  temperatureC?: number;
  wmoCode?: number | null;
  special?: string | null;
  glassRain?: boolean;
}

export interface SkyPointer {
  x: number;
  y: number;
  active: boolean;
}

const CAMERA_Z = 8;
const FOV_DEG = 55;

export const CLOUD_VISIBILITY_THRESHOLD = 0.003;

export interface CloudOpacityStep {
  cover: number;
  targetOpacity: number;
  opacity: number;
  visible: boolean;
}

/**
 * Steps smoothed cloud opacity toward the condition/cover target, snapping
 * completed fade-outs to zero and reporting whether the cloud quad is visible
 * above the shader's alpha discard threshold.
 */
export function stepCloudOpacity(
  currentOpacity: number,
  condition: WeatherCondition,
  cloudCover: number,
  dt: number,
): CloudOpacityStep {
  const floor =
    condition === 'thunderstorm'
      ? 0.92
      : condition === 'rain'
        ? 0.78
        : condition === 'fog'
          ? 0.8
          : condition === 'cloudy'
            ? 0.62
            : condition === 'snow'
              ? 0.15
              : 0;
  const cover = clamp01(Math.max(cloudCover / 100, floor));
  const targetOpacity =
    clamp01(cover * 1.5) *
    (condition === 'fog' ? 0.25 : condition === 'snow' ? 0.5 : 1);
  let opacity = currentOpacity + (targetOpacity - currentOpacity) * Math.min(1, Math.max(0, dt) * 2);
  if (targetOpacity === 0 && opacity < CLOUD_VISIBILITY_THRESHOLD) {
    opacity = 0;
  }
  return {
    cover,
    targetOpacity,
    opacity,
    visible: opacity >= CLOUD_VISIBILITY_THRESHOLD,
  };
}

/** Compass azimuth + elevation -> camera-space direction (camera faces south). */
function directionFromAzAlt(azimuthDeg: number, altitudeDeg: number, out: Vec3): Vec3 {
  const az = (azimuthDeg * Math.PI) / 180;
  const alt = (altitudeDeg * Math.PI) / 180;
  return out
    .set(-Math.sin(az) * Math.cos(alt), Math.sin(alt), Math.cos(az) * Math.cos(alt))
    .normalize();
}

/**
 * Raw WebGL2 sky engine: sky shader quad, FBM cloud quad, GPU weather particles,
 * rising fog sheet and fractal lightning. Constructed lazily by the facade
 * after the dynamic chunk loads; the CSS gradient underneath carries the
 * first paint so there is never a spinner or blank frame.
 */
export class SkyRenderer {
  private gl: Gl;
  private scene = new Scene();
  private cloudScene = new Scene();
  private skyMesh: Mesh;
  private skyMaterial: ShaderMaterialSpec;
  private cloudMesh: Mesh;
  private cloudMaterial: ShaderMaterialSpec;
  private cloudTarget: {
    texture: Texture2D;
    framebuffer: WebGLFramebuffer | null;
    width: number;
    height: number;
  };
  private cloudComposite: Mesh;
  private cloudCompositeMaterial: ShaderMaterialSpec;
  private cloudNoiseLut: Texture2D;
  private weather: WeatherSystem;
  private wind = new WindSystem();
  private shared: Record<string, { value: unknown }>;

  private time = 0;
  private lastW = 0;
  private lastH = 0;
  private lastDpr = 0;
  private pendingW = 0;
  private pendingH = 0;
  private pendingDpr = 0;
  private resizeDirty = false;
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;
  private dprMediaQuery: MediaQueryList | null = null;
  private onWindowResize: (() => void) | null = null;
  private onDprChange: (() => void) | null = null;
  private paletteKey = '';
  private cloudOpacity = 0;
  private cloudShade = 0;
  private phenom = {
    storm: 0,
    blizzard: 0,
    hail: 0,
    aurora: 0,
    dust: 0,
    rainbow: 0,
    heat: 0,
    frost: 0,
    glass: 0,
  };
  private mist = 0;
  private overcast = 0;
  private camX = 0;
  private camY = 0;
  private mouseSmooth = new Vec2(0, 0);
  private coarsePointer = isCoarsePointer();
  private prevPointer = { x: 0, y: 0, has: false };
  private mouseVelVec = new Vec2(0, 0);
  private mouseUvSmooth = new Vec2(0.5, 0.5);
  private tmpVel = new Vec2();
  private tmpUv = new Vec2();
  private sunDir = new Vec3(0, 1, 0);
  private moonDir = new Vec3(0, -1, 0);
  private moonDate = new Date();
  private dprCap: number;

  private viewMat = new Mat4();
  private projMat = new Mat4();
  private modelMat = new Mat4();
  private mvMat = new Mat4();
  private worldMat = new Mat4();

  constructor(
    private canvas: HTMLCanvasElement,
    options?: { qualityTier?: QualityTier },
  ) {
    this.dprCap = dprCapForTier(options?.qualityTier ?? 'high');
    this.gl = new Gl(canvas);

    this.shared = {
      uTime: { value: 0 },
      uResolution: { value: new Vec2(1, 1) },
      uPixelRatio: { value: this.clampedDpr() },
      uSunDirection: { value: this.sunDir },
      uMoonDirection: { value: this.moonDir },
      uMoonPhase: { value: 0 },
      uMoonAltitude: { value: -20 },
      uSunAltitude: { value: 0 },
      uPalette0: { value: new Color('#151825') },
      uPalette1: { value: new Color('#2d2a44') },
      uPalette2: { value: new Color('#3a3552') },
      uPalette3: { value: new Color('#564f63') },
      uCloudCover: { value: 0 },
      uOpacity: { value: 0 },
      uWindOffset: { value: this.wind.windOffset },
      uWarpClock: { value: 0 },
      uWindNorm: { value: 0 },
      uCloudShade: { value: 0 },
      uStormDark: { value: 0 },
      uWhiteout: { value: 0 },
      uAurora: { value: 0 },
      uDust: { value: 0 },
      uRainbow: { value: 0 },
      uHeatHaze: { value: 0 },
      uGlassIntensity: { value: 0 },
      uFrostIntensity: { value: 0 },
      uOvercast: { value: 0 },
      uCloudSeed: {
        value: new Vec2(
          (Date.now() % 100000) / 1000,
          ((Date.now() % 100000) / 1000) * 1.71,
        ),
      },
      uMouseUv: { value: this.mouseUvSmooth },
      uMouseVel: { value: new Vec2(0, 0) },
      uMouseSpeed: { value: 0 },
      uMouse: { value: this.mouseSmooth },
      uFlash: { value: 0 },
      uFlashPos: { value: new Vec2(0.7, 0.78) },
      uMist: { value: 0 },
    };

    this.skyMaterial = createSkyMaterial(this.shared);
    this.skyMesh = new Mesh(new PlaneGeometry(2, 2), this.skyMaterial);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.position.z = -20;
    this.skyMesh.renderOrder = 0;
    this.scene.add(this.skyMesh);

    this.cloudNoiseLut = createCloudNoiseLut(this.gl);
    this.cloudMaterial = createCloudMaterial(this.shared, this.cloudNoiseLut);
    this.cloudMesh = new Mesh(new PlaneGeometry(2, 2), this.cloudMaterial);
    this.cloudMesh.frustumCulled = false;
    this.cloudMesh.position.z = -16;
    this.cloudMesh.visible = false;
    this.cloudScene.add(this.cloudMesh);

    // The cloud deck renders into a half-resolution target (4x fewer
    // fragments) and is upsampled by a screen-space composite quad.
    const g = this.gl.gl;
    const rtTex = this.gl.createTexture2D(1, 1, null);
    g.bindTexture(g.TEXTURE_2D, rtTex);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
    const fbo = g.createFramebuffer();
    g.bindFramebuffer(g.FRAMEBUFFER, fbo);
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, rtTex, 0);
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    this.cloudTarget = {
      texture: { glTexture: rtTex, width: 1, height: 1 },
      framebuffer: fbo,
      width: 1,
      height: 1,
    };

    this.cloudCompositeMaterial = {
      vertexShader: CLOUD_COMPOSITE_VERTEX,
      fragmentShader: CLOUD_COMPOSITE_FRAGMENT,
      uniforms: { uCloudTex: { value: this.cloudTarget.texture } },
      transparent: true,
      blending: 'normal',
      side: 'front',
    };
    this.cloudComposite = new Mesh(new PlaneGeometry(2, 2), this.cloudCompositeMaterial);
    this.cloudComposite.frustumCulled = false;
    this.cloudComposite.renderOrder = 5;
    this.cloudComposite.visible = false;
    this.scene.add(this.cloudComposite);

    this.weather = new WeatherSystem(this.scene, this.shared);

    this.pendingW = this.canvas.clientWidth || window.innerWidth;
    this.pendingH = this.canvas.clientHeight || window.innerHeight;
    this.pendingDpr = this.clampedDpr();
    this.applyResize(true);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver((entries) => {
        if (this.disposed) return;
        const entry = entries[entries.length - 1];
        if (!entry) return;
        const w = entry.contentRect.width || window.innerWidth;
        const h = entry.contentRect.height || window.innerHeight;
        this.queueResize(w, h, this.clampedDpr());
      });
      this.resizeObserver.observe(this.canvas);
    }

    this.onWindowResize = () => {
      this.measureAndQueueResize();
    };
    window.addEventListener('resize', this.onWindowResize, { passive: true });
    this.bindDprListener();
  }

  private clampedDpr(): number {
    return Math.min(window.devicePixelRatio || 1, this.dprCap);
  }

  public setQualityTier(tier: QualityTier): void {
    const nextCap = dprCapForTier(tier);
    if (nextCap === this.dprCap) return;
    this.dprCap = nextCap;
    this.markResizeDirty();
  }

  private frustumHeightAt(dist: number): number {
    return frustumHeightAt(FOV_DEG, dist);
  }

  private queueResize(w: number, h: number, dpr: number): void {
    this.pendingW = w;
    this.pendingH = h;
    this.pendingDpr = dpr;
    if (w !== this.lastW || h !== this.lastH || dpr !== this.lastDpr) {
      this.resizeDirty = true;
    }
  }

  private measureAndQueueResize(): void {
    if (this.disposed) return;
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.queueResize(w, h, this.clampedDpr());
  }

  private bindDprListener(): void {
    if (this.disposed || typeof window.matchMedia !== 'function') return;
    this.unbindDprListener();
    const rawDpr = window.devicePixelRatio || 1;
    const mql = window.matchMedia(`(resolution: ${rawDpr}dppx)`);
    if (!mql) return;
    const onChange = () => {
      if (this.disposed) return;
      const nextDpr = this.clampedDpr();
      this.pendingDpr = nextDpr;
      if (nextDpr !== this.lastDpr) {
        this.resizeDirty = true;
      }
      this.bindDprListener();
    };
    this.dprMediaQuery = mql;
    this.onDprChange = onChange;
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
    } else if (typeof mql.addListener === 'function') {
      mql.addListener(onChange);
    }
  }

  private unbindDprListener(): void {
    if (!this.dprMediaQuery || !this.onDprChange) return;
    if (typeof this.dprMediaQuery.removeEventListener === 'function') {
      this.dprMediaQuery.removeEventListener('change', this.onDprChange);
    } else if (typeof this.dprMediaQuery.removeListener === 'function') {
      this.dprMediaQuery.removeListener(this.onDprChange);
    }
    this.dprMediaQuery = null;
    this.onDprChange = null;
  }

  public markResizeDirty(): void {
    if (this.disposed) return;
    this.pendingW = this.canvas.clientWidth || window.innerWidth;
    this.pendingH = this.canvas.clientHeight || window.innerHeight;
    this.pendingDpr = this.clampedDpr();
    this.resizeDirty = true;
  }

  private applyResize(force = false): void {
    const w = this.pendingW;
    const h = this.pendingH;
    const dpr = this.pendingDpr;
    this.resizeDirty = false;
    if (!force && w === this.lastW && h === this.lastH && dpr === this.lastDpr) return;
    this.lastW = w;
    this.lastH = h;
    this.lastDpr = dpr;

    const g = this.gl.gl;
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    g.viewport(0, 0, this.canvas.width, this.canvas.height);

    const rtW = Math.max(1, Math.round(w * dpr * CLOUD_RT_SCALE));
    const rtH = Math.max(1, Math.round(h * dpr * CLOUD_RT_SCALE));
    const rtTex = this.gl.createTexture2D(rtW, rtH, null);
    g.bindTexture(g.TEXTURE_2D, rtTex);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
    this.gl.deleteTexture(this.cloudTarget.texture.glTexture);
    this.cloudTarget.texture.glTexture = rtTex;
    this.cloudTarget.texture.width = rtW;
    this.cloudTarget.texture.height = rtH;
    this.cloudTarget.width = rtW;
    this.cloudTarget.height = rtH;
    g.bindFramebuffer(g.FRAMEBUFFER, this.cloudTarget.framebuffer);
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, rtTex, 0);
    g.bindFramebuffer(g.FRAMEBUFFER, null);

    const aspect = w / Math.max(h, 1);
    this.projMat = perspectiveMatrix(FOV_DEG, aspect, 0.1, 160);

    (this.shared.uResolution.value as Vec2).set(w, h);
    this.shared.uPixelRatio.value = dpr;

    const skyH = this.frustumHeightAt(CAMERA_Z + 20);
    this.skyMesh.scale.set((skyH * aspect * 1.04) / 2, (skyH * 1.04) / 2, 1);
    const cloudH = this.frustumHeightAt(CAMERA_Z + 16);
    this.cloudMesh.scale.set((cloudH * aspect * 1.14) / 2, (cloudH * 1.14) / 2, 1);

    const fogH = this.frustumHeightAt(CAMERA_Z + 7);
    const boltH = this.frustumHeightAt(CAMERA_Z + 9);
    this.weather.setLayout(fogH * aspect, fogH, boltH * aspect, boltH);
  }

  /** Builds per-frame camera matrices (eye -> target lookAt, same as three.js). */
  private cameraMats(): { view: Float32Array; proj: Float32Array; cx: number; cy: number; cz: number } {
    const eyeX = this.camX;
    const eyeY = this.camY;
    const eyeZ = CAMERA_Z;
    this.worldMat.lookAt(eyeX, eyeY, eyeZ, this.camX * 0.3, this.camY * 0.3, -10);
    this.worldMat.setPosition(eyeX, eyeY, eyeZ);
    this.viewMat.copy(this.worldMat).invert();
    return {
      view: Float32Array.from(this.viewMat.elements),
      proj: Float32Array.from(this.projMat.elements),
      cx: eyeX,
      cy: eyeY,
      cz: eyeZ,
    };
  }

  private modelMats(mesh: Mesh): {
    model: Float32Array;
    modelView: Float32Array;
  } {
    const sx = mesh.scale.x;
    const sy = mesh.scale.y;
    const sz = mesh.scale.z;
    const tx = mesh.position.x;
    const ty = mesh.position.y;
    const tz = mesh.position.z;
    const model = new Float32Array([
      sx, 0, 0, 0,
      0, sy, 0, 0,
      0, 0, sz, 0,
      tx, ty, tz, 1,
    ]);
    this.modelMat.elements.set([
      sx, 0, 0, 0,
      0, sy, 0, 0,
      0, 0, sz, 0,
      tx, ty, tz, 1,
    ]);
    this.mvMat.multiplyMatrices(this.viewMat, this.modelMat);
    return { model, modelView: Float32Array.from(this.mvMat.elements) };
  }

  private drawWith(mesh: Mesh, material: ShaderMaterialSpec, matsView: Float32Array, matsProj: Float32Array, cx: number, cy: number, cz: number, screen: boolean): void {
    const m = this.modelMats(mesh);
    drawObject(this.gl, mesh, material, {
      model: m.model,
      modelView: m.modelView,
      view: matsView,
      proj: matsProj,
      cameraX: cx,
      cameraY: cy,
      cameraZ: cz,
    }, screen);
  }

  private curVp = '';
  private setVp(x: number, y: number, w: number, h: number): void {
    const key = `${x},${y},${w},${h}`;
    if (this.curVp === key) return;
    this.curVp = key;
    this.gl.gl.viewport(x, y, w, h);
  }

  public render(rawDt: number, state: SkyRenderState, pointer: SkyPointer): void {
    if (document.visibilityState === 'hidden') return;
    const dt = Math.min(0.05, Math.max(0, rawDt)) || 0.016;
    this.time += dt;
    if (this.resizeDirty) {
      this.applyResize();
    }

    // --- Cursor velocity tracking (fine pointers only; touch/reduced
    // environments never feed refraction or particle interference) ---
    const pointerUsable = pointer.active && !this.coarsePointer;
    if (pointerUsable) {
      if (this.prevPointer.has) {
        const instX = (pointer.x - this.prevPointer.x) / dt;
        const instY = (pointer.y - this.prevPointer.y) / dt;
        if (Math.hypot(instX, instY) > 1) {
          this.tmpVel.set(instX, instY);
          this.mouseVelVec.lerp(this.tmpVel, 1 - Math.exp(-dt * 18));
        } else {
          // Stopped: exponential decay (~0.90/frame at 60fps) to zero.
          this.mouseVelVec.multiplyScalar(Math.exp(-dt * 6.3));
        }
      }
      this.prevPointer.x = pointer.x;
      this.prevPointer.y = pointer.y;
      this.prevPointer.has = true;
      this.tmpUv.set(
        pointer.x / Math.max(this.lastW, 1),
        1 - pointer.y / Math.max(this.lastH, 1),
      );
      this.mouseUvSmooth.lerp(this.tmpUv, 1 - Math.exp(-dt * 12));
    } else {
      this.mouseVelVec.set(0, 0);
      this.prevPointer.has = false;
    }
    const speedPx = this.mouseVelVec.length();
    const strength = Math.min(1, speedPx / 900);
    const uniformsEarly = this.shared;
    uniformsEarly.uMouseSpeed.value = strength;
    const inv = speedPx > 0.001 ? strength / speedPx : 0;
    (uniformsEarly.uMouseVel.value as Vec2).set(
      this.mouseVelVec.x * inv,
      -this.mouseVelVec.y * inv,
    );

    // --- Parallax: ease the camera a touch toward the pointer ---
    const ndcX = pointerUsable ? this.mouseUvSmooth.x * 2 - 1 : 0;
    const ndcY = pointerUsable ? this.mouseUvSmooth.y * 2 - 1 : 0;
    const lerpK = 1 - Math.exp(-dt * 3);
    this.camX += (ndcX * 0.55 - this.camX) * lerpK;
    this.camY += (-ndcY * 0.35 - this.camY) * lerpK;
    this.mouseSmooth.set(ndcX * 0.5, -ndcY * 0.5);

    const cam = this.cameraMats();

    // --- Shared uniforms ---
    const uniforms = this.shared;
    uniforms.uTime.value = this.time;
    const shaderAlt = state.shaderSunAltitudeDeg ?? state.solarElevationDeg;
    uniforms.uSunAltitude.value = shaderAlt;

    const azimuth =
      state.sunAzimuthDeg ?? 90 + clamp01((state.hourFloat - state.sunriseHour) / Math.max(state.sunsetHour - state.sunriseHour, 0.1)) * 180;
    // Keep disc directions inside the 55° frame (true noon sun can sit
    // far above it); the altitude uniform above still drives day/dusk.
    const sunDirAlt = Math.max(-35, Math.min(24, shaderAlt));
    directionFromAzAlt(azimuth, sunDirAlt, this.sunDir);
    const moonAltitude = Math.max(-25, Math.min(62, -shaderAlt * 0.95));
    directionFromAzAlt(azimuth + 180, Math.max(-10, Math.min(24, moonAltitude)), this.moonDir);
    uniforms.uMoonAltitude.value = moonAltitude;
    this.moonDate.setTime(Date.now());
    uniforms.uMoonPhase.value = getMoonPhase(this.moonDate);

    // Live palette (only re-parsed when a stop actually changes).
    if (state.paletteStops && state.paletteStops.length >= 4) {
      const key = state.paletteStops.slice(0, 4).join(',');
      if (key !== this.paletteKey) {
        this.paletteKey = key;
        for (let i = 0; i < 4; i++) {
          (uniforms[`uPalette${i}`].value as Color).set(state.paletteStops[i]);
        }
      }
    }

    // Cloud cover with per-condition floors.
    const cloud = stepCloudOpacity(this.cloudOpacity, state.condition, state.cloudCover, dt);
    const cover = cloud.cover;
    uniforms.uCloudCover.value = cover;
    this.cloudOpacity = cloud.opacity;
    uniforms.uOpacity.value = this.cloudOpacity;
    this.cloudMesh.visible = cloud.visible;
    this.cloudComposite.visible = cloud.visible;

    // Central wind: smoothed speed + gusts, CPU-integrated offsets/clocks
    // shared by clouds (via uniforms) and the weather particle systems.
    const wind = this.wind.update(dt, state.windSpeedMs, state.windDirectionDeg);
    uniforms.uWarpClock.value = wind.warpClock;
    uniforms.uWindNorm.value = clamp01(wind.visualSpeed / (Math.pow(0.5, 0.45) * 2.75));

    // Heavy rain/storm banks darken their undersides.
    const shadeTarget =
      state.condition === 'thunderstorm'
        ? 0.45
        : state.condition === 'rain'
          ? 0.3
          : state.condition === 'fog'
            ? 0.18
            : state.condition === 'snow'
              ? 0.12
              : 0;
    this.cloudShade += (shadeTarget - this.cloudShade) * Math.min(1, dt * 1.5);
    uniforms.uCloudShade.value = this.cloudShade;

    // Phenomena targets from real data (WMO/temp/wind/latitude/sun) or the
    // test-panel special preset, smoothed over ~2s for gentle crossfades.
    const sp = state.special ?? null;
    const temp = state.temperatureC;
    const latAbs = Math.abs(state.latitude ?? 0);
    const phenomK = 1 - Math.exp(-dt / 0.9);
    const step = (key: keyof typeof this.phenom, target: number) => {
      this.phenom[key] += (target - this.phenom[key]) * phenomK;
    };
    step(
      'storm',
      sp === 'storm' ? 1 : state.condition === 'thunderstorm' && wind.smoothedSpeed >= 12 ? 1 : 0,
    );
    step(
      'blizzard',
      sp === 'blizzard' ? 1 : state.condition === 'snow' && wind.smoothedSpeed >= 8 ? 1 : 0,
    );
    step('hail', sp === 'hail' ? 1 : state.wmoCode === 96 || state.wmoCode === 99 ? 0.8 : 0);
    step(
      'aurora',
      sp === 'aurora'
        ? 0.85
        : latAbs >= 60 && shaderAlt < -12 && cover < 0.35
          ? 0.8
          : 0,
    );
    step(
      'dust',
      sp === 'dust'
        ? 1
        : (state.condition === 'fog' && wind.smoothedSpeed >= 6) ||
            (state.condition === 'cloudy' && wind.smoothedSpeed >= 9 && (temp ?? 0) >= 15)
          ? 0.8
          : 0,
    );
    step(
      'rainbow',
      sp === 'rainbow'
        ? 0.85
        : state.condition === 'rain' && shaderAlt > 5 && shaderAlt < 42
          ? 0.6
          : 0,
    );
    step('heat', sp === 'heat' ? 0.9 : (temp ?? -99) >= 33 && shaderAlt > 25 ? 0.85 : 0);
    step('frost', sp === 'frost' ? 0.7 : temp !== undefined && temp <= -8 ? clamp01((-8 - temp) / 12) : 0);
    step(
      'glass',
      state.glassRain !== undefined
        ? state.glassRain
          ? 1
          : 0
        : state.condition === 'rain' || state.condition === 'thunderstorm'
          ? 1
          : 0,
    );
    uniforms.uStormDark.value = this.phenom.storm;
    uniforms.uWhiteout.value = this.phenom.blizzard;
    uniforms.uAurora.value = this.phenom.aurora;
    uniforms.uDust.value = this.phenom.dust;
    uniforms.uRainbow.value = this.phenom.rainbow;
    uniforms.uHeatHaze.value = this.phenom.heat;
    uniforms.uGlassIntensity.value = this.phenom.glass;
    uniforms.uFrostIntensity.value = this.phenom.frost;
    // Overcast greys the whole sky and occludes sun/moon (shared uniform).
    const overcastTarget = overcastFor(state.condition, state.intensity, state.cloudCover);
    this.overcast += (overcastTarget - this.overcast) * phenomK;
    uniforms.uOvercast.value = this.overcast;

    // Horizon mist for heavy rain, lighter for storms/snow; phenomena
    // (storm banks, dust haze, blizzard whiteout) raise it further.
    const mistTarget = Math.max(
      state.condition === 'rain' && state.intensity === 'heavy'
        ? 0.7
        : state.condition === 'thunderstorm'
          ? state.intensity === 'heavy'
            ? 0.65
            : 0.4
          : state.condition === 'fog'
            ? state.intensity === 'heavy'
              ? 0.5
              : 0.35
            : state.condition === 'snow'
              ? 0.15
              : 0,
      this.phenom.storm * 0.65,
      this.phenom.dust * 0.5,
      this.phenom.blizzard * 0.35,
    );
    this.mist += (mistTarget - this.mist) * Math.min(1, dt * 1.5);
    uniforms.uMist.value = this.mist;

    this.weather.update(dt, state, wind, {
      hail: this.phenom.hail,
      dust: this.phenom.dust,
      glass: this.phenom.glass,
      frost: this.phenom.frost,
    });

    const g = this.gl.gl;
    if (cloud.visible) {
      g.bindFramebuffer(g.FRAMEBUFFER, this.cloudTarget.framebuffer);
      this.setVp(0, 0, this.cloudTarget.width, this.cloudTarget.height);
      g.clearColor(0, 0, 0, 0);
      g.clear(g.COLOR_BUFFER_BIT);
      this.drawWith(this.cloudMesh, this.cloudMaterial, cam.view, cam.proj, cam.cx, cam.cy, cam.cz, false);
      g.bindFramebuffer(g.FRAMEBUFFER, null);
      this.setVp(0, 0, this.canvas.width, this.canvas.height);
    } else {
      this.setVp(0, 0, this.canvas.width, this.canvas.height);
    }
    this.drawWith(this.skyMesh, this.skyMaterial, cam.view, cam.proj, cam.cx, cam.cy, cam.cz, true);
    if (this.cloudComposite.visible) {
      this.drawWith(this.cloudComposite, this.cloudCompositeMaterial, cam.view, cam.proj, cam.cx, cam.cy, cam.cz, true);
    }
    this.weather.drawAll(this.gl, cam.view, cam.proj, cam.cx, cam.cy, cam.cz, true);
  }

  public triggerLightning(clientX?: number): void {
    this.weather.triggerLightning(clientX, this.lastW || window.innerWidth);
  }

  public dispose(): void {
    this.disposed = true;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.onWindowResize) {
      window.removeEventListener('resize', this.onWindowResize);
      this.onWindowResize = null;
    }
    this.unbindDprListener();
    this.weather.dispose();
    this.gl.deleteTexture(this.cloudNoiseLut.glTexture);
    this.gl.deleteTexture(this.cloudTarget.texture.glTexture);
    if (this.cloudTarget.framebuffer) this.gl.gl.deleteFramebuffer(this.cloudTarget.framebuffer);
  }
}
