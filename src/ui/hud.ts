import type { InterpolatedSky, WeatherCondition } from '../engine/skyPalette';
import { formatHourToHM, type LocalTimeParts } from '../engine/solar';
import type { LocationInfo, WeatherSnapshot } from '../engine/weatherService';
import { I18N, type Lang } from './i18n';
import { announceStatus } from './liveRegion';

export interface HudUpdateInput {
  lang: Lang;
  location: LocationInfo;
  timeParts: LocalTimeParts;
  solarElevationDeg: number;
  sky: InterpolatedSky;
  weather: WeatherSnapshot | null;
  weatherFailed: boolean;
  effectiveCondition: WeatherCondition;
  effectiveWindSpeedMs: number;
  effectivePrecip: {
    precipitationMm: number;
    rainMm: number;
    snowfallCm: number;
  };
  isTestMode: boolean;
  /** True while the WebGL engine chunk is still loading (sync label only). */
  engineLoading?: boolean;
}

const STOP_LABELS = ['0%', '33%', '67%', '100%'] as const;

interface SwatchDomRef {
  btn: HTMLButtonElement;
  dot: HTMLSpanElement;
  hexEl: HTMLSpanElement;
}

export class HudController {
  private lastTone: 'light' | 'dark' | null = null;
  private lastHexKey = '';
  private lastGridKey = '';
  private lastWeatherRegionLabel = '';
  private lastWeatherSyncState: 'loading' | 'live' | 'error' | null = null;
  private lastLang: Lang = 'ko';
  private copyTimers = new WeakMap<HTMLButtonElement, number>();
  private elCache = new Map<string, HTMLElement | null>();
  private swatchRefs: SwatchDomRef[] = [];

  constructor() {
    // Click-to-copy for the live HEX swatches (one delegated listener).
    document.getElementById('hud-swatches')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest?.(
        '[data-hex]',
      ) as HTMLButtonElement | null;
      if (btn) this.copySwatch(btn);
    });
  }

  /** Static HUD elements are resolved once instead of scanning the DOM per update. */
  private el(id: string): HTMLElement | null {
    if (!this.elCache.has(id)) {
      this.elCache.set(id, document.getElementById(id));
    }
    return this.elCache.get(id) ?? null;
  }

  public update(input: HudUpdateInput): void {
    this.lastLang = input.lang;
    const pack = I18N[input.lang];
    document.documentElement.lang = input.lang;
    document.title = pack.docTitle;

    // 1. Sky Gradient & Adaptive Ink Tone
    const gradEl = this.el('sky-gradient');
    if (gradEl) {
      gradEl.style.background = input.sky.gradientCss;
    }

    if (this.lastTone !== input.sky.tone) {
      this.lastTone = input.sky.tone;
      document.body.dataset.skyTone = input.sky.tone;
    }

    // 2. Top Dock Location & Language Buttons
    const countryName = input.location.country[input.lang]?.trim() || '';
    const cityName = input.location.name[input.lang]?.trim() || '';
    const fullLocation =
      countryName && cityName && !cityName.includes(countryName)
        ? `${countryName} · ${cityName}`
        : cityName || countryName;

    this.setText('hud-location-name', fullLocation);
    this.setText(
      'weather-test-toggle-label',
      input.isTestMode ? pack.testActiveLabel : pack.testToggleLabel,
    );
    const weatherToggle = this.el('weather-test-toggle');
    if (weatherToggle) {
      weatherToggle.dataset.active = String(input.isTestMode);
    }

    const pulseEl = this.el('live-pulse-bars');
    if (pulseEl) {
      pulseEl.dataset.tone = input.isTestMode ? 'test' : 'live';
    }

    const koBtn = this.el('lang-ko-btn');
    const enBtn = this.el('lang-en-btn');
    if (koBtn) {
      koBtn.dataset.active = input.lang === 'ko' ? 'true' : 'false';
      koBtn.setAttribute('aria-pressed', String(input.lang === 'ko'));
    }
    if (enBtn) {
      enBtn.dataset.active = input.lang === 'en' ? 'true' : 'false';
      enBtn.setAttribute('aria-pressed', String(input.lang === 'en'));
    }

    // 3. Editorial dashboard: meta line (date · phase) over the main
    // clock, then the mini grid below the divider (rendered in markup).
    const sunriseStr = formatHourToHM(input.weather?.sunriseHour ?? 6.78);
    const sunsetStr = formatHourToHM(input.weather?.sunsetHour ?? 18.37);

    const testBadge = this.el('hud-test-badge');
    if (testBadge) {
      testBadge.classList.toggle('hidden', !input.isTestMode);
    }

    this.setText(
      'hud-meta-line',
      `${input.timeParts.metaDate} · ${input.sky.phaseName[input.lang]}`,
    );
    this.setText('hud-clock-hm', input.timeParts.formattedHM);
    this.setText('hud-clock-s', input.timeParts.formattedS);
    this.setText('hud-clock-tz', input.timeParts.tzAbbr);

    // 4-column mini grid (label over value). The precip column only
    // appears while precipitation is actually falling.
    const weatherGrid = this.el('hud-weather-grid');
    if (weatherGrid) {
      if (this.lastWeatherRegionLabel !== pack.weatherGridLabel) {
        this.lastWeatherRegionLabel = pack.weatherGridLabel;
        weatherGrid.setAttribute('aria-label', pack.weatherGridLabel);
      }
      const columns: Array<{ label: string; value: string; mono?: boolean }> = [
        {
          label: pack.tempGridLabel,
          value: input.weather ? `${Math.round(input.weather.temperatureC)}°C` : '—',
          mono: true,
        },
        {
          label: pack.weatherConditionGridLabel,
          value: !input.weather
            ? '—'
            : input.isTestMode
              ? pack.conditions[input.effectiveCondition]
              : input.weather.label[input.lang],
        },
        {
          label: pack.windLabel,
          value: input.weather
            ? `${input.effectiveWindSpeedMs.toFixed(1)} ${pack.windUnit}`
            : '—',
          mono: true,
        },
        {
          label: `${pack.sunriseLabel} / ${pack.sunsetLabel}`,
          value: `${sunriseStr} / ${sunsetStr}`,
          mono: true,
        },
      ];
      if (input.effectivePrecip.precipitationMm > 0) {
        columns.push({
          label: pack.precipLabel,
          value: this.precipValue(input),
          mono: true,
        });
      }
      const gridKey = columns.map((c) => `${c.label}=${c.value}`).join('|') + `|${input.lang}`;
      if (gridKey !== this.lastGridKey) {
        this.lastGridKey = gridKey;
        this.renderWeatherGrid(weatherGrid, columns);
      }
    }

    // 4. Bottom Bar Live 4-Stop HEX Swatches (click to copy)
    const hexKey = input.sky.hexStops.join(',');
    if (hexKey !== this.lastHexKey) {
      this.lastHexKey = hexKey;
      const swatchBox = this.el('hud-swatches');
      if (swatchBox) {
        this.syncSwatches(swatchBox, input.sky.hexStops);
      }
    }

    // 6. Sync Status (test mode is shown on the weather button itself)
    const syncLabel = this.el('hud-sync-label');
    let syncTimeStr = '';
    if (input.weather) {
      const t = input.weather.fetchedAt;
      syncTimeStr = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
    }

    if (syncLabel) {
      if (input.engineLoading) {
        syncLabel.textContent = pack.engineLoadingLabel;
        syncLabel.dataset.state = 'loading';
      } else if (input.weatherFailed && !input.weather) {
        syncLabel.textContent = pack.weatherError;
        syncLabel.dataset.state = 'error';
      } else if (input.weather) {
        if (input.weatherFailed) {
          syncLabel.textContent = `${pack.syncLive(syncTimeStr)} · !`;
          syncLabel.dataset.state = 'error';
        } else {
          syncLabel.textContent = pack.syncLive(syncTimeStr);
          delete syncLabel.dataset.state;
        }
      } else {
        syncLabel.textContent = pack.loadingWeather;
        syncLabel.dataset.state = 'loading';
      }
    }

    if (!input.engineLoading) {
      const nextSyncState: 'loading' | 'live' | 'error' = input.weatherFailed
        ? 'error'
        : input.weather
          ? 'live'
          : 'loading';

      if (nextSyncState !== this.lastWeatherSyncState) {
        const prevSyncState = this.lastWeatherSyncState;
        this.lastWeatherSyncState = nextSyncState;
        if (nextSyncState === 'error') {
          announceStatus(pack.weatherError);
        } else if (nextSyncState === 'live' && prevSyncState === 'error') {
          announceStatus(pack.weatherRecovered(syncTimeStr));
        }
      }
    }
  }

  private precipValue(input: HudUpdateInput): string {
    const { snowfallCm, rainMm, precipitationMm } = input.effectivePrecip;
    if (snowfallCm > 0) return `${snowfallCm.toFixed(1)} cm/h`;
    if (rainMm > 0) return `${rainMm.toFixed(1)} mm/h`;
    return `${precipitationMm.toFixed(1)} mm`;
  }

  private renderWeatherGrid(
    grid: HTMLElement,
    columns: Array<{ label: string; value: string; mono?: boolean }>,
  ): void {
    // Labels/values are own-pack or numeric strings only (no external text).
    grid.innerHTML = columns
      .map(
        (col) =>
          `<div class="weather-mini-cell"><dt class="weather-mini-label">${col.label}</dt><dd class="weather-mini-value${col.mono ? ' font-mono' : ''}">${col.value}</dd></div>`,
      )
      .join('');
  }

  private ensureSwatchesMounted(swatchBox: HTMLElement): void {
    if (this.swatchRefs.length === STOP_LABELS.length) return;
    const buttons: HTMLButtonElement[] = [];
    this.swatchRefs = STOP_LABELS.map((stopLabel) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch-chip font-mono text-[11px] ui-ink-sub';
      btn.title = stopLabel;

      const dot = document.createElement('span');
      dot.className = 'swatch-dot';

      const hexEl = document.createElement('span');
      hexEl.className = 'swatch-hex';

      btn.replaceChildren(dot, hexEl);
      buttons.push(btn);
      return { btn, dot, hexEl };
    });
    swatchBox.replaceChildren(...buttons);
  }

  private syncSwatches(swatchBox: HTMLElement, hexStops: readonly string[]): void {
    this.ensureSwatchesMounted(swatchBox);
    for (let i = 0; i < this.swatchRefs.length; i += 1) {
      const ref = this.swatchRefs[i];
      const hex = hexStops[i];
      if (!hex) continue;
      ref.btn.dataset.hex = hex;
      ref.btn.title = STOP_LABELS[i];
      ref.btn.setAttribute('aria-label', hex);
      ref.dot.style.background = hex;
      if (ref.btn.dataset.copied !== 'true') {
        ref.hexEl.textContent = hex;
      }
    }
  }

  /** Copy a swatch HEX to the clipboard; briefly swap its label to "Copied". */
  private copySwatch(btn: HTMLButtonElement): void {
    const hex = btn.dataset.hex;
    if (!hex) return;
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return;
    let writePromise: Promise<void>;
    try {
      writePromise = navigator.clipboard.writeText(hex);
    } catch {
      return;
    }
    void writePromise
      .then(() => {
        const label =
          this.swatchRefs.find((ref) => ref.btn === btn)?.hexEl ?? btn.querySelector('.swatch-hex');
        if (label) label.textContent = I18N[this.lastLang].copiedLabel;
        btn.dataset.copied = 'true';
        announceStatus(I18N[this.lastLang].swatchCopiedAnnouncement(hex), { force: true });
        const prevTimer = this.copyTimers.get(btn);
        if (prevTimer !== undefined) window.clearTimeout(prevTimer);
        const timer = window.setTimeout(() => {
          if (label) label.textContent = btn.dataset.hex ?? hex;
          delete btn.dataset.copied;
          this.copyTimers.delete(btn);
        }, 1200);
        this.copyTimers.set(btn, timer);
      })
      .catch(() => {});
  }

  private setText(id: string, value: string): void {
    const el = this.el(id);
    if (el && el.textContent !== value) {
      el.textContent = value;
    }
  }
}
