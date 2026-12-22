import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  detectIpOrDefaultLocation,
  fetchLiveWeather,
  formatPlaceName,
  mapWmoCode,
  requestPreciseGeolocation,
  reverseGeocode,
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
