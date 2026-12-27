import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Vector2, WebGLRendererParameters } from 'three';

const { mockRendererCalls, mockRendererInstances, MockWebGLRenderer } = vi.hoisted(() => {
  const calls: WebGLRendererParameters[] = [];
  const instances: Array<{
    autoClear: boolean;
    toneMapping: number;
    setPixelRatio: ReturnType<typeof vi.fn>;
    setSize: ReturnType<typeof vi.fn>;
    setRenderTarget: ReturnType<typeof vi.fn>;
    setClearColor: ReturnType<typeof vi.fn>;
    clear: ReturnType<typeof vi.fn>;
    render: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  }> = [];

  class HoistedMockWebGLRenderer {
    public autoClear = true;
    public toneMapping = 0;
    public setPixelRatio = vi.fn();
    public setSize = vi.fn();
    public setRenderTarget = vi.fn();
    public setClearColor = vi.fn();
    public clear = vi.fn();
    public render = vi.fn();
    public dispose = vi.fn();

    constructor(parameters: WebGLRendererParameters = {}) {
      calls.push(parameters);
      instances.push(this);
    }
  }

  return {
    mockRendererCalls: calls,
    mockRendererInstances: instances,
    MockWebGLRenderer: HoistedMockWebGLRenderer,
  };
});

vi.mock('three', async () => {
  const actual = await vi.importActual<typeof import('three')>('three');
  return {
    ...actual,
    WebGLRenderer: MockWebGLRenderer,
  };
});

import { ThreeSkyRenderer, type SkyRenderState } from '../three/skyRenderer';
import { SkyCanvasEngine } from '../skyCanvas';

const BASE_STATE: SkyRenderState = {
  hourFloat: 12,
  sunriseHour: 6,
  sunsetHour: 18,
  solarElevationDeg: 45,
  condition: 'clear',
  intensity: 'light',
  cloudCover: 10,
  windSpeedMs: 3,
  windDirectionDeg: 180,
};

interface MockMediaQueryList {
  media: string;
  matches: boolean;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  listeners: Set<() => void>;
}

interface MockResizeObserverInstance {
  callback: ResizeObserverCallback;
  observe: ReturnType<typeof vi.fn>;
  unobserve: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

function createTestEnv(options: {
  canvasW?: number;
  canvasH?: number;
  windowW?: number;
  windowH?: number;
  dpr?: number;
  withResizeObserver?: boolean;
  withMatchMedia?: boolean;
} = {}) {
  let canvasW = options.canvasW ?? 1280;
  let canvasH = options.canvasH ?? 720;
  let windowW = options.windowW ?? 1280;
  let windowH = options.windowH ?? 720;
  let dpr = options.dpr ?? 1.5;

  const clientWidthSpy = vi.fn(() => canvasW);
  const clientHeightSpy = vi.fn(() => canvasH);
  const innerWidthSpy = vi.fn(() => windowW);
  const innerHeightSpy = vi.fn(() => windowH);

  const canvasListeners = new Map<string, Set<EventListener>>();
  const canvas = {
    classList: {
      add: vi.fn(),
      remove: vi.fn(),
    },
    addEventListener: vi.fn((type: string, fn: EventListener) => {
      if (!canvasListeners.has(type)) canvasListeners.set(type, new Set());
      canvasListeners.get(type)!.add(fn);
    }),
    get clientWidth() {
      return clientWidthSpy();
    },
    get clientHeight() {
      return clientHeightSpy();
    },
  } as unknown as HTMLCanvasElement;

  const windowListeners = new Map<string, Set<() => void>>();
  const addWindowListenerSpy = vi.fn(
    (type: string, fn: () => void, _opts?: AddEventListenerOptions) => {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type)!.add(fn);
    },
  );
  const removeWindowListenerSpy = vi.fn((type: string, fn: () => void) => {
    windowListeners.get(type)?.delete(fn);
  });

  const mediaQueries: MockMediaQueryList[] = [];
  const matchMediaSpy = vi.fn((query: string): MockMediaQueryList => {
    const listeners = new Set<() => void>();
    const mql: MockMediaQueryList = {
      media: query,
      matches: query.includes('resolution:'),
      listeners,
      addEventListener: vi.fn((_event: string, fn: () => void) => {
        listeners.add(fn);
      }),
      removeEventListener: vi.fn((_event: string, fn: () => void) => {
        listeners.delete(fn);
      }),
    };
    mediaQueries.push(mql);
    return mql;
  });

  const mockWindow: Record<string, unknown> = {
    addEventListener: addWindowListenerSpy,
    removeEventListener: removeWindowListenerSpy,
    WebGLRenderingContext: function MockWebGLRenderingContext() {},
  };
  Object.defineProperties(mockWindow, {
    innerWidth: { get: () => innerWidthSpy(), configurable: true },
    innerHeight: { get: () => innerHeightSpy(), configurable: true },
    devicePixelRatio: { get: () => dpr, configurable: true },
  });
  if (options.withMatchMedia !== false) {
    mockWindow.matchMedia = matchMediaSpy;
  }

  const resizeObservers: MockResizeObserverInstance[] = [];
  class MockResizeObserver {
    public observe = vi.fn();
    public unobserve = vi.fn();
    public disconnect = vi.fn();
    public callback: ResizeObserverCallback;

    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
      resizeObservers.push(this);
    }
  }

  vi.stubGlobal('window', mockWindow);
  vi.stubGlobal('document', {
    visibilityState: 'visible',
    createElement: vi.fn(() => ({
      getContext: vi.fn(() => ({
        getExtension: vi.fn(() => ({ loseContext: vi.fn() })),
      })),
    })),
  });
  if (options.withResizeObserver !== false) {
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
  } else {
    vi.stubGlobal('ResizeObserver', undefined);
  }

  return {
    canvas,
    spies: {
      clientWidthSpy,
      clientHeightSpy,
      innerWidthSpy,
      innerHeightSpy,
      addWindowListenerSpy,
      removeWindowListenerSpy,
      matchMediaSpy,
    },
    resizeObservers,
    mediaQueries,
    setCanvasSize(w: number, h: number) {
      canvasW = w;
      canvasH = h;
    },
    setWindowSize(w: number, h: number) {
      windowW = w;
      windowH = h;
    },
    setDpr(nextDpr: number) {
      dpr = nextDpr;
    },
    resetLayoutReadSpies() {
      clientWidthSpy.mockClear();
      clientHeightSpy.mockClear();
      innerWidthSpy.mockClear();
      innerHeightSpy.mockClear();
    },
    triggerResizeObserver(width: number, height: number) {
      const observer = resizeObservers[resizeObservers.length - 1];
      if (!observer) throw new Error('No ResizeObserver instance');
      observer.callback(
        [{ contentRect: { width, height } } as ResizeObserverEntry],
        observer as unknown as ResizeObserver,
      );
    },
    dispatchWindowResize() {
      for (const fn of [...(windowListeners.get('resize') ?? [])]) {
        fn();
      }
    },
    triggerDprChange(nextDpr: number) {
      dpr = nextDpr;
      const dprQueries = mediaQueries.filter((m) => m.media.includes('resolution:'));
      const latest = dprQueries[dprQueries.length - 1];
      if (!latest) throw new Error('No resolution MediaQueryList registered');
      for (const fn of [...latest.listeners]) {
        fn();
      }
    },
  };
}

function getSharedUniforms(renderer: ThreeSkyRenderer): Record<string, { value: unknown }> {
  return (renderer as unknown as { shared: Record<string, { value: unknown }> }).shared;
}

describe('ThreeSkyRenderer WebGLRenderer configuration', () => {
  beforeEach(() => {
    mockRendererCalls.length = 0;
    mockRendererInstances.length = 0;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('disables antialias, alpha, depth, stencil, and autoClear while using default powerPreference', () => {
    const env = createTestEnv({ canvasW: 1920, canvasH: 1080, dpr: 1.75 });
    const skyRenderer = new ThreeSkyRenderer(env.canvas);

    expect(mockRendererCalls).toHaveLength(1);
    const [options] = mockRendererCalls;
    expect(options).toEqual({
      canvas: env.canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'default',
    });

    expect(mockRendererInstances).toHaveLength(1);
    const [rendererInstance] = mockRendererInstances;
    expect(rendererInstance.autoClear).toBe(false);

    skyRenderer.dispose();
    expect(rendererInstance.dispose).toHaveBeenCalledTimes(1);
  });
});

describe('ThreeSkyRenderer viewport size caching', () => {
  beforeEach(() => {
    mockRendererCalls.length = 0;
    mockRendererInstances.length = 0;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('performs zero DOM layout reads during steady-state render() frames and triggerLightning()', () => {
    const env = createTestEnv({ canvasW: 1280, canvasH: 720, dpr: 1.5 });
    const sky = new ThreeSkyRenderer(env.canvas);
    const gl = mockRendererInstances[0];

    expect(gl.setSize).toHaveBeenCalledTimes(1);
    expect(gl.setSize).toHaveBeenCalledWith(1280, 720, false);
    expect(gl.setPixelRatio).toHaveBeenLastCalledWith(1.5);
    expect((getSharedUniforms(sky).uResolution.value as Vector2).toArray()).toEqual([1280, 720]);

    env.resetLayoutReadSpies();
    gl.setSize.mockClear();
    gl.setPixelRatio.mockClear();

    for (let i = 0; i < 10; i++) {
      sky.render(0.016, BASE_STATE, { x: 200 + i * 25, y: 150 + i * 10, active: true });
    }

    expect(env.spies.clientWidthSpy).not.toHaveBeenCalled();
    expect(env.spies.clientHeightSpy).not.toHaveBeenCalled();
    expect(env.spies.innerWidthSpy).not.toHaveBeenCalled();
    expect(env.spies.innerHeightSpy).not.toHaveBeenCalled();
    expect(gl.setSize).not.toHaveBeenCalled();
    expect(gl.setPixelRatio).not.toHaveBeenCalled();
    // Each frame renders the cloud layer to the half-res target and then composites the scene.
    expect(gl.render).toHaveBeenCalledTimes(20);
    expect(gl.setRenderTarget).toHaveBeenCalledWith(null);

    sky.triggerLightning(640);
    expect(env.spies.clientWidthSpy).not.toHaveBeenCalled();
    expect(env.spies.innerWidthSpy).not.toHaveBeenCalled();

    sky.dispose();
  });

  it('defers ResizeObserver updates until the next render() and updates setSize and uResolution once', () => {
    const env = createTestEnv({ canvasW: 1280, canvasH: 720, dpr: 1 });
    const sky = new ThreeSkyRenderer(env.canvas);
    const gl = mockRendererInstances[0];

    expect(env.resizeObservers).toHaveLength(1);
    expect(env.resizeObservers[0].observe).toHaveBeenCalledWith(env.canvas);

    gl.setSize.mockClear();
    gl.setPixelRatio.mockClear();
    env.resetLayoutReadSpies();

    env.triggerResizeObserver(1920, 1080);
    expect(gl.setSize).not.toHaveBeenCalled();

    sky.render(0.016, BASE_STATE, { x: 960, y: 540, active: true });
    expect(gl.setSize).toHaveBeenCalledTimes(1);
    expect(gl.setSize).toHaveBeenCalledWith(1920, 1080, false);
    expect((getSharedUniforms(sky).uResolution.value as Vector2).toArray()).toEqual([1920, 1080]);
    expect(env.spies.clientWidthSpy).not.toHaveBeenCalled();
    expect(env.spies.clientHeightSpy).not.toHaveBeenCalled();
    expect(env.spies.innerWidthSpy).not.toHaveBeenCalled();
    expect(env.spies.innerHeightSpy).not.toHaveBeenCalled();

    gl.setSize.mockClear();
    sky.render(0.016, BASE_STATE, { x: 960, y: 540, active: true });
    expect(gl.setSize).not.toHaveBeenCalled();

    sky.dispose();
  });

  it('handles window resize fallback when ResizeObserver is unavailable', () => {
    const env = createTestEnv({
      canvasW: 1024,
      canvasH: 768,
      windowW: 1024,
      windowH: 768,
      dpr: 1,
      withResizeObserver: false,
      withMatchMedia: false,
    });
    const sky = new ThreeSkyRenderer(env.canvas);
    const gl = mockRendererInstances[0];

    expect(env.spies.addWindowListenerSpy).toHaveBeenCalledWith(
      'resize',
      expect.any(Function),
      { passive: true },
    );

    gl.setSize.mockClear();
    env.setCanvasSize(800, 600);
    env.setWindowSize(800, 600);
    env.dispatchWindowResize();

    expect(gl.setSize).not.toHaveBeenCalled();

    sky.render(0.016, BASE_STATE, { x: 0, y: 0, active: false });
    expect(gl.setSize).toHaveBeenCalledTimes(1);
    expect(gl.setSize).toHaveBeenCalledWith(800, 600, false);
    expect((getSharedUniforms(sky).uResolution.value as Vector2).toArray()).toEqual([800, 600]);

    sky.dispose();
  });

  it('re-arms matchMedia DPR listener and updates pixel ratio on the next render()', () => {
    const env = createTestEnv({ canvasW: 1280, canvasH: 720, dpr: 1 });
    const sky = new ThreeSkyRenderer(env.canvas);
    const gl = mockRendererInstances[0];

    const initialDprQuery = env.mediaQueries.find((m) => m.media === '(resolution: 1dppx)');
    expect(initialDprQuery).toBeDefined();
    expect(initialDprQuery!.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));

    gl.setPixelRatio.mockClear();
    gl.setSize.mockClear();

    // Zoom / display switch to 2x (clamped to 1.75).
    env.triggerDprChange(2);
    expect(initialDprQuery!.removeEventListener).toHaveBeenCalledTimes(1);
    const rearmedQuery = env.mediaQueries.find((m) => m.media === '(resolution: 2dppx)');
    expect(rearmedQuery).toBeDefined();
    expect(rearmedQuery!.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));

    expect(gl.setPixelRatio).not.toHaveBeenCalled();
    sky.render(0.016, BASE_STATE, { x: 0, y: 0, active: false });
    expect(gl.setPixelRatio).toHaveBeenCalledWith(1.75);
    expect(getSharedUniforms(sky).uPixelRatio.value).toBe(1.75);

    // Second change verifies the re-armed listener works.
    gl.setPixelRatio.mockClear();
    env.triggerDprChange(1.25);
    sky.render(0.016, BASE_STATE, { x: 0, y: 0, active: false });
    expect(gl.setPixelRatio).toHaveBeenCalledWith(1.25);
    expect(getSharedUniforms(sky).uPixelRatio.value).toBe(1.25);

    sky.dispose();
  });

  it('falls back to window.innerWidth/innerHeight when canvas reports zero dimensions on construction', () => {
    const env = createTestEnv({
      canvasW: 0,
      canvasH: 0,
      windowW: 1440,
      windowH: 900,
      dpr: 1,
    });
    const sky = new ThreeSkyRenderer(env.canvas);
    const gl = mockRendererInstances[0];

    expect(gl.setSize).toHaveBeenCalledWith(1440, 900, false);
    expect((getSharedUniforms(sky).uResolution.value as Vector2).toArray()).toEqual([1440, 900]);

    sky.dispose();
  });

  it('delegates SkyCanvasEngine.resize() to ThreeSkyRenderer.markResizeDirty()', async () => {
    const env = createTestEnv({ canvasW: 1280, canvasH: 720, dpr: 1 });
    const engine = new SkyCanvasEngine(env.canvas);

    // Wait for dynamic import('./three/skyRenderer') inside SkyCanvasEngine.init().
    await vi.waitFor(() => {
      expect(mockRendererInstances).toHaveLength(1);
    });

    const gl = mockRendererInstances[0];
    gl.setSize.mockClear();

    env.setCanvasSize(1600, 900);
    engine.resize();
    expect(gl.setSize).not.toHaveBeenCalled();

    engine.render(0.016, BASE_STATE);
    expect(gl.setSize).toHaveBeenCalledTimes(1);
    expect(gl.setSize).toHaveBeenCalledWith(1600, 900, false);

    engine.dispose();
  });

  it('disconnects ResizeObserver and removes window and matchMedia listeners on dispose()', () => {
    const env = createTestEnv({ canvasW: 1280, canvasH: 720, dpr: 1 });
    const sky = new ThreeSkyRenderer(env.canvas);
    const gl = mockRendererInstances[0];
    const observer = env.resizeObservers[0];
    const dprQuery = env.mediaQueries.find((m) => m.media === '(resolution: 1dppx)')!;

    const resizeHandler = env.spies.addWindowListenerSpy.mock.calls.find(
      ([type]) => type === 'resize',
    )?.[1];
    expect(resizeHandler).toBeTypeOf('function');

    sky.dispose();

    expect(observer.disconnect).toHaveBeenCalledTimes(1);
    expect(env.spies.removeWindowListenerSpy).toHaveBeenCalledWith('resize', resizeHandler);
    expect(dprQuery.removeEventListener).toHaveBeenCalledTimes(1);
    expect(gl.dispose).toHaveBeenCalledTimes(1);

    // Stale ResizeObserver callback after dispose must not trigger resize work.
    gl.setSize.mockClear();
    env.triggerResizeObserver(500, 500);
    sky.render(0.016, BASE_STATE, { x: 0, y: 0, active: false });
    expect(gl.setSize).not.toHaveBeenCalled();
  });
});
