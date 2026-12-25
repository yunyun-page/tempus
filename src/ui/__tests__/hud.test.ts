import { afterEach, describe, expect, it, vi } from 'vitest';
import { interpolateSky } from '../../engine/skyPalette';
import { getLocalTimeParts } from '../../engine/solar';
import type { LocationInfo } from '../../engine/weatherService';
import { I18N } from '../i18n';
import { HudController, type HudUpdateInput } from '../hud';

class FakeElement {
  tagName: string;
  type = '';
  title = '';
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  className = '';
  textContent = '';
  private _innerHTML = '';
  innerHTMLSetCount = 0;
  children: unknown[] = [];
  listeners: Record<string, Array<(e: unknown) => void>> = {};
  private onFocus?: (el: FakeElement) => void;
  classList = {
    toggle: (_cls: string, _force?: boolean) => {},
  };

  constructor(tagName = 'div', onFocus?: (el: FakeElement) => void) {
    this.tagName = tagName.toLowerCase();
    this.onFocus = onFocus;
  }

  get innerHTML(): string {
    return this._innerHTML;
  }

  set innerHTML(value: string) {
    this.innerHTMLSetCount += 1;
    this._innerHTML = value;
  }

  focus(): void {
    this.onFocus?.(this);
  }

  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }

  addEventListener(type: string, fn: (e: unknown) => void): void {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(fn);
  }

  dispatchClick(target: unknown): void {
    for (const fn of this.listeners.click ?? []) fn({ target });
  }

  querySelector(sel: string): FakeElement | null {
    if (sel.startsWith('.')) {
      const cls = sel.slice(1);
      for (const child of this.children) {
        if (child instanceof FakeElement) {
          if (child.className.split(/\s+/).includes(cls)) return child;
          const nested = child.querySelector(sel);
          if (nested) return nested;
        }
      }
    }
    return null;
  }

  replaceChildren(...nodes: unknown[]): void {
    this.children = nodes;
    this.textContent = nodes
      .map((n) => (n instanceof FakeElement ? n.textContent : ''))
      .join('');
  }

  querySelectorAll(): FakeElement[] {
    return [];
  }
}

const SEOUL: LocationInfo = {
  id: 'seoul',
  isCurrentLocation: true,
  source: 'default',
  name: { ko: '서울', en: 'Seoul' },
  country: { ko: '대한민국', en: 'South Korea' },
  lat: 37.5665,
  lon: 126.978,
  timeZone: 'Asia/Seoul',
};

function installFakeDocument() {
  const elements = new Map<string, FakeElement>();
  const fakeBody = { dataset: {} as Record<string, string> };
  const fakeDocument = {
    documentElement: { lang: '' },
    body: fakeBody,
    activeElement: fakeBody as unknown,
    title: '',
    getElementById: vi.fn((id: string): FakeElement | null => {
      if (!elements.has(id)) {
        elements.set(
          id,
          new FakeElement('div', (el) => {
            fakeDocument.activeElement = el;
          }),
        );
      }
      return elements.get(id) ?? null;
    }),
    createElement: (tagName = 'div') =>
      new FakeElement(tagName, (el) => {
        fakeDocument.activeElement = el;
      }),
  };
  vi.stubGlobal('document', fakeDocument);
  return { elements, getElementById: fakeDocument.getElementById, fakeDocument };
}

function makeInput(): HudUpdateInput {
  const now = new Date();
  return {
    lang: 'ko',
    location: SEOUL,
    timeParts: getLocalTimeParts(now, SEOUL.timeZone),
    solarElevationDeg: 42,
    sky: interpolateSky(12),
    weather: null,
    weatherFailed: false,
    effectiveCondition: 'clear',
    effectiveWindSpeedMs: 1.2,
    effectivePrecip: { precipitationMm: 0, rainMm: 0, snowfallCm: 0 },
    isTestMode: false,
  };
}

describe('HudController', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('updates the HUD without recursing in the element cache (regression: stack overflow froze the clock at 00:00)', () => {
    const { elements, getElementById, fakeDocument } = installFakeDocument();
    const hud = new HudController();
    const input = makeInput();

    expect(() => hud.update(input)).not.toThrow();

    expect(elements.get('hud-clock-hm')?.textContent).toBe(input.timeParts.formattedHM);
    expect(elements.get('hud-clock-s')?.textContent).toBe(input.timeParts.formattedS);
    expect(elements.get('hud-meta-line')?.textContent).toBe(
      `${input.timeParts.metaDate} · 정오`,
    );
    expect(elements.get('sky-gradient')?.style.background).toBe(input.sky.gradientCss);
    expect(fakeDocument.body.dataset.skyTone).toBe(input.sky.tone);
    expect(fakeDocument.documentElement.lang).toBe('ko');

    // Mini grid carries weather data only (location lives in the header),
    // rendered as semantic <dt>/<dd> pairs with dash placeholders while no snapshot is loaded yet.
    const gridHtml = elements.get('hud-weather-grid')?.innerHTML ?? '';
    expect(gridHtml).not.toContain('대한민국');
    expect(gridHtml).toContain('<dt class="weather-mini-label">기온</dt>');
    expect(gridHtml).toContain('<dt class="weather-mini-label">상태</dt>');
    expect(gridHtml).toContain('<dt class="weather-mini-label">바람</dt>');
    expect(gridHtml).toContain('<dt class="weather-mini-label">일출 / 일몰</dt>');
    expect(gridHtml).toContain('<dd class="weather-mini-value font-mono">—</dd>');
    expect(gridHtml).toContain('<dd class="weather-mini-value">—</dd>');
    expect(gridHtml).not.toContain('<span');
    expect(gridHtml).not.toContain('강수');

    // Swatches are click-to-copy buttons carrying their HEX value, mounted without innerHTML.
    const swatchBox = elements.get('hud-swatches');
    expect(swatchBox?.innerHTMLSetCount).toBe(0);
    const swatchButtons = (swatchBox?.children ?? []) as FakeElement[];
    expect(swatchButtons).toHaveLength(4);
    swatchButtons.forEach((btn, i) => {
      expect(btn.tagName).toBe('button');
      expect(btn.type).toBe('button');
      expect(btn.dataset.hex).toBe(input.sky.hexStops[i]);
      expect(btn.attrs['aria-label']).toBe(input.sky.hexStops[i]);
      expect(btn.querySelector('.swatch-dot')?.style.background).toBe(input.sky.hexStops[i]);
      expect(btn.querySelector('.swatch-hex')?.textContent).toBe(input.sky.hexStops[i]);
    });

    // Second update reuses the cache instead of re-scanning the DOM.
    const clockLookupsBefore = getElementById.mock.calls.filter(
      ([id]) => id === 'hud-clock-hm',
    ).length;
    expect(() => hud.update(input)).not.toThrow();
    const clockLookupsAfter = getElementById.mock.calls.filter(
      ([id]) => id === 'hud-clock-hm',
    ).length;
    expect(clockLookupsAfter).toBe(clockLookupsBefore);
  });

  it('adds the precip column only while precipitation is falling', () => {
    const { elements } = installFakeDocument();
    const hud = new HudController();
    const base = makeInput();
    const weather = {
      condition: 'rain' as const,
      intensity: 'moderate' as const,
      label: { ko: '비', en: 'Rain' },
      wmoCode: 61,
      temperatureC: 7.4,
      cloudCover: 80,
      windSpeedMs: 2.34,
      windDirectionDeg: 180,
      precipitationMm: 2.4,
      rainMm: 2.4,
      snowfallCm: 0,
      isDay: false,
      sunriseHour: 6.78,
      sunsetHour: 18.37,
      timeZone: 'Asia/Seoul',
      fetchedAt: new Date(),
    };

    hud.update({ ...base, weather, effectivePrecip: { precipitationMm: 2.4, rainMm: 2.4, snowfallCm: 0 } });
    const rainy = elements.get('hud-weather-grid')?.innerHTML ?? '';
    expect(rainy).toContain('<dt class="weather-mini-label">강수</dt>');
    expect(rainy).toContain('<dd class="weather-mini-value font-mono">2.4 mm/h</dd>');
    expect(rainy).toContain('<dd class="weather-mini-value font-mono">7°C</dd>');
    expect(rainy.match(/<dt class="weather-mini-label">/g)?.length).toBe(5);
    expect(rainy.match(/<dd class="weather-mini-value/g)?.length).toBe(5);

    hud.update({ ...base, weather, effectivePrecip: { precipitationMm: 0, rainMm: 0, snowfallCm: 0 } });
    const dry = elements.get('hud-weather-grid')?.innerHTML ?? '';
    expect(dry).not.toContain('강수');
    expect(dry.match(/<dt class="weather-mini-label">/g)?.length).toBe(4);
    expect(dry.match(/<dd class="weather-mini-value/g)?.length).toBe(4);
  });

  it('shows loading, initial error, live, and stale-error states on #hud-sync-label', () => {
    const { elements } = installFakeDocument();
    const hud = new HudController();
    const base = makeInput();
    const fetchedAt = new Date(2026, 11, 19, 9, 5);
    const weather = {
      condition: 'clear' as const,
      intensity: 'light' as const,
      label: { ko: '맑음', en: 'Clear' },
      wmoCode: 0,
      temperatureC: 10,
      cloudCover: 0,
      windSpeedMs: 1,
      windDirectionDeg: 0,
      precipitationMm: 0,
      rainMm: 0,
      snowfallCm: 0,
      isDay: true,
      sunriseHour: 7,
      sunsetHour: 17,
      timeZone: 'Asia/Seoul',
      fetchedAt,
    };

    hud.update({ ...base, weather: null, weatherFailed: false });
    const syncLabel = elements.get('hud-sync-label');
    expect(syncLabel?.textContent).toBe(I18N.ko.loadingWeather);
    expect(syncLabel?.dataset.state).toBe('loading');

    hud.update({ ...base, weather: null, weatherFailed: true });
    expect(syncLabel?.textContent).toBe(I18N.ko.weatherError);
    expect(syncLabel?.dataset.state).toBe('error');

    hud.update({ ...base, weather, weatherFailed: false });
    expect(syncLabel?.textContent).toBe(I18N.ko.syncLive('09:05'));
    expect(syncLabel?.dataset.state).toBeUndefined();

    hud.update({ ...base, weather, weatherFailed: true });
    expect(syncLabel?.textContent).toBe(`${I18N.ko.syncLive('09:05')} · !`);
    expect(syncLabel?.dataset.state).toBe('error');
  });

  it('sets swatch copied feedback only when navigator.clipboard.writeText resolves', async () => {
    const { elements } = installFakeDocument();
    const hud = new HudController();
    hud.update(makeInput());

    const label = new FakeElement();
    label.textContent = '#112233';
    const btn = new FakeElement();
    btn.dataset.hex = '#112233';
    btn.querySelector = () => label;
    const clickTarget = { closest: () => btn };
    const swatches = elements.get('hud-swatches');

    // Clipboard unavailable
    vi.stubGlobal('navigator', {});
    swatches?.dispatchClick(clickTarget);
    await Promise.resolve();
    expect(btn.dataset.copied).toBeUndefined();
    expect(label.textContent).toBe('#112233');

    // Clipboard rejected
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn(() => Promise.reject(new Error('denied'))) },
    });
    swatches?.dispatchClick(clickTarget);
    await Promise.resolve();
    await Promise.resolve();
    expect(btn.dataset.copied).toBeUndefined();
    expect(label.textContent).toBe('#112233');

    // Clipboard resolved
    vi.stubGlobal('window', {
      setTimeout: vi.fn(() => 1),
      clearTimeout: vi.fn(),
    });
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn(() => Promise.resolve()) },
    });
    swatches?.dispatchClick(clickTarget);
    await Promise.resolve();
    await Promise.resolve();
    expect(btn.dataset.copied).toBe('true');
    expect(label.textContent).toBe(I18N.ko.copiedLabel);
    expect(elements.get('sr-status-region')?.textContent).toBe(
      I18N.ko.swatchCopiedAnnouncement('#112233'),
    );
  });

  it('updates #hud-weather-grid aria-label for ko and en', () => {
    const { elements } = installFakeDocument();
    const hud = new HudController();
    const base = makeInput();

    hud.update({ ...base, lang: 'ko' });
    expect(elements.get('hud-weather-grid')?.attrs['aria-label']).toBe(
      I18N.ko.weatherGridLabel,
    );

    hud.update({ ...base, lang: 'en' });
    expect(elements.get('hud-weather-grid')?.attrs['aria-label']).toBe(
      I18N.en.weatherGridLabel,
    );
  });

  it('announces weather sync error and recovery transitions once without repeating on per-second ticks', () => {
    const { elements } = installFakeDocument();
    const hud = new HudController();
    const base = makeInput();
    const fetchedAt = new Date(2026, 11, 19, 9, 5);
    const weather = {
      condition: 'clear' as const,
      intensity: 'light' as const,
      label: { ko: '맑음', en: 'Clear' },
      wmoCode: 0,
      temperatureC: 10,
      cloudCover: 0,
      windSpeedMs: 1,
      windDirectionDeg: 0,
      precipitationMm: 0,
      rainMm: 0,
      snowfallCm: 0,
      isDay: true,
      sunriseHour: 7,
      sunsetHour: 17,
      timeZone: 'Asia/Seoul',
      fetchedAt,
    };

    const statusRegion = new FakeElement();
    const writes: string[] = [];
    let currentText = '';
    Object.defineProperty(statusRegion, 'textContent', {
      get: () => currentText,
      set: (value: string) => {
        currentText = value;
        writes.push(value);
      },
    });
    elements.set('sr-status-region', statusRegion);

    // Initial loading and normal live load should not announce errors or recoveries
    hud.update({ ...base, weather: null, weatherFailed: false });
    hud.update({ ...base, weather: null, weatherFailed: false });
    hud.update({ ...base, weather, weatherFailed: false });
    expect(writes).toEqual([]);

    // Transition into stale error state announces once
    hud.update({ ...base, weather, weatherFailed: true });
    hud.update({ ...base, weather, weatherFailed: true });
    hud.update({ ...base, weather, weatherFailed: true });
    expect(writes).toEqual([I18N.ko.weatherError]);

    // Transition back to live announces recovery once
    hud.update({ ...base, weather, weatherFailed: false });
    hud.update({ ...base, weather, weatherFailed: false });
    expect(writes).toEqual([I18N.ko.weatherError, I18N.ko.weatherRecovered('09:05')]);

    // English initial error announces in English once
    hud.update({ ...base, lang: 'en', weather: null, weatherFailed: true });
    hud.update({ ...base, lang: 'en', weather: null, weatherFailed: true });
    expect(writes).toEqual([
      I18N.ko.weatherError,
      I18N.ko.weatherRecovered('09:05'),
      I18N.en.weatherError,
    ]);
  });

  it('syncs #hud-weather-grid aria-label, document lang, and document title across language changes', () => {
    const { elements, fakeDocument } = installFakeDocument();
    const hud = new HudController();
    const base = makeInput();

    hud.update({ ...base, lang: 'ko' });
    expect(fakeDocument.documentElement.lang).toBe('ko');
    expect(fakeDocument.title).toBe(I18N.ko.docTitle);
    expect(elements.get('hud-weather-grid')?.attrs['aria-label']).toBe(I18N.ko.weatherGridLabel);

    hud.update({ ...base, lang: 'en' });
    expect(fakeDocument.documentElement.lang).toBe('en');
    expect(fakeDocument.title).toBe(I18N.en.docTitle);
    expect(elements.get('hud-weather-grid')?.attrs['aria-label']).toBe(I18N.en.weatherGridLabel);
  });

  it('mounts #hud-swatches once, updates in place across hexStops changes, and keeps focus on the active swatch', () => {
    const { elements, fakeDocument } = installFakeDocument();
    const hud = new HudController();
    const base = makeInput();

    const noonSky = interpolateSky(12);
    const sunsetSky = interpolateSky(18.4);
    const nightSky = interpolateSky(23.5);

    hud.update({ ...base, sky: noonSky });
    const swatchBox = elements.get('hud-swatches')!;
    const initialButtons = [...(swatchBox.children as FakeElement[])];
    expect(initialButtons).toHaveLength(4);
    expect(swatchBox.innerHTMLSetCount).toBe(0);

    // Focus the second swatch button before sky updates
    initialButtons[1].focus();
    expect(fakeDocument.activeElement).toBe(initialButtons[1]);

    // Subsequent updates with different hexStops preserve exact button identities and focus
    hud.update({ ...base, sky: sunsetSky });
    expect(swatchBox.innerHTMLSetCount).toBe(0);
    expect(swatchBox.children).toHaveLength(4);
    initialButtons.forEach((btn, i) => {
      expect(swatchBox.children[i]).toBe(btn);
      expect(btn.dataset.hex).toBe(sunsetSky.hexStops[i]);
      expect(btn.attrs['aria-label']).toBe(sunsetSky.hexStops[i]);
      expect(btn.title).toBe(['0%', '33%', '67%', '100%'][i]);
      expect(btn.querySelector('.swatch-dot')?.style.background).toBe(sunsetSky.hexStops[i]);
      expect(btn.querySelector('.swatch-hex')?.textContent).toBe(sunsetSky.hexStops[i]);
    });
    expect(fakeDocument.activeElement).toBe(initialButtons[1]);

    hud.update({ ...base, sky: nightSky });
    expect(swatchBox.innerHTMLSetCount).toBe(0);
    initialButtons.forEach((btn, i) => {
      expect(swatchBox.children[i]).toBe(btn);
      expect(btn.dataset.hex).toBe(nightSky.hexStops[i]);
      expect(btn.querySelector('.swatch-hex')?.textContent).toBe(nightSky.hexStops[i]);
    });
    expect(fakeDocument.activeElement).toBe(initialButtons[1]);
  });

  it('preserves active copied label during live hexStops updates and restores the latest HEX when the timer completes', async () => {
    const { elements } = installFakeDocument();
    const hud = new HudController();
    const base = makeInput();

    const firstSky = interpolateSky(12);
    const secondSky = interpolateSky(18.4);

    let scheduledCallback: (() => void) | null = null;
    vi.stubGlobal('window', {
      setTimeout: vi.fn((cb: () => void) => {
        scheduledCallback = cb;
        return 42;
      }),
      clearTimeout: vi.fn(),
    });
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn(() => Promise.resolve()) },
    });

    hud.update({ ...base, sky: firstSky });
    const swatchBox = elements.get('hud-swatches')!;
    const btn = swatchBox.children[0] as FakeElement;
    const dot = btn.querySelector('.swatch-dot')!;
    const hexEl = btn.querySelector('.swatch-hex')!;

    // Trigger copy on the first swatch button
    swatchBox.dispatchClick({ closest: () => btn });
    await Promise.resolve();
    await Promise.resolve();

    expect(btn.dataset.copied).toBe('true');
    expect(hexEl.textContent).toBe(I18N.ko.copiedLabel);

    // Live sky update arrives while the 1200ms copied feedback is active
    hud.update({ ...base, sky: secondSky });
    expect(btn.dataset.copied).toBe('true');
    expect(btn.dataset.hex).toBe(secondSky.hexStops[0]);
    expect(btn.attrs['aria-label']).toBe(secondSky.hexStops[0]);
    expect(dot.style.background).toBe(secondSky.hexStops[0]);
    expect(hexEl.textContent).toBe(I18N.ko.copiedLabel);

    // When the 1200ms timer completes, label restores to the latest dataset.hex
    expect(scheduledCallback).not.toBeNull();
    scheduledCallback!();
    expect(btn.dataset.copied).toBeUndefined();
    expect(hexEl.textContent).toBe(secondSky.hexStops[0]);
  });
});
