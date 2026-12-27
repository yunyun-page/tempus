import type { WeatherCondition, WeatherIntensity } from './skyPalette';
import { DEFAULT_CITY, type CityPreset } from './cities';

export interface LocationInfo {
  id: string;
  isCurrentLocation: boolean;
  source?: 'gps' | 'ip' | 'default';
  name: { ko: string; en: string };
  country: { ko: string; en: string };
  lat: number;
  lon: number;
  timeZone: string;
}

export interface WmoMapping {
  condition: WeatherCondition;
  intensity: WeatherIntensity;
  label: { ko: string; en: string };
}

export const WEATHER_CACHE_TTL_MS = 10 * 60 * 1000;
export const WEATHER_CACHE_MAX_ENTRIES = 32;
export const WEATHER_CACHE_GRID_DEG = 0.02;
export const GEOLOCATION_MAX_AGE_MS = 5 * 60 * 1000;
export const GPS_GRACE_WINDOW_MS = 1_500;
export const REVERSE_GEOCODE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const REVERSE_GEOCODE_CACHE_MAX_ENTRIES = 16;
const REVERSE_GEOCODE_STORAGE_KEY = 'tempus_geocode_v1';

interface CachedWeatherEntry {
  snapshot: WeatherSnapshot;
  cachedAt: number;
}

const weatherCache = new Map<string, CachedWeatherEntry>();
const inFlightWeatherRequests = new Map<string, Promise<WeatherSnapshot>>();
let weatherCacheGeneration = 0;

function isValidCoordinates(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    lat >= -90 &&
    lat <= 90 &&
    Number.isFinite(lon) &&
    lon >= -180 &&
    lon <= 180
  );
}

function weatherCacheKey(lat: number, lon: number): string {
  const quantize = (value: number) =>
    (Math.round(value / WEATHER_CACHE_GRID_DEG) * WEATHER_CACHE_GRID_DEG).toFixed(4);
  return `${quantize(lat)},${quantize(lon)}`;
}

export function getCachedWeather(lat: number, lon: number): WeatherSnapshot | null {
  if (!isValidCoordinates(lat, lon)) {
    return null;
  }
  const key = weatherCacheKey(lat, lon);
  const entry = weatherCache.get(key);
  if (!entry) {
    return null;
  }
  if (Date.now() - entry.cachedAt >= WEATHER_CACHE_TTL_MS) {
    weatherCache.delete(key);
    return null;
  }
  // Refresh LRU order on hit
  weatherCache.delete(key);
  weatherCache.set(key, entry);
  return entry.snapshot;
}

export function clearWeatherCache(): void {
  weatherCacheGeneration += 1;
  weatherCache.clear();
  inFlightWeatherRequests.clear();
}

function setCachedWeather(key: string, snapshot: WeatherSnapshot): void {
  if (weatherCache.has(key)) {
    weatherCache.delete(key);
  } else if (weatherCache.size >= WEATHER_CACHE_MAX_ENTRIES) {
    const oldestKey = weatherCache.keys().next().value;
    if (oldestKey !== undefined) {
      weatherCache.delete(oldestKey);
    }
  }
  weatherCache.set(key, { snapshot, cachedAt: Date.now() });
}

/** One hourly forecast point in the location's local time. */
export interface HourlyForecastPoint {
  /** Local hour of day (0..23) in the location's timezone. */
  hour: number;
  /** Local date (YYYY-MM-DD) so day boundaries can be told apart. */
  dateKey: string;
  temperatureC: number;
  precipitationProbability: number; // 0..100
  precipitationMm: number;
  weatherCode: number;
  cloudCover: number; // 0..100
  windSpeedMs: number;
  isDay: boolean;
}

/** One 15-minute precipitation nowcast point (mm). */
export interface NowcastPoint {
  /** Minutes from the snapshot's fetchedAt (rounded), can be <= 0 for the current slot. */
  offsetMin: number;
  precipitationMm: number;
}

/** Extra current-observation fields (all optional so snapshots stay partial-safe). */
export interface WeatherDetailMetrics {
  apparentTemperatureC?: number;
  relativeHumidityPct?: number;
  dewPointC?: number;
  pressureHpa?: number;
  windGustMs?: number;
  uvIndex?: number;
  visibilityM?: number;
}

export interface WeatherSnapshot extends WeatherDetailMetrics {
  condition: WeatherCondition;
  intensity: WeatherIntensity;
  label: { ko: string; en: string };
  wmoCode: number;
  temperatureC: number;
  cloudCover: number; // 0..100
  windSpeedMs: number;
  windDirectionDeg: number;
  precipitationMm: number;
  rainMm: number;
  snowfallCm: number;
  isDay: boolean;
  sunriseHour: number;
  sunsetHour: number;
  timeZone: string;
  fetchedAt: Date;
  /** UTC offset in seconds reported by the API for the queried coordinates. */
  utcOffsetSeconds?: number;
  /** Hourly forecast starting at the first hour of the local day (up to 48 points). */
  hourly?: HourlyForecastPoint[];
  /** 15-minute precipitation nowcast starting near the current quarter-hour. */
  nowcast15?: NowcastPoint[];
}

export function mapWmoCode(code: number): WmoMapping {
  if (code === 0) {
    return { condition: 'clear', intensity: 'light', label: { ko: '맑음', en: 'Clear' } };
  }
  if (code === 1) {
    return { condition: 'clear', intensity: 'light', label: { ko: '대체로 맑음', en: 'Mainly Clear' } };
  }
  if (code === 2) {
    return { condition: 'cloudy', intensity: 'light', label: { ko: '구름 조금', en: 'Partly Cloudy' } };
  }
  if (code === 3) {
    return { condition: 'cloudy', intensity: 'heavy', label: { ko: '흐림', en: 'Overcast' } };
  }
  if (code === 45 || code === 48) {
    return {
      condition: 'fog',
      intensity: code === 48 ? 'heavy' : 'moderate',
      label: { ko: '안개', en: 'Fog' },
    };
  }
  if (code === 51 || code === 53 || code === 55 || code === 56 || code === 57) {
    const intensity: WeatherIntensity =
      code === 51 || code === 56 ? 'light' : code === 55 || code === 57 ? 'heavy' : 'moderate';
    return { condition: 'rain', intensity, label: { ko: '이슬비', en: 'Drizzle' } };
  }
  if (code === 61 || code === 63 || code === 65 || code === 66 || code === 67) {
    const intensity: WeatherIntensity =
      code === 61 || code === 66 ? 'light' : code === 65 || code === 67 ? 'heavy' : 'moderate';
    return { condition: 'rain', intensity, label: { ko: '비', en: 'Rain' } };
  }
  if (code === 71 || code === 73 || code === 75 || code === 77) {
    const intensity: WeatherIntensity =
      code === 71 || code === 77 ? 'light' : code === 75 ? 'heavy' : 'moderate';
    return { condition: 'snow', intensity, label: { ko: '눈', en: 'Snow' } };
  }
  if (code === 80 || code === 81 || code === 82) {
    const intensity: WeatherIntensity =
      code === 80 ? 'light' : code === 82 ? 'heavy' : 'moderate';
    return { condition: 'rain', intensity, label: { ko: '소나기', en: 'Rain Showers' } };
  }
  if (code === 85 || code === 86) {
    return {
      condition: 'snow',
      intensity: code === 86 ? 'heavy' : 'moderate',
      label: { ko: '눈 소나기', en: 'Snow Showers' },
    };
  }
  if (code === 95 || code === 96 || code === 99) {
    return {
      condition: 'thunderstorm',
      intensity: code === 99 ? 'heavy' : 'moderate',
      label: { ko: '천둥 · 번개', en: 'Thunderstorm' },
    };
  }

  return { condition: 'clear', intensity: 'light', label: { ko: '맑음', en: 'Clear' } };
}

/** Fetch with an abort timeout so a hung third-party API can never stall location/weather sync. */
async function fetchWithTimeout(url: string, timeoutMs = 8_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function numOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Slice the hourly forecast to the next `count` points starting at the
 * location's current local hour (falls back to the first point when the
 * current hour is missing).
 */
export function sliceUpcomingHours(
  hourly: readonly HourlyForecastPoint[] | undefined,
  nowMs: number,
  utcOffsetSeconds: number | undefined,
  count = 24,
): HourlyForecastPoint[] {
  if (!hourly || hourly.length === 0) return [];
  const offset = utcOffsetSeconds ?? -new Date(nowMs).getTimezoneOffset() * 60;
  const localDate = new Date(nowMs + offset * 1000);
  if (Number.isNaN(localDate.getTime())) return hourly.slice(0, count);
  const month = String(localDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(localDate.getUTCDate()).padStart(2, '0');
  const todayKey = `${localDate.getUTCFullYear()}-${month}-${day}`;
  const currentHour = localDate.getUTCHours();
  let start = hourly.findIndex((p) => p.dateKey === todayKey && p.hour === currentHour);
  if (start < 0) start = hourly.findIndex((p) => p.dateKey === todayKey && p.hour > currentHour);
  if (start < 0) start = 0;
  return hourly.slice(start, start + count);
}

export function locationFromCity(
  city: CityPreset,
  options?: { source?: LocationInfo['source']; isCurrentLocation?: boolean },
): LocationInfo {
  return {
    id: city.id,
    isCurrentLocation: options?.isCurrentLocation ?? false,
    source: options?.source ?? 'default',
    name: { ...city.name },
    country: { ...city.country },
    lat: city.lat,
    lon: city.lon,
    timeZone: city.timeZone,
  };
}

function parseIsoHour(iso?: string): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const match = iso.match(/T(\d{2}):(\d{2})/);
  if (!match) return null;
  return Number(match[1]) + Number(match[2]) / 60;
}

/**
 * Open-Meteo `timeformat=unixtime` values are UTC epoch seconds; add the
 * location's UTC offset to get the local hour of day (including DST offset).
 */
function parseEpochHour(value: unknown, utcOffsetSeconds?: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (utcOffsetSeconds === undefined) return null;
  const localMs = (value + utcOffsetSeconds) * 1000;
  if (!Number.isFinite(localMs)) return null;
  const date = new Date(localMs);
  if (Number.isNaN(date.getTime())) return null;
  return date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
}

function parseHourlyForecast(
  hourly: unknown,
  utcOffsetSeconds: number | undefined,
  fetchedAt: Date,
): HourlyForecastPoint[] {
  if (!hourly || typeof hourly !== 'object') return [];
  const h = hourly as Record<string, unknown>;
  const times = Array.isArray(h.time) ? h.time : [];
  if (times.length === 0) return [];
  const offset = utcOffsetSeconds ?? -fetchedAt.getTimezoneOffset() * 60;
  const num = (arr: unknown, i: number, fallback: number): number =>
    Array.isArray(arr) ? numOr(arr[i], fallback) : fallback;
  const points: HourlyForecastPoint[] = [];
  for (let i = 0; i < times.length; i += 1) {
    const epoch = times[i];
    if (typeof epoch !== 'number' || !Number.isFinite(epoch)) continue;
    const date = new Date((epoch + offset) * 1000);
    if (Number.isNaN(date.getTime())) continue;
    const hour = date.getUTCHours();
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const day = String(date.getUTCDate()).padStart(2, '0');
    const code = Math.trunc(num(h.weather_code, i, 0));
    points.push({
      hour,
      dateKey: `${date.getUTCFullYear()}-${month}-${day}`,
      temperatureC: num(h.temperature_2m, i, 15),
      precipitationProbability: num(h.precipitation_probability, i, 0),
      precipitationMm: num(h.precipitation, i, 0),
      weatherCode: code,
      cloudCover: num(h.cloud_cover, i, 0),
      windSpeedMs: num(h.wind_speed_10m, i, 2),
      isDay: num(h.is_day, i, 1) === 1,
    });
  }
  return points.slice(0, 48);
}

function parseNowcast15(minutely: unknown, fetchedAt: Date): NowcastPoint[] {
  if (!minutely || typeof minutely !== 'object') return [];
  const m = minutely as Record<string, unknown>;
  const times = Array.isArray(m.time) ? m.time : [];
  const precip = Array.isArray(m.precipitation) ? m.precipitation : [];
  if (times.length === 0) return [];
  const baseMs = fetchedAt.getTime();
  const points: NowcastPoint[] = [];
  for (let i = 0; i < times.length && i < precip.length; i += 1) {
    const epoch = times[i];
    if (typeof epoch !== 'number' || !Number.isFinite(epoch)) continue;
    const offsetMin = Math.round((epoch * 1000 - baseMs) / 60_000);
    points.push({ offsetMin, precipitationMm: numOr(precip[i], 0) });
  }
  return points.slice(0, 48);
}

export function formatPlaceName(
  city?: string | null,
  locality?: string | null,
  subdivision?: string | null,
): string | null {
  const c = city?.trim() || '';
  const l = locality?.trim() || '';
  const s = subdivision?.trim() || '';

  if (c && l && c !== l) {
    if (c.includes(l)) return c;
    if (l.includes(c)) return l;
    return `${c} ${l}`;
  }
  return c || l || s || null;
}

export interface ReverseGeocodeResult {
  name: { ko: string; en: string };
  country: { ko: string; en: string };
}

export type ReverseGeocodeLang = 'ko' | 'en';

interface ReverseGeocodeCacheEntry {
  name: string;
  country: string;
  cachedAt: number;
}

const reverseGeocodeCache = new Map<string, ReverseGeocodeCacheEntry>();
let reverseGeocodeStorageHydrated = false;

function loadReverseGeocodeStorage(): void {
  if (reverseGeocodeStorageHydrated) return;
  reverseGeocodeStorageHydrated = true;
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(REVERSE_GEOCODE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object') return;
    const now = Date.now();
    for (const [key, value] of Object.entries(parsed)) {
      if (reverseGeocodeCache.size >= REVERSE_GEOCODE_CACHE_MAX_ENTRIES) break;
      if (!value || typeof value !== 'object') continue;
      const entry = value as { name?: unknown; country?: unknown; cachedAt?: unknown };
      if (typeof entry.name !== 'string' || typeof entry.country !== 'string') continue;
      if (typeof entry.cachedAt !== 'number') continue;
      if (now - entry.cachedAt >= REVERSE_GEOCODE_CACHE_TTL_MS) continue;
      reverseGeocodeCache.set(key, {
        name: entry.name,
        country: entry.country,
        cachedAt: entry.cachedAt,
      });
    }
  } catch {
    // Corrupt or unavailable storage is non-fatal.
  }
}

function persistReverseGeocodeCache(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const payload: Record<string, ReverseGeocodeCacheEntry> = {};
    for (const [key, entry] of reverseGeocodeCache) {
      payload[key] = entry;
    }
    localStorage.setItem(REVERSE_GEOCODE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Quota or storage errors are non-fatal.
  }
}

function getCachedReverseGeocode(key: string): ReverseGeocodeCacheEntry | null {
  loadReverseGeocodeStorage();
  const entry = reverseGeocodeCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt >= REVERSE_GEOCODE_CACHE_TTL_MS) {
    reverseGeocodeCache.delete(key);
    return null;
  }
  reverseGeocodeCache.delete(key);
  reverseGeocodeCache.set(key, entry);
  return entry;
}

function setCachedReverseGeocode(key: string, name: string, country: string): void {
  loadReverseGeocodeStorage();
  if (reverseGeocodeCache.has(key)) {
    reverseGeocodeCache.delete(key);
  } else if (reverseGeocodeCache.size >= REVERSE_GEOCODE_CACHE_MAX_ENTRIES) {
    const oldestKey = reverseGeocodeCache.keys().next().value;
    if (oldestKey !== undefined) {
      reverseGeocodeCache.delete(oldestKey);
    }
  }
  reverseGeocodeCache.set(key, { name, country, cachedAt: Date.now() });
  persistReverseGeocodeCache();
}

export function clearReverseGeocodeCache(): void {
  reverseGeocodeCache.clear();
  reverseGeocodeStorageHydrated = false;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(REVERSE_GEOCODE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
}

function resolveReverseGeocodeLang(lang?: ReverseGeocodeLang): ReverseGeocodeLang {
  if (lang === 'ko' || lang === 'en') return lang;
  try {
    const nav = typeof navigator !== 'undefined' ? navigator.language || '' : '';
    return nav.toLowerCase().startsWith('ko') ? 'ko' : 'en';
  } catch {
    return 'en';
  }
}

export async function reverseGeocode(
  lat: number,
  lon: number,
  lang?: ReverseGeocodeLang,
): Promise<ReverseGeocodeResult | null> {
  if (
    !Number.isFinite(lat) ||
    lat < -90 ||
    lat > 90 ||
    !Number.isFinite(lon) ||
    lon < -180 ||
    lon > 180
  ) {
    return null;
  }
  const resolvedLang = resolveReverseGeocodeLang(lang);
  const latKey = lat.toFixed(3);
  const lonKey = lon.toFixed(3);
  const cacheKey = `${latKey},${lonKey},${resolvedLang}`;

  const cached = getCachedReverseGeocode(cacheKey);
  if (cached) {
    return {
      name: { ko: cached.name, en: cached.name },
      country: { ko: cached.country, en: cached.country },
    };
  }

  try {
    const res = await fetchWithTimeout(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(latKey)}&longitude=${encodeURIComponent(lonKey)}&localityLanguage=${resolvedLang}`,
    );
    if (!res.ok) return null;
    const data = await res.json();
    const name = formatPlaceName(data?.city, data?.locality, data?.principalSubdivision);
    const country = typeof data?.countryName === 'string' ? data.countryName.trim() : '';

    if (name || country) {
      const finalName = name || (resolvedLang === 'ko' ? '현재 위치' : 'Current Location');
      setCachedReverseGeocode(cacheKey, finalName, country);
      return {
        name: { ko: finalName, en: finalName },
        country: { ko: country, en: country },
      };
    }
  } catch {
    // Ignore reverse geocode errors
  }
  return null;
}

function getCurrentPositionOnce(
  options: PositionOptions,
): Promise<{ pos: GeolocationPosition | null; denied: boolean }> {
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ pos, denied: false }),
      (err) => resolve({ pos: null, denied: err.code === 1 }),
      options,
    );
  });
}

export async function requestPreciseGeolocation(): Promise<LocationInfo | null> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return null;
  }

  const browserTz =
    Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_CITY.timeZone;

  // Prefer a fast, low-power network/cell fix first; only pay for a
  // high-accuracy GPS fix when the coarse attempt fails.
  let { pos, denied } = await getCurrentPositionOnce({
    enableHighAccuracy: false,
    timeout: 10_000,
    maximumAge: GEOLOCATION_MAX_AGE_MS,
  });

  if (!pos && !denied) {
    const fallback = await getCurrentPositionOnce({
      enableHighAccuracy: true,
      timeout: 30_000,
      maximumAge: GEOLOCATION_MAX_AGE_MS,
    });
    pos = fallback.pos;
  }

  if (!pos) return null;

  const lat = pos.coords.latitude;
  const lon = pos.coords.longitude;

  return {
    id: 'current',
    isCurrentLocation: true,
    source: 'gps',
    name: { ko: '현재 위치', en: 'Current Location' },
    country: { ko: '', en: '' },
    lat,
    lon,
    timeZone: browserTz,
  };
}

export async function detectIpOrDefaultLocation(): Promise<LocationInfo> {
  const browserTz =
    Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_CITY.timeZone;

  try {
    const res = await fetchWithTimeout('https://get.geojs.io/v1/ip/geo.json');
    if (res.ok) {
      const data = await res.json();
      const lat = Number(data.latitude);
      const lon = Number(data.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        return {
          id: 'current',
          isCurrentLocation: true,
          source: 'ip',
          name: {
            ko: data.city || '현재 위치',
            en: data.city || 'Current Location',
          },
          country: {
            ko: data.country || '',
            en: data.country || '',
          },
          lat,
          lon,
          timeZone: data.timezone || browserTz,
        };
      }
    }
  } catch {
    // Ignore IP fallback failure
  }

  return locationFromCity(DEFAULT_CITY, { source: 'default', isCurrentLocation: true });
}

export async function queryGeolocationPermissionState(): Promise<PermissionState | null> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return null;
  }
  try {
    const status = await navigator.permissions.query({
      name: 'geolocation' as PermissionName,
    });
    return status?.state ?? null;
  } catch {
    return null;
  }
}

export interface LocationDetectionHandlers {
  shouldAllowIpFallback: boolean;
  isStale: () => boolean;
  onIpLocation: (loc: LocationInfo) => Promise<void>;
  onGpsLocation: (loc: LocationInfo) => Promise<void>;
  graceWindowMs?: number;
  queryPermission?: () => Promise<PermissionState | null>;
  detectIp?: () => Promise<LocationInfo>;
  requestGps?: () => Promise<LocationInfo | null>;
  onCancelRegister?: (cancel: () => void) => void;
}

export async function runLocationDetection(
  handlers: LocationDetectionHandlers,
): Promise<void> {
  const {
    shouldAllowIpFallback,
    isStale,
    onIpLocation,
    onGpsLocation,
    graceWindowMs = GPS_GRACE_WINDOW_MS,
    queryPermission = queryGeolocationPermissionState,
    detectIp = detectIpOrDefaultLocation,
    requestGps = requestPreciseGeolocation,
    onCancelRegister,
  } = handlers;

  let graceTimer: ReturnType<typeof setTimeout> | null = null;
  let ipFallbackStarted = false;
  let gpsResolved = false;
  let ipFallbackPromise: Promise<void> = Promise.resolve();

  const clearGraceTimer = () => {
    if (graceTimer !== null) {
      clearTimeout(graceTimer);
      graceTimer = null;
    }
  };

  const triggerIpFallback = () => {
    if (!shouldAllowIpFallback || ipFallbackStarted || gpsResolved || isStale()) {
      return;
    }
    ipFallbackStarted = true;
    clearGraceTimer();
    ipFallbackPromise = detectIp().then(async (ipLoc) => {
      if (isStale()) return;
      await onIpLocation(ipLoc);
    });
  };

  onCancelRegister?.(clearGraceTimer);

  const gpsPromise = requestGps()
    .catch(() => null)
    .then(async (gpsLoc) => {
      if (gpsLoc) {
        gpsResolved = true;
        clearGraceTimer();
        if (!isStale()) {
          await onGpsLocation(gpsLoc);
        }
      } else {
        clearGraceTimer();
        triggerIpFallback();
      }
    });

  if (shouldAllowIpFallback) {
    const permPromise = queryPermission()
      .catch(() => null)
      .then((state) => {
        if (ipFallbackStarted || gpsResolved || isStale()) return;
        if (state === 'granted') {
          graceTimer = setTimeout(() => {
            graceTimer = null;
            triggerIpFallback();
          }, graceWindowMs);
        } else {
          triggerIpFallback();
        }
      });

    await Promise.all([gpsPromise, permPromise]);
  } else {
    await gpsPromise;
  }

  clearGraceTimer();
  await ipFallbackPromise;
}

export function watchGeolocationPermission(onGranted: () => void): void {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return;
  }
  navigator.permissions
    .query({ name: 'geolocation' as PermissionName })
    .then((status) => {
      status.addEventListener('change', () => {
        if (status.state === 'granted') {
          onGranted();
        }
      });
    })
    .catch(() => {
      // Permissions API not supported for geolocation
    });
}

export async function fetchLiveWeather(
  lat: number,
  lon: number,
  fallbackTimeZone = DEFAULT_CITY.timeZone,
  options?: { forceRefresh?: boolean },
): Promise<WeatherSnapshot> {
  if (!isValidCoordinates(lat, lon)) {
    throw new RangeError(`Invalid coordinates: lat=${lat}, lon=${lon}`);
  }

  const key = weatherCacheKey(lat, lon);
  const forceRefresh = options?.forceRefresh === true;

  // Join an in-flight request even for forced refreshes so a poll tick and a
  // user action never double-fetch the same coordinates.
  const existing = inFlightWeatherRequests.get(key);
  if (existing) {
    return existing;
  }
  if (!forceRefresh) {
    const cached = getCachedWeather(lat, lon);
    if (cached) {
      return cached;
    }
  }

  const generation = weatherCacheGeneration;
  const requestPromise = (async (): Promise<WeatherSnapshot> => {
    const url =
      `https://api.open-meteo.com/v1/forecast` +
      `?latitude=${encodeURIComponent(lat.toFixed(4))}` +
      `&longitude=${encodeURIComponent(lon.toFixed(4))}` +
      `&current=temperature_2m,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,precipitation,rain,snowfall,is_day` +
      `,apparent_temperature,relative_humidity_2m,dew_point_2m,pressure_msl,wind_gusts_10m,uv_index,visibility` +
      `&daily=sunrise,sunset` +
      `&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,cloud_cover,wind_speed_10m,is_day` +
      `&minutely_15=precipitation` +
      `&wind_speed_unit=ms` +
      `&timezone=auto` +
      `&forecast_days=2` +
      `&forecast_minutely_15=48` +
      `&timeformat=unixtime`;

    const res = await fetchWithTimeout(url, 10_000);
    if (!res.ok) {
      throw new Error(`Open-Meteo request failed: ${res.status}`);
    }
    const data = await res.json();
    const cur = data.current ?? {};
    const wmoCode = Math.trunc(numOr(cur.weather_code, 0));
    const mapped = mapWmoCode(wmoCode);

    const utcOffsetSeconds = Number.isFinite(data.utc_offset_seconds)
      ? Number(data.utc_offset_seconds)
      : undefined;
    const sunriseHour =
      parseEpochHour(data.daily?.sunrise?.[0], utcOffsetSeconds) ??
      parseIsoHour(data.daily?.sunrise?.[0]) ??
      6.78;
    const sunsetHour =
      parseEpochHour(data.daily?.sunset?.[0], utcOffsetSeconds) ??
      parseIsoHour(data.daily?.sunset?.[0]) ??
      18.37;

    const fetchedAt = new Date();
    const snapshot: WeatherSnapshot = {
      condition: mapped.condition,
      intensity: mapped.intensity,
      label: mapped.label,
      wmoCode,
      temperatureC: numOr(cur.temperature_2m, 15),
      cloudCover: numOr(cur.cloud_cover, 0),
      windSpeedMs: numOr(cur.wind_speed_10m, 2),
      windDirectionDeg: numOr(cur.wind_direction_10m, 220),
      precipitationMm: numOr(cur.precipitation, 0),
      rainMm: numOr(cur.rain, 0),
      snowfallCm: numOr(cur.snowfall, 0),
      isDay: cur.is_day === 1,
      sunriseHour,
      sunsetHour,
      timeZone: typeof data.timezone === 'string' && data.timezone ? data.timezone : fallbackTimeZone,
      fetchedAt,
    };
    if (utcOffsetSeconds !== undefined) snapshot.utcOffsetSeconds = utcOffsetSeconds;

    const optionalMetric = (value: unknown): number | undefined =>
      typeof value === 'number' && Number.isFinite(value) ? value : undefined;
    const apparentTemperatureC = optionalMetric(cur.apparent_temperature);
    if (apparentTemperatureC !== undefined) snapshot.apparentTemperatureC = apparentTemperatureC;
    const relativeHumidityPct = optionalMetric(cur.relative_humidity_2m);
    if (relativeHumidityPct !== undefined) snapshot.relativeHumidityPct = relativeHumidityPct;
    const dewPointC = optionalMetric(cur.dew_point_2m);
    if (dewPointC !== undefined) snapshot.dewPointC = dewPointC;
    const pressureHpa = optionalMetric(cur.pressure_msl);
    if (pressureHpa !== undefined) snapshot.pressureHpa = pressureHpa;
    const windGustMs = optionalMetric(cur.wind_gusts_10m);
    if (windGustMs !== undefined) snapshot.windGustMs = windGustMs;
    const uvIndex = optionalMetric(cur.uv_index);
    if (uvIndex !== undefined) snapshot.uvIndex = uvIndex;
    const visibilityM = optionalMetric(cur.visibility);
    if (visibilityM !== undefined) snapshot.visibilityM = visibilityM;

    const hourly = parseHourlyForecast(data.hourly, utcOffsetSeconds, fetchedAt);
    if (hourly.length > 0) snapshot.hourly = hourly;
    const nowcast15 = parseNowcast15(data.minutely_15, fetchedAt);
    if (nowcast15.length > 0) snapshot.nowcast15 = nowcast15;

    if (generation === weatherCacheGeneration) {
      setCachedWeather(key, snapshot);
    }

    return snapshot;
  })();

  inFlightWeatherRequests.set(key, requestPromise);

  try {
    return await requestPromise;
  } finally {
    if (inFlightWeatherRequests.get(key) === requestPromise) {
      inFlightWeatherRequests.delete(key);
    }
  }
}
