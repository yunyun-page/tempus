import { describe, expect, it, vi } from 'vitest';
import { FrameInputCache } from '../frameCache';
import { getAnchoredKeyframes, interpolateSky, SKY_KEYFRAMES } from '../skyPalette';
import { getLocalTimeParts, getSolarPosition } from '../solar';

describe('FrameInputCache', () => {
  it('caches getLocalTimeParts within the same UTC epoch second and invalidates on epoch or timezone change', () => {
    const spy = vi.fn(getLocalTimeParts);
    const cache = new FrameInputCache({ getLocalTimeParts: spy });

    const t0 = new Date('2026-06-21T03:00:15.100Z');
    const t0LaterMs = new Date('2026-06-21T03:00:15.950Z');
    const first = cache.getLocalTimeParts(t0, 'Asia/Seoul');
    const second = cache.getLocalTimeParts(t0LaterMs, 'Asia/Seoul');

    expect(second).toBe(first);
    expect(spy).toHaveBeenCalledTimes(1);

    // Next second invalidates cache
    const t1 = new Date('2026-06-21T03:00:16.000Z');
    const nextSec = cache.getLocalTimeParts(t1, 'Asia/Seoul');
    expect(nextSec).not.toBe(first);
    expect(nextSec.second).toBe(16);
    expect(spy).toHaveBeenCalledTimes(2);

    // Clock jump / sleep recovery with identical getSeconds() (60s later) still invalidates
    const tJump = new Date('2026-06-21T03:01:16.000Z');
    const afterJump = cache.getLocalTimeParts(tJump, 'Asia/Seoul');
    expect(afterJump).not.toBe(nextSec);
    expect(afterJump.minute).toBe(1);
    expect(spy).toHaveBeenCalledTimes(3);

    // Midnight rollover invalidates
    const preMidnight = new Date('2026-06-21T14:59:59.500Z'); // 23:59:59 KST
    const postMidnight = new Date('2026-06-21T15:00:00.100Z'); // 00:00:00 KST next day
    const beforeMid = cache.getLocalTimeParts(preMidnight, 'Asia/Seoul');
    const afterMid = cache.getLocalTimeParts(postMidnight, 'Asia/Seoul');
    expect(afterMid).not.toBe(beforeMid);
    expect(afterMid.metaDate).not.toBe(beforeMid.metaDate);
    expect(spy).toHaveBeenCalledTimes(5);

    // Time zone change within same epoch second invalidates
    const nyc = cache.getLocalTimeParts(postMidnight, 'America/New_York');
    expect(nyc).not.toBe(afterMid);
    expect(nyc.hour).not.toBe(afterMid.hour);
    expect(spy).toHaveBeenCalledTimes(6);

    // DST transition jump (America/New_York spring forward 2026-03-08 06:59:59Z -> 07:00:00Z)
    const beforeDst = cache.getLocalTimeParts(
      new Date('2026-03-08T06:59:59.200Z'),
      'America/New_York',
    );
    const afterDst = cache.getLocalTimeParts(
      new Date('2026-03-08T07:00:00.200Z'),
      'America/New_York',
    );
    expect(beforeDst.hour).toBe(1);
    expect(afterDst.hour).toBe(3);
    expect(spy).toHaveBeenCalledTimes(8);
  });

  it('caches getSolarPosition within the same UTC epoch second and invalidates on epoch or coordinate change', () => {
    const spy = vi.fn(getSolarPosition);
    const cache = new FrameInputCache({ getSolarPosition: spy });

    const t0 = new Date('2026-06-21T03:00:15.100Z');
    const t0LaterMs = new Date('2026-06-21T03:00:15.900Z');
    const first = cache.getSolarPosition(t0, 37.5665, 126.978);
    const second = cache.getSolarPosition(t0LaterMs, 37.5665, 126.978);

    expect(second).toBe(first);
    expect(spy).toHaveBeenCalledTimes(1);

    // Epoch second change invalidates
    const nextSec = cache.getSolarPosition(
      new Date('2026-06-21T03:00:16.050Z'),
      37.5665,
      126.978,
    );
    expect(nextSec).not.toBe(first);
    expect(spy).toHaveBeenCalledTimes(2);

    // Latitude change invalidates
    const diffLat = cache.getSolarPosition(
      new Date('2026-06-21T03:00:16.050Z'),
      35.6762,
      126.978,
    );
    expect(diffLat).not.toBe(nextSec);
    expect(spy).toHaveBeenCalledTimes(3);

    // Longitude change invalidates
    const diffLon = cache.getSolarPosition(
      new Date('2026-06-21T03:00:16.050Z'),
      35.6762,
      139.6503,
    );
    expect(diffLon).not.toBe(diffLat);
    expect(spy).toHaveBeenCalledTimes(4);
  });

  it('caches interpolateSky and invalidates on hour, keyframes ref, condition, intensity, or cloudCover change', () => {
    const spy = vi.fn(interpolateSky);
    const cache = new FrameInputCache({ interpolateSky: spy });

    const kfA = getAnchoredKeyframes(6.5, 18.5);
    const kfB = getAnchoredKeyframes(5.2, 19.8);

    const first = cache.interpolateSky(12.25, kfA, 'rain', 'moderate', 70);
    const hit = cache.interpolateSky(12.25, kfA, 'rain', 'moderate', 70);
    expect(hit).toBe(first);
    expect(spy).toHaveBeenCalledTimes(1);

    // Smooth hour transition invalidates each frame
    const nextHour = cache.interpolateSky(12.26, kfA, 'rain', 'moderate', 70);
    expect(nextHour).not.toBe(first);
    expect(spy).toHaveBeenCalledTimes(2);

    // Keyframes reference change invalidates
    const nextKf = cache.interpolateSky(12.26, kfB, 'rain', 'moderate', 70);
    expect(nextKf).not.toBe(nextHour);
    expect(spy).toHaveBeenCalledTimes(3);

    // Weather condition change invalidates
    const nextCond = cache.interpolateSky(12.26, kfB, 'snow', 'moderate', 70);
    expect(nextCond).not.toBe(nextKf);
    expect(spy).toHaveBeenCalledTimes(4);

    // Weather intensity change invalidates
    const nextInt = cache.interpolateSky(12.26, kfB, 'snow', 'heavy', 70);
    expect(nextInt).not.toBe(nextCond);
    expect(spy).toHaveBeenCalledTimes(5);

    // Cloud cover change invalidates
    const nextCloud = cache.interpolateSky(12.26, kfB, 'snow', 'heavy', 95);
    expect(nextCloud).not.toBe(nextInt);
    expect(spy).toHaveBeenCalledTimes(6);

    // Matches direct interpolateSky output
    expect(nextCloud).toEqual(
      interpolateSky(12.26, kfB, { condition: 'snow', intensity: 'heavy', cloudCover: 95 }),
    );
  });

  it('handles zero-valued inputs on the first call without false cache hits', () => {
    const cache = new FrameInputCache();
    const epochZero = new Date(0);
    const timeParts = cache.getLocalTimeParts(epochZero, 'UTC');
    const solarPos = cache.getSolarPosition(epochZero, 0, 0);
    const sky = cache.interpolateSky(0, SKY_KEYFRAMES, 'clear', 'light', 0);

    expect(timeParts.hour).toBe(0);
    expect(solarPos).toEqual(getSolarPosition(epochZero, 0, 0));
    expect(sky).toEqual(
      interpolateSky(0, SKY_KEYFRAMES, { condition: 'clear', intensity: 'light', cloudCover: 0 }),
    );
  });
});
