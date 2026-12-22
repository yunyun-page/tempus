import { describe, expect, it, vi } from 'vitest';
import {
  STORAGE_MOTION_KEY,
  computeEffectiveReducedMotion,
  cycleMotionMode,
  getInitialMotionMode,
  subscribeMediaQuery,
  type MediaQueryListLike,
} from '../motionPreference';

describe('motionPreference', () => {
  it('reads valid saved modes from tempus_motion_v1 and defaults to auto', () => {
    expect(getInitialMotionMode({ getItem: () => null })).toBe('auto');
    expect(getInitialMotionMode({ getItem: () => 'invalid' })).toBe('auto');
    expect(getInitialMotionMode({ getItem: () => 'auto' })).toBe('auto');
    expect(getInitialMotionMode({ getItem: () => 'reduced' })).toBe('reduced');
    expect(getInitialMotionMode({ getItem: () => 'full' })).toBe('full');
    expect(
      getInitialMotionMode({
        getItem: () => {
          throw new Error('storage blocked');
        },
      }),
    ).toBe('auto');

    const spy = vi.fn(() => 'reduced');
    expect(getInitialMotionMode({ getItem: spy })).toBe('reduced');
    expect(spy).toHaveBeenCalledWith(STORAGE_MOTION_KEY);
  });

  it('cycles auto -> reduced -> full -> auto', () => {
    expect(cycleMotionMode('auto')).toBe('reduced');
    expect(cycleMotionMode('reduced')).toBe('full');
    expect(cycleMotionMode('full')).toBe('auto');
  });

  it('computes effective reduced motion from mode and system preference', () => {
    expect(computeEffectiveReducedMotion('auto', false)).toBe(false);
    expect(computeEffectiveReducedMotion('auto', true)).toBe(true);
    expect(computeEffectiveReducedMotion('reduced', false)).toBe(true);
    expect(computeEffectiveReducedMotion('reduced', true)).toBe(true);
    expect(computeEffectiveReducedMotion('full', false)).toBe(false);
    expect(computeEffectiveReducedMotion('full', true)).toBe(false);
  });

  it('subscribes via addEventListener and cleans up on pagehide', () => {
    const listeners = new Set<() => void>();
    const mq: MediaQueryListLike = {
      matches: false,
      addEventListener: vi.fn((_type, fn) => listeners.add(fn)),
      removeEventListener: vi.fn((_type, fn) => listeners.delete(fn)),
    };

    const pagehideHandlers: Array<() => void> = [];
    const onChange = vi.fn();
    const cleanup = subscribeMediaQuery(mq, onChange);
    pagehideHandlers.push(cleanup);

    expect(mq.addEventListener).toHaveBeenCalledWith('change', onChange);
    for (const fn of listeners) fn();
    expect(onChange).toHaveBeenCalledTimes(1);

    // Simulate pagehide cleanup
    for (const fn of pagehideHandlers) fn();
    expect(mq.removeEventListener).toHaveBeenCalledWith('change', onChange);
    expect(listeners.size).toBe(0);

    for (const fn of listeners) fn();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('falls back to legacy addListener/removeListener and cleans up on pagehide', () => {
    const listeners = new Set<() => void>();
    const mq: MediaQueryListLike = {
      matches: true,
      addListener: vi.fn((fn) => listeners.add(fn)),
      removeListener: vi.fn((fn) => listeners.delete(fn)),
    };

    const onChange = vi.fn();
    const cleanup = subscribeMediaQuery(mq, onChange);

    expect(mq.addListener).toHaveBeenCalledWith(onChange);
    for (const fn of listeners) fn();
    expect(onChange).toHaveBeenCalledTimes(1);

    // Simulate pagehide cleanup
    cleanup();
    expect(mq.removeListener).toHaveBeenCalledWith(onChange);
    expect(listeners.size).toBe(0);
  });
});
