import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkForAppUpdate, consumeJustUpdatedFlag, startAutoUpdate } from '../autoUpdate';

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

function makeFakeBrowserEnv(initialVisibility: DocumentVisibilityState = 'visible') {
  let visibilityState: DocumentVisibilityState = initialVisibility;
  const docListeners = new Map<string, Set<() => void>>();
  const winListeners = new Map<string, Set<() => void>>();
  let activeIntervals = 0;

  const fakeDocument = {
    get visibilityState() {
      return visibilityState;
    },
    addEventListener(type: string, listener: () => void) {
      let set = docListeners.get(type);
      if (!set) {
        set = new Set();
        docListeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type: string, listener: () => void) {
      docListeners.get(type)?.delete(listener);
    },
  };

  const fakeWindow = {
    setInterval(cb: () => void, ms: number) {
      activeIntervals += 1;
      return globalThis.setInterval(cb, ms);
    },
    clearInterval(id: ReturnType<typeof setInterval>) {
      activeIntervals = Math.max(0, activeIntervals - 1);
      globalThis.clearInterval(id);
    },
    addEventListener(type: string, listener: () => void) {
      let set = winListeners.get(type);
      if (!set) {
        set = new Set();
        winListeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type: string, listener: () => void) {
      winListeners.get(type)?.delete(listener);
    },
    location: {
      reload: vi.fn(),
    },
  };

  vi.stubGlobal('document', fakeDocument);
  vi.stubGlobal('window', fakeWindow);

  return {
    setVisibility(next: DocumentVisibilityState) {
      visibilityState = next;
      for (const listener of [...(docListeners.get('visibilitychange') ?? [])]) {
        listener();
      }
    },
    dispatchPreloadError() {
      for (const listener of [...(winListeners.get('vite:preloadError') ?? [])]) {
        listener();
      }
    },
    get activeIntervals() {
      return activeIntervals;
    },
    docListenerCount(type: string) {
      return docListeners.get(type)?.size ?? 0;
    },
    winListenerCount(type: string) {
      return winListeners.get(type)?.size ?? 0;
    },
  };
}

describe('checkForAppUpdate', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not reload when buildId matches', async () => {
    const reloadImpl = vi.fn();
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ buildId: 'build-1' }),
    }) as unknown as typeof fetch;

    const reloaded = await checkForAppUpdate({
      currentBuildId: 'build-1',
      fetchImpl,
      reloadImpl,
      storage: makeMemoryStorage(),
    });

    expect(reloaded).toBe(false);
    expect(reloadImpl).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledWith(
      expect.stringContaining('/version.json?t='),
      expect.objectContaining({
        cache: 'no-store',
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('reloads once when a newer buildId is detected and prevents reload loops', async () => {
    const reloadImpl = vi.fn();
    const storage = makeMemoryStorage();
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ buildId: 'build-2' }),
    }) as unknown as typeof fetch;

    const first = await checkForAppUpdate({
      currentBuildId: 'build-1',
      fetchImpl,
      reloadImpl,
      storage,
    });
    const second = await checkForAppUpdate({
      currentBuildId: 'build-1',
      fetchImpl,
      reloadImpl,
      storage,
    });

    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(reloadImpl).toHaveBeenCalledTimes(1);
    expect(consumeJustUpdatedFlag(storage)).toBe(true);
    expect(consumeJustUpdatedFlag(storage)).toBe(false);
  });

  it('fails silently on network errors', async () => {
    const reloadImpl = vi.fn();
    const fetchImpl = vi.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;

    const reloaded = await checkForAppUpdate({
      currentBuildId: 'build-1',
      fetchImpl,
      reloadImpl,
      storage: makeMemoryStorage(),
    });

    expect(reloaded).toBe(false);
    expect(reloadImpl).not.toHaveBeenCalled();
  });

  it('aborts a stalled fetch with AbortSignal after timeoutMs and returns false', async () => {
    vi.useFakeTimers();
    const reloadImpl = vi.fn();
    let capturedSignal: AbortSignal | undefined;

    const fetchImpl = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    }) as unknown as typeof fetch;

    const promise = checkForAppUpdate({
      currentBuildId: 'build-1',
      timeoutMs: 8_000,
      fetchImpl,
      reloadImpl,
      storage: makeMemoryStorage(),
    });

    expect(capturedSignal).toBeInstanceOf(AbortSignal);
    expect(capturedSignal?.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(8_000);
    const reloaded = await promise;

    expect(capturedSignal?.aborted).toBe(true);
    expect(reloaded).toBe(false);
    expect(reloadImpl).not.toHaveBeenCalled();
  });
});

describe('startAutoUpdate', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('triggers 0 fetches during 1 hour in a hidden tab and clears the active interval', async () => {
    const env = makeFakeBrowserEnv('visible');
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ buildId: 'build-1' }),
    }) as unknown as typeof fetch;

    const stop = startAutoUpdate({
      currentBuildId: 'build-1',
      fetchImpl,
      reloadImpl: vi.fn(),
      storage: makeMemoryStorage(),
    });

    expect(env.activeIntervals).toBe(1);

    env.setVisibility('hidden');
    expect(env.activeIntervals).toBe(0);

    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(fetchImpl).not.toHaveBeenCalled();

    stop();
  });

  it('checks once on return to visible after > 30s and skips duplicate check within 30s', async () => {
    const env = makeFakeBrowserEnv('visible');
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ buildId: 'build-1' }),
    }) as unknown as typeof fetch;

    const stop = startAutoUpdate({
      currentBuildId: 'build-1',
      fetchImpl,
      reloadImpl: vi.fn(),
      storage: makeMemoryStorage(),
    });

    // Return within 30s throttle window: restarts interval without immediate fetch.
    env.setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(20 * 1000);
    env.setVisibility('visible');
    expect(env.activeIntervals).toBe(1);
    expect(fetchImpl).not.toHaveBeenCalled();

    // Return after > 30s since last check: triggers one immediate fetch.
    env.setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(45 * 1000);
    env.setVisibility('visible');
    expect(env.activeIntervals).toBe(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    stop();
  });

  it('releases inFlight after a stalled fetch times out so subsequent checks succeed', async () => {
    makeFakeBrowserEnv('visible');
    const reloadImpl = vi.fn();
    let callCount = 0;

    const fetchImpl = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      callCount += 1;
      if (callCount === 1) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new Error('Aborted'));
          });
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ buildId: 'build-2' }),
      } as Response);
    }) as unknown as typeof fetch;

    const stop = startAutoUpdate({
      currentBuildId: 'build-1',
      intervalMs: 5 * 60 * 1000,
      timeoutMs: 8_000,
      fetchImpl,
      reloadImpl,
      storage: makeMemoryStorage(),
    });

    // First interval tick starts a stalled fetch.
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    // Timeout aborts the stalled fetch and releases inFlight in finally.
    await vi.advanceTimersByTimeAsync(8_000);
    expect(reloadImpl).not.toHaveBeenCalled();

    // Next interval tick runs normally and detects the newer build.
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(reloadImpl).toHaveBeenCalledTimes(1);

    stop();
  });

  it('preserves vite:preloadError handling and removes all listeners and timers on cleanup', () => {
    const env = makeFakeBrowserEnv('visible');
    const reloadImpl = vi.fn();
    const fetchImpl = vi.fn() as unknown as typeof fetch;

    const stop = startAutoUpdate({
      currentBuildId: 'build-1',
      fetchImpl,
      reloadImpl,
      storage: makeMemoryStorage(),
    });

    expect(env.activeIntervals).toBe(1);
    expect(env.docListenerCount('visibilitychange')).toBe(1);
    expect(env.winListenerCount('vite:preloadError')).toBe(1);

    env.dispatchPreloadError();
    expect(reloadImpl).toHaveBeenCalledTimes(1);

    stop();

    expect(env.activeIntervals).toBe(0);
    expect(env.docListenerCount('visibilitychange')).toBe(0);
    expect(env.winListenerCount('vite:preloadError')).toBe(0);
  });
});
