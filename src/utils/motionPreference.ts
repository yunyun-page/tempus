export const STORAGE_MOTION_KEY = 'tempus_motion_v1';

export type MotionMode = 'auto' | 'reduced' | 'full';

export function getInitialMotionMode(storage: Pick<Storage, 'getItem'> | null = getSafeLocalStorage()): MotionMode {
  try {
    const saved = storage?.getItem(STORAGE_MOTION_KEY);
    if (saved === 'auto' || saved === 'reduced' || saved === 'full') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'auto';
}

export function cycleMotionMode(current: MotionMode): MotionMode {
  return current === 'auto' ? 'reduced' : current === 'reduced' ? 'full' : 'auto';
}

export function computeEffectiveReducedMotion(mode: MotionMode, systemMatches: boolean): boolean {
  return mode === 'reduced' || (mode === 'auto' && systemMatches);
}

export interface MediaQueryListLike {
  matches: boolean;
  addEventListener?: (type: 'change', listener: () => void) => void;
  removeEventListener?: (type: 'change', listener: () => void) => void;
  addListener?: (listener: () => void) => void;
  removeListener?: (listener: () => void) => void;
}

export function subscribeMediaQuery(
  mq: MediaQueryListLike,
  onChange: () => void,
): () => void {
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', onChange);
    return () => {
      mq.removeEventListener?.('change', onChange);
    };
  }
  if (typeof mq.addListener === 'function') {
    mq.addListener(onChange);
    return () => {
      mq.removeListener?.(onChange);
    };
  }
  return () => {};
}

function getSafeLocalStorage(): Pick<Storage, 'getItem'> | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}
