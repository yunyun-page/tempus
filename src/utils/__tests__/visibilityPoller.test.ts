import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startVisibilityPoller, type VisibilityDocument } from '../visibilityPoller';

interface FakeVisibilityDocument extends VisibilityDocument {
  setVisibilityState: (state: DocumentVisibilityState) => void;
  listenerCount: () => number;
}

function makeFakeDocument(initialState: DocumentVisibilityState = 'visible'): FakeVisibilityDocument {
  let state: DocumentVisibilityState = initialState;
  const listeners = new Set<() => void>();

  return {
    get visibilityState() {
      return state;
    },
    addEventListener(_type, listener) {
      listeners.add(listener);
    },
    removeEventListener(_type, listener) {
      listeners.delete(listener);
    },
    setVisibilityState(next) {
      state = next;
      for (const listener of [...listeners]) {
        listener();
      }
    },
    listenerCount() {
      return listeners.size;
    },
  };
}

describe('startVisibilityPoller', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('polls on interval while visible and clears active interval immediately when hidden', () => {
    const doc = makeFakeDocument('visible');
    const onPoll = vi.fn();
    let setIntervalCalls = 0;
    let clearIntervalCalls = 0;

    const dispose = startVisibilityPoller({
      intervalMs: 10 * 60 * 1000,
      staleAfterMs: 10 * 60 * 1000,
      onPoll,
      doc,
      setIntervalFn: (cb, ms) => {
        setIntervalCalls += 1;
        return globalThis.setInterval(cb, ms);
      },
      clearIntervalFn: (id) => {
        clearIntervalCalls += 1;
        globalThis.clearInterval(id);
      },
    });

    expect(setIntervalCalls).toBe(1);
    expect(clearIntervalCalls).toBe(0);

    vi.advanceTimersByTime(10 * 60 * 1000);
    expect(onPoll).toHaveBeenCalledTimes(1);

    // Hide the tab: interval must be cleared immediately and 1 hour hidden triggers 0 polls.
    doc.setVisibilityState('hidden');
    expect(clearIntervalCalls).toBe(1);

    vi.advanceTimersByTime(60 * 60 * 1000);
    expect(onPoll).toHaveBeenCalledTimes(1);

    dispose();
  });

  it('defers interval registration when booted while already hidden until first visible transition', () => {
    const doc = makeFakeDocument('hidden');
    const onPoll = vi.fn();
    let setIntervalCalls = 0;

    const dispose = startVisibilityPoller({
      intervalMs: 5 * 60 * 1000,
      staleAfterMs: 30 * 1000,
      onPoll,
      doc,
      setIntervalFn: (cb, ms) => {
        setIntervalCalls += 1;
        return globalThis.setInterval(cb, ms);
      },
    });

    // No interval registered while booted hidden.
    expect(setIntervalCalls).toBe(0);

    vi.advanceTimersByTime(20 * 1000);
    expect(onPoll).not.toHaveBeenCalled();

    // First transition to visible within staleness window starts interval without duplicate immediate poll.
    doc.setVisibilityState('visible');
    expect(setIntervalCalls).toBe(1);
    expect(onPoll).not.toHaveBeenCalled();

    // Subsequent visible interval tick triggers poll.
    vi.advanceTimersByTime(5 * 60 * 1000);
    expect(onPoll).toHaveBeenCalledTimes(1);

    dispose();
  });

  it('restarts interval on return to visible without immediate poll when within staleness window', () => {
    const doc = makeFakeDocument('visible');
    const onPoll = vi.fn();
    let setIntervalCalls = 0;
    let clearIntervalCalls = 0;

    const dispose = startVisibilityPoller({
      intervalMs: 10 * 60 * 1000,
      staleAfterMs: 10 * 60 * 1000,
      onPoll,
      doc,
      setIntervalFn: (cb, ms) => {
        setIntervalCalls += 1;
        return globalThis.setInterval(cb, ms);
      },
      clearIntervalFn: (id) => {
        clearIntervalCalls += 1;
        globalThis.clearInterval(id);
      },
    });

    doc.setVisibilityState('hidden');
    expect(clearIntervalCalls).toBe(1);

    // Return after 5 minutes (< 10 minute staleness threshold).
    vi.advanceTimersByTime(5 * 60 * 1000);
    doc.setVisibilityState('visible');

    expect(setIntervalCalls).toBe(2);
    expect(onPoll).not.toHaveBeenCalled();

    // Interval continues normally from return time.
    vi.advanceTimersByTime(10 * 60 * 1000);
    expect(onPoll).toHaveBeenCalledTimes(1);

    dispose();
  });

  it('triggers immediate poll on return to visible when elapsed meets or exceeds staleness threshold', () => {
    const doc = makeFakeDocument('visible');
    const onPoll = vi.fn();

    const dispose = startVisibilityPoller({
      intervalMs: 10 * 60 * 1000,
      staleAfterMs: 10 * 60 * 1000,
      onPoll,
      doc,
    });

    doc.setVisibilityState('hidden');
    vi.advanceTimersByTime(15 * 60 * 1000);
    expect(onPoll).not.toHaveBeenCalled();

    doc.setVisibilityState('visible');
    expect(onPoll).toHaveBeenCalledTimes(1);

    dispose();
  });

  it('supports external getLastRunAt for weather snapshot staleness and missing snapshot refresh', () => {
    const doc = makeFakeDocument('visible');
    const onPoll = vi.fn();
    let fetchedAtMs: number | null = null;

    const dispose = startVisibilityPoller({
      intervalMs: 10 * 60 * 1000,
      staleAfterMs: 10 * 60 * 1000,
      getLastRunAt: () => fetchedAtMs,
      onPoll,
      doc,
    });

    // No snapshot loaded yet -> returning to visible after 1 minute refreshes immediately.
    doc.setVisibilityState('hidden');
    vi.advanceTimersByTime(60 * 1000);
    doc.setVisibilityState('visible');
    expect(onPoll).toHaveBeenCalledTimes(1);

    // Snapshot was just fetched -> returning to visible after 3 minutes does not duplicate fetch.
    fetchedAtMs = Date.now();
    doc.setVisibilityState('hidden');
    vi.advanceTimersByTime(3 * 60 * 1000);
    doc.setVisibilityState('visible');
    expect(onPoll).toHaveBeenCalledTimes(1);

    // Snapshot is now > 10 minutes old -> returning to visible refreshes immediately.
    doc.setVisibilityState('hidden');
    vi.advanceTimersByTime(8 * 60 * 1000);
    doc.setVisibilityState('visible');
    expect(onPoll).toHaveBeenCalledTimes(2);

    dispose();
  });

  it('removes active interval and visibilitychange listener on dispose', () => {
    const doc = makeFakeDocument('visible');
    const onPoll = vi.fn();
    let clearIntervalCalls = 0;

    const dispose = startVisibilityPoller({
      intervalMs: 5 * 60 * 1000,
      onPoll,
      doc,
      clearIntervalFn: (id) => {
        clearIntervalCalls += 1;
        globalThis.clearInterval(id);
      },
    });

    expect(doc.listenerCount()).toBe(1);

    dispose();
    // Second dispose is a safe no-op.
    dispose();

    expect(clearIntervalCalls).toBe(1);
    expect(doc.listenerCount()).toBe(0);

    // Visibility transitions and time advances after dispose do not invoke onPoll.
    doc.setVisibilityState('hidden');
    vi.advanceTimersByTime(60 * 60 * 1000);
    doc.setVisibilityState('visible');
    vi.advanceTimersByTime(60 * 60 * 1000);
    expect(onPoll).not.toHaveBeenCalled();
  });
});
