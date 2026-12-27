import type { WeatherCondition, WeatherIntensity } from '../engine/skyPalette';
import { I18N, type Lang } from './i18n';

export type PhenomenonKey =
  | 'storm'
  | 'blizzard'
  | 'hail'
  | 'aurora'
  | 'dust'
  | 'rainbow'
  | 'heat'
  | 'frost';

export interface WeatherOverride {
  condition: WeatherCondition;
  intensity: WeatherIntensity;
  windSpeedMs?: number;
  special?: PhenomenonKey | null;
  glassRain?: boolean;
  /** Simulated hour of day (0..24); unset = real time / tick preview. */
  timeHour?: number;
  /** Cloud-cover preset (0..100); unset = condition table value. */
  cloudCover?: number;
  /** Temperature override (°C) driving frost/heat phenomena + HUD readout. */
  temperatureC?: number;
}

const TIME_PRESETS: ReadonlyArray<{
  labelKey:
    | 'timePresetDawn'
    | 'timePresetSunrise'
    | 'timePresetNoon'
    | 'timePresetSunset'
    | 'timePresetMidnight';
  hour: number;
}> = [
  { labelKey: 'timePresetDawn', hour: 5.5 },
  { labelKey: 'timePresetSunrise', hour: 6.78 },
  { labelKey: 'timePresetNoon', hour: 12.07 },
  { labelKey: 'timePresetSunset', hour: 18.37 },
  { labelKey: 'timePresetMidnight', hour: 23.5 },
];

const CLOUD_PRESETS: readonly number[] = [0, 25, 50, 75, 100];

const TEMP_PRESETS: readonly number[] = [-15, 5, 20, 36];

function formatHourLabel(hourFloat: number): string {
  const totalMinutes = ((Math.round(hourFloat * 60) % 1440) + 1440) % 1440;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export interface WeatherBaseline {
  condition: WeatherCondition;
  intensity: WeatherIntensity;
  cloudCover: number;
  windSpeedMs: number;
  temperatureC: number;
  hourFloat: number;
}

export interface WeatherTestCallbacks {
  onChangeOverride: (override: WeatherOverride | null) => void;
  onOpenChange?: (open: boolean) => void;
}

const CONDITIONS: readonly WeatherCondition[] = [
  'clear',
  'cloudy',
  'fog',
  'rain',
  'snow',
  'thunderstorm',
];

const INTENSITIES: readonly WeatherIntensity[] = ['light', 'moderate', 'heavy'];

const SPECIAL_PRESETS: ReadonlyArray<{
  key: PhenomenonKey;
  labelKey:
    | 'presetStorm'
    | 'presetBlizzard'
    | 'presetHail'
    | 'presetAurora'
    | 'presetDust'
    | 'presetRainbow'
    | 'presetHeat'
    | 'presetFrost';
  condition: WeatherCondition;
  intensity: WeatherIntensity;
  windSpeedMs: number;
}> = [
  { key: 'storm', labelKey: 'presetStorm', condition: 'thunderstorm', intensity: 'heavy', windSpeedMs: 16 },
  { key: 'blizzard', labelKey: 'presetBlizzard', condition: 'snow', intensity: 'heavy', windSpeedMs: 12 },
  { key: 'hail', labelKey: 'presetHail', condition: 'rain', intensity: 'moderate', windSpeedMs: 6 },
  { key: 'aurora', labelKey: 'presetAurora', condition: 'clear', intensity: 'light', windSpeedMs: 1 },
  { key: 'dust', labelKey: 'presetDust', condition: 'cloudy', intensity: 'moderate', windSpeedMs: 9 },
  { key: 'rainbow', labelKey: 'presetRainbow', condition: 'rain', intensity: 'light', windSpeedMs: 3 },
  { key: 'heat', labelKey: 'presetHeat', condition: 'clear', intensity: 'light', windSpeedMs: 2 },
  { key: 'frost', labelKey: 'presetFrost', condition: 'clear', intensity: 'light', windSpeedMs: 1 },
];

const WIND_PRESETS: ReadonlyArray<{
  speed: number;
  labelKey: 'windPresetCalm' | 'windPresetBreeze' | 'windPresetGale' | 'windPresetStorm';
}> = [
  { speed: 0.5, labelKey: 'windPresetCalm' },
  { speed: 3, labelKey: 'windPresetBreeze' },
  { speed: 9, labelKey: 'windPresetGale' },
  { speed: 16, labelKey: 'windPresetStorm' },
];

interface PanelDomRefs {
  titleEl: HTMLElement;
  stateEl: HTMLElement;
  liveBtn: HTMLButtonElement;
  timeSectionLabel: HTMLElement;
  cloudSectionLabel: HTMLElement;
  tempSectionLabel: HTMLElement;
  conditionSectionLabel: HTMLElement;
  intensitySectionLabel: HTMLElement;
  windSectionLabel: HTMLElement;
  specialSectionLabel: HTMLElement;
  timeValueEl: HTMLElement;
  cloudValueEl: HTMLElement;
  tempValueEl: HTMLElement;
  timeButtons: HTMLButtonElement[];
  cloudButtons: HTMLButtonElement[];
  tempButtons: HTMLButtonElement[];
  conditionButtons: HTMLButtonElement[];
  intensityButtons: HTMLButtonElement[];
  intensityFieldset: HTMLElement;
  windButtons: HTMLButtonElement[];
  windNameEls: HTMLElement[];
  specialButtons: HTMLButtonElement[];
  glassToggleBtn: HTMLButtonElement;
  sectionCaptions: HTMLElement[];
}

export class WeatherTestPanel {
  private container: HTMLElement;
  private toggleBtn: HTMLElement;
  private callbacks: WeatherTestCallbacks;
  private isOpen = false;
  private mounted = false;
  private refs: PanelDomRefs | null = null;
  private lang: Lang = 'ko';
  private override: WeatherOverride | null = null;
  private baseline: WeatherBaseline | null = null;
  private viewportObserver: ResizeObserver | null = null;

  public get openState(): boolean {
    return this.isOpen;
  }

  constructor(
    container: HTMLElement,
    toggleBtn: HTMLElement,
    callbacks: WeatherTestCallbacks,
  ) {
    this.container = container;
    this.toggleBtn = toggleBtn;
    this.callbacks = callbacks;

    this.toggleBtn.addEventListener('click', () => {
      this.toggle();
    });
  }

  public toggle(forceOpen?: boolean): void {
    const wasOpen = this.isOpen;
    const nextOpen = typeof forceOpen === 'boolean' ? forceOpen : !this.isOpen;
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const hadFocusInside =
      wasOpen &&
      !nextOpen &&
      activeEl !== null &&
      typeof this.container.contains === 'function' &&
      this.container.contains(activeEl);

    this.isOpen = nextOpen;
    this.container.classList.toggle('hidden', !this.isOpen);
    this.toggleBtn.setAttribute('aria-expanded', String(this.isOpen));
    if (this.isOpen) {
      if (!this.mounted) {
        this.mount();
      }
      this.sync();
      this.observeViewport();
    } else {
      this.unobserveViewport();
      if (hadFocusInside) {
        this.toggleBtn.focus({ preventScroll: true });
      }
    }
    if (nextOpen !== wasOpen) {
      this.callbacks.onOpenChange?.(nextOpen);
    }
  }

  public update(lang: Lang, override: WeatherOverride | null, baseline?: WeatherBaseline): void {
    this.lang = lang;
    this.override = override;
    if (baseline) this.baseline = baseline;
    this.container.setAttribute('aria-label', I18N[lang].testPanelTitle);
    if (this.isOpen) {
      if (!this.mounted) {
        this.mount();
      }
      this.sync();
    }
  }

  private withPatch(patch: Partial<WeatherOverride>): WeatherOverride {
    const base: WeatherOverride = this.override ?? {
      condition: this.baseline?.condition ?? 'clear',
      intensity: this.baseline?.intensity ?? 'moderate',
    };
    const next: WeatherOverride = { ...base, ...patch };
    if (this.baseline && !('condition' in patch) && !('intensity' in patch)) {
      next.cloudCover ??= base.cloudCover ?? this.baseline.cloudCover;
      next.windSpeedMs ??= base.windSpeedMs ?? this.baseline.windSpeedMs;
    }
    return next;
  }

  private mount(): void {
    const timeHour = this.override?.timeHour ?? this.baseline?.hourFloat ?? 12;
    const timeValueText = formatHourLabel(timeHour);
    const cloudValue = Math.round(this.override?.cloudCover ?? this.baseline?.cloudCover ?? 60);
    const tempValue = Math.round(this.override?.temperatureC ?? this.baseline?.temperatureC ?? 20);

    const conditionButtons = CONDITIONS.map(
      (cond) => `
        <button
          type="button"
          class="test-chip-btn"
          data-test-cond="${cond}"
          data-active="false"
          aria-pressed="false"
        ></button>
      `,
    ).join('');

    const intensityButtons = INTENSITIES.map(
      (lvl) => `
        <button
          type="button"
          class="test-chip-btn flex-1"
          data-test-intensity="${lvl}"
          data-active="false"
          aria-pressed="false"
        ></button>
      `,
    ).join('');

    const windButtons = WIND_PRESETS.map(
      (preset) => `
        <button
          type="button"
          class="test-chip-btn test-wind-btn"
          data-wind-speed="${preset.speed}"
          data-active="false"
          aria-pressed="false"
        ><span class="test-wind-name"></span><span class="test-wind-meta">${preset.speed} m/s</span></button>
      `,
    ).join('');

    const specialButtons = SPECIAL_PRESETS.map(
      (preset) => `
        <button
          type="button"
          class="test-chip-btn"
          data-special="${preset.key}"
          data-active="false"
          aria-pressed="false"
        ></button>
      `,
    ).join('');

    const timeButtons = TIME_PRESETS.map(
      (preset) => `
        <button
          type="button"
          class="test-chip-btn"
          data-time-hour="${preset.hour}"
          data-active="false"
          aria-pressed="false"
        ></button>
      `,
    ).join('');

    const cloudButtons = CLOUD_PRESETS.map(
      (cover) => `
        <button
          type="button"
          class="test-chip-btn"
          data-cloud-preset="${cover}"
          data-active="false"
          aria-pressed="false"
        >${cover}%</button>
      `,
    ).join('');

    const tempButtons = TEMP_PRESETS.map(
      (temp) => `
        <button
          type="button"
          class="test-chip-btn"
          data-temp-preset="${temp}"
          data-active="false"
          aria-pressed="false"
        >${temp}°C</button>
      `,
    ).join('');

    this.container.innerHTML = `
      <div class="test-panel-head">
        <div class="flex items-center gap-2.5 min-w-0">
          <span class="test-panel-mark" aria-hidden="true"></span>
          <h2 class="test-panel-title"></h2>
          <span id="weather-test-state" class="test-panel-state" data-active="false" aria-hidden="true">LIVE</span>
        </div>
        <button
          type="button"
          id="weather-test-live-btn"
          class="test-live-btn shrink-0"
          data-active="true"
          disabled
          aria-disabled="true"
        ></button>
      </div>

      <fieldset class="test-section-block">
        <legend class="sr-only" data-section-label="time"></legend>
        <div class="test-section-head">
          <span class="test-section-caption" data-section-caption="time" aria-hidden="true"></span>
          <span id="weather-test-time-label" class="test-value-readout" aria-hidden="true">${timeValueText}</span>
        </div>
        <div class="test-segmented test-five-col">
          ${timeButtons}
        </div>
      </fieldset>

      <fieldset class="test-section-block test-cloud-row">
        <legend class="sr-only" data-section-label="cloud"></legend>
        <div class="test-section-head">
          <span class="test-section-caption" data-section-caption="cloud" aria-hidden="true"></span>
          <span id="weather-test-cloud-label" class="test-value-readout" aria-hidden="true">${cloudValue}%</span>
        </div>
        <div class="test-segmented test-five-col">
          ${cloudButtons}
        </div>
      </fieldset>

      <fieldset class="test-section-block test-temp-row">
        <legend class="sr-only" data-section-label="temp"></legend>
        <div class="test-section-head">
          <span class="test-section-caption" data-section-caption="temp" aria-hidden="true"></span>
          <span id="weather-test-temp-label" class="test-value-readout" aria-hidden="true">${tempValue}°C</span>
        </div>
        <div class="test-segmented test-four-col">
          ${tempButtons}
        </div>
      </fieldset>

      <fieldset class="test-section-block">
        <legend class="sr-only" data-section-label="condition"></legend>
        <p class="test-section-caption" data-section-caption="condition" aria-hidden="true"></p>
        <div class="test-segmented test-three-col">
          ${conditionButtons}
        </div>
      </fieldset>

      <fieldset class="test-section-block test-intensity-row" data-disabled="false">
        <legend class="sr-only" data-section-label="intensity"></legend>
        <p class="test-section-caption" data-section-caption="intensity" aria-hidden="true"></p>
        <div class="test-segmented test-three-col">
          ${intensityButtons}
        </div>
      </fieldset>

      <fieldset class="test-section-block test-intensity-row">
        <legend class="sr-only" data-section-label="wind"></legend>
        <p class="test-section-caption" data-section-caption="wind" aria-hidden="true"></p>
        <div class="test-segmented test-four-col">
          ${windButtons}
        </div>
      </fieldset>

      <fieldset class="test-section-block test-intensity-row">
        <legend class="sr-only" data-section-label="special"></legend>
        <p class="test-section-caption" data-section-caption="special" aria-hidden="true"></p>
        <div class="test-segmented test-three-col">
          ${specialButtons}
          <button
            type="button"
            class="test-chip-btn"
            id="weather-test-glass-toggle"
            data-active="false"
            aria-pressed="false"
          ></button>
        </div>
      </fieldset>
    `;

    const titleEl = this.container.querySelector<HTMLElement>('.test-panel-title')!;
    const stateEl = this.container.querySelector<HTMLElement>('#weather-test-state')!;
    const liveBtn = this.container.querySelector<HTMLButtonElement>('#weather-test-live-btn')!;
    const timeSectionLabel = this.container.querySelector<HTMLElement>('[data-section-label="time"]')!;
    const cloudSectionLabel = this.container.querySelector<HTMLElement>('[data-section-label="cloud"]')!;
    const tempSectionLabel = this.container.querySelector<HTMLElement>('[data-section-label="temp"]')!;
    const conditionSectionLabel = this.container.querySelector<HTMLElement>('[data-section-label="condition"]')!;
    const intensitySectionLabel = this.container.querySelector<HTMLElement>('[data-section-label="intensity"]')!;
    const windSectionLabel = this.container.querySelector<HTMLElement>('[data-section-label="wind"]')!;
    const specialSectionLabel = this.container.querySelector<HTMLElement>('[data-section-label="special"]')!;
    const timeValueEl = this.container.querySelector<HTMLElement>('#weather-test-time-label')!;
    const cloudValueEl = this.container.querySelector<HTMLElement>('#weather-test-cloud-label')!;
    const tempValueEl = this.container.querySelector<HTMLElement>('#weather-test-temp-label')!;
    const timeButtonsEls = Array.from(this.container.querySelectorAll<HTMLButtonElement>('[data-time-hour]'));
    const cloudButtonsEls = Array.from(this.container.querySelectorAll<HTMLButtonElement>('[data-cloud-preset]'));
    const tempButtonsEls = Array.from(this.container.querySelectorAll<HTMLButtonElement>('[data-temp-preset]'));
    const conditionButtonsEls = Array.from(this.container.querySelectorAll<HTMLButtonElement>('[data-test-cond]'));
    const intensityButtonsEls = Array.from(this.container.querySelectorAll<HTMLButtonElement>('[data-test-intensity]'));
    const intensityFieldset = this.container.querySelector<HTMLElement>('.test-intensity-row')!;
    const windButtonsEls = Array.from(this.container.querySelectorAll<HTMLButtonElement>('[data-wind-speed]'));
    const windNameEls = Array.from(this.container.querySelectorAll<HTMLElement>('.test-wind-name'));
    const specialButtonsEls = Array.from(this.container.querySelectorAll<HTMLButtonElement>('[data-special]'));
    const glassToggleBtn = this.container.querySelector<HTMLButtonElement>('#weather-test-glass-toggle')!;
    const sectionCaptions = Array.from(
      this.container.querySelectorAll<HTMLElement>('[data-section-caption]'),
    );

    this.refs = {
      titleEl,
      stateEl,
      liveBtn,
      timeSectionLabel,
      cloudSectionLabel,
      tempSectionLabel,
      conditionSectionLabel,
      intensitySectionLabel,
      windSectionLabel,
      specialSectionLabel,
      timeValueEl,
      cloudValueEl,
      tempValueEl,
      timeButtons: timeButtonsEls,
      cloudButtons: cloudButtonsEls,
      tempButtons: tempButtonsEls,
      conditionButtons: conditionButtonsEls,
      intensityButtons: intensityButtonsEls,
      intensityFieldset,
      windButtons: windButtonsEls,
      windNameEls,
      specialButtons: specialButtonsEls,
      glassToggleBtn,
      sectionCaptions,
    };
    this.mounted = true;

    liveBtn.addEventListener('click', () => {
      this.override = null;
      this.callbacks.onChangeOverride(null);
      this.sync();
    });

    conditionButtonsEls.forEach((btn) => {
      btn.addEventListener('click', () => {
        const cond = btn.dataset.testCond as WeatherCondition;
        this.override = this.withPatch({ condition: cond });
        this.callbacks.onChangeOverride(this.override);
        this.sync();
      });
    });

    intensityButtonsEls.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const intensity = btn.dataset.testIntensity as WeatherIntensity;
        this.override = this.withPatch({ intensity });
        this.callbacks.onChangeOverride(this.override);
        this.sync();
      });
    });

    windButtonsEls.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.override = this.withPatch({
          windSpeedMs: Number(btn.dataset.windSpeed),
        });
        this.callbacks.onChangeOverride(this.override);
        this.sync();
      });
    });

    timeButtonsEls.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.override = this.withPatch({ timeHour: Number(btn.dataset.timeHour) });
        this.callbacks.onChangeOverride(this.override);
        this.sync();
      });
    });

    cloudButtonsEls.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.override = this.withPatch({ cloudCover: Number(btn.dataset.cloudPreset) });
        this.callbacks.onChangeOverride(this.override);
        this.sync();
      });
    });

    tempButtonsEls.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.override = this.withPatch({ temperatureC: Number(btn.dataset.tempPreset) });
        this.callbacks.onChangeOverride(this.override);
        this.sync();
      });
    });

    specialButtonsEls.forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.special as PhenomenonKey;
        const preset = SPECIAL_PRESETS.find((p) => p.key === key);
        if (!preset) return;
        if (this.override?.special === key) {
          this.override = { ...this.override, special: null };
        } else {
          this.override = this.withPatch({
            condition: preset.condition,
            intensity: preset.intensity,
            windSpeedMs: preset.windSpeedMs,
            special: key,
          });
        }
        this.callbacks.onChangeOverride(this.override);
        this.sync();
      });
    });

    glassToggleBtn.addEventListener('click', () => {
      this.override = this.withPatch({
        glassRain: !(this.override?.glassRain ?? false),
      });
      this.callbacks.onChangeOverride(this.override);
      this.sync();
    });

  }

  private setChipActive(btn: HTMLButtonElement, active: boolean): void {
    const val = active ? 'true' : 'false';
    btn.dataset.active = val;
    btn.setAttribute('aria-pressed', val);
  }

  private updateMaxHeight(): void {
    const parent = this.container.parentElement;
    if (
      !parent ||
      typeof parent.getBoundingClientRect !== 'function' ||
      !this.container.style ||
      typeof this.container.style.setProperty !== 'function' ||
      typeof document === 'undefined'
    ) {
      return;
    }
    const footerTop = parent.getBoundingClientRect().top;
    const headerEl =
      typeof document.querySelector === 'function'
        ? document.querySelector<HTMLElement>('#app-header')
        : null;
    const headerBottom =
      headerEl && typeof headerEl.getBoundingClientRect === 'function'
        ? Math.max(0, headerEl.getBoundingClientRect().bottom)
        : 0;
    const maxH = Math.max(160, Math.floor(footerTop - headerBottom - 14));
    this.container.style.setProperty('--panel-max-h', `${maxH}px`);
  }

  private readonly onWindowResize = (): void => {
    this.updateMaxHeight();
  };

  private observeViewport(): void {
    this.updateMaxHeight();
    const parent = this.container.parentElement;
    if (!this.viewportObserver && typeof ResizeObserver !== 'undefined' && parent) {
      this.viewportObserver = new ResizeObserver(() => this.updateMaxHeight());
      this.viewportObserver.observe(parent);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.onWindowResize);
      window.addEventListener('resize', this.onWindowResize);
    }
  }

  private unobserveViewport(): void {
    this.viewportObserver?.disconnect();
    this.viewportObserver = null;
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.onWindowResize);
    }
  }

  private focusFallbackControl(): void {
    const fallback = this.container.querySelector<HTMLElement>('button:not(:disabled)');
    fallback?.focus();
  }

  private sync(): void {
    if (!this.refs) return;
    const refs = this.refs;
    const pack = I18N[this.lang];
    const activeCondition = this.override?.condition ?? this.baseline?.condition ?? null;
    const activeIntensity = this.override?.intensity ?? this.baseline?.intensity ?? 'moderate';
    const intensityDisabled = activeCondition === 'clear';
    const isLive = this.override === null;
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    let lostFocus = false;

    // Labels and accessible names
    refs.titleEl.textContent = pack.testPanelTitle;
    refs.liveBtn.textContent = pack.testLiveBtn;
    refs.timeSectionLabel.textContent = pack.timeSectionLabel;
    refs.cloudSectionLabel.textContent = pack.cloudSectionLabel;
    refs.tempSectionLabel.textContent = pack.tempSectionLabel;
    refs.conditionSectionLabel.textContent = pack.conditionSectionLabel;
    refs.intensitySectionLabel.textContent = pack.intensitySectionLabel;
    refs.windSectionLabel.textContent = pack.windSectionLabel;
    refs.specialSectionLabel.textContent = pack.specialSectionLabel;
    refs.sectionCaptions.forEach((caption) => {
      switch (caption.dataset.sectionCaption) {
        case 'time':
          caption.textContent = pack.timeSectionLabel;
          break;
        case 'cloud':
          caption.textContent = pack.cloudSectionLabel;
          break;
        case 'temp':
          caption.textContent = pack.tempSectionLabel;
          break;
        case 'condition':
          caption.textContent = pack.conditionSectionLabel;
          break;
        case 'intensity':
          caption.textContent = pack.intensitySectionLabel;
          break;
        case 'wind':
          caption.textContent = pack.windSectionLabel;
          break;
        case 'special':
          caption.textContent = pack.specialSectionLabel;
          break;
      }
    });
    refs.glassToggleBtn.textContent = pack.glassToggleLabel;

    // Live button and status state
    refs.stateEl.textContent = isLive ? 'LIVE' : 'SIM';
    refs.stateEl.dataset.active = isLive ? 'false' : 'true';
    if (isLive && activeEl === refs.liveBtn) {
      lostFocus = true;
    }
    refs.liveBtn.dataset.active = isLive ? 'true' : 'false';
    refs.liveBtn.disabled = isLive;
    if (isLive) {
      refs.liveBtn.setAttribute('aria-disabled', 'true');
    } else {
      refs.liveBtn.removeAttribute('aria-disabled');
    }

    // Time presets
    TIME_PRESETS.forEach((preset, idx) => {
      const btn = refs.timeButtons[idx];
      if (!btn) return;
      btn.textContent = pack[preset.labelKey];
      this.setChipActive(btn, this.override?.timeHour === preset.hour);
    });
    const timeHour = this.override?.timeHour ?? this.baseline?.hourFloat ?? 12;
    refs.timeValueEl.textContent = formatHourLabel(timeHour);

    // Cloud presets
    const effectiveCloud = Math.round(this.override?.cloudCover ?? this.baseline?.cloudCover ?? 60);
    refs.cloudValueEl.textContent = `${effectiveCloud}%`;
    CLOUD_PRESETS.forEach((cover, idx) => {
      const btn = refs.cloudButtons[idx];
      if (!btn) return;
      this.setChipActive(btn, effectiveCloud === cover);
    });

    // Temp presets
    const effectiveTempC = this.override?.temperatureC ?? this.baseline?.temperatureC;
    TEMP_PRESETS.forEach((temp, idx) => {
      const btn = refs.tempButtons[idx];
      if (!btn) return;
      this.setChipActive(btn, effectiveTempC === temp);
    });
    refs.tempValueEl.textContent = `${Math.round(effectiveTempC ?? 20)}°C`;

    // Condition buttons
    CONDITIONS.forEach((cond, idx) => {
      const btn = refs.conditionButtons[idx];
      if (!btn) return;
      btn.textContent = pack.conditions[cond];
      this.setChipActive(btn, activeCondition === cond);
    });

    // Intensity buttons (natively disabled under clear skies)
    refs.intensityFieldset.dataset.disabled = intensityDisabled ? 'true' : 'false';
    INTENSITIES.forEach((lvl, idx) => {
      const btn = refs.intensityButtons[idx];
      if (!btn) return;
      btn.textContent = pack.intensities[lvl];
      this.setChipActive(btn, !intensityDisabled && activeIntensity === lvl);
      if (intensityDisabled && activeEl === btn) {
        lostFocus = true;
      }
      btn.disabled = intensityDisabled;
    });

    // Wind presets
    WIND_PRESETS.forEach((preset, idx) => {
      const btn = refs.windButtons[idx];
      if (!btn) return;
      const nameEl = refs.windNameEls[idx];
      if (nameEl) nameEl.textContent = pack[preset.labelKey];
      this.setChipActive(
        btn,
        (this.override?.windSpeedMs ?? this.baseline?.windSpeedMs) === preset.speed,
      );
    });

    // Special presets and glass toggle
    SPECIAL_PRESETS.forEach((preset, idx) => {
      const btn = refs.specialButtons[idx];
      if (!btn) return;
      btn.textContent = pack[preset.labelKey];
      this.setChipActive(btn, this.override?.special === preset.key);
    });
    this.setChipActive(refs.glassToggleBtn, this.override?.glassRain === true);

    if (lostFocus) {
      this.focusFallbackControl();
    }
  }
}
