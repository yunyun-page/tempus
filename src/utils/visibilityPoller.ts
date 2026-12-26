export interface VisibilityDocument {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

export interface VisibilityPollerOptions {
  /** Polling interval in milliseconds while the document is visible. */
  intervalMs: number;
  /**
   * Minimum elapsed milliseconds since the last run before returning to a
   * visible tab triggers an immediate poll. Defaults to `intervalMs`.
   */
  staleAfterMs?: number;
  /** Callback invoked on visible interval ticks and stale visibility returns. */
  onPoll: () => void;
  /**
   * Optional timestamp (ms since epoch) of the most recent completed or
   * attempted run. Returning `null` indicates no data has been loaded yet and
   * triggers an immediate poll on return to visible.
   */
  getLastRunAt?: () => number | null;
  /** Injectable document for testing. Defaults to global `document`. */
  doc?: VisibilityDocument;
  /** Injectable clock for testing. Defaults to `Date.now`. */
  now?: () => number;
  /** Injectable interval scheduler for testing. */
  setIntervalFn?: (cb: () => void, ms: number) => ReturnType<typeof setInterval>;
  /** Injectable interval clearer for testing. */
  clearIntervalFn?: (id: ReturnType<typeof setInterval>) => void;
}

function defaultSetInterval(cb: () => void, ms: number): ReturnType<typeof setInterval> {
  if (typeof window !== 'undefined' && typeof window.setInterval === 'function') {
    return window.setInterval(cb, ms) as unknown as ReturnType<typeof setInterval>;
  }
  return globalThis.setInterval(cb, ms);
}

function defaultClearInterval(id: ReturnType<typeof setInterval>): void {
  if (typeof window !== 'undefined' && typeof window.clearInterval === 'function') {
    window.clearInterval(id as unknown as number);
    return;
  }
  globalThis.clearInterval(id);
}

/**
 * Starts a visibility-aware interval poller.
 *
 * - Clears the active interval immediately when `visibilityState === 'hidden'`.
 * - Defers interval registration if started while already hidden.
 * - Restarts the interval when returning to `'visible'` and invokes `onPoll`
 *   immediately only when elapsed time since the last run meets or exceeds
 *   `staleAfterMs` (or `getLastRunAt()` returns `null`).
 * - Returns an idempotent dispose function that clears the timer and removes
 *   the `visibilitychange` listener.
 */
export function startVisibilityPoller(options: VisibilityPollerOptions): () => void {
  const {
    intervalMs,
    staleAfterMs = intervalMs,
    onPoll,
    getLastRunAt,
    doc = typeof document !== 'undefined' ? document : undefined,
    now = () => Date.now(),
    setIntervalFn = defaultSetInterval,
    clearIntervalFn = defaultClearInterval,
  } = options;

  let timer: ReturnType<typeof setInterval> | undefined;
  let lastRunAt = now();
  let disposed = false;

  const isHidden = () => doc?.visibilityState === 'hidden';

  const runPoll = () => {
    if (disposed || isHidden()) return;
    lastRunAt = now();
    onPoll();
  };

  const stopTimer = () => {
    if (timer !== undefined) {
      clearIntervalFn(timer);
      timer = undefined;
    }
  };

  const startTimer = () => {
    if (disposed || timer !== undefined || isHidden()) return;
    timer = setIntervalFn(runPoll, intervalMs);
  };

  const isStale = () => {
    if (getLastRunAt) {
      const externalLastRun = getLastRunAt();
      if (externalLastRun === null) return true;
      return now() - externalLastRun >= staleAfterMs;
    }
    return now() - lastRunAt >= staleAfterMs;
  };

  const onVisibilityChange = () => {
    if (disposed) return;
    if (isHidden()) {
      stopTimer();
      return;
    }
    if (doc?.visibilityState === 'visible') {
      const wasStopped = timer === undefined;
      startTimer();
      if (wasStopped && isStale()) {
        runPoll();
      }
    }
  };

  if (!isHidden()) {
    startTimer();
  }
  doc?.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    if (disposed) return;
    disposed = true;
    stopTimer();
    doc?.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
