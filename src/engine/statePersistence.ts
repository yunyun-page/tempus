import { WORLD_CITIES, type CityPreset } from './cities';
import type { WeatherSnapshot } from './weatherService';

export const STORAGE_CITY_KEY = 'tempus_city_v1';
export const STORAGE_WEATHER_SNAPSHOT_KEY = 'tempus_weather_snapshot_v1';

/** Cached weather older than this is ignored on boot. */
export const PERSISTED_WEATHER_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type PersistStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): PersistStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function findCityById(id: string): CityPreset | null {
  return WORLD_CITIES.find((c) => c.id === id) ?? null;
}

/** Persist the user's selected preset city id (null = "my location"). */
export function savePersistedCityId(
  cityId: string | null,
  storage: PersistStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    if (cityId) storage.setItem(STORAGE_CITY_KEY, cityId);
    else storage.removeItem(STORAGE_CITY_KEY);
  } catch {
    // Ignore storage errors; in-memory state still applies.
  }
}

export function loadPersistedCityId(
  storage: PersistStorage | null = defaultStorage(),
): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_CITY_KEY);
    if (!raw) return null;
    return findCityById(raw) ? raw : null;
  } catch {
    return null;
  }
}

interface PersistedWeatherPayload {
  version: 1;
  lat: number;
  lon: number;
  savedAt: number;
  snapshot: Record<string, unknown>;
}

/** Serialize a snapshot (Date -> ISO string) and store it for offline/instant boot. */
export function savePersistedWeather(
  lat: number,
  lon: number,
  snapshot: WeatherSnapshot,
  storage: PersistStorage | null = defaultStorage(),
  nowMs: number = Date.now(),
): void {
  if (!storage) return;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  try {
    const { fetchedAt, ...rest } = snapshot;
    const payload: PersistedWeatherPayload = {
      version: 1,
      lat,
      lon,
      savedAt: nowMs,
      snapshot: {
        ...rest,
        fetchedAt: fetchedAt instanceof Date ? fetchedAt.toISOString() : String(fetchedAt ?? ''),
      },
    };
    storage.setItem(STORAGE_WEATHER_SNAPSHOT_KEY, JSON.stringify(payload));
  } catch {
    // Quota or serialization errors are non-fatal.
  }
}

export interface PersistedWeatherResult {
  snapshot: WeatherSnapshot;
  /** True when savedAt is older than the live TTL (10 minutes) — display as cached. */
  stale: boolean;
}

/**
 * Load the persisted snapshot when it matches the requested coordinates and
 * is not older than `PERSISTED_WEATHER_MAX_AGE_MS`. Returns null otherwise.
 */
export function loadPersistedWeather(
  lat: number,
  lon: number,
  storage: PersistStorage | null = defaultStorage(),
  nowMs: number = Date.now(),
): PersistedWeatherResult | null {
  if (!storage) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  try {
    const raw = storage.getItem(STORAGE_WEATHER_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedWeatherPayload> | null;
    if (!parsed || parsed.version !== 1 || !parsed.snapshot) return null;
    if (typeof parsed.lat !== 'number' || typeof parsed.lon !== 'number') return null;
    if (Math.abs(parsed.lat - lat) > 0.01 || Math.abs(parsed.lon - lon) > 0.01) return null;
    const savedAt = typeof parsed.savedAt === 'number' ? parsed.savedAt : Number.NaN;
    if (!Number.isFinite(savedAt)) return null;
    const age = nowMs - savedAt;
    if (age < 0 || age > PERSISTED_WEATHER_MAX_AGE_MS) return null;

    const rawSnapshot = parsed.snapshot;
    const fetchedAtRaw = rawSnapshot.fetchedAt;
    const fetchedAt = new Date(typeof fetchedAtRaw === 'string' ? fetchedAtRaw : savedAt);
    if (Number.isNaN(fetchedAt.getTime())) return null;
    const snapshot = {
      ...(rawSnapshot as unknown as WeatherSnapshot),
      fetchedAt,
    };
    return { snapshot, stale: age >= 10 * 60 * 1000 };
  } catch {
    return null;
  }
}

export function clearPersistedWeather(
  storage: PersistStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_WEATHER_SNAPSHOT_KEY);
  } catch {
    // ignore
  }
}
