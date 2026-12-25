import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebGLRendererParameters } from 'three';

const rendererMocks = vi.hoisted(() => {
  const calls: WebGLRendererParameters[] = [];
  const instances: MockWebGLRenderer[] = [];

  class MockWebGLRenderer {
    public autoClear = true;
    public toneMapping = 0;
    public setPixelRatio = vi.fn();
    public setSize = vi.fn();
    public render = vi.fn();
    public dispose = vi.fn();

    constructor(parameters: WebGLRendererParameters = {}) {
      calls.push(parameters);
      instances.push(this);
    }
  }

  return { calls, instances, MockWebGLRenderer };
});

vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>();
  return {
    ...actual,
    WebGLRenderer: rendererMocks.MockWebGLRenderer,
  };
});

import { ThreeSkyRenderer } from '../three/skyRenderer';

describe('ThreeSkyRenderer WebGLRenderer configuration', () => {
  beforeEach(() => {
    rendererMocks.calls.length = 0;
    rendererMocks.instances.length = 0;
    vi.stubGlobal('window', {
      innerWidth: 1920,
      innerHeight: 1080,
      devicePixelRatio: 1.75,
      matchMedia: () => ({ matches: false }),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('disables antialias, alpha, depth, stencil, and autoClear while keeping high-performance powerPreference', () => {
    const canvas = {
      clientWidth: 1920,
      clientHeight: 1080,
    } as HTMLCanvasElement;

    const skyRenderer = new ThreeSkyRenderer(canvas);

    expect(rendererMocks.calls).toHaveLength(1);
    const [options] = rendererMocks.calls;
    expect(options).toEqual({
      canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });

    expect(rendererMocks.instances).toHaveLength(1);
    const [rendererInstance] = rendererMocks.instances;
    expect(rendererInstance.autoClear).toBe(false);

    skyRenderer.dispose();
    expect(rendererInstance.dispose).toHaveBeenCalledTimes(1);
  });
});
