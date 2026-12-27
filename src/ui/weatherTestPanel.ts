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
  /** Cloud-cover slider (0..100); unset = condition table value. */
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

const TEMP_PRESETS: readonly number[] = [-15, 5, 20, 36];

function fmtClock(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

type SliderKind = 'time' | 'cloud' | 'temp';

function formatSliderValueText(kind: SliderKind, value: number): string {
  switch (kind) {
    case 'time':
      return fmtClock(value);
    case 'cloud':
      return `${value}%`;
    case 'temp':
      return `${value}°C`;
  }
}

function syncSliderReadout(
  slider: HTMLInputElement | null,
  label: Element | null,
  kind: SliderKind,
  value: number,
): void {
  const valueText = formatSliderValueText(kind, value);
  slider?.setAttribute('aria-valuetext', valueText);
  if (label) label.textContent = valueText;
}

export interface WeatherTestCallbacks {
  onChangeOverride: (override: WeatherOverride | null) => void;
  onTriggerLightning: () => void;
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
  liveBtn: HTMLButtonElement;
  timeSectionLabel: HTMLElement;
  cloudSectionLabel: HTMLElement;
  tempSectionLabel: HTMLElement;
  conditionSectionLabel: HTMLElement;
  intensitySectionLabel: HTMLElement;
  windSectionLabel: HTMLElement;
  specialSectionLabel: HTMLElement;
  timeSlider: HTMLInputElement;
  timeLabel: HTMLElement;
  cloudSlider: HTMLInputElement;
  cloudLabel: HTMLElement;
  tempSlider: HTMLInputElement;
  tempLabel: HTMLElement;
  timeButtons: HTMLButtonElement[];
  tempButtons: HTMLButtonElement[];
  conditionButtons: HTMLButtonElement[];
  intensityButtons: HTMLButtonElement[];
  intensityFieldset: HTMLElement;
  windButtons: HTMLButtonElement[];
  specialButtons: HTMLButtonElement[];
  glassToggleBtn: HTMLButtonElement;
  strikeBtn: HTMLButtonElement;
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
    } else if (hadFocusInside) {
      this.toggleBtn.focus({ preventScroll: true });
    }
    if (nextOpen !== wasOpen) {
      this.callbacks.onOpenChange?.(nextOpen);
    }
  }

  public update(lang: Lang, override: WeatherOverride | null): void {
    this.lang = lang;
    this.override = override;
    this.container.setAttribute('aria-label', I18N[lang].testPanelTitle);
    if (this.isOpen) {
      if (!this.mounted) {
        this.mount();
      }
      this.sync();
    }
  }

  private withPatch(patch: Partial<WeatherOverride>): WeatherOverride {
    const base: WeatherOverride = this.override ?? { condition: 'clear', intensity: 'moderate' };
    return { ...base, ...patch };
  }

  private mount(): void {
    const timeSliderValue = Math.round((((this.override?.timeHour ?? 12.07) % 24) + 24) % 24 * 60);
    const cloudSliderValue = Math.round(this.override?.cloudCover ?? 60);
    const tempSliderValue = Math.round(this.override?.temperatureC ?? 20);
    const timeValueText = formatSliderValueText('time', timeSliderValue);
    const cloudValueText = formatSliderValueText('cloud', cloudSliderValue);
    const tempValueText = formatSliderValueText('temp', tempSliderValue);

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
          class="test-chip-btn"
          data-wind-speed="${preset.speed}"
          data-active="false"
          aria-pressed="false"
        ></button>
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

      <fieldset class="test-section-block test-time-row">
        <legend class="test-section-label" data-section-label="time"></legend>
        <span id="weather-test-time-label" class="test-slider-value">${timeValueText}</span>
        <div class="test-segmented test-five-col">
          ${timeButtons}
        </div>
        <input
          id="weather-test-time-slider"
          type="range"
          min="0"
          max="1439"
          step="15"
          value="${timeSliderValue}"
          aria-valuetext="${timeValueText}"
          class="test-slider"
        />
      </fieldset>

      <fieldset class="test-section-block test-inline-row">
        <legend class="test-section-label" data-section-label="cloud"></legend>
        <span id="weather-test-cloud-label" class="test-slider-value">${cloudValueText}</span>
        <input
          id="weather-test-cloud-slider"
          type="range"
          min="0"
          max="100"
          step="1"
          value="${cloudSliderValue}"
          aria-valuetext="${cloudValueText}"
          class="test-slider"
        />
      </fieldset>

      <fieldset class="test-section-block test-temp-row">
        <legend class="test-section-label" data-section-label="temp"></legend>
        <span id="weather-test-temp-label" class="test-slider-value">${tempValueText}</span>
        <div class="test-segmented test-four-col">
          ${tempButtons}
        </div>
        <input
          id="weather-test-temp-slider"
          type="range"
          min="-15"
          max="40"
          step="1"
          value="${tempSliderValue}"
          aria-valuetext="${tempValueText}"
          class="test-slider"
        />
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

      <div class="test-panel-foot">
        <button
          type="button"
          id="weather-test-strike-btn"
          class="test-strike-btn"
        ></button>
      </div>
    `;

    const titleEl = this.container.querySelector<HTMLElement>('.test-panel-title')!;
    const liveBtn = this.container.querySelector<HTMLButtonElement>('#weather-test-live-btn')!;
    const timeSectionLabel = this.container.querySelector<HTMLElement>('[data-section-label="time"]')!;
    const cloudSectionLabel = this.container.querySelector<HTMLElement>('[data-section-label="cloud"]')!;
    const tempSectionLabel = this.container.querySelector<HTMLElement>('[data-section-label="temp"]')!;
    const conditionSectionLabel = this.container.querySelector<HTMLElement>('[data-section-label="condition"]')!;
    const intensitySectionLabel = this.container.querySelector<HTMLElement>('[data-section-label="intensity"]')!;
    const windSectionLabel = this.container.querySelector<HTMLElement>('[data-section-label="wind"]')!;
    const specialSectionLabel = this.container.querySelector<HTMLElement>('[data-section-label="special"]')!;
    const timeSlider = this.container.querySelector<HTMLInputElement>('#weather-test-time-slider')!;
    const timeLabel = this.container.querySelector<HTMLElement>('#weather-test-time-label')!;
    const cloudSlider = this.container.querySelector<HTMLInputElement>('#weather-test-cloud-slider')!;
    const cloudLabel = this.container.querySelector<HTMLElement>('#weather-test-cloud-label')!;
    const tempSlider = this.container.querySelector<HTMLInputElement>('#weather-test-temp-slider')!;
    const tempLabel = this.container.querySelector<HTMLElement>('#weather-test-temp-label')!;
    const timeButtonsEls = Array.from(this.container.querySelectorAll<HTMLButtonElement>('[data-time-hour]'));
    const tempButtonsEls = Array.from(this.container.querySelectorAll<HTMLButtonElement>('[data-temp-preset]'));
    const conditionButtonsEls = Array.from(this.container.querySelectorAll<HTMLButtonElement>('[data-test-cond]'));
    const intensityButtonsEls = Array.from(this.container.querySelectorAll<HTMLButtonElement>('[data-test-intensity]'));
    const intensityFieldset = this.container.querySelector<HTMLElement>('.test-intensity-row')!;
    const windButtonsEls = Array.from(this.container.querySelectorAll<HTMLButtonElement>('[data-wind-speed]'));
    const specialButtonsEls = Array.from(this.container.querySelectorAll<HTMLButtonElement>('[data-special]'));
    const glassToggleBtn = this.container.querySelector<HTMLButtonElement>('#weather-test-glass-toggle')!;
    const strikeBtn = this.container.querySelector<HTMLButtonElement>('#weather-test-strike-btn')!;
    const sectionCaptions = Array.from(
      this.container.querySelectorAll<HTMLElement>('[data-section-caption]'),
    );

    this.refs = {
      titleEl,
      liveBtn,
      timeSectionLabel,
      cloudSectionLabel,
      tempSectionLabel,
      conditionSectionLabel,
      intensitySectionLabel,
      windSectionLabel,
      specialSectionLabel,
      timeSlider,
      timeLabel,
      cloudSlider,
      cloudLabel,
      tempSlider,
      tempLabel,
      timeButtons: timeButtonsEls,
      tempButtons: tempButtonsEls,
      conditionButtons: conditionButtonsEls,
      intensityButtons: intensityButtonsEls,
      intensityFieldset,
      windButtons: windButtonsEls,
      specialButtons: specialButtonsEls,
      glassToggleBtn,
      strikeBtn,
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
        this.override = this.withPatch({
          condition: this.override?.condition ?? 'rain',
          intensity,
        });
        this.callbacks.onChangeOverride(this.override);
        this.sync();
      });
    });

    windButtonsEls.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.override = this.withPatch({
          condition: this.override?.condition ?? 'rain',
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

    tempButtonsEls.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.override = this.withPatch({ temperatureC: Number(btn.dataset.tempPreset) });
        this.callbacks.onChangeOverride(this.override);
        this.sync();
      });
    });

    // Slider input fires continuously: update state + in-place DOM sync only,
    // never re-render (that would tear the drag handle out mid-gesture).
    timeSlider.addEventListener('input', () => {
      const mins = Number(timeSlider.value);
      this.override = this.withPatch({ timeHour: mins / 60 });
      this.callbacks.onChangeOverride(this.override);
      this.sync();
    });

    cloudSlider.addEventListener('input', () => {
      const value = Number(cloudSlider.value);
      this.override = this.withPatch({ cloudCover: value });
      this.callbacks.onChangeOverride(this.override);
      this.sync();
    });

    tempSlider.addEventListener('input', () => {
      const value = Number(tempSlider.value);
      this.override = this.withPatch({ temperatureC: value });
      this.callbacks.onChangeOverride(this.override);
      this.sync();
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
        condition: this.override?.condition ?? 'rain',
        glassRain: !(this.override?.glassRain ?? false),
      });
      this.callbacks.onChangeOverride(this.override);
      this.sync();
    });

    strikeBtn.addEventListener('click', () => {
      this.callbacks.onTriggerLightning();
    });
  }

  private setChipActive(btn: HTMLButtonElement, active: boolean): void {
    const val = active ? 'true' : 'false';
    btn.dataset.active = val;
    btn.setAttribute('aria-pressed', val);
  }

  private focusFallbackControl(): void {
    const fallback = this.container.querySelector<HTMLElement>(
      'button:not(:disabled), input:not(:disabled)',
    );
    fallback?.focus();
  }

  private sync(): void {
    if (!this.refs) return;
    const refs = this.refs;
    const pack = I18N[this.lang];
    const activeCondition = this.override?.condition ?? null;
    const activeIntensity = this.override?.intensity ?? 'moderate';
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
    refs.timeSlider.setAttribute('aria-label', pack.timeSectionLabel);
    refs.cloudSlider.setAttribute('aria-label', pack.cloudSectionLabel);
    refs.tempSlider.setAttribute('aria-label', pack.tempSectionLabel);
    refs.glassToggleBtn.textContent = pack.glassToggleLabel;
    refs.strikeBtn.textContent = pack.testStrikeBtn;

    // Live button state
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

    // Time presets and slider
    TIME_PRESETS.forEach((preset, idx) => {
      const btn = refs.timeButtons[idx];
      if (!btn) return;
      btn.textContent = pack[preset.labelKey];
      this.setChipActive(btn, this.override?.timeHour === preset.hour);
    });
    const timeSliderValue = Math.round((((this.override?.timeHour ?? 12.07) % 24) + 24) % 24 * 60);
    const timeSliderStr = String(timeSliderValue);
    if (refs.timeSlider.value !== timeSliderStr) {
      refs.timeSlider.value = timeSliderStr;
    }
    syncSliderReadout(refs.timeSlider, refs.timeLabel, 'time', timeSliderValue);

    // Cloud slider
    const cloudSliderValue = Math.round(this.override?.cloudCover ?? 60);
    const cloudSliderStr = String(cloudSliderValue);
    if (refs.cloudSlider.value !== cloudSliderStr) {
      refs.cloudSlider.value = cloudSliderStr;
    }
    syncSliderReadout(refs.cloudSlider, refs.cloudLabel, 'cloud', cloudSliderValue);

    // Temp presets and slider
    TEMP_PRESETS.forEach((temp, idx) => {
      const btn = refs.tempButtons[idx];
      if (!btn) return;
      this.setChipActive(btn, this.override?.temperatureC === temp);
    });
    const tempSliderValue = Math.round(this.override?.temperatureC ?? 20);
    const tempSliderStr = String(tempSliderValue);
    if (refs.tempSlider.value !== tempSliderStr) {
      refs.tempSlider.value = tempSliderStr;
    }
    syncSliderReadout(refs.tempSlider, refs.tempLabel, 'temp', tempSliderValue);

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
      this.setChipActive(btn, this.override !== null && activeIntensity === lvl);
      if (intensityDisabled && activeEl === btn) {
        lostFocus = true;
      }
      btn.disabled = intensityDisabled;
    });

    // Wind presets
    WIND_PRESETS.forEach((preset, idx) => {
      const btn = refs.windButtons[idx];
      if (!btn) return;
      btn.textContent = pack[preset.labelKey];
      this.setChipActive(btn, this.override?.windSpeedMs === preset.speed);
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
