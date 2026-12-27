import type { ThreeSkyRenderer, SkyRenderState } from './three/skyRenderer';
import type { QualityTier } from '../utils/qualityTier';

export type { SkyRenderState };

export interface SkyCanvasEngineOptions {
  reducedMotion?: boolean;
  qualityTier?: QualityTier;
}

/**
 * Seamless facade over the Three.js sky engine. The CSS gradient + HUD
 * paint immediately (0ms); the three.js chunk loads asynchronously and the
 * canvas fades in (1s ease-out) only after its first frames render. With
 * reduced motion, no WebGL, an init failure or a lost context the facade
 * pauses or stays inert and the CSS sky remains as the silent fallback.
 */
export class SkyCanvasEngine {
  public ready = false;
  public failed = false;

  private renderer: ThreeSkyRenderer | null = null;
  private disposed = false;
  private webglSupported: boolean;
  private reducedMotion: boolean;
  private qualityTier: QualityTier;
  private initPromise: Promise<void> | null = null;
  private framesRendered = 0;
  private pointer = { x: -9999, y: -9999, active: false };

  constructor(private canvas: HTMLCanvasElement, options?: SkyCanvasEngineOptions) {
    this.reducedMotion =
      options?.reducedMotion ??
      (typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.qualityTier = options?.qualityTier ?? 'high';
    this.webglSupported = SkyCanvasEngine.hasWebGL();
    this.failed = !this.webglSupported;

    this.canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.webglSupported = false;
      this.failed = true;
      this.ready = false;
      this.framesRendered = 0;
      this.canvas.classList.remove('is-ready');
      this.renderer?.dispose();
      this.renderer = null;
      this.initPromise = null;
    });

    if (this.webglSupported && !this.reducedMotion) {
      void this.init();
    }
  }

  private static hasWebGL(): boolean {
    try {
      if (!window.WebGLRenderingContext) return false;
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!gl) return false;
      // Release the probe context immediately so it does not occupy one of
      // the browser's limited WebGL context slots.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return true;
    } catch {
      return false;
    }
  }

  private init(): Promise<void> {
    if (
      this.disposed ||
      this.failed ||
      !this.webglSupported ||
      this.reducedMotion ||
      this.renderer
    ) {
      return Promise.resolve();
    }
    if (this.initPromise) {
      return this.initPromise;
    }
    this.initPromise = (async () => {
      try {
        const mod = await import('./three/skyRenderer');
        if (this.disposed || this.failed || !this.webglSupported || this.reducedMotion) {
          return;
        }
        if (!this.renderer) {
          this.renderer = new mod.ThreeSkyRenderer(this.canvas, {
            qualityTier: this.qualityTier,
          });
        }
      } catch {
        this.failed = true;
        this.renderer = null;
      } finally {
        this.initPromise = null;
      }
    })();
    return this.initPromise;
  }

  public setReducedMotion(reduced: boolean): void {
    if (this.disposed) return;
    this.reducedMotion = reduced;
    if (reduced) {
      this.ready = false;
      this.framesRendered = 0;
      this.clearPointer();
      this.canvas.classList.remove('is-ready');
      return;
    }
    if (this.webglSupported && !this.failed && !this.renderer) {
      void this.init();
    }
  }

  /** Adjust the render pixel-ratio cap when the device quality tier changes. */
  public setQualityTier(tier: QualityTier): void {
    if (this.qualityTier === tier) return;
    this.qualityTier = tier;
    this.renderer?.setQualityTier(tier);
  }

  /** Kept for API compatibility; sizing is normally driven by ResizeObserver and viewport listeners. */
  public resize(): void {
    this.renderer?.markResizeDirty();
  }

  public setPointer(x: number, y: number, active = true): void {
    this.pointer.x = x;
    this.pointer.y = y;
    this.pointer.active = active;
  }

  public clearPointer(): void {
    this.pointer.active = false;
  }

  public triggerLightning(targetX?: number): void {
    if (this.reducedMotion || this.failed || this.disposed || !this.renderer) return;
    this.renderer.triggerLightning(targetX);
  }

  public render(rawDt: number, state: SkyRenderState): void {
    if (this.reducedMotion || this.failed || this.disposed || !this.renderer) return;
    if (document.visibilityState === 'hidden') return;
    this.renderer.render(rawDt, state, this.pointer);
    this.framesRendered += 1;
    if (!this.ready && this.framesRendered >= 3) {
      this.ready = true;
      this.canvas.classList.add('is-ready');
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.ready = false;
    this.renderer?.dispose();
    this.renderer = null;
    this.initPromise = null;
    this.canvas.classList.remove('is-ready');
  }
}
