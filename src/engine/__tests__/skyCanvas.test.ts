import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SkyRenderState } from '../skyCanvas';

const rendererInstances = vi.hoisted(
  () =>
    [] as Array<{
      render: ReturnType<typeof vi.fn>;
      triggerLightning: ReturnType<typeof vi.fn>;
      dispose: ReturnType<typeof vi.fn>;
    }>,
);

vi.mock('../three/skyRenderer', () => {
  class MockThreeSkyRenderer {
    render = vi.fn();
    triggerLightning = vi.fn();
    markResizeDirty = vi.fn();
    dispose = vi.fn();

    constructor(_canvas: HTMLCanvasElement) {
      rendererInstances.push(this);
    }
  }
  return { ThreeSkyRenderer: MockThreeSkyRenderer };
});

import { SkyCanvasEngine } from '../skyCanvas';

function makeFakeCanvas() {
  const classes = new Set<string>();
  const listeners = new Map<string, Array<(event: { preventDefault: () => void }) => void>>();
  return {
    classes,
    classList: {
      add: (cls: string) => classes.add(cls),
      remove: (cls: string) => classes.delete(cls),
      contains: (cls: string) => classes.has(cls),
    },
    addEventListener: (type: string, fn: (event: { preventDefault: () => void }) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
    dispatch: (type: string) => {
      for (const fn of listeners.get(type) ?? []) {
        fn({ preventDefault: vi.fn() });
      }
    },
  };
}

const SAMPLE_STATE: SkyRenderState = {
  hourFloat: 12,
  sunriseHour: 6.5,
  sunsetHour: 18.5,
  solarElevationDeg: 45,
  condition: 'clear',
  intensity: 'light',
  cloudCover: 0,
  windSpeedMs: 2,
  windDirectionDeg: 180,
  paletteStops: ['#112233', '#223344', '#334455', '#445566'],
  latitude: 37.5,
};

function stubBrowser(options: { webgl?: boolean; reducedMotion?: boolean } = {}) {
  const { webgl = true, reducedMotion = false } = options;
  vi.stubGlobal('window', {
    WebGLRenderingContext: webgl ? function WebGLRenderingContext() {} : undefined,
    matchMedia: vi.fn(() => ({ matches: reducedMotion })),
  });
  vi.stubGlobal('document', {
    visibilityState: 'visible',
    createElement: vi.fn(() => ({
      getContext: vi.fn(() =>
        webgl ? { getExtension: vi.fn(() => ({ loseContext: vi.fn() })) } : null,
      ),
    })),
  });
}

async function flushAsync(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 10));
}

describe('SkyCanvasEngine reduced-motion transitions', () => {
  beforeEach(() => {
    rendererInstances.length = 0;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('pauses rendering, removes is-ready, and blocks lightning when setReducedMotion(true) is called', async () => {
    stubBrowser({ webgl: true, reducedMotion: false });
    const canvas = makeFakeCanvas();
    const engine = new SkyCanvasEngine(canvas as unknown as HTMLCanvasElement);

    await vi.waitFor(() => {
      expect(rendererInstances).toHaveLength(1);
    });
    const renderer = rendererInstances[0];

    engine.render(0.016, SAMPLE_STATE);
    engine.render(0.016, SAMPLE_STATE);
    engine.render(0.016, SAMPLE_STATE);
    expect(engine.ready).toBe(true);
    expect(canvas.classes.has('is-ready')).toBe(true);
    expect(renderer.render).toHaveBeenCalledTimes(3);

    engine.setReducedMotion(true);
    expect(engine.ready).toBe(false);
    expect(engine.failed).toBe(false);
    expect(canvas.classes.has('is-ready')).toBe(false);

    engine.render(0.016, SAMPLE_STATE);
    engine.triggerLightning(100);
    expect(renderer.render).toHaveBeenCalledTimes(3);
    expect(renderer.triggerLightning).not.toHaveBeenCalled();

    // Resuming reuses the existing renderer and re-adds is-ready after rendering frames.
    engine.setReducedMotion(false);
    await flushAsync();
    expect(rendererInstances).toHaveLength(1);

    engine.render(0.016, SAMPLE_STATE);
    engine.render(0.016, SAMPLE_STATE);
    engine.render(0.016, SAMPLE_STATE);
    expect(engine.ready).toBe(true);
    expect(canvas.classes.has('is-ready')).toBe(true);
    expect(renderer.render).toHaveBeenCalledTimes(6);

    engine.triggerLightning(200);
    expect(renderer.triggerLightning).toHaveBeenCalledWith(200);
  });

  it('lazily initializes ThreeSkyRenderer once when starting in reduced motion and switching to full', async () => {
    stubBrowser({ webgl: true, reducedMotion: true });
    const canvas = makeFakeCanvas();
    const engine = new SkyCanvasEngine(canvas as unknown as HTMLCanvasElement);

    await flushAsync();
    expect(engine.failed).toBe(false);
    expect(engine.ready).toBe(false);
    expect(rendererInstances).toHaveLength(0);

    // Concurrent calls must not construct duplicate renderers.
    engine.setReducedMotion(false);
    engine.setReducedMotion(false);
    await vi.waitFor(() => {
      expect(rendererInstances).toHaveLength(1);
    });

    engine.render(0.016, SAMPLE_STATE);
    engine.render(0.016, SAMPLE_STATE);
    engine.render(0.016, SAMPLE_STATE);
    expect(engine.ready).toBe(true);
    expect(canvas.classes.has('is-ready')).toBe(true);
  });

  it('stays inert when WebGL is unavailable even after setReducedMotion(false)', async () => {
    stubBrowser({ webgl: false, reducedMotion: true });
    const canvas = makeFakeCanvas();
    const engine = new SkyCanvasEngine(canvas as unknown as HTMLCanvasElement);

    expect(engine.failed).toBe(true);
    engine.setReducedMotion(false);
    await flushAsync();
    expect(rendererInstances).toHaveLength(0);
    expect(engine.ready).toBe(false);
  });

  it('releases the probe WebGL context after feature detection', () => {
    const loseContext = vi.fn();
    const getExtension = vi.fn(() => ({ loseContext }));
    const probe = { getContext: vi.fn(() => ({ getExtension })) };
    vi.stubGlobal('window', {
      WebGLRenderingContext: function WebGLRenderingContext() {},
      matchMedia: vi.fn(() => ({ matches: true })),
    });
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      createElement: vi.fn(() => probe),
    });
    const canvas = makeFakeCanvas();
    const engine = new SkyCanvasEngine(canvas as unknown as HTMLCanvasElement);

    expect(engine.failed).toBe(false);
    expect(getExtension).toHaveBeenCalledWith('WEBGL_lose_context');
    expect(loseContext).toHaveBeenCalledTimes(1);
  });

  it('does not initialize or resume after dispose()', async () => {
    stubBrowser({ webgl: true, reducedMotion: true });
    const canvas = makeFakeCanvas();
    const engine = new SkyCanvasEngine(canvas as unknown as HTMLCanvasElement);

    engine.dispose();
    engine.setReducedMotion(false);
    await flushAsync();
    expect(rendererInstances).toHaveLength(0);
    expect(engine.ready).toBe(false);
  });

  it('honors explicit reducedMotion option overriding system matchMedia', async () => {
    stubBrowser({ webgl: true, reducedMotion: true });
    const canvas = makeFakeCanvas();
    const engine = new SkyCanvasEngine(canvas as unknown as HTMLCanvasElement, {
      reducedMotion: false,
    });

    await vi.waitFor(() => {
      expect(rendererInstances).toHaveLength(1);
    });
    expect(engine.failed).toBe(false);
  });
});
