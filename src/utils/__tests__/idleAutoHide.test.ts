import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createIdleAutoHide } from '../idleAutoHide';

describe('createIdleAutoHide', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T00:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('hides chrome after 5 seconds and updates countdown badge', () => {
    const badges: number[] = [];
    const hiddenChanges: boolean[] = [];

    const controller = createIdleAutoHide({
      isEnabled: () => true,
      isManualHidden: () => false,
      isPanelOpen: () => false,
      onIdleHiddenChange: (hidden) => hiddenChanges.push(hidden),
      onBadgeChange: (sec) => badges.push(sec),
    });

    controller.schedule();
    expect(controller.active).toBe(true);
    expect(controller.idleHidden).toBe(false);
    expect(badges[badges.length - 1]).toBe(5);

    vi.advanceTimersByTime(1000);
    expect(badges[badges.length - 1]).toBe(4);
    expect(controller.idleHidden).toBe(false);

    vi.advanceTimersByTime(3750);
    expect(badges[badges.length - 1]).toBe(1);
    expect(controller.idleHidden).toBe(false);

    vi.advanceTimersByTime(250);
    expect(controller.idleHidden).toBe(true);
    expect(controller.active).toBe(false);
    expect(hiddenChanges).toEqual([true]);
  });

  it('un-hides immediately on first activity after auto-hide', () => {
    const hiddenChanges: boolean[] = [];

    const controller = createIdleAutoHide({
      isEnabled: () => true,
      isManualHidden: () => false,
      isPanelOpen: () => false,
      onIdleHiddenChange: (hidden) => hiddenChanges.push(hidden),
      onBadgeChange: () => {},
    });

    controller.schedule();
    vi.advanceTimersByTime(5000);
    expect(controller.idleHidden).toBe(true);
    expect(controller.active).toBe(false);

    // First pointer movement immediately reveals chrome without waiting for a tick.
    controller.noteActivity();
    expect(controller.idleHidden).toBe(false);
    expect(controller.active).toBe(true);
    expect(hiddenChanges).toEqual([true, false]);

    // And hides again after 5s of subsequent inactivity.
    vi.advanceTimersByTime(5000);
    expect(controller.idleHidden).toBe(true);
    expect(hiddenChanges).toEqual([true, false, true]);
  });

  it('suspends auto-hide while hovering chrome and resets badge to 5s', () => {
    const badges: number[] = [];
    const hiddenChanges: boolean[] = [];

    const controller = createIdleAutoHide({
      isEnabled: () => true,
      isManualHidden: () => false,
      isPanelOpen: () => false,
      onIdleHiddenChange: (hidden) => hiddenChanges.push(hidden),
      onBadgeChange: (sec) => badges.push(sec),
    });

    controller.schedule();
    vi.advanceTimersByTime(3000);
    expect(badges[badges.length - 1]).toBe(2);

    controller.setOverChrome(true);
    expect(controller.overChrome).toBe(true);
    expect(controller.active).toBe(false);
    expect(badges[badges.length - 1]).toBe(5);

    // Staying over chrome for 10s never hides it.
    vi.advanceTimersByTime(10000);
    expect(controller.idleHidden).toBe(false);
    expect(hiddenChanges).toEqual([]);

    // Leaving chrome restarts the 5s countdown.
    controller.setOverChrome(false);
    expect(controller.overChrome).toBe(false);
    expect(controller.active).toBe(true);

    vi.advanceTimersByTime(4750);
    expect(controller.idleHidden).toBe(false);
    vi.advanceTimersByTime(250);
    expect(controller.idleHidden).toBe(true);
  });

  it('supports touch/wheel overChrome override and un-hides when idleHidden', () => {
    const hiddenChanges: boolean[] = [];

    const controller = createIdleAutoHide({
      isEnabled: () => true,
      isManualHidden: () => false,
      isPanelOpen: () => false,
      onIdleHiddenChange: (hidden) => hiddenChanges.push(hidden),
      onBadgeChange: () => {},
    });

    controller.schedule();
    vi.advanceTimersByTime(5000);
    expect(controller.idleHidden).toBe(true);

    // Touch/wheel on sky un-hides and restarts timer.
    controller.noteActivity({ overChrome: false });
    expect(controller.idleHidden).toBe(false);
    expect(controller.active).toBe(true);

    // Touch/wheel over chrome suspends timer.
    controller.noteActivity({ overChrome: true });
    expect(controller.overChrome).toBe(true);
    expect(controller.active).toBe(false);

    vi.advanceTimersByTime(10000);
    expect(controller.idleHidden).toBe(false);
    expect(hiddenChanges).toEqual([true, false]);
  });

  it('respects auto-hide disabled, manual-hide, and panel-open guards', () => {
    let enabled = true;
    let manualHidden = false;
    let panelOpen = false;
    const badges: number[] = [];

    const controller = createIdleAutoHide({
      isEnabled: () => enabled,
      isManualHidden: () => manualHidden,
      isPanelOpen: () => panelOpen,
      onIdleHiddenChange: () => {},
      onBadgeChange: (sec) => badges.push(sec),
    });

    // Panel opens mid-countdown
    controller.schedule();
    vi.advanceTimersByTime(2000);
    expect(badges[badges.length - 1]).toBe(3);

    panelOpen = true;
    controller.clear();
    expect(controller.active).toBe(false);
    expect(badges[badges.length - 1]).toBe(5);
    controller.noteActivity();
    expect(controller.active).toBe(false);

    // Panel closes -> resumes
    panelOpen = false;
    controller.schedule();
    expect(controller.active).toBe(true);

    // Manual hide suspends
    manualHidden = true;
    controller.clear();
    controller.noteActivity();
    expect(controller.active).toBe(false);

    manualHidden = false;
    controller.schedule();
    expect(controller.active).toBe(true);

    // Auto-hide disabled suspends
    enabled = false;
    controller.clear();
    controller.noteActivity();
    expect(controller.active).toBe(false);
  });

  it('bounds timer operations to 2 under 10 seconds of 120Hz pointer bursts', () => {
    let setIntervalCalls = 0;
    let clearIntervalCalls = 0;

    const controller = createIdleAutoHide({
      isEnabled: () => true,
      isManualHidden: () => false,
      isPanelOpen: () => false,
      onIdleHiddenChange: () => {},
      onBadgeChange: () => {},
      setIntervalFn: (cb, ms) => {
        setIntervalCalls += 1;
        return globalThis.setInterval(cb, ms);
      },
      clearIntervalFn: (id) => {
        clearIntervalCalls += 1;
        globalThis.clearInterval(id);
      },
    });

    controller.schedule();

    // 10 seconds at 120Hz = 1,200 pointermove events
    const totalEvents = 1200;
    const stepMs = 10000 / totalEvents;
    let elapsed = 0;
    for (let i = 0; i < totalEvents; i++) {
      const nextElapsed = Math.round((i + 1) * stepMs);
      const delta = nextElapsed - elapsed;
      elapsed = nextElapsed;
      if (delta > 0) {
        vi.advanceTimersByTime(delta);
      }
      controller.noteActivity();
    }

    expect(controller.idleHidden).toBe(false);
    expect(setIntervalCalls).toBe(1);
    expect(clearIntervalCalls).toBe(0);

    // After movement stops for 5 seconds, chrome hides and clears the single interval.
    vi.advanceTimersByTime(5250);
    expect(controller.idleHidden).toBe(true);
    expect(setIntervalCalls).toBe(1);
    expect(clearIntervalCalls).toBe(1);
    expect(setIntervalCalls + clearIntervalCalls).toBe(2);
  });

  it('deduplicates onBadgeChange during 120Hz noteActivity bursts while active and suspended over chrome', () => {
    const badges: number[] = [];

    const controller = createIdleAutoHide({
      isEnabled: () => true,
      isManualHidden: () => false,
      isPanelOpen: () => false,
      onIdleHiddenChange: () => {},
      onBadgeChange: (sec) => badges.push(sec),
    });

    controller.schedule();
    expect(badges).toEqual([5]);

    // 1 second of 120Hz active pointer movement should not re-emit 5s.
    const totalEvents = 120;
    let elapsed = 0;
    for (let i = 0; i < totalEvents; i++) {
      const nextElapsed = Math.round(((i + 1) * 1000) / totalEvents);
      const delta = nextElapsed - elapsed;
      elapsed = nextElapsed;
      if (delta > 0) {
        vi.advanceTimersByTime(delta);
      }
      controller.noteActivity();
    }
    expect(badges).toEqual([5]);

    // 1 second of 120Hz pointer movement while suspended over chrome emits zero extra times.
    controller.setOverChrome(true);
    elapsed = 0;
    for (let i = 0; i < totalEvents; i++) {
      const nextElapsed = Math.round(((i + 1) * 1000) / totalEvents);
      const delta = nextElapsed - elapsed;
      elapsed = nextElapsed;
      if (delta > 0) {
        vi.advanceTimersByTime(delta);
      }
      controller.noteActivity();
    }
    expect(badges).toEqual([5]);
  });

  it('emits [5, 4, 3, 2, 1] once per second during a 5s countdown and emits 5 again on wake', () => {
    const badges: number[] = [];

    const controller = createIdleAutoHide({
      isEnabled: () => true,
      isManualHidden: () => false,
      isPanelOpen: () => false,
      onIdleHiddenChange: () => {},
      onBadgeChange: (sec) => badges.push(sec),
    });

    controller.schedule();
    vi.advanceTimersByTime(5000);
    expect(controller.idleHidden).toBe(true);
    expect(badges).toEqual([5, 4, 3, 2, 1]);

    // Waking from idle hide resets the countdown and emits 5 again.
    controller.noteActivity();
    expect(controller.idleHidden).toBe(false);
    expect(badges).toEqual([5, 4, 3, 2, 1, 5]);
  });
});
