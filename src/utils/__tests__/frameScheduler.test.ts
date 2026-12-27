import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFrameScheduler, type VisibilityEventTarget } from '../frameScheduler';

interface FakeRafHarness {
  requestAnimationFrame: (cb: FrameRequestCallback) => number;
  cancelAnimationFrame: (id: number) => void;
  getRafCalls: () => number;
  getCancelCalls: () => number;
  getPendingCount: () => number;
  flushNext: (ts?: number) => boolean;
  /** Invoke a previously queued callback even if it was already cancelled (simulates late browser callback). */
  invokeLateCallback: (ts: number) => void;
}

function createFakeRafHarness(perfNow: () => number): FakeRafHarness {
  let nextId = 1;
  let rafCalls = 0;
  let cancelCalls = 0;
  const pending = new Map<number, FrameRequestCallback>();
  let lastCallback: FrameRequestCallback | null = null;

  return {
    requestAnimationFrame: (cb: FrameRequestCallback) => {
      rafCalls += 1;
      const id = nextId++;
      pending.set(id, cb);
      lastCallback = cb;
      return id;
    },
    cancelAnimationFrame: (id: number) => {
      cancelCalls += 1;
      pending.delete(id);
    },
    getRafCalls: () => rafCalls,
    getCancelCalls: () => cancelCalls,
    getPendingCount: () => pending.size,
    flushNext: (ts?: number) => {
      const first = pending.entries().next();
      if (first.done) return false;
      const [id, cb] = first.value;
      pending.delete(id);
      cb(ts ?? perfNow());
      return true;
    },
    invokeLateCallback: (ts: number) => {
      lastCallback?.(ts);
    },
  };
}

interface FakeVisibilityTarget extends VisibilityEventTarget {
  dispatch: () => void;
  listenerCount: () => number;
}

function createFakeVisibilityTarget(): FakeVisibilityTarget {
  const listeners = new Set<() => void>();
  return {
    addEventListener: (_type, listener) => {
      listeners.add(listener);
    },
    removeEventListener: (_type, listener) => {
      listeners.delete(listener);
    },
    dispatch: () => {
      for (const listener of [...listeners]) {
        listener();
      }
    },
    listenerCount: () => listeners.size,
  };
}

describe('createFrameScheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T00:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('schedules requestAnimationFrame and invokes onTick per frame while visible in active mode', () => {
    let perfTime = 1000;
    const raf = createFakeRafHarness(() => perfTime);
    const visibility = createFakeVisibilityTarget();
    const dts: number[] = [];

    const scheduler = createFrameScheduler({
      onTick: (rawDt) => dts.push(rawDt),
      isStaticMode: () => false,
      isHidden: () => false,
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
      perfNow: () => perfTime,
      visibilityTarget: visibility,
    });

    scheduler.start();
    expect(scheduler.active).toBe(true);
    expect(raf.getRafCalls()).toBe(1);
    expect(dts).toHaveLength(0);

    // Simulate 3 frames at ~60Hz (16ms each)
    for (let i = 0; i < 3; i++) {
      perfTime += 16;
      expect(raf.flushNext(perfTime)).toBe(true);
    }

    expect(dts).toHaveLength(3);
    expect(dts[0]).toBeCloseTo(0.016, 5);
    expect(dts[1]).toBeCloseTo(0.016, 5);
    expect(dts[2]).toBeCloseTo(0.016, 5);
    expect(raf.getRafCalls()).toBe(4);

    scheduler.dispose();
  });

  it('never calls requestAnimationFrame in static mode and aligns ticks to wall-clock second boundaries', () => {
    // Start mid-second at .350s
    vi.setSystemTime(new Date('2026-12-22T00:00:00.350Z'));
    let perfTime = 100;
    const raf = createFakeRafHarness(() => perfTime);
    const visibility = createFakeVisibilityTarget();
    const tickTimes: number[] = [];

    const scheduler = createFrameScheduler({
      onTick: () => tickTimes.push(Date.now()),
      isStaticMode: () => true,
      isHidden: () => false,
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
      now: () => Date.now(),
      perfNow: () => perfTime,
      visibilityTarget: visibility,
    });

    scheduler.start();
    // Immediate initial tick at t=0.350s
    expect(tickTimes).toEqual([Date.parse('2026-12-22T00:00:00.350Z')]);
    expect(raf.getRafCalls()).toBe(0);

    // 649ms later (.999s) -> still no second tick
    vi.advanceTimersByTime(649);
    perfTime += 649;
    expect(tickTimes).toHaveLength(1);

    // 1ms later (exact second boundary .000s) -> tick fires
    vi.advanceTimersByTime(1);
    perfTime += 1;
    expect(tickTimes).toEqual([
      Date.parse('2026-12-22T00:00:00.350Z'),
      Date.parse('2026-12-22T00:00:01.000Z'),
    ]);

    // Next 2 full seconds
    vi.advanceTimersByTime(2000);
    perfTime += 2000;
    expect(tickTimes).toEqual([
      Date.parse('2026-12-22T00:00:00.350Z'),
      Date.parse('2026-12-22T00:00:01.000Z'),
      Date.parse('2026-12-22T00:00:02.000Z'),
      Date.parse('2026-12-22T00:00:03.000Z'),
    ]);
    expect(raf.getRafCalls()).toBe(0);

    scheduler.dispose();
  });

  it('downgrades from requestAnimationFrame to 1Hz setTimeout when isStaticMode transitions false -> true', () => {
    let staticMode = false;
    let perfTime = 0;
    const raf = createFakeRafHarness(() => perfTime);
    const visibility = createFakeVisibilityTarget();
    let ticks = 0;
    let setTimeoutCalls = 0;

    const scheduler = createFrameScheduler({
      onTick: () => {
        ticks += 1;
      },
      isStaticMode: () => staticMode,
      isHidden: () => false,
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
      setTimeout: (cb, ms) => {
        setTimeoutCalls += 1;
        return globalThis.setTimeout(cb, ms);
      },
      clearTimeout: (id) => globalThis.clearTimeout(id),
      now: () => Date.now(),
      perfNow: () => perfTime,
      visibilityTarget: visibility,
    });

    scheduler.start();
    expect(raf.getRafCalls()).toBe(1);
    expect(setTimeoutCalls).toBe(0);

    // Normal active frame
    perfTime += 16;
    raf.flushNext(perfTime);
    expect(ticks).toBe(1);
    expect(raf.getRafCalls()).toBe(2);

    // Simulate webglcontextlost or async init() failure
    staticMode = true;

    // Next scheduled rAF tick detects staticMode and switches to 1Hz setTimeout (no new rAF)
    perfTime += 16;
    raf.flushNext(perfTime);
    expect(ticks).toBe(2);
    expect(raf.getRafCalls()).toBe(2);
    expect(raf.getPendingCount()).toBe(0);
    expect(setTimeoutCalls).toBe(1);

    // Advancing 1s fires the static timer without ever calling rAF again
    vi.advanceTimersByTime(1000);
    expect(ticks).toBe(3);
    expect(raf.getRafCalls()).toBe(2);

    // Also verify immediate cancellation of a pending rAF if requestUpdate() is called after failure
    staticMode = false;
    scheduler.requestUpdate();
    expect(raf.getPendingCount()).toBe(1);
    staticMode = true;
    scheduler.requestUpdate();
    expect(raf.getCancelCalls()).toBeGreaterThanOrEqual(1);
    expect(raf.getPendingCount()).toBe(0);

    scheduler.dispose();
  });

  it('cancels active rAF and setTimeout handles when hidden and runs 0 ticks while hidden', () => {
    let hidden = false;
    let staticMode = false;
    let perfTime = 0;
    const raf = createFakeRafHarness(() => perfTime);
    const visibility = createFakeVisibilityTarget();
    let ticks = 0;
    let clearTimeoutCalls = 0;

    const scheduler = createFrameScheduler({
      onTick: () => {
        ticks += 1;
      },
      isStaticMode: () => staticMode,
      isHidden: () => hidden,
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
      setTimeout: (cb, ms) => globalThis.setTimeout(cb, ms),
      clearTimeout: (id) => {
        clearTimeoutCalls += 1;
        globalThis.clearTimeout(id);
      },
      now: () => Date.now(),
      perfNow: () => perfTime,
      visibilityTarget: visibility,
    });

    scheduler.start();
    expect(raf.getPendingCount()).toBe(1);

    // Hide in active mode -> cancels pending rAF
    hidden = true;
    visibility.dispatch();
    expect(raf.getCancelCalls()).toBe(1);
    expect(raf.getPendingCount()).toBe(0);
    expect(scheduler.active).toBe(false);

    // Advance time while hidden -> 0 ticks
    vi.advanceTimersByTime(5000);
    expect(ticks).toBe(0);

    // Resume in static mode -> immediate catch-up tick + schedules setTimeout
    staticMode = true;
    hidden = false;
    visibility.dispatch();
    expect(ticks).toBe(1);
    expect(scheduler.active).toBe(true);

    // Hide in static mode -> cancels pending setTimeout
    hidden = true;
    visibility.dispatch();
    expect(clearTimeoutCalls).toBeGreaterThanOrEqual(1);
    expect(scheduler.active).toBe(false);

    vi.advanceTimersByTime(5000);
    expect(ticks).toBe(1);

    scheduler.dispose();
  });

  it('resets delta-time baseline and runs an immediate catch-up tick with clamped rawDt on returning to visible', () => {
    let hidden = false;
    let perfTime = 1000;
    const raf = createFakeRafHarness(() => perfTime);
    const visibility = createFakeVisibilityTarget();
    const dts: number[] = [];

    const scheduler = createFrameScheduler({
      onTick: (rawDt) => dts.push(rawDt),
      isStaticMode: () => false,
      isHidden: () => hidden,
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
      perfNow: () => perfTime,
      visibilityTarget: visibility,
    });

    scheduler.start();
    perfTime += 16;
    raf.flushNext(perfTime);
    expect(dts).toHaveLength(1);

    // Hide for 2 minutes
    hidden = true;
    visibility.dispatch();
    perfTime += 120_000;
    vi.advanceTimersByTime(120_000);
    expect(dts).toHaveLength(1);

    // Return to visible -> immediate catch-up tick with rawDt === 0 (no 120s jump), then resumes rAF
    hidden = false;
    visibility.dispatch();
    expect(dts).toHaveLength(2);
    expect(dts[1]).toBe(0);
    expect(raf.getPendingCount()).toBe(1);

    // Next rAF frame has normal 16ms dt
    perfTime += 16;
    raf.flushNext(perfTime);
    expect(dts).toHaveLength(3);
    expect(dts[2]).toBeCloseTo(0.016, 5);

    // Even if a single rAF frame stalls for 500ms, rawDt is clamped to 0.05s
    perfTime += 500;
    raf.flushNext(perfTime);
    expect(dts[3]).toBe(0.05);

    scheduler.dispose();
  });

  it('runs an immediate tick on requestUpdate() in static mode and resets the 1Hz timer without duplicates', () => {
    let hidden = false;
    let perfTime = 0;
    const raf = createFakeRafHarness(() => perfTime);
    const visibility = createFakeVisibilityTarget();
    let ticks = 0;
    let activeTimers = 0;

    const scheduler = createFrameScheduler({
      onTick: () => {
        ticks += 1;
      },
      isStaticMode: () => true,
      isHidden: () => hidden,
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
      setTimeout: (cb, ms) => {
        activeTimers += 1;
        return globalThis.setTimeout(() => {
          activeTimers -= 1;
          cb();
        }, ms);
      },
      clearTimeout: (id) => {
        activeTimers -= 1;
        globalThis.clearTimeout(id);
      },
      now: () => Date.now(),
      perfNow: () => perfTime,
      visibilityTarget: visibility,
    });

    scheduler.start();
    expect(ticks).toBe(1);
    expect(activeTimers).toBe(1);

    // Mid-second state mutation (e.g. city switch or language change)
    vi.advanceTimersByTime(400);
    perfTime += 400;
    scheduler.requestUpdate();
    expect(ticks).toBe(2);
    expect(activeTimers).toBe(1);
    expect(raf.getRafCalls()).toBe(0);

    // Multiple rapid mutations still leave only 1 active timer
    scheduler.requestUpdate();
    scheduler.requestUpdate();
    expect(ticks).toBe(4);
    expect(activeTimers).toBe(1);

    // Remaining 600ms until next second boundary triggers exactly 1 tick
    vi.advanceTimersByTime(600);
    perfTime += 600;
    expect(ticks).toBe(5);
    expect(activeTimers).toBe(1);

    // requestUpdate while hidden is a no-op
    hidden = true;
    visibility.dispatch();
    expect(activeTimers).toBe(0);
    scheduler.requestUpdate();
    expect(ticks).toBe(5);
    expect(activeTimers).toBe(0);

    scheduler.dispose();
  });

  it('paces rAF ticks to getTargetFps on high-refresh displays', () => {
    for (const [targetFps, expectedMin, expectedMax] of [
      [60, 58, 61],
      [30, 29, 31],
    ] as const) {
      let perfTime = 0;
      const raf = createFakeRafHarness(() => perfTime);
      const visibility = createFakeVisibilityTarget();
      let ticks = 0;

      const scheduler = createFrameScheduler({
        onTick: () => {
          ticks += 1;
        },
        isStaticMode: () => false,
        isHidden: () => false,
        getTargetFps: () => targetFps,
        requestAnimationFrame: raf.requestAnimationFrame,
        cancelAnimationFrame: raf.cancelAnimationFrame,
        perfNow: () => perfTime,
        visibilityTarget: visibility,
      });

      scheduler.start();
      for (let i = 0; i < 120; i += 1) {
        perfTime += 1000 / 120;
        raf.flushNext(perfTime);
      }

      expect(ticks).toBeGreaterThanOrEqual(expectedMin);
      expect(ticks).toBeLessThanOrEqual(expectedMax);
      scheduler.dispose();
    }
  });

  it('setPaused(true) cancels scheduled rAF, skips ticks while paused, and setPaused(false) resumes with an immediate tick', () => {
    let perfTime = 0;
    const raf = createFakeRafHarness(() => perfTime);
    const visibility = createFakeVisibilityTarget();
    let ticks = 0;

    const scheduler = createFrameScheduler({
      onTick: () => {
        ticks += 1;
      },
      isStaticMode: () => false,
      isHidden: () => false,
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
      perfNow: () => perfTime,
      visibilityTarget: visibility,
    });

    scheduler.start();
    expect(raf.getPendingCount()).toBe(1);

    scheduler.setPaused(true);
    expect(scheduler.active).toBe(false);
    expect(raf.getPendingCount()).toBe(0);

    scheduler.requestUpdate();
    expect(raf.getPendingCount()).toBe(0);
    scheduler.handleVisibilityChange();
    expect(ticks).toBe(0);

    scheduler.setPaused(false);
    expect(ticks).toBe(1);
    expect(raf.getPendingCount()).toBe(1);

    perfTime += 16;
    raf.flushNext(perfTime);
    expect(ticks).toBe(2);

    scheduler.dispose();
  });

  it('removes visibilitychange listener, cancels pending handles, and ignores late callbacks on dispose()', () => {
    let perfTime = 0;
    const raf = createFakeRafHarness(() => perfTime);
    const visibility = createFakeVisibilityTarget();
    let ticks = 0;

    const scheduler = createFrameScheduler({
      onTick: () => {
        ticks += 1;
      },
      isStaticMode: () => false,
      isHidden: () => false,
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
      perfNow: () => perfTime,
      visibilityTarget: visibility,
    });

    scheduler.start();
    expect(visibility.listenerCount()).toBe(1);
    expect(raf.getPendingCount()).toBe(1);

    scheduler.dispose();
    expect(scheduler.disposed).toBe(true);
    expect(scheduler.active).toBe(false);
    expect(visibility.listenerCount()).toBe(0);
    expect(raf.getCancelCalls()).toBe(1);
    expect(raf.getPendingCount()).toBe(0);

    // Late rAF callback after dispose is ignored
    perfTime += 16;
    raf.invokeLateCallback(perfTime);
    expect(ticks).toBe(0);

    // Subsequent visibility changes and requestUpdate calls are ignored
    scheduler.handleVisibilityChange();
    scheduler.requestUpdate();
    vi.advanceTimersByTime(5000);
    expect(ticks).toBe(0);
  });
});
