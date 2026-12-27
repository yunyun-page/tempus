export interface VisibilityEventTarget {
  addEventListener: (type: 'visibilitychange', listener: () => void) => void;
  removeEventListener: (type: 'visibilitychange', listener: () => void) => void;
}

export interface FrameSchedulerOptions {
  onTick: (rawDt: number, ts: number) => void;
  isStaticMode: () => boolean;
  /** Target frame rate for rAF mode (e.g. 60 active, 30 calm). */
  getTargetFps?: () => number;
  isHidden?: () => boolean;
  maxDt?: number;
  requestAnimationFrame?: (cb: FrameRequestCallback) => number;
  cancelAnimationFrame?: (id: number) => void;
  setTimeout?: (cb: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeout?: (id: ReturnType<typeof setTimeout>) => void;
  now?: () => number;
  perfNow?: () => number;
  visibilityTarget?: VisibilityEventTarget | null;
}

export interface FrameScheduler {
  readonly active: boolean;
  readonly disposed: boolean;
  start: () => void;
  requestUpdate: () => void;
  setPaused: (paused: boolean) => void;
  handleVisibilityChange: () => void;
  dispose: () => void;
}

const DEFAULT_MAX_DT = 0.05;

export function createFrameScheduler(options: FrameSchedulerOptions): FrameScheduler {
  const maxDt = options.maxDt ?? DEFAULT_MAX_DT;
  const isHidden =
    options.isHidden ??
    (() => typeof document !== 'undefined' && document.visibilityState === 'hidden');
  const raf =
    options.requestAnimationFrame ??
    ((cb: FrameRequestCallback) => globalThis.requestAnimationFrame(cb));
  const cancelRaf =
    options.cancelAnimationFrame ?? ((id: number) => globalThis.cancelAnimationFrame(id));
  const setTimeoutFn =
    options.setTimeout ?? ((cb: () => void, ms: number) => globalThis.setTimeout(cb, ms));
  const clearTimeoutFn =
    options.clearTimeout ??
    ((id: ReturnType<typeof setTimeout>) => globalThis.clearTimeout(id));
  const now = options.now ?? (() => Date.now());
  const perfNow =
    options.perfNow ??
    (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const getTargetFps = options.getTargetFps ?? (() => 60);
  const visibilityTarget =
    options.visibilityTarget === undefined
      ? typeof document !== 'undefined'
        ? document
        : null
      : options.visibilityTarget;

  let started = false;
  let disposed = false;
  let paused = false;
  let inTick = false;
  let wasHidden = false;
  let lastTs = 0;
  let rafId: number | null = null;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let scheduleGen = 0;

  const cancelPending = () => {
    scheduleGen += 1;
    if (rafId !== null) {
      const id = rafId;
      rafId = null;
      cancelRaf(id);
    }
    if (timeoutId !== null) {
      const id = timeoutId;
      timeoutId = null;
      clearTimeoutFn(id);
    }
  };

  const nextSecondDelayMs = (): number => {
    const msIntoSecond = ((now() % 1000) + 1000) % 1000;
    return Math.max(1, Math.ceil(1000 - msIntoSecond));
  };

  const scheduleNext = () => {
    if (disposed || !started || paused) return;
    if (isHidden()) {
      wasHidden = true;
      cancelPending();
      return;
    }

    cancelPending();
    const gen = scheduleGen;

    if (options.isStaticMode()) {
      timeoutId = setTimeoutFn(() => {
        if (disposed || gen !== scheduleGen) return;
        timeoutId = null;
        if (isHidden()) {
          wasHidden = true;
          return;
        }
        runTick(perfNow());
      }, nextSecondDelayMs());
    } else {
      rafId = raf((ts: number) => {
        if (disposed || gen !== scheduleGen) return;
        rafId = null;
        if (isHidden()) {
          wasHidden = true;
          return;
        }
        // Pace ticks to the requested FPS on high-refresh displays: skip
        // frames that arrive before the target interval has elapsed.
        const minIntervalMs = 1000 / Math.max(1, getTargetFps());
        if (lastTs > 0 && ts - lastTs < minIntervalMs * 0.8) {
          scheduleNext();
          return;
        }
        runTick(ts);
      });
    }
  };

  const runTick = (ts: number) => {
    if (disposed || paused || isHidden()) return;
    const rawDt = Math.min(maxDt, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;
    inTick = true;
    try {
      options.onTick(rawDt, ts);
    } finally {
      inTick = false;
    }
    if (!disposed) {
      scheduleNext();
    }
  };

  const handleVisibilityChange = () => {
    if (disposed || !started) return;
    if (isHidden()) {
      wasHidden = true;
      cancelPending();
      return;
    }
    if (paused) {
      wasHidden = false;
      return;
    }
    if (wasHidden || (rafId === null && timeoutId === null)) {
      wasHidden = false;
      cancelPending();
      lastTs = perfNow();
      runTick(lastTs);
    }
  };

  const start = () => {
    if (disposed || started) return;
    started = true;
    visibilityTarget?.addEventListener('visibilitychange', handleVisibilityChange);
    lastTs = perfNow();

    if (paused) return;

    if (isHidden()) {
      wasHidden = true;
      return;
    }

    wasHidden = false;
    if (options.isStaticMode()) {
      runTick(lastTs);
    } else {
      scheduleNext();
    }
  };

  const requestUpdate = () => {
    if (disposed || !started || inTick || paused || isHidden()) return;
    if (options.isStaticMode()) {
      cancelPending();
      runTick(perfNow());
      return;
    }
    if (timeoutId !== null || rafId === null) {
      cancelPending();
      scheduleNext();
    }
  };

  const setPaused = (next: boolean) => {
    if (disposed || paused === next) return;
    paused = next;
    if (paused) {
      cancelPending();
      return;
    }
    if (!started || isHidden()) return;
    cancelPending();
    lastTs = perfNow();
    runTick(lastTs);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (started) {
      visibilityTarget?.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    cancelPending();
  };

  return {
    get active() {
      return rafId !== null || timeoutId !== null;
    },
    get disposed() {
      return disposed;
    },
    start,
    requestUpdate,
    setPaused,
    handleVisibilityChange,
    dispose,
  };
}
