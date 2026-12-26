/**
 * Lightweight device quality tiering (Track A6 / C3 foundation).
 * Pure, signal-driven initial tier plus an EMA-based downgrade ladder:
 * high (1.75 DPR cap) -> medium (1.4) -> low (1.0). Never disables rendering;
 * reduced-motion is handled separately by MotionPreference.
 */

export type QualityTier = 'high' | 'medium' | 'low';

/** Pixel ratio caps per tier (mirrors the previous single 1.75 clamp). */
export const DPR_CAP_BY_TIER: Record<QualityTier, number> = {
  high: 1.75,
  medium: 1.4,
  low: 1.0,
};

export interface DeviceSignals {
  coarsePointer?: boolean;
  hardwareConcurrency?: number;
  deviceMemoryGb?: number;
  reducedMotion?: boolean;
}

/** Choose the starting tier from cheap capability hints; defaults to high. */
export function pickInitialQualityTier(signals: DeviceSignals): QualityTier {
  if (signals.reducedMotion) return 'low';
  const cores = signals.hardwareConcurrency;
  const mem = signals.deviceMemoryGb;
  if (typeof cores === 'number' && cores > 0 && cores <= 2) return 'low';
  if (typeof mem === 'number' && mem > 0 && mem <= 2) return 'low';
  if (signals.coarsePointer || (typeof cores === 'number' && cores > 0 && cores <= 4)) {
    return 'medium';
  }
  return 'high';
}

/** Next lower tier for sustained low frame rates; null when already at low. */
export function nextLowerTier(tier: QualityTier): QualityTier | null {
  if (tier === 'high') return 'medium';
  if (tier === 'medium') return 'low';
  return null;
}

export function dprCapForTier(tier: QualityTier): number {
  return DPR_CAP_BY_TIER[tier];
}

export interface QualityMonitorOptions {
  initialTier?: QualityTier;
  /** Frames per second below which the tier steps down (after grace). */
  lowFpsThreshold?: number;
  /** Seconds of sustained low FPS before downgrading. Default 6s. */
  sustainSeconds?: number;
  now?: () => number;
}

export interface QualityMonitor {
  readonly tier: QualityTier;
  /** Feed frame deltas (seconds) from the render loop. Returns true when tier changed. */
  sample(dtSeconds: number): boolean;
  /** Override the tier (e.g. reduced-motion -> low). Returns true when changed. */
  setTier(tier: QualityTier): boolean;
}

/**
 * Tracks recent frame rate and steps down one tier at a time when sustained
 * low FPS is observed. Hysteresis: one downgrade per `sustainSeconds`.
 */
export function createQualityMonitor(options: QualityMonitorOptions = {}): QualityMonitor {
  const lowFpsThreshold = options.lowFpsThreshold ?? 24;
  const sustainSeconds = options.sustainSeconds ?? 6;
  const now = options.now ?? (() => Date.now());
  let tier: QualityTier = options.initialTier ?? 'high';
  let lowAccumSec = 0;
  let lastChangeMs = now();

  return {
    get tier() {
      return tier;
    },
    setTier(next: QualityTier): boolean {
      if (next === tier) return false;
      tier = next;
      lowAccumSec = 0;
      lastChangeMs = now();
      return true;
    },
    sample(dtSeconds: number): boolean {
      if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return false;
      // Ignore tab-resume spikes / long pauses.
      if (dtSeconds > 0.25) return false;
      const fps = 1 / dtSeconds;
      if (fps < lowFpsThreshold) {
        lowAccumSec += dtSeconds;
      } else {
        lowAccumSec = Math.max(0, lowAccumSec - dtSeconds * 0.5);
      }
      const lower = nextLowerTier(tier);
      if (!lower) return false;
      if (lowAccumSec >= sustainSeconds && now() - lastChangeMs >= sustainSeconds * 1000) {
        tier = lower;
        lowAccumSec = 0;
        lastChangeMs = now();
        return true;
      }
      return false;
    },
  };
}
