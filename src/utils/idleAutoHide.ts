export interface IdleAutoHideOptions {
  idleHideMs?: number;
  tickMs?: number;
  isEnabled: () => boolean;
  isManualHidden: () => boolean;
  isPanelOpen: () => boolean;
  /** Additional suspension conditions (e.g. globe modal open, focus inside chrome). */
  isSuspended?: () => boolean;
  onIdleHiddenChange: (hidden: boolean) => void;
  onBadgeChange: (seconds: number) => void;
  now?: () => number;
  setIntervalFn?: (cb: () => void, ms: number) => ReturnType<typeof setInterval>;
  clearIntervalFn?: (id: ReturnType<typeof setInterval>) => void;
}

export interface IdleActivityOptions {
  overChrome?: boolean;
}

export interface IdleAutoHideController {
  readonly idleHidden: boolean;
  readonly overChrome: boolean;
  readonly active: boolean;
  schedule: () => void;
  clear: () => void;
  noteActivity: (options?: IdleActivityOptions) => void;
  setOverChrome: (over: boolean) => void;
  resetIdleHidden: () => void;
}

const DEFAULT_IDLE_HIDE_MS = 5000;
const DEFAULT_TICK_MS = 250;

export function createIdleAutoHide(options: IdleAutoHideOptions): IdleAutoHideController {
  const idleHideMs = options.idleHideMs ?? DEFAULT_IDLE_HIDE_MS;
  const tickMs = options.tickMs ?? DEFAULT_TICK_MS;
  const idleHideSeconds = Math.max(1, Math.ceil(idleHideMs / 1000));
  const now = options.now ?? (() => Date.now());
  const setIntervalFn =
    options.setIntervalFn ?? ((cb: () => void, ms: number) => globalThis.setInterval(cb, ms));
  const clearIntervalFn =
    options.clearIntervalFn ?? ((id: ReturnType<typeof setInterval>) => globalThis.clearInterval(id));

  let idleHidden = false;
  let overChrome = false;
  let hideAt = 0;
  let intervalId: ReturnType<typeof setInterval> | undefined;
  let lastBadgeSeconds: number | undefined;

  const isSuspended = () =>
    !options.isEnabled() ||
    options.isManualHidden() ||
    overChrome ||
    options.isPanelOpen() ||
    Boolean(options.isSuspended?.());

  const stopInterval = () => {
    if (intervalId !== undefined) {
      clearIntervalFn(intervalId);
      intervalId = undefined;
    }
  };

  const setIdleHidden = (next: boolean) => {
    if (idleHidden === next) return;
    idleHidden = next;
    options.onIdleHiddenChange(next);
  };

  const emitBadge = (seconds: number) => {
    if (lastBadgeSeconds === seconds) return;
    lastBadgeSeconds = seconds;
    options.onBadgeChange(seconds);
  };

  const clear = () => {
    stopInterval();
    emitBadge(idleHideSeconds);
  };

  const tick = () => {
    if (isSuspended()) {
      clear();
      return;
    }
    const remainingMs = hideAt - now();
    if (remainingMs <= 0) {
      stopInterval();
      setIdleHidden(true);
      return;
    }
    const remainingSec = Math.max(1, Math.ceil(remainingMs / 1000));
    emitBadge(remainingSec);
  };

  const schedule = () => {
    if (isSuspended()) {
      clear();
      return;
    }
    hideAt = now() + idleHideMs;
    emitBadge(idleHideSeconds);
    if (intervalId === undefined) {
      intervalId = setIntervalFn(tick, tickMs);
    }
  };

  const noteActivity = (activityOptions?: IdleActivityOptions) => {
    if (idleHidden) {
      setIdleHidden(false);
    }
    if (activityOptions?.overChrome !== undefined) {
      overChrome = activityOptions.overChrome;
    }
    schedule();
  };

  const setOverChrome = (over: boolean) => {
    if (overChrome === over) return;
    overChrome = over;
    if (over) {
      clear();
    } else {
      schedule();
    }
  };

  const resetIdleHidden = () => {
    idleHidden = false;
    options.onIdleHiddenChange(false);
  };

  return {
    get idleHidden() {
      return idleHidden;
    },
    get overChrome() {
      return overChrome;
    },
    get active() {
      return intervalId !== undefined;
    },
    schedule,
    clear,
    noteActivity,
    setOverChrome,
    resetIdleHidden,
  };
}
