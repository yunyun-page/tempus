import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SkyRenderState } from '../three/skyRenderer';
import { SkyRenderer } from '../three/skyRenderer';
import { SkyCanvasEngine } from '../skyCanvas';
import { Vec2 } from '../three/math';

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

function makeMockGl() {
  const gl: Record<string, ReturnType<typeof vi.fn>> = {};
  const names = [
    'enable', 'disable', 'frontFace', 'cullFace', 'blendFuncSeparate', 'blendEquation',
    'depthMask', 'viewport', 'scissor', 'clearColor', 'clear', 'bindFramebuffer',
    'framebufferTexture2D', 'createFramebuffer', 'deleteFramebuffer', 'createTexture',
    'deleteTexture', 'bindTexture', 'texImage2D', 'texParameteri', 'generateMipmap',
    'pixelStorei', 'activeTexture', 'createShader', 'shaderSource', 'compileShader',
    'attachShader', 'bindAttribLocation', 'linkProgram', 'deleteShader', 'useProgram',
    'getShaderParameter', 'getProgramParameter', 'getShaderInfoLog', 'getProgramInfoLog',
    'getUniformLocation', 'getAttribLocation', 'getActiveUniform', 'createBuffer',
    'deleteBuffer', 'bindBuffer', 'bufferData', 'enableVertexAttribArray',
    'vertexAttribPointer', 'drawArrays', 'drawElements', 'uniform1f', 'uniform2f',
    'uniform3f', 'uniform1i', 'uniformMatrix4fv', 'getError',
  ];
  for (const n of names) gl[n] = vi.fn();
  const ctx = gl as unknown as WebGL2RenderingContext;
  (ctx as unknown as { getShaderParameter: unknown }).getShaderParameter = vi.fn(() => true);
  (ctx as unknown as { getProgramParameter: unknown }).getProgramParameter = vi.fn(() => true);
  (ctx as unknown as { getShaderInfoLog: unknown }).getShaderInfoLog = vi.fn(() => '');
  (ctx as unknown as { getProgramInfoLog: unknown }).getProgramInfoLog = vi.fn(() => '');
  (ctx as unknown as { getUniformLocation: unknown }).getUniformLocation = vi.fn(() => ({}));
  (ctx as unknown as { getAttribLocation: unknown }).getAttribLocation = vi.fn(() => 0);
  (ctx as unknown as { createShader: unknown }).createShader = vi.fn(() => ({}));
  (ctx as unknown as { createProgram: unknown }).createProgram = vi.fn(() => ({}));
  (ctx as unknown as { createBuffer: unknown }).createBuffer = vi.fn(() => ({}));
  (ctx as unknown as { createTexture: unknown }).createTexture = vi.fn(() => ({}));
  (ctx as unknown as { createFramebuffer: unknown }).createFramebuffer = vi.fn(() => ({}));
  return { gl: ctx, spies: gl };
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
  const mockGl = makeMockGl();
  const getContextSpy = vi.fn(() => mockGl.gl);
  const state = { w: 0, h: 0 };
  const canvas = {
    classList: {
      add: vi.fn(),
      remove: vi.fn(),
    },
    addEventListener: vi.fn((type: string, fn: EventListener) => {
      if (!canvasListeners.has(type)) canvasListeners.set(type, new Set());
      canvasListeners.get(type)!.add(fn);
    }),
    getContext: getContextSpy,
    get clientWidth() {
      return clientWidthSpy();
    },
    get clientHeight() {
      return clientHeightSpy();
    },
    set width(v: number) {
      state.w = v;
    },
    get width() {
      return state.w;
    },
    set height(v: number) {
      state.h = v;
    },
    get height() {
      return state.h;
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
    devicePixelRatio: dpr,
  };
  if (options.withMatchMedia !== false) {
    mockWindow.matchMedia = matchMediaSpy;
  }
  Object.defineProperties(mockWindow, {
    innerWidth: { get: () => innerWidthSpy(), configurable: true },
    innerHeight: { get: () => innerHeightSpy(), configurable: true },
    devicePixelRatio: { get: () => dpr, configurable: true },
  });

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
    gl: mockGl,
    spies: {
      clientWidthSpy,
      clientHeightSpy,
      innerWidthSpy,
      innerHeightSpy,
      addWindowListenerSpy,
      removeWindowListenerSpy,
      matchMediaSpy,
      getContextSpy,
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

function getSharedUniforms(renderer: SkyRenderer): Record<string, { value: unknown }> {
  return (renderer as unknown as { shared: Record<string, { value: unknown }> }).shared;
}

describe('SkyRenderer WebGL context configuration', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('creates a WebGL2 context with default powerPreference and no antialias/depth/stencil', () => {
    const env = createTestEnv({ canvasW: 1920, canvasH: 1080, dpr: 1.75 });
    const skyRenderer = new SkyRenderer(env.canvas);

    expect(env.spies.getContextSpy).toHaveBeenCalledTimes(1);
    const attrs = (env.spies.getContextSpy.mock.calls[0] as unknown[])[1] as Record<string, unknown>;
    expect(attrs.powerPreference).toBe('default');
    expect(attrs.antialias).toBe(false);
    expect(attrs.depth).toBe(false);
    expect(attrs.stencil).toBe(false);

    skyRenderer.dispose();
  });
});

describe('SkyRenderer viewport size caching', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('performs zero DOM layout reads during steady-state render() frames and triggerLightning()', () => {
    const env = createTestEnv({ canvasW: 1280, canvasH: 720, dpr: 1.5 });
    const sky = new SkyRenderer(env.canvas);
    const gl = env.gl.spies;

    expect(env.canvas.width).toBe(Math.floor(1280 * 1.5));
    expect(env.canvas.height).toBe(Math.floor(720 * 1.5));
    const res = getSharedUniforms(sky).uResolution.value as Vec2;
    expect(res.x).toBe(1280);
    expect(res.y).toBe(720);

    env.resetLayoutReadSpies();
    gl.drawElements.mockClear();
    gl.viewport.mockClear();

    for (let i = 0; i < 10; i++) {
      sky.render(0.016, BASE_STATE, { x: 200 + i * 25, y: 150 + i * 10, active: true });
    }

    expect(env.spies.clientWidthSpy).not.toHaveBeenCalled();
    expect(env.spies.clientHeightSpy).not.toHaveBeenCalled();
    expect(env.spies.innerWidthSpy).not.toHaveBeenCalled();
    expect(env.spies.innerHeightSpy).not.toHaveBeenCalled();
    // Each frame issues draws for the sky quad (cloud deck goes to its RT first).
    expect(gl.drawElements).toHaveBeenCalled();

    sky.triggerLightning(640);
    expect(env.spies.clientWidthSpy).not.toHaveBeenCalled();
    expect(env.spies.innerWidthSpy).not.toHaveBeenCalled();

    sky.dispose();
  });

  it('defers ResizeObserver updates until the next render() and updates the canvas size and uResolution once', () => {
    const env = createTestEnv({ canvasW: 1280, canvasH: 720, dpr: 1 });
    const sky = new SkyRenderer(env.canvas);

    expect(env.resizeObservers).toHaveLength(1);
    expect(env.resizeObservers[0].observe).toHaveBeenCalledWith(env.canvas);

    env.resetLayoutReadSpies();

    env.triggerResizeObserver(1920, 1080);
    expect(env.canvas.width).not.toBe(1920);

    sky.render(0.016, BASE_STATE, { x: 960, y: 540, active: true });
    expect(env.canvas.width).toBe(1920);
    expect(env.canvas.height).toBe(1080);
    const res = getSharedUniforms(sky).uResolution.value as Vec2;
    expect(res.x).toBe(1920);
    expect(res.y).toBe(1080);
    expect(env.spies.clientWidthSpy).not.toHaveBeenCalled();
    expect(env.spies.clientHeightSpy).not.toHaveBeenCalled();
    expect(env.spies.innerWidthSpy).not.toHaveBeenCalled();
    expect(env.spies.innerHeightSpy).not.toHaveBeenCalled();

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
    const sky = new SkyRenderer(env.canvas);

    expect(env.spies.addWindowListenerSpy).toHaveBeenCalledWith(
      'resize',
      expect.any(Function),
      { passive: true },
    );

    env.setCanvasSize(800, 600);
    env.setWindowSize(800, 600);
    env.dispatchWindowResize();

    expect(env.canvas.width).not.toBe(800);

    sky.render(0.016, BASE_STATE, { x: 0, y: 0, active: false });
    expect(env.canvas.width).toBe(800);
    expect(env.canvas.height).toBe(600);
    const res = getSharedUniforms(sky).uResolution.value as Vec2;
    expect(res.x).toBe(800);
    expect(res.y).toBe(600);

    sky.dispose();
  });

  it('re-arms matchMedia DPR listener and updates the pixel ratio on the next render()', () => {
    const env = createTestEnv({ canvasW: 1280, canvasH: 720, dpr: 1 });
    const sky = new SkyRenderer(env.canvas);

    const initialDprQuery = env.mediaQueries.find((m) => m.media === '(resolution: 1dppx)');
    expect(initialDprQuery).toBeDefined();
    expect(initialDprQuery!.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));

    env.triggerDprChange(2);
    expect(initialDprQuery!.removeEventListener).toHaveBeenCalledTimes(1);
    const rearmedQuery = env.mediaQueries.find((m) => m.media === '(resolution: 2dppx)');
    expect(rearmedQuery).toBeDefined();
    expect(rearmedQuery!.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));

    expect(env.canvas.width).not.toBe(Math.floor(1280 * 1.75));
    sky.render(0.016, BASE_STATE, { x: 0, y: 0, active: false });
    expect(env.canvas.width).toBe(Math.floor(1280 * 1.75));
    expect(getSharedUniforms(sky).uPixelRatio.value).toBe(1.75);

    env.triggerDprChange(1.25);
    sky.render(0.016, BASE_STATE, { x: 0, y: 0, active: false });
    expect(env.canvas.width).toBe(Math.floor(1280 * 1.25));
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
    const sky = new SkyRenderer(env.canvas);

    expect(env.canvas.width).toBe(1440);
    expect(env.canvas.height).toBe(900);
    const res = getSharedUniforms(sky).uResolution.value as Vec2;
    expect(res.x).toBe(1440);
    expect(res.y).toBe(900);

    sky.dispose();
  });

  it('delegates SkyCanvasEngine.resize() to the renderer markResizeDirty()', async () => {
    const env = createTestEnv({ canvasW: 1280, canvasH: 720, dpr: 1 });
    const engine = new SkyCanvasEngine(env.canvas);

    await vi.waitFor(() => {
      expect(env.spies.getContextSpy).toHaveBeenCalled();
    });

    env.setCanvasSize(1600, 900);
    engine.resize();
    expect(env.canvas.width).not.toBe(1600);

    engine.render(0.016, BASE_STATE);
    expect(env.canvas.width).toBe(1600);
    expect(env.canvas.height).toBe(900);

    engine.dispose();
  });

  it('disconnects ResizeObserver and removes window and matchMedia listeners on dispose()', () => {
    const env = createTestEnv({ canvasW: 1280, canvasH: 720, dpr: 1 });
    const sky = new SkyRenderer(env.canvas);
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

    env.triggerResizeObserver(500, 500);
    sky.render(0.016, BASE_STATE, { x: 0, y: 0, active: false });
    expect(env.canvas.width).not.toBe(500);
  });
});


