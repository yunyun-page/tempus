import {
  interpolateSky,
  type InterpolatedSky,
  type SkyKeyframe,
  type WeatherCondition,
  type WeatherIntensity,
} from './skyPalette';
import {
  getLocalTimeParts,
  getSolarPosition,
  type LocalTimeParts,
  type SolarPosition,
} from './solar';

export interface FrameInputCacheDeps {
  getLocalTimeParts?: typeof getLocalTimeParts;
  getSolarPosition?: typeof getSolarPosition;
  interpolateSky?: typeof interpolateSky;
}

/**
 * Caches per-second time/solar outputs and input-keyed sky palette results
 * across animation frames so steady-state frames skip repeated Intl formatting,
 * NOAA solar trigonometry, and sky palette allocations.
 */
export class FrameInputCache {
  private readonly computeTimeParts: typeof getLocalTimeParts;
  private readonly computeSolarPosition: typeof getSolarPosition;
  private readonly computeSky: typeof interpolateSky;

  private timeEpochSec = Number.NaN;
  private timeZone = '';
  private timeParts: LocalTimeParts | null = null;

  private solarEpochSec = Number.NaN;
  private solarLat = Number.NaN;
  private solarLon = Number.NaN;
  private solarPos: SolarPosition | null = null;

  private skyHourFloat = Number.NaN;
  private skyKeyframes: readonly SkyKeyframe[] | null = null;
  private skyCondition: WeatherCondition | null = null;
  private skyIntensity: WeatherIntensity | null = null;
  private skyCloudCover = Number.NaN;
  private sky: InterpolatedSky | null = null;

  constructor(deps: FrameInputCacheDeps = {}) {
    this.computeTimeParts = deps.getLocalTimeParts ?? getLocalTimeParts;
    this.computeSolarPosition = deps.getSolarPosition ?? getSolarPosition;
    this.computeSky = deps.interpolateSky ?? interpolateSky;
  }

  getLocalTimeParts(now: Date, timeZone: string): LocalTimeParts {
    const epochSec = Math.floor(now.getTime() / 1000);
    if (
      this.timeParts !== null &&
      epochSec === this.timeEpochSec &&
      timeZone === this.timeZone
    ) {
      return this.timeParts;
    }
    this.timeEpochSec = epochSec;
    this.timeZone = timeZone;
    this.timeParts = this.computeTimeParts(now, timeZone);
    return this.timeParts;
  }

  getSolarPosition(now: Date, lat: number, lon: number): SolarPosition {
    const epochSec = Math.floor(now.getTime() / 1000);
    if (
      this.solarPos !== null &&
      epochSec === this.solarEpochSec &&
      lat === this.solarLat &&
      lon === this.solarLon
    ) {
      return this.solarPos;
    }
    this.solarEpochSec = epochSec;
    this.solarLat = lat;
    this.solarLon = lon;
    this.solarPos = this.computeSolarPosition(now, lat, lon);
    return this.solarPos;
  }

  interpolateSky(
    hourFloat: number,
    keyframes: readonly SkyKeyframe[],
    condition: WeatherCondition,
    intensity: WeatherIntensity,
    cloudCover: number,
  ): InterpolatedSky {
    if (
      this.sky !== null &&
      hourFloat === this.skyHourFloat &&
      keyframes === this.skyKeyframes &&
      condition === this.skyCondition &&
      intensity === this.skyIntensity &&
      cloudCover === this.skyCloudCover
    ) {
      return this.sky;
    }
    this.skyHourFloat = hourFloat;
    this.skyKeyframes = keyframes;
    this.skyCondition = condition;
    this.skyIntensity = intensity;
    this.skyCloudCover = cloudCover;
    this.sky = this.computeSky(hourFloat, keyframes, {
      condition,
      intensity,
      cloudCover,
    });
    return this.sky;
  }
}
