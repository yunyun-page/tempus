import { describe, expect, it } from 'vitest';
import {
  formatHourToHM,
  getCelestialProgress,
  estimateSunAltitudeDeg,
  getLocalTimeParts,
  getMoonPhase,
  getSolarAzimuthDeg,
  getSolarElevationDeg,
  getSolarPosition,
} from '../solar';

describe('solar utilities', () => {
  it('formats fractional hours into HH:MM accurately', () => {
    expect(formatHourToHM(6 + 47 / 60)).toBe('06:47');
    expect(formatHourToHM(18 + 22 / 60)).toBe('18:22');
    expect(formatHourToHM(0)).toBe('00:00');
    expect(formatHourToHM(23.999)).toBe('00:00');
  });

  it('formats local meta date and weekday for the given IANA timezone', () => {
    const sample = new Date('2026-12-03T11:00:00Z'); // 20:00 KST on Thu Dec 3, 2026
    const seoul = getLocalTimeParts(sample, 'Asia/Seoul');
    expect(seoul.formattedHM).toBe('20:00');
    expect(seoul.metaDate).toBe('2026. 12. 03 THU');
  });

  it('resolves DST-aware zone abbreviations across transition days', () => {
    const nyWinter = new Date('2026-01-15T12:00:00Z');
    const nySummer = new Date('2026-07-15T12:00:00Z');
    expect(getLocalTimeParts(nyWinter, 'America/New_York').tzAbbr).toBe('EST');
    expect(getLocalTimeParts(nySummer, 'America/New_York').tzAbbr).toBe('EDT');

    // 2026-03-08: US DST starts at 02:00 EST (07:00 UTC).
    const beforeSpringForward = new Date('2026-03-08T06:30:00Z');
    const afterSpringForward = new Date('2026-03-08T07:30:00Z');
    expect(getLocalTimeParts(beforeSpringForward, 'America/New_York').tzAbbr).toBe('EST');
    expect(getLocalTimeParts(afterSpringForward, 'America/New_York').tzAbbr).toBe('EDT');

    // 2026-11-01: US DST ends at 02:00 EDT (06:00 UTC).
    const beforeFallBack = new Date('2026-11-01T05:30:00Z');
    const afterFallBack = new Date('2026-11-01T06:30:00Z');
    expect(getLocalTimeParts(beforeFallBack, 'America/New_York').tzAbbr).toBe('EDT');
    expect(getLocalTimeParts(afterFallBack, 'America/New_York').tzAbbr).toBe('EST');

    // Southern hemisphere: Sydney observes DST in January, standard time in July.
    expect(getLocalTimeParts(new Date('2026-01-15T00:00:00Z'), 'Australia/Sydney').tzAbbr).toBe('AEDT');
    expect(getLocalTimeParts(new Date('2026-07-15T00:00:00Z'), 'Australia/Sydney').tzAbbr).toBe('AEST');
  });

  it('falls back to the system clock for an invalid time zone', () => {
    const sample = new Date('2026-12-03T11:00:00Z');
    expect(() => getLocalTimeParts(sample, 'Not/AZone')).not.toThrow();
    expect(getLocalTimeParts(sample, 'Not/AZone').formattedHM).toMatch(/^\d{2}:\d{2}$/);
  });

  it('computes a high solar elevation at summer noon and a negative one at midnight (Seoul)', () => {
    const noonKst = new Date('2026-06-21T03:00:00Z'); // 12:00 KST
    const midnightKst = new Date('2026-06-21T15:00:00Z'); // 00:00 KST next day
    expect(getSolarElevationDeg(noonKst, 37.5665, 126.978)).toBeGreaterThan(40);
    expect(getSolarElevationDeg(midnightKst, 37.5665, 126.978)).toBeLessThan(0);
  });

  it('computes solar azimuth sweeping east -> south -> west (Seoul)', () => {
    const morning = new Date('2026-06-21T00:00:00Z'); // 09:00 KST
    const noon = new Date('2026-06-21T03:00:00Z'); // 12:00 KST
    const evening = new Date('2026-06-21T06:00:00Z'); // 15:00 KST
    const azMorning = getSolarAzimuthDeg(morning, 37.5665, 126.978);
    const azNoon = getSolarAzimuthDeg(noon, 37.5665, 126.978);
    const azEvening = getSolarAzimuthDeg(evening, 37.5665, 126.978);
    expect(azNoon).toBeGreaterThan(150);
    expect(azNoon).toBeLessThan(210);
    expect(azMorning).toBeLessThan(azNoon);
    expect(azEvening).toBeGreaterThan(azNoon);
    for (const az of [azMorning, azNoon, azEvening]) {
      expect(az).toBeGreaterThanOrEqual(0);
      expect(az).toBeLessThan(360);
    }
  });

  it('computes identical elevation and azimuth via getSolarPosition', () => {
    const cases: Array<[Date, number, number]> = [
      [new Date('2026-06-21T00:00:00Z'), 37.5665, 126.978], // Seoul morning
      [new Date('2026-06-21T03:00:00Z'), 37.5665, 126.978], // Seoul summer noon
      [new Date('2026-06-21T15:00:00Z'), 37.5665, 126.978], // Seoul midnight
      [new Date('2026-12-21T17:00:00Z'), 40.7128, -74.006], // New York winter noon
      [new Date('2026-03-20T01:30:00Z'), -33.8688, 151.2093], // Sydney equinox
    ];
    for (const [date, lat, lon] of cases) {
      const pos = getSolarPosition(date, lat, lon);
      expect(pos.elevationDeg).toBe(getSolarElevationDeg(date, lat, lon));
      expect(pos.azimuthDeg).toBe(getSolarAzimuthDeg(date, lat, lon));
    }
  });

  it('computes lunar phase (new ~0, full ~0.5)', () => {
    const newMoon = getMoonPhase(new Date('2026-02-17T12:00:00Z'));
    expect(Math.min(newMoon, 1 - newMoon)).toBeLessThan(0.04);
    const fullMoon = getMoonPhase(new Date('2026-01-03T10:00:00Z'));
    expect(Math.abs(fullMoon - 0.5)).toBeLessThan(0.04);
  });

  it('estimates preview sun altitude from the display hour', () => {
    expect(estimateSunAltitudeDeg(6.78, 6.78, 18.37)).toBeCloseTo(0, 1);
    expect(estimateSunAltitudeDeg(12.5, 6.78, 18.37)).toBeGreaterThan(55);
    expect(estimateSunAltitudeDeg(0, 6.78, 18.37)).toBeLessThan(-25);
  });

  it('tracks sun/moon progress within [0, 1] across the whole day', () => {
    expect(getCelestialProgress(12, 6.78, 18.37).isSun).toBe(true);
    expect(getCelestialProgress(12, 6.78, 18.37).progress).toBeCloseTo(0.45, 1);
    expect(getCelestialProgress(0, 6.78, 18.37).isSun).toBe(false);
    for (let h = 0; h < 24; h += 0.5) {
      const { progress } = getCelestialProgress(h, 6.78, 18.37);
      expect(progress).toBeGreaterThanOrEqual(0);
      expect(progress).toBeLessThanOrEqual(1);
    }
  });
});
