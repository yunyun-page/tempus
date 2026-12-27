import { describe, expect, it } from 'vitest';
import {
  DPR_CAP_BY_TIER,
  createQualityMonitor,
  dprCapForTier,
  nextLowerTier,
  pickInitialQualityTier,
} from '../qualityTier';

describe('qualityTier', () => {
  it('picks an initial tier from cheap device signals', () => {
    expect(pickInitialQualityTier({})).toBe('high');
    expect(pickInitialQualityTier({ reducedMotion: true, hardwareConcurrency: 16 })).toBe('low');
    expect(pickInitialQualityTier({ hardwareConcurrency: 2 })).toBe('low');
    expect(pickInitialQualityTier({ deviceMemoryGb: 2 })).toBe('low');
    expect(pickInitialQualityTier({ coarsePointer: true, hardwareConcurrency: 8 })).toBe('medium');
    expect(pickInitialQualityTier({ hardwareConcurrency: 4 })).toBe('medium');
    expect(pickInitialQualityTier({ hardwareConcurrency: 8, deviceMemoryGb: 8 })).toBe('high');
  });

  it('maps tiers to DPR caps and a downward ladder', () => {
    expect(DPR_CAP_BY_TIER).toEqual({ high: 1.75, medium: 1.4, low: 1.0 });
    expect(dprCapForTier('medium')).toBe(1.4);
    expect(nextLowerTier('high')).toBe('medium');
    expect(nextLowerTier('medium')).toBe('low');
    expect(nextLowerTier('low')).toBeNull();
  });

  it('steps down one tier after sustained low FPS and stops at low', () => {
    let nowMs = 0;
    const monitor = createQualityMonitor({ initialTier: 'high', now: () => nowMs });

    // 48 samples at 8 FPS over exactly 6 seconds -> downgrade to medium.
    let downgraded = false;
    for (let i = 0; i < 48; i += 1) {
      nowMs += 125;
      downgraded = monitor.sample(0.125) || downgraded;
    }
    expect(downgraded).toBe(true);
    expect(monitor.tier).toBe('medium');

    for (let i = 0; i < 48; i += 1) {
      nowMs += 125;
      monitor.sample(0.125);
    }
    expect(monitor.tier).toBe('low');

    for (let i = 0; i < 96; i += 1) {
      nowMs += 125;
      expect(monitor.sample(0.125)).toBe(false);
    }
    expect(monitor.tier).toBe('low');
  });

  it('ignores healthy frame rates and tab-resume spikes', () => {
    let nowMs = 0;
    const monitor = createQualityMonitor({ now: () => nowMs });

    for (let i = 0; i < 120; i += 1) {
      nowMs += 16;
      expect(monitor.sample(0.016)).toBe(false);
    }
    for (let i = 0; i < 60; i += 1) {
      nowMs += 1000;
      expect(monitor.sample(1)).toBe(false);
    }
    expect(monitor.sample(Number.NaN)).toBe(false);
    expect(monitor.sample(0)).toBe(false);
    expect(monitor.tier).toBe('high');
  });

  it('setTier overrides the tier and reports whether it changed', () => {
    const monitor = createQualityMonitor({ initialTier: 'high' });
    expect(monitor.setTier('low')).toBe(true);
    expect(monitor.tier).toBe('low');
    expect(monitor.setTier('low')).toBe(false);
    expect(monitor.setTier('medium')).toBe(true);
  });
});
