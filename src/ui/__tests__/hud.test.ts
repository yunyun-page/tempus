import { afterEach, describe, expect, it, vi } from 'vitest';
import indexHtml from '../../../index.html?raw';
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
    this.tagName = tagName.toUpperCase();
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
  const getElementById = vi.fn((id: string): FakeElement | null => {
    if (!elements.has(id)) {
      elements.set(
        id,
        new FakeElement('div', (el) => {
          fakeDocument.activeElement = el;
        }),
      );
    }
    return elements.get(id) ?? null;
  });
  const createElement = vi.fn(
    (tagName = 'div') =>
      new FakeElement(tagName, (el) => {
        fakeDocument.activeElement = el;
      }),
  );
  const fakeDocument = {
    documentElement: { lang: '' },
    body: fakeBody,
    activeElement: fakeBody as unknown,
    title: '',
    getElementById,
    createElement,
  };
  vi.stubGlobal('document', fakeDocument);
  return { elements, getElementById, createElement, fakeDocument };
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

    // Swatches are mounted click-to-copy buttons carrying their HEX value without innerHTML.
    const swatchBox = elements.get('hud-swatches');
    expect(swatchBox?.innerHTMLSetCount).toBe(0);
    const swatchButtons = (swatchBox?.children ?? []) as FakeElement[];
    expect(swatchButtons).toHaveLength(input.sky.hexStops.length);
    for (let i = 0; i < input.sky.hexStops.length; i += 1) {
      const btn = swatchButtons[i];
      const hex = input.sky.hexStops[i];
      expect(btn.tagName).toBe('BUTTON');
      expect(btn.type).toBe('button');
      expect(btn.dataset.hex).toBe(hex);
      expect(btn.attrs['aria-label']).toBe(hex);
      expect(btn.querySelector('.swatch-dot')?.style.background).toBe(hex);
      expect(btn.querySelector('.swatch-hex')?.textContent).toBe(hex);
    }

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

  it('updates #hud-weather-region aria-label for ko and en without labeling #hud-weather-grid', () => {
    const { elements } = installFakeDocument();
    const hud = new HudController();
    const base = makeInput();

    hud.update({ ...base, lang: 'ko' });
    expect(elements.get('hud-weather-region')?.attrs['aria-label']).toBe(
      I18N.ko.weatherGridLabel,
    );
    expect(elements.get('hud-weather-grid')?.attrs['aria-label']).toBeUndefined();

    hud.update({ ...base, lang: 'en' });
    expect(elements.get('hud-weather-region')?.attrs['aria-label']).toBe(
      I18N.en.weatherGridLabel,
    );
    expect(elements.get('hud-weather-grid')?.attrs['aria-label']).toBeUndefined();
  });

  it('does not throw when #hud-weather-region is absent from the DOM', () => {
    const elements = new Map<string, FakeElement>();
    const fakeDocument = {
      documentElement: { lang: '' },
      body: { dataset: {} as Record<string, string> },
      title: '',
      getElementById: vi.fn((id: string): FakeElement | null => {
        if (id === 'hud-weather-region') return null;
        if (!elements.has(id)) elements.set(id, new FakeElement());
        return elements.get(id) ?? null;
      }),
      createElement: () => new FakeElement(),
    };
    vi.stubGlobal('document', fakeDocument);

    const hud = new HudController();
    const base = makeInput();

    expect(() => hud.update({ ...base, lang: 'ko' })).not.toThrow();
    expect(() => hud.update({ ...base, lang: 'en' })).not.toThrow();
    expect(elements.get('hud-weather-grid')?.innerHTML).toContain('<dt class="weather-mini-label">');
    expect(elements.get('hud-weather-grid')?.attrs['aria-label']).toBeUndefined();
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

  it('syncs #hud-weather-region aria-label, document lang, and document title across language changes', () => {
    const { elements, fakeDocument } = installFakeDocument();
    const hud = new HudController();
    const base = makeInput();

    hud.update({ ...base, lang: 'ko' });
    expect(fakeDocument.documentElement.lang).toBe('ko');
    expect(fakeDocument.title).toBe(I18N.ko.docTitle);
    expect(elements.get('hud-weather-region')?.attrs['aria-label']).toBe(I18N.ko.weatherGridLabel);
    expect(elements.get('hud-weather-grid')?.attrs['aria-label']).toBeUndefined();

    hud.update({ ...base, lang: 'en' });
    expect(fakeDocument.documentElement.lang).toBe('en');
    expect(fakeDocument.title).toBe(I18N.en.docTitle);
    expect(elements.get('hud-weather-region')?.attrs['aria-label']).toBe(I18N.en.weatherGridLabel);
    expect(elements.get('hud-weather-grid')?.attrs['aria-label']).toBeUndefined();
  });

  it('wraps <dl id="hud-weather-grid"> without role="region" inside <section id="hud-weather-region"> in index.html', () => {
    const sectionMatch = indexHtml.match(
      /<section\b[^>]*\bid="hud-weather-region"[^>]*>([\s\S]*?)<\/section>/,
    );
    expect(sectionMatch).not.toBeNull();

    const [fullSection, sectionBody] = sectionMatch!;
    expect(fullSection).toMatch(
      new RegExp(`<section\\b[^>]*\\baria-label="${I18N.ko.weatherGridLabel}"`),
    );

    const dlMatch = sectionBody.match(/<dl\b[^>]*\bid="hud-weather-grid"[^>]*>/);
    expect(dlMatch).not.toBeNull();
    expect(dlMatch![0]).not.toMatch(/\brole\s*=/i);
    expect(dlMatch![0]).not.toMatch(/\baria-label\s*=/i);
  });

  it('reuses mounted swatch buttons and patches only changed stops in place', () => {
    const { elements, createElement } = installFakeDocument();
    const hud = new HudController();
    const base = makeInput();
    const skyA = {
      ...base.sky,
      hexStops: ['#111111', '#222222', '#333333', '#444444'] as [string, string, string, string],
    };
    const skyB = {
      ...base.sky,
      hexStops: ['#111111', '#222299', '#333333', '#444499'] as [string, string, string, string],
    };

    hud.update({ ...base, sky: skyA });
    const swatchBox = elements.get('hud-swatches')!;
    const initialButtons = [...swatchBox.children] as FakeElement[];
    const initialCreateCount = createElement.mock.calls.length;
    const replaceSpy = vi.spyOn(swatchBox, 'replaceChildren');
    const unchangedSetAttrSpy = vi.spyOn(initialButtons[0], 'setAttribute');

    hud.update({ ...base, sky: skyB });

    // Button identity is preserved and no elements are recreated or remounted.
    expect(swatchBox.children).toHaveLength(4);
    for (let i = 0; i < 4; i += 1) {
      expect(swatchBox.children[i]).toBe(initialButtons[i]);
    }
    expect(createElement.mock.calls.length).toBe(initialCreateCount);
    expect(replaceSpy).not.toHaveBeenCalled();
    expect(unchangedSetAttrSpy).not.toHaveBeenCalled();

    // Changed stops were patched in place.
    expect(initialButtons[1].dataset.hex).toBe('#222299');
    expect(initialButtons[1].attrs['aria-label']).toBe('#222299');
    expect(initialButtons[1].querySelector('.swatch-dot')?.style.background).toBe('#222299');
    expect(initialButtons[1].querySelector('.swatch-hex')?.textContent).toBe('#222299');

    expect(initialButtons[3].dataset.hex).toBe('#444499');
    expect(initialButtons[3].attrs['aria-label']).toBe('#444499');
    expect(initialButtons[3].querySelector('.swatch-dot')?.style.background).toBe('#444499');
    expect(initialButtons[3].querySelector('.swatch-hex')?.textContent).toBe('#444499');
  });

  it('preserves copied label during in-place swatch updates and restores updated hex after timeout', async () => {
    const { elements } = installFakeDocument();
    const hud = new HudController();
    const base = makeInput();
    const skyA = {
      ...base.sky,
      hexStops: ['#111111', '#222222', '#333333', '#444444'] as [string, string, string, string],
    };
    const skyB = {
      ...base.sky,
      hexStops: ['#aa0000', '#222222', '#333333', '#444444'] as [string, string, string, string],
    };

    hud.update({ ...base, sky: skyA });
    const swatches = elements.get('hud-swatches')!;
    const firstBtn = swatches.children[0] as FakeElement;
    const firstLabel = firstBtn.querySelector('.swatch-hex')!;

    let scheduledCallback: (() => void) | null = null;
    vi.stubGlobal('window', {
      setTimeout: vi.fn((cb: () => void) => {
        scheduledCallback = cb;
        return 1;
      }),
      clearTimeout: vi.fn(),
    });
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn(() => Promise.resolve()) },
    });

    swatches.dispatchClick({ closest: () => firstBtn });
    await Promise.resolve();
    await Promise.resolve();

    expect(firstBtn.dataset.copied).toBe('true');
    expect(firstLabel.textContent).toBe(I18N.ko.copiedLabel);

    // Update hexStops while copied feedback is active.
    hud.update({ ...base, sky: skyB });
    expect(firstBtn.dataset.hex).toBe('#aa0000');
    expect(firstBtn.attrs['aria-label']).toBe('#aa0000');
    expect(firstBtn.querySelector('.swatch-dot')?.style.background).toBe('#aa0000');
    expect(firstLabel.textContent).toBe(I18N.ko.copiedLabel);

    // Timeout ends: label restores to the latest dataset.hex, not the stale hex.
    expect(scheduledCallback).not.toBeNull();
    scheduledCallback!();
    expect(firstBtn.dataset.copied).toBeUndefined();
    expect(firstLabel.textContent).toBe('#aa0000');
  });

  it('performs zero redundant DOM writes on repeated steady-state updates', () => {
    const { elements, fakeDocument } = installFakeDocument();
    const hud = new HudController();
    const input = makeInput();

    // First update primes the DOM and caches.
    hud.update(input);

    let writes = 0;
    const countPropertyWrites = <T extends object, K extends keyof T>(obj: T, key: K) => {
      let current = obj[key];
      Object.defineProperty(obj, key, {
        configurable: true,
        get: () => current,
        set: (value: T[K]) => {
          writes += 1;
          current = value;
        },
      });
    };

    countPropertyWrites(fakeDocument.documentElement, 'lang');
    countPropertyWrites(fakeDocument, 'title');
    countPropertyWrites(elements.get('sky-gradient')!.style, 'background');
    countPropertyWrites(elements.get('weather-test-toggle')!.dataset, 'active');
    countPropertyWrites(elements.get('live-pulse-bars')!.dataset, 'tone');
    countPropertyWrites(elements.get('lang-ko-btn')!.dataset, 'active');
    countPropertyWrites(elements.get('lang-en-btn')!.dataset, 'active');
    countPropertyWrites(elements.get('hud-sync-label')!, 'textContent');
    countPropertyWrites(elements.get('hud-sync-label')!.dataset, 'state');

    const koAttrSpy = vi.spyOn(elements.get('lang-ko-btn')!, 'setAttribute');
    const enAttrSpy = vi.spyOn(elements.get('lang-en-btn')!, 'setAttribute');
    const badgeToggleSpy = vi.spyOn(elements.get('hud-test-badge')!.classList, 'toggle');
    const swatchReplaceSpy = vi.spyOn(elements.get('hud-swatches')!, 'replaceChildren');

    // Repeat identical steady-state updates.
    hud.update(input);
    hud.update(input);
    hud.update(input);

    expect(writes).toBe(0);
    expect(koAttrSpy).not.toHaveBeenCalled();
    expect(enAttrSpy).not.toHaveBeenCalled();
    expect(badgeToggleSpy).not.toHaveBeenCalled();
    expect(swatchReplaceSpy).not.toHaveBeenCalled();
  });

  it('skips #sky-gradient writes while skyCanvasReady is true and repaints immediately when false', () => {
    const { elements } = installFakeDocument();
    const hud = new HudController();
    const base = makeInput();
    const skyNoon = interpolateSky(12);
    const skySunset = interpolateSky(18.5);
    const skyNight = interpolateSky(23);

    // Initial paint before WebGL is ready.
    hud.update({ ...base, sky: skyNoon, skyCanvasReady: false });
    const gradEl = elements.get('sky-gradient')!;
    expect(gradEl.style.background).toBe(skyNoon.gradientCss);

    let bgWrites = 0;
    let currentBg = gradEl.style.background;
    Object.defineProperty(gradEl.style, 'background', {
      configurable: true,
      get: () => currentBg,
      set: (value: string) => {
        bgWrites += 1;
        currentBg = value;
      },
    });

    // Once WebGL canvas is ready and opaque, gradient writes are skipped.
    hud.update({ ...base, sky: skySunset, skyCanvasReady: true });
    hud.update({ ...base, sky: skyNight, skyCanvasReady: true });
    expect(bgWrites).toBe(0);
    expect(gradEl.style.background).toBe(skyNoon.gradientCss);

    // Simulating webglcontextlost (skyCanvasReady -> false) immediately paints the current gradient.
    hud.update({ ...base, sky: skyNight, skyCanvasReady: false });
    expect(bgWrites).toBe(1);
    expect(gradEl.style.background).toBe(skyNight.gradientCss);

    // Subsequent frame with the same gradient does not rewrite it.
    hud.update({ ...base, sky: skyNight, skyCanvasReady: false });
    expect(bgWrites).toBe(1);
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

  it('switches body[data-sky-tone] to dark during daytime low-light mode and restores light when disabled', () => {
    const { fakeDocument } = installFakeDocument();
    const hud = new HudController();
    const daytimeInput = { ...makeInput(), sky: interpolateSky(12) };
    expect(daytimeInput.sky.tone).toBe('light');

    // Standard daytime without low-light uses light sky tone (dark ink)
    hud.update({ ...daytimeInput, lowLightActive: false });
    expect(fakeDocument.body.dataset.skyTone).toBe('light');

    // Enabling low-light during daytime switches effective sky tone to dark (light ink)
    hud.update({ ...daytimeInput, lowLightActive: true });
    expect(fakeDocument.body.dataset.skyTone).toBe('dark');

    // Disabling low-light during daytime restores light sky tone immediately
    hud.update({ ...daytimeInput, lowLightActive: false });
    expect(fakeDocument.body.dataset.skyTone).toBe('light');

    // Nighttime stays dark regardless of low-light state
    const nightInput = { ...makeInput(), sky: interpolateSky(23.5) };
    expect(nightInput.sky.tone).toBe('dark');
    hud.update({ ...nightInput, lowLightActive: false });
    expect(fakeDocument.body.dataset.skyTone).toBe('dark');
    hud.update({ ...nightInput, lowLightActive: true });
    expect(fakeDocument.body.dataset.skyTone).toBe('dark');
  });
});
