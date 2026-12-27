import { describe, expect, it } from 'vitest';
import {
  PERSISTED_WEATHER_MAX_AGE_MS,
  STORAGE_CITY_KEY,
  STORAGE_WEATHER_SNAPSHOT_KEY,
  clearPersistedWeather,
  findCityById,
  loadPersistedCityId,
  loadPersistedWeather,
  savePersistedCityId,
  savePersistedWeather,
  type PersistStorage,
} from '../statePersistence';
import type { WeatherSnapshot } from '../weatherService';

function makeStorage(): PersistStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function makeSnapshot(): WeatherSnapshot {
  return {
    temperatureC: 21,
    apparentTemperatureC: 20,
    weatherCode: 2,
    isDay: true,
    windSpeedMs: 3.2,
    humidityPct: 55,
    precipitationMm: 0,
    precipitationProbability: 10,
    fetchedAt: new Date('2026-12-26T10:00:00.000Z'),
    timeZone: 'Asia/Seoul',
    utcOffsetSeconds: 32400,
    sunriseIso: '2026-12-26T07:40',
    sunsetIso: '2026-12-26T17:15',
  } as unknown as WeatherSnapshot;
}

describe('statePersistence', () => {
  it('persists and validates the selected preset city id', () => {
    const storage = makeStorage();
    expect(findCityById('seoul')).not.toBeNull();
    expect(loadPersistedCityId(storage)).toBeNull();

    savePersistedCityId('tokyo', storage);
    expect(storage.map.get(STORAGE_CITY_KEY)).toBe('tokyo');
    expect(loadPersistedCityId(storage)).toBe('tokyo');

    storage.setItem(STORAGE_CITY_KEY, 'not-a-city');
    expect(loadPersistedCityId(storage)).toBeNull();

    savePersistedCityId(null, storage);
    expect(loadPersistedCityId(storage)).toBeNull();
  });

  it('round-trips a weather snapshot and revives fetchedAt as a Date', () => {
    const storage = makeStorage();
    const snapshot = makeSnapshot();
    const nowMs = Date.UTC(2026, 11, 26, 10, 0, 0);

    savePersistedWeather(37.5665, 126.978, snapshot, storage, nowMs);
    const loaded = loadPersistedWeather(37.5665, 126.978, storage, nowMs + 60_000);
    expect(loaded).not.toBeNull();
    expect(loaded!.stale).toBe(false);
    expect(loaded!.snapshot.fetchedAt).toBeInstanceOf(Date);
    expect(loaded!.snapshot.fetchedAt.toISOString()).toBe(snapshot.fetchedAt.toISOString());
    expect(loaded!.snapshot.temperatureC).toBe(21);
  });

  it('marks snapshots past the live TTL as stale and rejects expired or mismatched ones', () => {
    const storage = makeStorage();
    const snapshot = makeSnapshot();
    const nowMs = Date.UTC(2026, 11, 26, 10, 0, 0);
    savePersistedWeather(37.5665, 126.978, snapshot, storage, nowMs);

    expect(loadPersistedWeather(37.5665, 126.978, storage, nowMs + 11 * 60_000)?.stale).toBe(true);
    expect(
      loadPersistedWeather(37.5665, 126.978, storage, nowMs + PERSISTED_WEATHER_MAX_AGE_MS + 1),
    ).toBeNull();
    expect(loadPersistedWeather(35.6762, 139.6503, storage, nowMs + 60_000)).toBeNull();
    expect(loadPersistedWeather(37.5665, 126.978, storage, nowMs - 60_000)).toBeNull();
  });

  it('clears persisted weather and tolerates corrupt payloads', () => {
    const storage = makeStorage();
    const nowMs = Date.UTC(2026, 11, 26, 10, 0, 0);
    savePersistedWeather(37.5665, 126.978, makeSnapshot(), storage, nowMs);
    clearPersistedWeather(storage);
    expect(storage.map.has(STORAGE_WEATHER_SNAPSHOT_KEY)).toBe(false);

    storage.setItem(STORAGE_WEATHER_SNAPSHOT_KEY, '{not json');
    expect(loadPersistedWeather(37.5665, 126.978, storage, nowMs)).toBeNull();
  });
});
