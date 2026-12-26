import type { WeatherCondition } from '../engine/skyPalette';

/**
 * Maps the app's 6 weather conditions (+ day/night) to Meteocons v3 file
 * names under /public/icons/weather/. Icons are MIT (see LICENSE.txt).
 */
export function weatherIconName(condition: WeatherCondition, isDay: boolean): string {
  switch (condition) {
    case 'clear':
      return isDay ? 'clear-day' : 'clear-night';
    case 'cloudy':
      return isDay ? 'overcast-day' : 'overcast-night';
    case 'fog':
      return isDay ? 'fog-day' : 'fog-night';
    case 'rain':
      return 'rain';
    case 'snow':
      return 'snow';
    case 'thunderstorm':
      return isDay ? 'thunderstorms-day' : 'thunderstorms-night';
  }
}

/** URL for the animated SVG icon (day/night aware). */
export function weatherIconSrc(condition: WeatherCondition, isDay: boolean): string {
  return `/icons/weather/${weatherIconName(condition, isDay)}.svg`;
}

/**
 * URL for the static (no-animation) SVG used under prefers-reduced-motion.
 * Falls back to the animated file name for conditions without a static twin.
 */
export function weatherIconStaticSrc(condition: WeatherCondition, isDay: boolean): string {
  return `/icons/weather/static/${weatherIconName(condition, isDay)}.svg`;
}
