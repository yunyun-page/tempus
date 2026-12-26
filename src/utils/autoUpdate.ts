import { startVisibilityPoller } from './visibilityPoller';

const STORAGE_RELOADED_BUILD_KEY = 'tempus_reloaded_build_v1';
const STORAGE_JUST_UPDATED_KEY = 'tempus_just_updated_v1';
const DEFAULT_CHECK_INTERVAL_MS = 5 * 60 * 1000;
const VISIBILITY_THROTTLE_MS = 30 * 1000;
const DEFAULT_FETCH_TIMEOUT_MS = 8_000;

export type UpdateStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface AutoUpdateOptions {
  currentBuildId: string;
  intervalMs?: number;
  timeoutMs?: number;
  versionUrl?: string;
  fetchImpl?: typeof fetch;
  reloadImpl?: () => void;
  storage?: UpdateStorage | null;
}

export function consumeJustUpdatedFlag(storage: UpdateStorage | null = safeSessionStorage()): boolean {
  try {
    if (storage?.getItem(STORAGE_JUST_UPDATED_KEY) !== 'true') return false;
    storage.removeItem(STORAGE_JUST_UPDATED_KEY);
    return true;
  } catch {
    return false;
  }
}

export async function checkForAppUpdate(options: AutoUpdateOptions): Promise<boolean> {
  const {
    currentBuildId,
    timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
    versionUrl = '/version.json',
    fetchImpl = window.fetch.bind(window),
    reloadImpl = () => window.location.reload(),
    storage = safeSessionStorage(),
  } = options;

  if (!currentBuildId) return false;

  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort();
      reject(new Error('Update check timed out'));
    }, timeoutMs);
  });

  try {
    const sep = versionUrl.includes('?') ? '&' : '?';
    const fetchPromise = Promise.resolve(
      fetchImpl(`${versionUrl}${sep}t=${Date.now()}`, {
        cache: 'no-store',
        signal: controller.signal,
      }),
    );
    void fetchPromise.catch(() => {});
    const res = await Promise.race([fetchPromise, timeoutPromise]);
    if (!res.ok) return false;

    const jsonPromise = Promise.resolve(res.json() as Promise<{ buildId?: unknown }>);
    void jsonPromise.catch(() => {});
    const data = await Promise.race([jsonPromise, timeoutPromise]);
    const latestBuildId = typeof data?.buildId === 'string' ? data.buildId.trim() : '';
    if (!latestBuildId || latestBuildId === currentBuildId) return false;

    try {
      if (storage?.getItem(STORAGE_RELOADED_BUILD_KEY) === latestBuildId) {
        return false;
      }
      storage?.setItem(STORAGE_RELOADED_BUILD_KEY, latestBuildId);
      storage?.setItem(STORAGE_JUST_UPDATED_KEY, 'true');
    } catch {
      // Proceed with reload even if storage is unavailable.
    }

    reloadImpl();
    return true;
  } catch {
    return false;
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
}

export function startAutoUpdate(options: AutoUpdateOptions): () => void {
  const intervalMs = options.intervalMs ?? DEFAULT_CHECK_INTERVAL_MS;
  const reloadImpl = options.reloadImpl ?? (() => window.location.reload());
  const storage = options.storage ?? safeSessionStorage();
  let inFlight = false;

  const runCheck = () => {
    if (inFlight) return;
    inFlight = true;
    void checkForAppUpdate(options).finally(() => {
      inFlight = false;
    });
  };

  const stopPolling = startVisibilityPoller({
    intervalMs,
    staleAfterMs: VISIBILITY_THROTTLE_MS,
    onPoll: runCheck,
  });

  const onPreloadError = () => {
    const marker = `preload:${options.currentBuildId}`;
    try {
      if (storage?.getItem(STORAGE_RELOADED_BUILD_KEY) === marker) return;
      storage?.setItem(STORAGE_RELOADED_BUILD_KEY, marker);
      storage?.setItem(STORAGE_JUST_UPDATED_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
    reloadImpl();
  };
  window.addEventListener('vite:preloadError', onPreloadError);

  return () => {
    stopPolling();
    window.removeEventListener('vite:preloadError', onPreloadError);
  };
}

function safeSessionStorage(): UpdateStorage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}
