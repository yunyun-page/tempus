import type { InterpolatedSky, WeatherCondition } from '../engine/skyPalette';
import { formatHourToHM, type LocalTimeParts } from '../engine/solar';
import {
  mapWmoCode,
  type HourlyForecastPoint,
  type LocationInfo,
  type WeatherSnapshot,
} from '../engine/weatherService';
import type { PrecipNowcastSummary } from '../engine/precipNowcast';
import { roundNowcastMinutes } from '../engine/precipNowcast';
import { I18N, type Lang } from './i18n';
import { announceStatus } from './liveRegion';
import { weatherIconSrc, weatherIconStaticSrc } from './weatherIcon';

function mapConditionForHour(wmoCode: number): WeatherCondition {
  return mapWmoCode(Math.trunc(wmoCode)).condition;
}

export interface HudUpdateInput {
  lang: Lang;
  location: LocationInfo;
  timeParts: LocalTimeParts;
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
  /** True when low-light dim mode is actively darkening the sky. */
  lowLightActive?: boolean;
  /** True while the WebGL engine chunk is still loading (sync label only). */
  engineLoading?: boolean;
  /** True while #sky-canvas is opaque and covering #sky-gradient. */
  skyCanvasReady?: boolean;
  /** True when the shown snapshot came from persisted localStorage cache. */
  weatherCached?: boolean;
  /** Effective reduced-motion flag (uses static icon variants + stops strip autoplay). */
  reducedMotion?: boolean;
  /** Up to 24 upcoming hourly points (already sliced around the current hour). */
  upcomingHours?: HourlyForecastPoint[];
  /** Short-range precipitation summary computed from minutely_15. */
  nowcast?: PrecipNowcastSummary | null;
  /** Selected hour for forecast preview (null = live/now). */
  selectedForecastHour?: number | null;
}

export interface HudHooks {
  onSelectForecastHour?: (hour: number | null) => void;
}

interface SwatchNode {
  button: HTMLButtonElement;
  dot: HTMLSpanElement;
  label: HTMLSpanElement;
  hex: string;
}

const STOP_LABELS = ['0%', '33%', '67%', '100%'] as const;

export class HudController {
  private lastTone: 'light' | 'dark' | null = null;
  private lastGradientCss: string | null = null;
  private lastAppliedLang: Lang | null = null;
  private lastTestMode: boolean | null = null;
  private lastSyncText: string | null = null;
  private lastSyncState: 'loading' | 'error' | undefined | null = null;
  private lastHexKey = '';
  private lastGridKey = '';
  private lastWeatherRegionLabel = '';
  private lastWeatherSyncState: 'loading' | 'live' | 'error' | null = null;
  private lastLang: Lang = 'ko';
  private swatchNodes: SwatchNode[] = [];
  private copyTimers = new WeakMap<HTMLButtonElement, number>();
  private elCache = new Map<string, HTMLElement | null>();
  private lastDetailKey = '';
  private lastForecastKey = '';
  private lastForecastSelection: number | null | undefined = undefined;
  private lastNowcastText = '';
  private readonly hooks: HudHooks;
  private forecastStripClickHandler: ((e: Event) => void) | null = null;

  constructor(hooks: HudHooks = {}) {
    this.hooks = hooks;
    // Click-to-copy for the live HEX swatches (one delegated listener).
    document.getElementById('hud-swatches')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest?.(
        '[data-hex]',
      ) as HTMLButtonElement | null;
      if (btn) this.copySwatch(btn);
    });
    this.bindForecastStrip();
  }

  private bindForecastStrip(): void {
    const strip = document.getElementById('hud-forecast-strip');
    if (!strip) return;
    this.forecastStripClickHandler = (e: Event) => {
      const target = e.target as HTMLElement | null;
      const btn = target?.closest?.('[data-forecast-hour]') as HTMLButtonElement | null;
      if (!btn) return;
      const raw = btn.dataset.forecastHour;
      if (raw === 'now') this.hooks.onSelectForecastHour?.(null);
      else if (raw !== undefined) this.hooks.onSelectForecastHour?.(Number(raw));
    };
    strip.addEventListener('click', this.forecastStripClickHandler);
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
    const langChanged = this.lastAppliedLang !== input.lang;
    if (langChanged) {
      this.lastAppliedLang = input.lang;
      document.documentElement.lang = input.lang;
      document.title = pack.docTitle;
    }

    // 1. Sky Gradient & Adaptive Ink Tone
    if (!input.skyCanvasReady && this.lastGradientCss !== input.sky.gradientCss) {
      const gradEl = this.el('sky-gradient');
      if (gradEl) {
        this.lastGradientCss = input.sky.gradientCss;
        gradEl.style.background = input.sky.gradientCss;
      }
    }

    const effectiveTone: 'light' | 'dark' = input.lowLightActive ? 'dark' : input.sky.tone;
    if (this.lastTone !== effectiveTone) {
      this.lastTone = effectiveTone;
      document.body.dataset.skyTone = effectiveTone;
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

    const testModeChanged = this.lastTestMode !== input.isTestMode;
    if (testModeChanged) {
      this.lastTestMode = input.isTestMode;
      const weatherToggle = this.el('weather-test-toggle');
      if (weatherToggle) {
        weatherToggle.dataset.active = String(input.isTestMode);
      }

      const pulseEl = this.el('live-pulse-bars');
      if (pulseEl) {
        pulseEl.dataset.tone = input.isTestMode ? 'test' : 'live';
      }
    }

    if (langChanged) {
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
    }

    // 3. Editorial dashboard: meta line (date · phase) over the main
    // clock, then the mini grid below the divider (rendered in markup).
    const sunriseStr = formatHourToHM(input.weather?.sunriseHour ?? 6.78);
    const sunsetStr = formatHourToHM(input.weather?.sunsetHour ?? 18.37);

    if (testModeChanged) {
      const testBadge = this.el('hud-test-badge');
      if (testBadge) {
        testBadge.classList.toggle('hidden', !input.isTestMode);
      }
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
    const weatherRegion = this.el('hud-weather-region');
    if (weatherRegion && this.lastWeatherRegionLabel !== pack.weatherGridLabel) {
      this.lastWeatherRegionLabel = pack.weatherGridLabel;
      weatherRegion.setAttribute('aria-label', pack.weatherGridLabel);
    }

    const weatherGrid = this.el('hud-weather-grid');
    if (weatherGrid) {
      const conditionIsDay = input.weather ? input.weather.isDay : true;
      const conditionIcon =
        input.weather && !input.isTestMode
          ? input.reducedMotion
            ? weatherIconStaticSrc(input.effectiveCondition, conditionIsDay)
            : weatherIconSrc(input.effectiveCondition, conditionIsDay)
          : null;
      const columns: Array<{ label: string; value: string; mono?: boolean; icon?: string | null }> = [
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
          icon: conditionIcon,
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
      const gridKey =
        columns.map((c) => `${c.label}=${c.value}=${c.icon ?? ''}`).join('|') +
        `|${input.lang}|${input.reducedMotion ? 'r' : 'a'}`;
      if (gridKey !== this.lastGridKey) {
        this.lastGridKey = gridKey;
        this.renderWeatherGrid(weatherGrid, columns);
      }
    }

    // 4. Bottom Bar Live 4-Stop HEX Swatches (click to copy)
    const hexKey = input.sky.hexStops.join(',');
    if (hexKey !== this.lastHexKey) {
      this.lastHexKey = hexKey;
      this.syncSwatches(input.sky.hexStops);
    }

    // 5. Nowcast hint, extended detail metrics, and hourly forecast strip (Track B)
    this.renderNowcast(input, pack);
    this.renderDetailGrid(input, pack);
    this.renderForecastStrip(input, pack);

    // 6. Sync Status (test mode is shown on the weather button itself)
    const syncLabel = this.el('hud-sync-label');
    let syncTimeStr = '';
    if (input.weather) {
      const t = input.weather.fetchedAt;
      syncTimeStr = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
    }

    if (syncLabel) {
      let nextSyncText: string;
      let nextSyncState: 'loading' | 'error' | undefined;
      const liveLabel = input.weatherCached
        ? pack.syncCached(syncTimeStr)
        : pack.syncLive(syncTimeStr);
      if (input.engineLoading) {
        nextSyncText = pack.engineLoadingLabel;
        nextSyncState = 'loading';
      } else if (input.weatherFailed && !input.weather) {
        nextSyncText = pack.weatherError;
        nextSyncState = 'error';
      } else if (input.weather) {
        if (input.weatherFailed) {
          nextSyncText = `${liveLabel} · !`;
          nextSyncState = 'error';
        } else {
          nextSyncText = liveLabel;
          nextSyncState = undefined;
        }
      } else {
        nextSyncText = pack.loadingWeather;
        nextSyncState = 'loading';
      }

      if (this.lastSyncText !== nextSyncText) {
        this.lastSyncText = nextSyncText;
        syncLabel.textContent = nextSyncText;
      }
      if (this.lastSyncState !== nextSyncState) {
        this.lastSyncState = nextSyncState;
        if (nextSyncState === undefined) {
          delete syncLabel.dataset.state;
        } else {
          syncLabel.dataset.state = nextSyncState;
        }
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

  /** Short-range precipitation hint ("비 15분 뒤 그침") from minutely_15. */
  private renderNowcast(input: HudUpdateInput, pack: (typeof I18N)[Lang]): void {
    const el = this.el('hud-nowcast');
    if (!el) return;
    let text: string | null = null;
    if (!input.isTestMode && input.nowcast && !input.weatherFailed) {
      const { isRaining, startsInMin, stopsInMin } = input.nowcast;
      if (isRaining) {
        text = stopsInMin === null
          ? pack.nowcastContinues
          : pack.nowcastStops(roundNowcastMinutes(stopsInMin));
      } else if (startsInMin !== null) {
        text = pack.nowcastStarts(roundNowcastMinutes(startsInMin));
      }
    }
    const nextText = text ?? '';
    if (nextText !== this.lastNowcastText) {
      this.lastNowcastText = nextText;
      el.textContent = nextText;
      el.classList.toggle('hidden', nextText === '');
    }
  }

  /** Extended current metrics (feels-like, humidity, pressure, gusts, UV...). */
  private renderDetailGrid(input: HudUpdateInput, pack: (typeof I18N)[Lang]): void {
    const grid = this.el('hud-detail-grid');
    if (!grid) return;
    const w = input.weather;
    const columns: Array<{ label: string; value: string }> = [];
    if (!input.isTestMode && w) {
      if (typeof w.apparentTemperatureC === 'number') {
        columns.push({ label: pack.detailFeelsLikeLabel, value: `${Math.round(w.apparentTemperatureC)}°C` });
      }
      if (typeof w.relativeHumidityPct === 'number') {
        columns.push({ label: pack.detailHumidityLabel, value: `${Math.round(w.relativeHumidityPct)}%` });
      }
      if (typeof w.dewPointC === 'number') {
        columns.push({ label: pack.detailDewPointLabel, value: `${Math.round(w.dewPointC)}°C` });
      }
      if (typeof w.pressureHpa === 'number') {
        columns.push({ label: pack.detailPressureLabel, value: `${Math.round(w.pressureHpa)} hPa` });
      }
      if (typeof w.windGustMs === 'number') {
        columns.push({ label: pack.detailGustLabel, value: `${w.windGustMs.toFixed(1)} ${pack.windUnit}` });
      }
      if (typeof w.uvIndex === 'number') {
        columns.push({ label: pack.detailUvLabel, value: `${w.uvIndex.toFixed(1)}` });
      }
      if (typeof w.visibilityM === 'number') {
        columns.push({ label: pack.detailVisibilityLabel, value: `${(w.visibilityM / 1000).toFixed(1)} km` });
      }
    }
    const key = columns.map((c) => `${c.label}=${c.value}`).join('|') + `|${input.lang}`;
    if (key !== this.lastDetailKey) {
      this.lastDetailKey = key;
      if (columns.length === 0) {
        grid.innerHTML = '';
        grid.classList.toggle('hidden', true);
      } else {
        grid.setAttribute('aria-label', pack.detailsRegionLabel);
        grid.innerHTML = columns
          .map(
            (col) =>
              `<div class="weather-detail-cell"><dt class="weather-mini-label">${col.label}</dt><dd class="weather-mini-value font-mono">${col.value}</dd></div>`,
          )
          .join('');
        grid.classList.toggle('hidden', false);
      }
    }
  }

  /** 24h hourly forecast strip with click-to-preview; hidden in test mode/offline. */
  private renderForecastStrip(input: HudUpdateInput, pack: (typeof I18N)[Lang]): void {
    const region = this.el('hud-forecast-region');
    const strip = this.el('hud-forecast-strip');
    if (!region || !strip) return;
    const hours = input.isTestMode || input.weatherFailed ? [] : (input.upcomingHours ?? []);
    if (hours.length === 0) {
      if (this.lastForecastKey !== 'hidden') {
        this.lastForecastKey = 'hidden';
        strip.innerHTML = '';
        region.classList.toggle('hidden', true);
      }
      return;
    }

    const titleEl = this.el('hud-forecast-title');
    if (titleEl) this.setText('hud-forecast-title', pack.forecastRegionLabel);
    strip.setAttribute('aria-label', pack.forecastHourLabel);
    region.classList.toggle('hidden', false);

    const selected = input.selectedForecastHour ?? null;
    const iconBase = input.reducedMotion ? 'static' : 'anim';
    const baseKey =
      `${input.lang}|${iconBase}|` +
      hours.map((h) => `${h.hour}:${Math.round(h.temperatureC)}:${h.precipitationProbability}:${h.weatherCode}:${h.isDay}`).join(',');

    const updateHint = () => {
      const hint = this.el('hud-forecast-hint');
      if (!hint) return;
      let hintText = '';
      if (selected !== null) {
        const pt = hours.find((h) => h.hour === selected);
        hintText = `${String(selected).padStart(2, '0')}:00${pt ? ` · ${Math.round(pt.temperatureC)}°C ${pack.conditions[mapConditionForHour(pt.weatherCode)]}` : ''}`;
      }
      if (hint.textContent !== hintText) hint.textContent = hintText;
    };

    if (baseKey === this.lastForecastKey && strip.children.length > 0) {
      // Same hour data: patch only selection state instead of rebuilding DOM.
      if (this.lastForecastSelection !== selected) {
        this.lastForecastSelection = selected;
        for (const btn of Array.from(
          strip.querySelectorAll<HTMLButtonElement>('[data-forecast-hour]'),
        )) {
          const raw = btn.dataset.forecastHour;
          const isSelected = raw === 'now' ? selected === null : Number(raw) === selected;
          btn.dataset.selected = String(isSelected);
          btn.setAttribute('aria-pressed', String(isSelected));
        }
        updateHint();
      }
      return;
    }

    const key = `${baseKey}|${selected ?? 'now'}`;
    if (key === this.lastForecastKey) return;
    this.lastForecastKey = baseKey;
    this.lastForecastSelection = selected;

    const nowBtn = `<button type="button" class="forecast-chip forecast-chip-now" data-forecast-hour="now" aria-pressed="${selected === null}" data-selected="${selected === null}"><span class="forecast-chip-hour">${pack.forecastNowLabel}</span></button>`;
    const chips = hours
      .map((h) => {
        const mapped = mapConditionForHour(h.weatherCode);
        const src = input.reducedMotion
          ? weatherIconStaticSrc(mapped, h.isDay)
          : weatherIconSrc(mapped, h.isDay);
        const isSelected = selected === h.hour;
        const hourLabel = `${String(h.hour).padStart(2, '0')}:00`;
        const pop = h.precipitationProbability >= 10 ? `<span class="forecast-chip-pop">${Math.round(h.precipitationProbability)}%</span>` : '';
        const aria = `${hourLabel} ${pack.conditions[mapped]} ${Math.round(h.temperatureC)}°C${h.precipitationProbability >= 10 ? ` ${Math.round(h.precipitationProbability)}%` : ''}`;
        return `<button type="button" class="forecast-chip" data-forecast-hour="${h.hour}" data-selected="${isSelected}" aria-pressed="${isSelected}" aria-label="${aria}"><span class="forecast-chip-hour">${hourLabel}</span><img class="forecast-chip-icon" src="${src}" alt="" width="24" height="24" loading="lazy" decoding="async" /><span class="forecast-chip-temp">${Math.round(h.temperatureC)}°</span>${pop}</button>`;
      })
      .join('');
    strip.innerHTML = nowBtn + chips;
    updateHint();
  }

  private renderWeatherGrid(
    grid: HTMLElement,
    columns: Array<{ label: string; value: string; mono?: boolean; icon?: string | null }>,
  ): void {
    // Labels/values are own-pack or numeric strings only (no external text).
    grid.innerHTML = columns
      .map((col) => {
        const icon = col.icon
          ? `<img class="weather-mini-icon" src="${col.icon}" alt="" width="22" height="22" loading="lazy" decoding="async" aria-hidden="true" />`
          : '';
        return `<div class="weather-mini-cell"><dt class="weather-mini-label">${col.label}</dt><dd class="weather-mini-value${col.mono ? ' font-mono' : ''}">${icon}${col.value}</dd></div>`;
      })
      .join('');
  }

  private syncSwatches(hexStops: readonly string[]): void {
    const swatchBox = this.el('hud-swatches');
    if (!swatchBox) return;

    if (this.swatchNodes.length !== hexStops.length) {
      this.swatchNodes = hexStops.map((hex, i) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'swatch-chip font-mono text-[11px] ui-ink-sub';
        button.dataset.hex = hex;
        button.title = STOP_LABELS[i] ?? '';
        button.setAttribute('aria-label', hex);

        const dot = document.createElement('span');
        dot.className = 'swatch-dot';
        dot.style.background = hex;

        const label = document.createElement('span');
        label.className = 'swatch-hex';
        label.textContent = hex;

        button.replaceChildren(dot, label);
        return { button, dot, label, hex };
      });
      swatchBox.replaceChildren(...this.swatchNodes.map((n) => n.button));
      return;
    }

    for (let i = 0; i < hexStops.length; i += 1) {
      const hex = hexStops[i];
      const node = this.swatchNodes[i];
      if (node.hex === hex) continue;
      node.hex = hex;
      node.button.dataset.hex = hex;
      node.button.setAttribute('aria-label', hex);
      node.dot.style.background = hex;
      if (node.button.dataset.copied !== 'true') {
        node.label.textContent = hex;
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
          this.swatchNodes.find((n) => n.button === btn)?.label ?? btn.querySelector('.swatch-hex');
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
