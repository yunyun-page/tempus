import { afterEach, describe, expect, it, vi } from 'vitest';
import { WORLD_CITIES } from '../cities';
import {
  clearWeatherCache,
  detectIpOrDefaultLocation,
  fetchLiveWeather,
  formatPlaceName,
  GEOLOCATION_MAX_AGE_MS,
  getCachedWeather,
  GPS_GRACE_WINDOW_MS,
  mapWmoCode,
  queryGeolocationPermissionState,
  requestPreciseGeolocation,
  reverseGeocode,
  runLocationDetection,
  WEATHER_CACHE_MAX_ENTRIES,
  WEATHER_CACHE_TTL_MS,
  type LocationInfo,
} from '../weatherService';

describe('weatherService.mapWmoCode', () => {
  it('maps clear and cloudy WMO codes accurately', () => {
    expect(mapWmoCode(0).condition).toBe('clear');
    expect(mapWmoCode(2).condition).toBe('cloudy');
    expect(mapWmoCode(3)).toMatchObject({ condition: 'cloudy', intensity: 'heavy' });
  });

  it('maps fog codes accurately', () => {
    expect(mapWmoCode(45).condition).toBe('fog');
    expect(mapWmoCode(48)).toMatchObject({ condition: 'fog', intensity: 'heavy' });
  });

  it('maps drizzle, rain, and shower codes accurately', () => {
    expect(mapWmoCode(51)).toMatchObject({ condition: 'rain', intensity: 'light' });
    expect(mapWmoCode(63)).toMatchObject({ condition: 'rain', intensity: 'moderate' });
    expect(mapWmoCode(65)).toMatchObject({ condition: 'rain', intensity: 'heavy' });
    expect(mapWmoCode(82)).toMatchObject({ condition: 'rain', intensity: 'heavy' });
  });

  it('maps snow codes accurately', () => {
    expect(mapWmoCode(71)).toMatchObject({ condition: 'snow', intensity: 'light' });
    expect(mapWmoCode(75)).toMatchObject({ condition: 'snow', intensity: 'heavy' });
    expect(mapWmoCode(86)).toMatchObject({ condition: 'snow', intensity: 'heavy' });
  });

  it('maps thunderstorm codes accurately', () => {
    expect(mapWmoCode(95).condition).toBe('thunderstorm');
    expect(mapWmoCode(99)).toMatchObject({ condition: 'thunderstorm', intensity: 'heavy' });
  });
});

describe('weatherService.formatPlaceName', () => {
  it('combines distinct city and locality names', () => {
    expect(formatPlaceName('서울특별시', '강남구', '서울')).toBe('서울특별시 강남구');
  });

  it('avoids duplicate names when city and locality match or overlap', () => {
    expect(formatPlaceName('파주시', '파주시', '경기도')).toBe('파주시');
    expect(formatPlaceName('Seoul', 'Seoul', 'Seoul')).toBe('Seoul');
    expect(formatPlaceName('서울특별시 강남구', '강남구', '서울')).toBe('서울특별시 강남구');
  });

  it('falls back to subdivision when city and locality are empty', () => {
    expect(formatPlaceName('', '', '경기도')).toBe('경기도');
    expect(formatPlaceName(null, null, null)).toBeNull();
  });
});

describe('weatherService.fetchLiveWeather', () => {
  afterEach(() => {
    clearWeatherCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('maps a successful Open-Meteo payload, parsing sunrise/sunset hours', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          timezone: 'Asia/Seoul',
          current: {
            temperature_2m: 21.4,
            weather_code: 63,
            cloud_cover: 55,
            wind_speed_10m: 3.1,
            wind_direction_10m: 140,
            precipitation: 0.4,
            rain: 0.4,
            snowfall: 0,
            is_day: 1,
          },
          daily: { sunrise: ['2026-12-04T06:47'], sunset: ['2026-12-04T18:22'] },
        }),
      })),
    );

    const snap = await fetchLiveWeather(37.5665, 126.978);
    expect(snap.condition).toBe('rain');
    expect(snap.intensity).toBe('moderate');
    expect(snap.temperatureC).toBeCloseTo(21.4);
    expect(snap.sunriseHour).toBeCloseTo(6 + 47 / 60, 5);
    expect(snap.sunsetHour).toBeCloseTo(18 + 22 / 60, 5);
    expect(snap.timeZone).toBe('Asia/Seoul');
    expect(snap.isDay).toBe(true);
  });

  it('falls back safely when numeric fields are NaN/missing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          current: { temperature_2m: Number.NaN, weather_code: 0 },
          daily: {},
        }),
      })),
    );

    const snap = await fetchLiveWeather(37.5665, 126.978, 'Asia/Tokyo');
    expect(snap.temperatureC).toBe(15);
    expect(snap.sunriseHour).toBeCloseTo(6.78, 5);
    expect(snap.timeZone).toBe('Asia/Tokyo');
  });

  it('throws on HTTP failure and on out-of-range coordinates', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })),
    );
    await expect(fetchLiveWeather(37.5665, 126.978)).rejects.toThrow('503');
    await expect(fetchLiveWeather(999, 126.978)).rejects.toThrow(RangeError);
    await expect(fetchLiveWeather(Number.NaN, 126.978)).rejects.toThrow(RangeError);
  });
});

describe('weatherService.reverseGeocode', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('encodes coordinates rounded to 6 decimals and resolves bilingual place names', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('localityLanguage=ko')) {
        return {
          ok: true,
          json: async () => ({ city: '서울특별시', locality: '강남구', countryName: '대한민국' }),
        };
      }
      return {
        ok: true,
        json: async () => ({ city: 'Seoul', locality: 'Gangnam-gu', countryName: 'South Korea' }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const geo = await reverseGeocode(37.56651234, 126.97801234);
    const geoCalls = fetchMock.mock.calls
      .map(([url]) => url)
      .filter((url) => url.includes('api.bigdatacloud.net'));
    expect(geoCalls).toHaveLength(2);
    for (const url of geoCalls) {
      expect(url).toContain('latitude=37.566512');
      expect(url).toContain('longitude=126.978012');
    }
    expect(geo).toEqual({
      name: { ko: '서울특별시 강남구', en: 'Seoul Gangnam-gu' },
      country: { ko: '대한민국', en: 'South Korea' },
    });
  });

  it('skips reverse-geocode when coordinates are out of range', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    expect(await reverseGeocode(120, -200)).toBeNull();
    expect(await reverseGeocode(Number.NaN, 126.978)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('weatherService decoupled location detection and parallel weather fetch', () => {
  afterEach(() => {
    clearWeatherCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('detectIpOrDefaultLocation resolves after get.geojs.io without calling api.bigdatacloud.net', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('get.geojs.io')) {
        return {
          ok: true,
          json: async () => ({
            latitude: 37.56651234,
            longitude: 126.97801234,
            city: 'Seoul',
            country: 'South Korea',
            timezone: 'Asia/Seoul',
          }),
        };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const loc = await detectIpOrDefaultLocation();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain('get.geojs.io');
    expect(loc).toMatchObject({
      id: 'current',
      isCurrentLocation: true,
      source: 'ip',
      name: { ko: 'Seoul', en: 'Seoul' },
      country: { ko: 'South Korea', en: 'South Korea' },
      lat: 37.56651234,
      lon: 126.97801234,
      timeZone: 'Asia/Seoul',
    });
  });

  it('requestPreciseGeolocation resolves after geolocation without calling api.bigdatacloud.net', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (success: PositionCallback) => {
          success({
            coords: { latitude: 35.6762, longitude: 139.6503 },
          } as GeolocationPosition);
        },
      },
    });

    const loc = await requestPreciseGeolocation();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(loc).toMatchObject({
      id: 'current',
      isCurrentLocation: true,
      source: 'gps',
      name: { ko: '현재 위치', en: 'Current Location' },
      country: { ko: '', en: '' },
      lat: 35.6762,
      lon: 139.6503,
    });
  });

  it('starts fetchLiveWeather immediately after get.geojs.io even when api.bigdatacloud.net stalls', async () => {
    let geoIpEndMs = 0;
    let openMeteoStartMs = 0;
    const resolveReverseGeocodes: Array<(value: unknown) => void> = [];

    const fetchMock = vi.fn((url: string) => {
      if (url.includes('get.geojs.io')) {
        return new Promise((resolve) => {
          setTimeout(() => {
            geoIpEndMs = performance.now();
            resolve({
              ok: true,
              json: async () => ({
                latitude: 37.5665,
                longitude: 126.978,
                city: 'Seoul',
                country: 'South Korea',
                timezone: 'Asia/Seoul',
              }),
            });
          }, 10);
        });
      }
      if (url.includes('api.open-meteo.com')) {
        openMeteoStartMs = performance.now();
        return Promise.resolve({
          ok: true,
          json: async () => ({
            timezone: 'Asia/Seoul',
            current: {
              temperature_2m: 18.2,
              weather_code: 0,
              cloud_cover: 10,
              wind_speed_10m: 2.5,
              wind_direction_10m: 180,
              precipitation: 0,
              rain: 0,
              snowfall: 0,
              is_day: 1,
            },
            daily: { sunrise: ['2026-12-04T07:10'], sunset: ['2026-12-04T17:20'] },
          }),
        });
      }
      if (url.includes('api.bigdatacloud.net')) {
        // Stalled reverse-geocode response (simulating an 8,000 ms hang)
        return new Promise((resolve) => {
          resolveReverseGeocodes.push(resolve);
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const loc = await detectIpOrDefaultLocation();
    const weatherPromise = fetchLiveWeather(loc.lat, loc.lon, loc.timeZone);
    const reverseGeoPromise = reverseGeocode(loc.lat, loc.lon);

    const weather = await weatherPromise;
    expect(weather.temperatureC).toBeCloseTo(18.2);
    expect(openMeteoStartMs).toBeGreaterThanOrEqual(geoIpEndMs);
    expect(openMeteoStartMs - geoIpEndMs).toBeLessThan(5);

    // Clean up stalled reverse-geocode promises so no handles leak
    for (const resolve of resolveReverseGeocodes) {
      resolve({ ok: false, json: async () => ({}) });
    }
    await reverseGeoPromise;
  });
});

function makeOpenMeteoResponse(tempC: number, timeZone = 'Asia/Seoul') {
  return {
    ok: true,
    json: async () => ({
      timezone: timeZone,
      current: {
        temperature_2m: tempC,
        weather_code: 0,
        cloud_cover: 15,
        wind_speed_10m: 2.4,
        wind_direction_10m: 180,
        precipitation: 0,
        rain: 0,
        snowfall: 0,
        is_day: 1,
      },
      daily: { sunrise: ['2026-12-04T07:00'], sunset: ['2026-12-04T17:30'] },
    }),
  };
}

describe('weatherService weather TTL cache and in-flight deduplication', () => {
  afterEach(() => {
    clearWeatherCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('caches snapshots for 10 minutes keyed by 4-decimal coordinates and serves synchronous getCachedWeather', async () => {
    const fetchMock = vi.fn(async () => makeOpenMeteoResponse(22.5));
    vi.stubGlobal('fetch', fetchMock);

    expect(getCachedWeather(37.5665, 126.978)).toBeNull();
    expect(getCachedWeather(Number.NaN, 126.978)).toBeNull();

    const first = await fetchLiveWeather(37.56651, 126.97801);
    const second = await fetchLiveWeather(37.56654, 126.97804);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
    expect(getCachedWeather(37.5665, 126.978)).toBe(first);
  });

  it('expires cached entries after 10 minutes and refetches fresh data', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));

    let call = 0;
    const fetchMock = vi.fn(async () => makeOpenMeteoResponse(call++ === 0 ? 18 : 21));
    vi.stubGlobal('fetch', fetchMock);

    const first = await fetchLiveWeather(37.5665, 126.978);
    expect(first.temperatureC).toBe(18);

    vi.advanceTimersByTime(WEATHER_CACHE_TTL_MS - 1_000);
    expect(getCachedWeather(37.5665, 126.978)).toBe(first);
    const stillCached = await fetchLiveWeather(37.5665, 126.978);
    expect(stillCached).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1_000);
    expect(getCachedWeather(37.5665, 126.978)).toBeNull();
    const refreshed = await fetchLiveWeather(37.5665, 126.978);
    expect(refreshed.temperatureC).toBe(21);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getCachedWeather(37.5665, 126.978)).toBe(refreshed);
  });

  it('bypasses TTL cache when forceRefresh is true and updates the cached entry', async () => {
    let call = 0;
    const fetchMock = vi.fn(async () => makeOpenMeteoResponse(call++ === 0 ? 14 : 19));
    vi.stubGlobal('fetch', fetchMock);

    const initial = await fetchLiveWeather(35.6762, 139.6503);
    expect(initial.temperatureC).toBe(14);

    const forced = await fetchLiveWeather(35.6762, 139.6503, 'Asia/Tokyo', { forceRefresh: true });
    expect(forced.temperatureC).toBe(19);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getCachedWeather(35.6762, 139.6503)).toBe(forced);
  });

  it('deduplicates concurrent in-flight fetchLiveWeather calls for the same coordinates', async () => {
    let resolveFetch!: (value: unknown) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const p1 = fetchLiveWeather(48.8566, 2.3522, 'Europe/Paris');
    const p2 = fetchLiveWeather(48.85661, 2.35221, 'Europe/Paris');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolveFetch(makeOpenMeteoResponse(16.5, 'Europe/Paris'));

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe(r2);
    expect(r1.temperatureC).toBe(16.5);
  });

  it('never caches failed HTTP responses or rejected promises', async () => {
    let call = 0;
    const fetchMock = vi.fn(async () => {
      call += 1;
      if (call === 1) {
        return { ok: false, status: 503, json: async () => ({}) };
      }
      if (call === 2) {
        throw new Error('Network down');
      }
      return makeOpenMeteoResponse(20);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchLiveWeather(40.7128, -74.006)).rejects.toThrow('503');
    expect(getCachedWeather(40.7128, -74.006)).toBeNull();

    await expect(fetchLiveWeather(40.7128, -74.006)).rejects.toThrow('Network down');
    expect(getCachedWeather(40.7128, -74.006)).toBeNull();

    const ok = await fetchLiveWeather(40.7128, -74.006);
    expect(ok.temperatureC).toBe(20);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('bounds cache size to WEATHER_CACHE_MAX_ENTRIES by evicting oldest entries', async () => {
    const fetchMock = vi.fn(async () => makeOpenMeteoResponse(15));
    vi.stubGlobal('fetch', fetchMock);

    for (let i = 0; i < WEATHER_CACHE_MAX_ENTRIES + 2; i += 1) {
      await fetchLiveWeather(10 + i * 0.1, 20 + i * 0.1);
    }

    // First two entries should have been evicted; most recent entries remain cached
    expect(getCachedWeather(10, 20)).toBeNull();
    expect(getCachedWeather(10.1, 20.1)).toBeNull();
    expect(getCachedWeather(10 + WEATHER_CACHE_MAX_ENTRIES * 0.1, 20 + WEATHER_CACHE_MAX_ENTRIES * 0.1)).not.toBeNull();
    expect(
      getCachedWeather(
        10 + (WEATHER_CACHE_MAX_ENTRIES + 1) * 0.1,
        20 + (WEATHER_CACHE_MAX_ENTRIES + 1) * 0.1,
      ),
    ).not.toBeNull();
  });

  it('reduces a 4-switch city revisit loop from 4 Open-Meteo requests to 2 with instant cache hits', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('35.6762')) return makeOpenMeteoResponse(19, 'Asia/Tokyo');
      return makeOpenMeteoResponse(23, 'Asia/Seoul');
    });
    vi.stubGlobal('fetch', fetchMock);

    const seoul = WORLD_CITIES.find((c) => c.id === 'seoul')!;
    const tokyo = WORLD_CITIES.find((c) => c.id === 'tokyo')!;
    const switches = [seoul, tokyo, seoul, tokyo];
    const clearedToNullOnSwitch: boolean[] = [];

    for (const city of switches) {
      const cached = getCachedWeather(city.lat, city.lon);
      if (cached) {
        clearedToNullOnSwitch.push(false);
      } else {
        clearedToNullOnSwitch.push(true);
        await fetchLiveWeather(city.lat, city.lon, city.timeZone);
      }
    }

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(clearedToNullOnSwitch).toEqual([true, true, false, false]);
  });
});

describe('weatherService geolocation maximumAge and permission-gated startup', () => {
  afterEach(() => {
    clearWeatherCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('passes maximumAge: 300_000 on both high-accuracy and low-accuracy geolocation calls', async () => {
    const receivedOptions: PositionOptions[] = [];
    let attempt = 0;

    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (
          success: PositionCallback,
          error: PositionErrorCallback,
          options?: PositionOptions,
        ) => {
          receivedOptions.push(options ?? {});
          attempt += 1;
          if (attempt === 1) {
            error({ code: 3, message: 'Timeout' } as GeolocationPositionError);
            return;
          }
          success({
            coords: { latitude: 37.5665, longitude: 126.978 },
          } as GeolocationPosition);
        },
      },
    });

    const loc = await requestPreciseGeolocation();
    expect(loc?.source).toBe('gps');
    expect(receivedOptions).toHaveLength(2);
    expect(receivedOptions[0]).toMatchObject({
      enableHighAccuracy: true,
      maximumAge: GEOLOCATION_MAX_AGE_MS,
    });
    expect(receivedOptions[1]).toMatchObject({
      enableHighAccuracy: false,
      maximumAge: GEOLOCATION_MAX_AGE_MS,
    });
    expect(GEOLOCATION_MAX_AGE_MS).toBe(300_000);
  });

  it('safely returns null from queryGeolocationPermissionState when API is missing or rejects', async () => {
    vi.stubGlobal('navigator', {});
    expect(await queryGeolocationPermissionState()).toBeNull();

    vi.stubGlobal('navigator', {
      permissions: {
        query: vi.fn(async () => {
          throw new TypeError('Unsupported permission');
        }),
      },
    });
    expect(await queryGeolocationPermissionState()).toBeNull();
  });

  it('issues 0 IP requests and 3 total HTTP calls when permission is granted and GPS resolves within 1,500 ms', async () => {
    vi.useFakeTimers();

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('get.geojs.io')) {
        throw new Error('GeoJS should not be called when granted GPS resolves within grace window');
      }
      if (url.includes('api.open-meteo.com')) {
        return makeOpenMeteoResponse(20.5, 'Asia/Seoul');
      }
      if (url.includes('api.bigdatacloud.net')) {
        return {
          ok: true,
          json: async () => ({ city: 'Seoul', locality: 'Jung-gu', countryName: 'South Korea' }),
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('navigator', {
      permissions: {
        query: vi.fn(async () => ({ state: 'granted' as PermissionState })),
      },
      geolocation: {
        getCurrentPosition: (success: PositionCallback) => {
          setTimeout(() => {
            success({
              coords: { latitude: 37.5665, longitude: 126.978 },
            } as GeolocationPosition);
          }, 200);
        },
      },
    });

    const onIpLocation = vi.fn(async () => {});
    const onGpsLocation = vi.fn(async (gpsLoc: LocationInfo) => {
      await Promise.all([
        fetchLiveWeather(gpsLoc.lat, gpsLoc.lon, gpsLoc.timeZone),
        reverseGeocode(gpsLoc.lat, gpsLoc.lon),
      ]);
    });

    const detectionPromise = runLocationDetection({
      shouldAllowIpFallback: true,
      isStale: () => false,
      onIpLocation,
      onGpsLocation,
    });

    await vi.advanceTimersByTimeAsync(200);
    await detectionPromise;
    await vi.advanceTimersByTimeAsync(GPS_GRACE_WINDOW_MS);

    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(onIpLocation).not.toHaveBeenCalled();
    expect(onGpsLocation).toHaveBeenCalledTimes(1);
    expect(urls.filter((u) => u.includes('get.geojs.io'))).toHaveLength(0);
    expect(urls.filter((u) => u.includes('api.open-meteo.com'))).toHaveLength(1);
    expect(urls.filter((u) => u.includes('api.bigdatacloud.net'))).toHaveLength(2);
    expect(urls).toHaveLength(3);
  });

  it('triggers IP fallback automatically when granted GPS stalls past 1,500 ms and upgrades when GPS later resolves', async () => {
    vi.useFakeTimers();

    const events: string[] = [];
    const ipLoc: LocationInfo = {
      id: 'current',
      isCurrentLocation: true,
      source: 'ip',
      name: { ko: 'Seoul', en: 'Seoul' },
      country: { ko: 'South Korea', en: 'South Korea' },
      lat: 37.5665,
      lon: 126.978,
      timeZone: 'Asia/Seoul',
    };
    const gpsLoc: LocationInfo = {
      ...ipLoc,
      source: 'gps',
      lat: 37.57,
      lon: 126.98,
    };

    const detectIp = vi.fn(async () => ipLoc);
    const requestGps = vi.fn(
      () =>
        new Promise<LocationInfo | null>((resolve) => {
          setTimeout(() => resolve(gpsLoc), 2_500);
        }),
    );

    const runPromise = runLocationDetection({
      shouldAllowIpFallback: true,
      isStale: () => false,
      queryPermission: async () => 'granted',
      detectIp,
      requestGps,
      onIpLocation: async () => {
        events.push('ip');
      },
      onGpsLocation: async () => {
        events.push('gps');
      },
    });

    await vi.advanceTimersByTimeAsync(GPS_GRACE_WINDOW_MS - 1);
    expect(detectIp).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(detectIp).toHaveBeenCalledTimes(1);
    expect(events).toEqual(['ip']);

    await vi.advanceTimersByTimeAsync(1_000);
    await runPromise;
    expect(events).toEqual(['ip', 'gps']);
  });

  it('cancels the grace timer and falls back to IP immediately if granted GPS fails before 1,500 ms', async () => {
    vi.useFakeTimers();

    const ipLoc: LocationInfo = {
      id: 'current',
      isCurrentLocation: true,
      source: 'ip',
      name: { ko: 'Seoul', en: 'Seoul' },
      country: { ko: 'South Korea', en: 'South Korea' },
      lat: 37.5665,
      lon: 126.978,
      timeZone: 'Asia/Seoul',
    };
    const detectIp = vi.fn(async () => ipLoc);
    const onIpLocation = vi.fn(async () => {});

    const runPromise = runLocationDetection({
      shouldAllowIpFallback: true,
      isStale: () => false,
      queryPermission: async () => 'granted',
      detectIp,
      requestGps: () =>
        new Promise<LocationInfo | null>((resolve) => {
          setTimeout(() => resolve(null), 150);
        }),
      onIpLocation,
      onGpsLocation: async () => {},
    });

    await vi.advanceTimersByTimeAsync(150);
    await runPromise;

    expect(detectIp).toHaveBeenCalledTimes(1);
    expect(onIpLocation).toHaveBeenCalledTimes(1);
  });

  it('cancels the grace timer without calling IP fallback when superseded by a newer location request', async () => {
    vi.useFakeTimers();

    let stale = false;
    const cancelers: Array<() => void> = [];
    let resolveGps!: (loc: LocationInfo | null) => void;

    const detectIp = vi.fn(async () => {
      throw new Error('Should not run IP fallback after superseding');
    });

    const runPromise = runLocationDetection({
      shouldAllowIpFallback: true,
      isStale: () => stale,
      queryPermission: async () => 'granted',
      detectIp,
      requestGps: () =>
        new Promise<LocationInfo | null>((resolve) => {
          resolveGps = resolve;
        }),
      onCancelRegister: (cancel) => {
        cancelers.push(cancel);
      },
      onIpLocation: async () => {},
      onGpsLocation: async () => {},
    });

    await vi.advanceTimersByTimeAsync(500);
    stale = true;
    for (const cancel of cancelers) {
      cancel();
    }

    await vi.advanceTimersByTimeAsync(GPS_GRACE_WINDOW_MS * 2);
    resolveGps(null);
    await runPromise;

    expect(detectIp).not.toHaveBeenCalled();
  });

  it.each<PermissionState | null>(['prompt', 'denied', null])(
    'starts IP fallback immediately with no delay when permission state is %s',
    async (permState) => {
      vi.useFakeTimers();

      const ipLoc: LocationInfo = {
        id: 'current',
        isCurrentLocation: true,
        source: 'ip',
        name: { ko: 'Seoul', en: 'Seoul' },
        country: { ko: 'South Korea', en: 'South Korea' },
        lat: 37.5665,
        lon: 126.978,
        timeZone: 'Asia/Seoul',
      };
      let resolveGps!: (loc: LocationInfo | null) => void;
      const detectIp = vi.fn(async () => ipLoc);
      const onIpLocation = vi.fn(async () => {});

      const runPromise = runLocationDetection({
        shouldAllowIpFallback: true,
        isStale: () => false,
        queryPermission: async () => permState,
        detectIp,
        requestGps: () =>
          new Promise<LocationInfo | null>((resolve) => {
            resolveGps = resolve;
          }),
        onIpLocation,
        onGpsLocation: async () => {},
      });

      // Flush microtasks only (0 ms timer advance)
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      expect(detectIp).toHaveBeenCalledTimes(1);
      expect(onIpLocation).toHaveBeenCalledTimes(1);

      resolveGps(null);
      await runPromise;
    },
  );
});
