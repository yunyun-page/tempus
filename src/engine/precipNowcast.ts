/**
 * Short-range precipitation nowcast helpers built on the 15-minute
 * Open-Meteo `minutely_15.preplication` series. Pure functions so they can be
 * unit-tested without a DOM or network.
 */

export interface NowcastSlot {
  /** Minutes relative to `fetchedAt` (<= 0 means the slot at/just before now). */
  offsetMin: number;
  /** Precipitation in mm for this 15-minute slot. */
  precipitationMm: number;
}

/** Threshold (mm / 15 min) treated as "actively precipitating". */
export const PRECIP_ACTIVE_MM = 0.05;

export interface PrecipNowcastSummary {
  /** Whether precipitation is currently falling (current slot or immediate next). */
  isRaining: boolean;
  /** Minutes from now until precipitation starts, when dry now (<= 90 min window). */
  startsInMin: number | null;
  /** Minutes from now until precipitation stops, when raining now. */
  stopsInMin: number | null;
  /** Maximum precipitation rate in the look-ahead window (mm per 15 min). */
  peakMm: number;
}

/**
 * Summarise the 15-minute precipitation series.
 *
 * - Slots before "now - 7.5 min" are ignored (stale history).
 * - `isRaining` is true if the first live slot (<= 7.5 min ahead) is wet.
 * - When dry now, `startsInMin` finds the first wet slot within 90 minutes.
 * - When wet now, `stopsInMin` finds the first subsequent dry slot; a null
 *   stop time means it is still wet at the end of the available window.
 */
export function summarizePrecipNowcast(
  slots: readonly NowcastSlot[],
  horizonMin = 90,
): PrecipNowcastSummary {
  const empty: PrecipNowcastSummary = {
    isRaining: false,
    startsInMin: null,
    stopsInMin: null,
    peakMm: 0,
  };
  if (!Array.isArray(slots) || slots.length === 0) return empty;

  const sorted = [...slots]
    .filter((s) => Number.isFinite(s.offsetMin) && Number.isFinite(s.precipitationMm))
    .sort((a, b) => a.offsetMin - b.offsetMin);
  if (sorted.length === 0) return empty;

  const live = sorted.filter((s) => s.offsetMin >= -8 && s.offsetMin <= horizonMin);
  if (live.length === 0) return empty;

  const peakMm = Math.max(...live.map((s) => s.precipitationMm));
  const first = live[0];
  const isRaining = first.precipitationMm >= PRECIP_ACTIVE_MM;

  if (isRaining) {
    let stopsInMin: number | null = null;
    for (const slot of live) {
      if (slot.precipitationMm < PRECIP_ACTIVE_MM) {
        stopsInMin = Math.max(0, slot.offsetMin);
        break;
      }
    }
    return { isRaining: true, startsInMin: null, stopsInMin, peakMm };
  }

  let startsInMin: number | null = null;
  for (const slot of live) {
    if (slot.offsetMin > 0 && slot.precipitationMm >= PRECIP_ACTIVE_MM) {
      startsInMin = Math.max(0, slot.offsetMin);
      break;
    }
  }
  return { isRaining: false, startsInMin, stopsInMin: null, peakMm };
}

/** Round minutes to a friendly "N분" / "N min" bucket (nearest 5 minutes). */
export function roundNowcastMinutes(min: number): number {
  if (!Number.isFinite(min)) return 0;
  if (min <= 5) return Math.max(0, Math.round(min));
  return Math.round(min / 5) * 5;
}
