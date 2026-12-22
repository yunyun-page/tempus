import { overcastFor, type WeatherCondition, type WeatherIntensity } from '../skyPalette';
import { getMoonPhase } from '../solar';
import { CLOUD_FRAGMENT_SHADER, CLOUD_VERTEX_SHADER } from './cloudShader';
import {
  ShaderProgram,
  createUnitQuadBuffer,
  drawUnitQuad,
  setNormalBlending,
  type GLContext,
} from './gl';
import {
  Vec2,
  Vec3,
  createMat4,
  createRgbColor,
  makeLookAt,
  makeModelMatrix,
  makePerspective,
  parseHexColorToLinear,
} from './math';
import { SKY_FRAGMENT_SHADER, SKY_VERTEX_SHADER } from './skyShader';
import { WeatherSystem, type PhenomenaLevels, type SharedUniforms } from './weatherSystem';
import { WindSystem } from './windSystem';

/** Per-frame state pushed from the main loop (same shape as the old 2D engine). */
export interface SkyRenderState {
  hourFloat: number;
  sunriseHour: number;
  sunsetHour: number;
  solarElevationDeg: number;
  /** Altitude to shade with (differs from real while a tick preview is active). */
  shaderSunAltitudeDeg?: number;
  sunAzimuthDeg?: number;
  isDay: boolean;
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
const NEAR = 0.1;
const FAR = 160;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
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
 * Custom WebGL2 / WebGL1 sky renderer: sky shader quad, FBM cloud quad,
 * GPU weather particles, rising fog sheet, fractal lightning and glass
 * droplets/frost. Constructed lazily by the facade after the dynamic chunk
 * loads; the CSS gradient underneath carries the first paint so there is
 * never a spinner or blank frame.
 */
export class WebGLSkyRenderer {
  private readonly gl: GLContext;
  private readonly quadBuf: WebGLBuffer;
  private readonly skyProgram: ShaderProgram;
  private readonly cloudProgram: ShaderProgram;
  private readonly weather: WeatherSystem;
  private readonly wind = new WindSystem();
  private readonly shared: SharedUniforms;

  private readonly projMatrix = createMat4();
  private readonly viewMatrix = createMat4();
  private readonly skyModel = createMat4();
  private readonly cloudModel = createMat4();

  private time = 0;
  private lastW = 0;
  private lastH = 0;
  private lastDpr = 0;
  private lastPalette0 = '';
  private lastPalette1 = '';
  private lastPalette2 = '';
  private lastPalette3 = '';
  private cloudOpacity = 0;
  private cloudShade = 0;
  private readonly phenom = {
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
  private readonly weatherPhenom: PhenomenaLevels = {
    hail: 0,
    dust: 0,
    glass: 0,
    frost: 0,
  };
  private mist = 0;
  private overcast = 0;
  private camX = 0;
  private camY = 0;
  private readonly mouseSmooth = new Vec2(0, 0);
  private readonly coarsePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  private readonly prevPointer = { x: 0, y: 0, has: false };
  private readonly mouseVelVec = new Vec2(0, 0);
  private readonly mouseUvSmooth = new Vec2(0.5, 0.5);
  private readonly tmpVel = new Vec2();
  private readonly tmpUv = new Vec2();
  private readonly sunDir = new Vec3(0, 1, 0);
  private readonly moonDir = new Vec3(0, -1, 0);

  constructor(private readonly canvas: HTMLCanvasElement) {
    const contextAttrs: WebGLContextAttributes = {
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
      stencil: false,
    };
    const gl = canvas.getContext('webgl2', contextAttrs) || canvas.getContext('webgl', contextAttrs);
    if (!gl) {
      throw new Error('WebGL context unavailable');
    }
    this.gl = gl;

    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);

    const initialDpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const seed = (Date.now() % 100000) / 1000;

    this.shared = {
      uTime: 0,
      uResolution: new Vec2(1, 1),
      uPixelRatio: initialDpr,
      uSunDirection: this.sunDir,
      uMoonDirection: this.moonDir,
      uMoonPhase: 0,
      uMoonAltitude: -20,
      uSunAltitude: 0,
      uPalette0: createRgbColor('#151825'),
      uPalette1: createRgbColor('#2d2a44'),
      uPalette2: createRgbColor('#3a3552'),
      uPalette3: createRgbColor('#564f63'),
      uCloudCover: 0,
      uOpacity: 0,
      uSunScreenDir: new Vec2(0, 1),
      uWindOffset: this.wind.windOffset,
      uWarpClock: 0,
      uWindNorm: 0,
      uCloudShade: 0,
      uStormDark: 0,
      uWhiteout: 0,
      uAurora: 0,
      uDust: 0,
      uRainbow: 0,
      uHeatHaze: 0,
      uGlassIntensity: 0,
      uFrostIntensity: 0,
      uOvercast: 0,
      uCloudSeed: new Vec2(seed, seed * 1.71),
      uMouseUv: this.mouseUvSmooth,
      uMouseVel: new Vec2(0, 0),
      uMouseSpeed: 0,
      uMouse: this.mouseSmooth,
      uFlash: 0,
      uFlashPos: new Vec2(0.7, 0.78),
      uMist: 0,
    };

    this.quadBuf = createUnitQuadBuffer(gl);
    this.skyProgram = new ShaderProgram(gl, SKY_VERTEX_SHADER, SKY_FRAGMENT_SHADER);
    this.cloudProgram = new ShaderProgram(gl, CLOUD_VERTEX_SHADER, CLOUD_FRAGMENT_SHADER);
    this.weather = new WeatherSystem(gl, this.quadBuf, this.shared);

    makeLookAt(0, 0, CAMERA_Z, 0, 0, -10, this.viewMatrix);
    this.resize(true);
  }

  private frustumHeightAt(dist: number): number {
    return 2 * Math.tan((FOV_DEG * Math.PI) / 360) * dist;
  }

  private resize(force = false): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    if (!force && w === this.lastW && h === this.lastH && dpr === this.lastDpr) return;
    this.lastW = w;
    this.lastH = h;
    this.lastDpr = dpr;

    const pixelW = Math.max(1, Math.floor(w * dpr));
    const pixelH = Math.max(1, Math.floor(h * dpr));
    this.canvas.width = pixelW;
    this.canvas.height = pixelH;
    this.gl.viewport(0, 0, pixelW, pixelH);

    const aspect = w / Math.max(h, 1);
    makePerspective(FOV_DEG, aspect, NEAR, FAR, this.projMatrix);

    this.shared.uResolution.set(w, h);
    this.shared.uPixelRatio = dpr;

    const skyH = this.frustumHeightAt(CAMERA_Z + 20);
    makeModelMatrix(0, 0, -20, skyH * aspect * 1.04, skyH * 1.04, 1, this.skyModel);

    const cloudH = this.frustumHeightAt(CAMERA_Z + 16);
    makeModelMatrix(0, 0, -16, cloudH * aspect * 1.14, cloudH * 1.14, 1, this.cloudModel);

    const fogH = this.frustumHeightAt(CAMERA_Z + 7);
    const boltH = this.frustumHeightAt(CAMERA_Z + 9);
    this.weather.setLayout(fogH * aspect, fogH, boltH * aspect, boltH);
    const glassH = this.frustumHeightAt(CAMERA_Z + 2);
    this.weather.setGlassLayout(glassH * aspect, glassH);
  }

  public render(rawDt: number, state: SkyRenderState, pointer: SkyPointer): void {
    if (document.visibilityState === 'hidden') return;
    const dt = Math.min(0.05, Math.max(0, rawDt)) || 0.016;
    this.time += dt;
    this.resize();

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
        pointer.x / Math.max(window.innerWidth, 1),
        1 - pointer.y / Math.max(window.innerHeight, 1),
      );
      this.mouseUvSmooth.lerp(this.tmpUv, 1 - Math.exp(-dt * 12));
    } else {
      this.mouseVelVec.set(0, 0);
      this.prevPointer.has = false;
    }
    const speedPx = this.mouseVelVec.length();
    const strength = Math.min(1, speedPx / 900);
    const s = this.shared;
    s.uMouseSpeed = strength;
    const inv = speedPx > 0.001 ? strength / speedPx : 0;
    s.uMouseVel.set(this.mouseVelVec.x * inv, -this.mouseVelVec.y * inv);

    // --- Parallax: ease the camera a touch toward the pointer ---
    const ndcX = pointerUsable ? this.mouseUvSmooth.x * 2 - 1 : 0;
    const ndcY = pointerUsable ? this.mouseUvSmooth.y * 2 - 1 : 0;
    const lerpK = 1 - Math.exp(-dt * 3);
    this.camX += (ndcX * 0.55 - this.camX) * lerpK;
    this.camY += (-ndcY * 0.35 - this.camY) * lerpK;
    makeLookAt(this.camX, this.camY, CAMERA_Z, this.camX * 0.3, this.camY * 0.3, -10, this.viewMatrix);
    this.mouseSmooth.set(ndcX * 0.5, -ndcY * 0.5);

    // --- Shared uniforms ---
    s.uTime = this.time;
    const shaderAlt = state.shaderSunAltitudeDeg ?? state.solarElevationDeg;
    s.uSunAltitude = shaderAlt;

    const azimuth =
      state.sunAzimuthDeg ??
      90 +
        clamp01(
          (state.hourFloat - state.sunriseHour) / Math.max(state.sunsetHour - state.sunriseHour, 0.1),
        ) *
          180;
    // Keep disc directions inside the 55° frame (true noon sun can sit
    // far above it); the altitude uniform above still drives day/dusk.
    const sunDirAlt = Math.max(-35, Math.min(24, shaderAlt));
    directionFromAzAlt(azimuth, sunDirAlt, this.sunDir);
    const moonAltitude = Math.max(-25, Math.min(62, -shaderAlt * 0.95));
    directionFromAzAlt(azimuth + 180, Math.max(-10, Math.min(24, moonAltitude)), this.moonDir);
    s.uMoonAltitude = moonAltitude;
    s.uMoonPhase = getMoonPhase(new Date());

    // Live palette (only re-parsed when a stop actually changes; zero allocations).
    const stops = state.paletteStops;
    if (stops && stops.length >= 4) {
      const p0 = stops[0];
      const p1 = stops[1];
      const p2 = stops[2];
      const p3 = stops[3];
      if (
        p0 !== this.lastPalette0 ||
        p1 !== this.lastPalette1 ||
        p2 !== this.lastPalette2 ||
        p3 !== this.lastPalette3
      ) {
        this.lastPalette0 = p0;
        this.lastPalette1 = p1;
        this.lastPalette2 = p2;
        this.lastPalette3 = p3;
        parseHexColorToLinear(p0, s.uPalette0);
        parseHexColorToLinear(p1, s.uPalette1);
        parseHexColorToLinear(p2, s.uPalette2);
        parseHexColorToLinear(p3, s.uPalette3);
      }
    }

    // Cloud cover with per-condition floors (mirrors the old 2D engine).
    const floor =
      state.condition === 'thunderstorm'
        ? 0.92
        : state.condition === 'rain'
          ? 0.78
          : state.condition === 'fog'
            ? 0.8
            : state.condition === 'cloudy'
              ? 0.62
              : state.condition === 'snow'
                ? 0.15
                : 0;
    const cover = clamp01(Math.max(state.cloudCover / 100, floor));
    s.uCloudCover = cover;
    const targetOpacity =
      clamp01(cover * 1.5) *
      (state.condition === 'fog' ? 0.25 : state.condition === 'snow' ? 0.5 : 1);
    this.cloudOpacity += (targetOpacity - this.cloudOpacity) * Math.min(1, dt * 2);
    s.uOpacity = this.cloudOpacity;

    // Central wind: smoothed speed + gusts, CPU-integrated offsets/clocks
    // shared by clouds (via uniforms) and the weather particle systems.
    const wind = this.wind.update(dt, state.windSpeedMs, state.windDirectionDeg);
    s.uWarpClock = wind.warpClock;
    s.uWindNorm = clamp01(wind.visualSpeed / (Math.pow(0.5, 0.45) * 2.75));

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
    s.uCloudShade = this.cloudShade;

    // Phenomena targets from real data (WMO/temp/wind/latitude/sun) or the
    // test-panel special preset, smoothed over ~2s for gentle crossfades.
    const sp = state.special ?? null;
    const temp = state.temperatureC;
    const latAbs = Math.abs(state.latitude ?? 0);
    const phenomK = 1 - Math.exp(-dt / 0.9);

    const tStorm =
      sp === 'storm' ? 1 : state.condition === 'thunderstorm' && wind.smoothedSpeed >= 12 ? 1 : 0;
    const tBlizzard =
      sp === 'blizzard' ? 1 : state.condition === 'snow' && wind.smoothedSpeed >= 8 ? 1 : 0;
    const tHail = sp === 'hail' ? 1 : state.wmoCode === 96 || state.wmoCode === 99 ? 0.8 : 0;
    const tAurora =
      sp === 'aurora' ? 0.85 : latAbs >= 60 && shaderAlt < -12 && cover < 0.35 ? 0.8 : 0;
    const tDust =
      sp === 'dust'
        ? 1
        : (state.condition === 'fog' && wind.smoothedSpeed >= 6) ||
            (state.condition === 'cloudy' && wind.smoothedSpeed >= 9 && (temp ?? 0) >= 15)
          ? 0.8
          : 0;
    const tRainbow =
      sp === 'rainbow' ? 0.85 : state.condition === 'rain' && shaderAlt > 5 && shaderAlt < 42 ? 0.6 : 0;
    const tHeat = sp === 'heat' ? 0.9 : (temp ?? -99) >= 33 && shaderAlt > 25 ? 0.85 : 0;
    const tFrost =
      sp === 'frost' ? 0.7 : temp !== undefined && temp <= -8 ? clamp01((-8 - temp) / 12) : 0;
    const tGlass =
      state.glassRain !== undefined
        ? state.glassRain
          ? 1
          : 0
        : state.condition === 'rain' || state.condition === 'thunderstorm'
          ? 1
          : 0;

    this.phenom.storm += (tStorm - this.phenom.storm) * phenomK;
    this.phenom.blizzard += (tBlizzard - this.phenom.blizzard) * phenomK;
    this.phenom.hail += (tHail - this.phenom.hail) * phenomK;
    this.phenom.aurora += (tAurora - this.phenom.aurora) * phenomK;
    this.phenom.dust += (tDust - this.phenom.dust) * phenomK;
    this.phenom.rainbow += (tRainbow - this.phenom.rainbow) * phenomK;
    this.phenom.heat += (tHeat - this.phenom.heat) * phenomK;
    this.phenom.frost += (tFrost - this.phenom.frost) * phenomK;
    this.phenom.glass += (tGlass - this.phenom.glass) * phenomK;

    s.uStormDark = this.phenom.storm;
    s.uWhiteout = this.phenom.blizzard;
    s.uAurora = this.phenom.aurora;
    s.uDust = this.phenom.dust;
    s.uRainbow = this.phenom.rainbow;
    s.uHeatHaze = this.phenom.heat;
    s.uGlassIntensity = this.phenom.glass;
    s.uFrostIntensity = this.phenom.frost;

    // Overcast greys the whole sky and occludes sun/moon (shared uniform).
    const overcastTarget = overcastFor(state.condition, state.intensity, state.cloudCover);
    this.overcast += (overcastTarget - this.overcast) * phenomK;
    s.uOvercast = this.overcast;
    s.uSunScreenDir.set(this.sunDir.x, Math.max(this.sunDir.y, 0) * 0.75 + 0.12);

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
    s.uMist = this.mist;

    this.weatherPhenom.hail = this.phenom.hail;
    this.weatherPhenom.dust = this.phenom.dust;
    this.weatherPhenom.glass = this.phenom.glass;
    this.weatherPhenom.frost = this.phenom.frost;
    this.weather.update(dt, state, wind, this.weatherPhenom);

    // --- Draw all 8 active passes in exact render order ---
    const gl = this.gl;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // Pass 1: skyMesh (renderOrder 0)
    gl.disable(gl.BLEND);
    {
      const prog = this.skyProgram;
      prog.use();
      prog.setMat4('modelMatrix', this.skyModel);
      prog.setMat4('viewMatrix', this.viewMatrix);
      prog.setMat4('projectionMatrix', this.projMatrix);
      prog.set3f('cameraPosition', this.camX, this.camY, CAMERA_Z);
      prog.set1f('uTime', s.uTime);
      prog.setVec2('uResolution', s.uResolution);
      prog.setVec3('uSunDirection', s.uSunDirection);
      prog.setVec3('uMoonDirection', s.uMoonDirection);
      prog.set1f('uMoonPhase', s.uMoonPhase);
      prog.set1f('uMoonAltitude', s.uMoonAltitude);
      prog.set1f('uSunAltitude', s.uSunAltitude);
      prog.setColor('uPalette0', s.uPalette0);
      prog.setColor('uPalette1', s.uPalette1);
      prog.setColor('uPalette2', s.uPalette2);
      prog.setColor('uPalette3', s.uPalette3);
      prog.set1f('uCloudCover', s.uCloudCover);
      prog.set1f('uFlash', s.uFlash);
      prog.setVec2('uFlashPos', s.uFlashPos);
      prog.set1f('uMist', s.uMist);
      prog.set1f('uStormDark', s.uStormDark);
      prog.set1f('uWhiteout', s.uWhiteout);
      prog.set1f('uAurora', s.uAurora);
      prog.set1f('uDust', s.uDust);
      prog.set1f('uRainbow', s.uRainbow);
      prog.set1f('uHeatHaze', s.uHeatHaze);
      prog.set1f('uOvercast', s.uOvercast);
      prog.setCursor(s.uResolution, s.uMouseUv, s.uMouseVel, s.uMouseSpeed);
      drawUnitQuad(gl, this.quadBuf, prog);
    }

    // Pass 2: cloudMesh (renderOrder 5)
    if (s.uOpacity > 0.001) {
      setNormalBlending(gl);
      const prog = this.cloudProgram;
      prog.use();
      prog.setMat4('modelMatrix', this.cloudModel);
      prog.setMat4('viewMatrix', this.viewMatrix);
      prog.setMat4('projectionMatrix', this.projMatrix);
      prog.set3f('cameraPosition', this.camX, this.camY, CAMERA_Z);
      prog.set1f('uTime', s.uTime);
      prog.setVec2('uResolution', s.uResolution);
      prog.set1f('uCloudCover', s.uCloudCover);
      prog.set1f('uOpacity', s.uOpacity);
      prog.set1f('uSunAltitude', s.uSunAltitude);
      prog.setVec3('uSunDirection', s.uSunDirection);
      prog.setVec3('uMoonDirection', s.uMoonDirection);
      prog.setColor('uPalette2', s.uPalette2);
      prog.setColor('uPalette3', s.uPalette3);
      prog.setVec2('uWindOffset', s.uWindOffset);
      prog.set1f('uWarpClock', s.uWarpClock);
      prog.setVec2('uMouse', s.uMouse);
      prog.set1f('uFlash', s.uFlash);
      prog.setVec2('uFlashPos', s.uFlashPos);
      prog.setCursor(s.uResolution, s.uMouseUv, s.uMouseVel, s.uMouseSpeed);
      prog.set1f('uCloudShade', s.uCloudShade);
      prog.setVec2('uCloudSeed', s.uCloudSeed);
      prog.set1f('uOvercast', s.uOvercast);
      drawUnitQuad(gl, this.quadBuf, prog);
    }

    // Passes 3..8: fog (9), rain (10), snow (11), dust (11), bolt (12), glass (20)
    this.weather.render(this.viewMatrix, this.projMatrix);
  }

  public triggerLightning(clientX?: number): void {
    this.weather.triggerLightning(clientX, this.canvas.clientWidth || window.innerWidth);
  }

  public dispose(): void {
    this.weather.dispose();
    this.skyProgram.dispose();
    this.cloudProgram.dispose();
    this.gl.deleteBuffer(this.quadBuf);
  }
}
