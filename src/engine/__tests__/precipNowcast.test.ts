import { describe, expect, it } from 'vitest';
import {
  PRECIP_ACTIVE_MM,
  roundNowcastMinutes,
  summarizePrecipNowcast,
} from '../precipNowcast';

describe('precipNowcast', () => {
  it('returns an empty summary for missing or malformed input', () => {
    expect(summarizePrecipNowcast([])).toEqual({
      isRaining: false,
      startsInMin: null,
      stopsInMin: null,
      peakMm: 0,
    });
    expect(summarizePrecipNowcast([{ offsetMin: Number.NaN, precipitationMm: 1 }])).toEqual({
      isRaining: false,
      startsInMin: null,
      stopsInMin: null,
      peakMm: 0,
    });
  });

  it('detects rain starting later when it is dry now', () => {
    const summary = summarizePrecipNowcast([
      { offsetMin: 0, precipitationMm: 0 },
      { offsetMin: 15, precipitationMm: 0.01 },
      { offsetMin: 30, precipitationMm: PRECIP_ACTIVE_MM * 2 },
      { offsetMin: 45, precipitationMm: 1.2 },
    ]);
    expect(summary.isRaining).toBe(false);
    expect(summary.startsInMin).toBe(30);
    expect(summary.stopsInMin).toBeNull();
    expect(summary.peakMm).toBe(1.2);
  });

  it('detects when rain stops, or that it continues through the horizon', () => {
    const stops = summarizePrecipNowcast([
      { offsetMin: 0, precipitationMm: 0.6 },
      { offsetMin: 15, precipitationMm: 0.4 },
      { offsetMin: 30, precipitationMm: 0 },
    ]);
    expect(stops.isRaining).toBe(true);
    expect(stops.startsInMin).toBeNull();
    expect(stops.stopsInMin).toBe(30);

    const continues = summarizePrecipNowcast([
      { offsetMin: 0, precipitationMm: 0.6 },
      { offsetMin: 15, precipitationMm: 0.5 },
      { offsetMin: 30, precipitationMm: 0.2 },
    ]);
    expect(continues.isRaining).toBe(true);
    expect(continues.stopsInMin).toBeNull();
  });

  it('ignores stale history, far-future slots, and unsorted input', () => {
    const summary = summarizePrecipNowcast([
      { offsetMin: 120, precipitationMm: 5 },
      { offsetMin: 30, precipitationMm: 0.8 },
      { offsetMin: -30, precipitationMm: 4 },
      { offsetMin: 0, precipitationMm: 0 },
    ]);
    expect(summary.isRaining).toBe(false);
    expect(summary.startsInMin).toBe(30);
    expect(summary.peakMm).toBe(0.8);
  });

  it('rounds minutes into friendly buckets', () => {
    expect(roundNowcastMinutes(0)).toBe(0);
    expect(roundNowcastMinutes(4)).toBe(4);
    expect(roundNowcastMinutes(5)).toBe(5);
    expect(roundNowcastMinutes(12)).toBe(10);
    expect(roundNowcastMinutes(13)).toBe(15);
    expect(roundNowcastMinutes(Number.NaN)).toBe(0);
  });
});
