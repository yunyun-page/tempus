import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CITY, WORLD_CITIES } from '../../engine/cities';
import type { LocationInfo } from '../../engine/weatherService';
import { findAtRule, findCssRule, parseCssBlocks } from './helpers/cssTestUtils';

const ROOT_DIR = resolve(import.meta.dirname, '../../..');
const mainCss = readFileSync(resolve(ROOT_DIR, 'src/styles/main.css'), 'utf8');
const cssBlocks = parseCssBlocks(mainCss);

const renderSpy = vi.fn();
const disposeSpy = vi.fn();
const hudUpdateSpy = vi.fn();
const logoUpdateSpy = vi.fn();

vi.mock('../../styles/main.css', () => ({}));

vi.mock('../../engine/skyCanvas', () => ({
  SkyCanvasEngine: class MockSkyCanvasEngine {
    ready = true;
    failed = false;
    render = renderSpy;
    dispose = disposeSpy;
    setPointer = vi.fn();
    clearPointer = vi.fn();
    triggerLightning = vi.fn();
    setReducedMotion = vi.fn();
    setQualityTier = vi.fn();
  },
}));

vi.mock('../hud', () => ({
  HudController: class MockHudController {
    update = hudUpdateSpy;
  },
}));

vi.mock('../dynamicLogo', () => ({
  DynamicBrandLogo: class MockDynamicBrandLogo {
    update = logoUpdateSpy;
  },
}));

vi.mock('../weatherTestPanel', () => ({
  WeatherTestPanel: class MockWeatherTestPanel {
    openState = false;
    update = vi.fn();
    toggle = vi.fn();
  },
}));

vi.mock('../../utils/autoUpdate', () => ({
  consumeJustUpdatedFlag: () => false,
  startAutoUpdate: vi.fn(),
}));

const defaultLocation: LocationInfo = {
  id: DEFAULT_CITY.id,
  name: DEFAULT_CITY.name,
  country: DEFAULT_CITY.country,
  lat: DEFAULT_CITY.lat,
  lon: DEFAULT_CITY.lon,
  timeZone: DEFAULT_CITY.timeZone,
  source: 'default',
  isCurrentLocation: true,
};

vi.mock('../../engine/weatherService', () => ({
  locationFromCity: (city: typeof DEFAULT_CITY, opts?: { source?: string; isCurrentLocation?: boolean }) => ({
    id: city.id,
    name: city.name,
    country: city.country,
    lat: city.lat,
    lon: city.lon,
    timeZone: city.timeZone,
    source: opts?.source ?? 'preset',
    isCurrentLocation: opts?.isCurrentLocation ?? false,
  }),
  detectIpOrDefaultLocation: vi.fn(async () => defaultLocation),
  requestPreciseGeolocation: vi.fn(async () => null),
  fetchLiveWeather: vi.fn(async () => null),
  reverseGeocode: vi.fn(async () => null),
  watchGeolocationPermission: vi.fn(),
  WEATHER_CACHE_TTL_MS: 10 * 60 * 1000,
  getCachedWeather: vi.fn(() => null),
  runLocationDetection: vi.fn(async () => {}),
  sliceUpcomingHours: vi.fn(() => []),
}));

class FakeElement {
  id = '';
  className = '';
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  textContent = '';
  listeners: Record<string, Array<(e: unknown) => void>> = {};
  children: FakeElement[] = [];
  private _innerHTML = '';
  private classes = new Set<string>();

  constructor(id = '', className = '', initialClasses: string[] = []) {
    this.id = id;
    this.className = className;
    for (const cls of initialClasses) this.classes.add(cls);
  }

  classList = {
    add: (cls: string) => {
      this.classes.add(cls);
    },
    remove: (cls: string) => {
      this.classes.delete(cls);
    },
    contains: (cls: string) => this.classes.has(cls),
  };

  get innerHTML(): string {
    return this._innerHTML;
  }

  set innerHTML(html: string) {
    this._innerHTML = html;
    this.children = [];
    if (html.includes('globe-card')) {
      this.children.push(
        new FakeElement('globe-modal-title'),
        new FakeElement('globe-modal-subtitle'),
        new FakeElement('globe-my-location-btn'),
        new FakeElement('globe-my-location-label'),
        new FakeElement('globe-close-btn'),
        new FakeElement('globe-close-label'),
        new FakeElement('globe-city-pills'),
      );
      for (const city of WORLD_CITIES) {
        const pinBtn = new FakeElement('', 'city-pin-btn');
        pinBtn.dataset.cityId = city.id;
        pinBtn.children.push(
          new FakeElement('', 'city-pin-name'),
          new FakeElement('', 'city-pin-time'),
        );
        this.children.push(pinBtn);

        const pillBtn = new FakeElement('', 'city-pill-btn');
        pillBtn.dataset.cityId = city.id;
        pillBtn.children.push(
          new FakeElement('', 'city-pill-name'),
          new FakeElement('', 'city-pill-time'),
        );
        this.children.push(pillBtn);
      }
    }
  }

  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }

  getAttribute(name: string): string | null {
    return name in this.attrs ? this.attrs[name] : null;
  }

  hasAttribute(name: string): boolean {
    return name in this.attrs;
  }

  removeAttribute(name: string): void {
    delete this.attrs[name];
  }

  addEventListener(type: string, fn: (e: unknown) => void): void {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(fn);
  }

  dispatch(type: string, event: unknown = {}): void {
    for (const fn of this.listeners[type] ?? []) fn(event);
  }

  focus(): void {}

  contains(el: unknown): boolean {
    if (el === this) return true;
    return this.children.some((c) => c === el || c.contains(el));
  }

  querySelector(selector: string): FakeElement | null {
    if (selector.startsWith('#')) {
      const id = selector.slice(1);
      return this.children.find((c) => c.id === id) ?? null;
    }
    const cityMatch = selector.match(/^\.(city-(?:pin|pill)-btn)\[data-city-id="([^"]+)"\]$/);
    if (cityMatch) {
      const [, cls, id] = cityMatch;
      return this.children.find((c) => c.className === cls && c.dataset.cityId === id) ?? null;
    }
    if (selector.startsWith('.')) {
      const cls = selector.slice(1);
      return this.children.find((c) => c.className === cls) ?? null;
    }
    return null;
  }

  querySelectorAll(): FakeElement[] {
    return [];
  }
}

describe('Globe modal CSS pin sonar scoping', () => {
  const activeSelectors = [
    '.city-pin-btn:hover .city-pin-ring',
    '.city-pin-btn:focus-visible .city-pin-ring',
    ".city-pin-btn[data-highlighted='true'] .city-pin-ring",
  ];

  it('does not animate .city-pin-ring unconditionally', () => {
    const baseRing = findCssRule(cssBlocks, '.city-pin-ring');
    expect(baseRing).not.toBeNull();
    expect(baseRing!.declarations.animation).toBeUndefined();
  });

  it('scopes pin-sonar animation to active and selected pin states', () => {
    for (const selector of activeSelectors) {
      const rule = findCssRule(cssBlocks, selector);
      expect(rule, selector).not.toBeNull();
      expect(rule!.declarations.animation).toMatch(/^pin-sonar\s+\d/);
      expect(rule!.declarations.animation).toContain('infinite');
    }
    const selected = findCssRule(cssBlocks, ".city-pin-btn[data-selected='true'] .city-pin-ring");
    expect(selected).not.toBeNull();
    expect(selected!.declarations['border-color']).toBeTruthy();
    expect(selected!.declarations.animation).toMatch(/^pin-sonar\s+\d/);
    expect(selected!.declarations.animation).toContain('infinite');
  });

  it('preserves prefers-reduced-motion override for active and selected pin rings', () => {
    const reducedMedia = findAtRule(cssBlocks, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    expect(reducedMedia).not.toBeNull();
    const motionOffPreludes = [
      ...reducedMedia!.children,
      ...cssBlocks.filter((b) => b.prelude.includes("data-reduced-motion='true'")),
    ]
      .filter((b) => b.declarations.animation === 'none')
      .map((b) => b.prelude)
      .join('\n');
    for (const selector of ['.city-pin-ring', ...activeSelectors, ".city-pin-btn[data-selected='true'] .city-pin-ring"]) {
      expect(motionOffPreludes).toContain(selector);
    }
  });
});

describe('Globe modal background frame pausing', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    vi.resetModules();
  });

  it('pauses sky rendering and HUD updates while Globe modal is open and refreshes HUD on close', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T12:00:00.000Z'));

    const elements: Record<string, FakeElement> = {
      'sky-canvas': new FakeElement('sky-canvas'),
      'globe-modal': new FakeElement('globe-modal', 'globe-modal', ['hidden']),
      'globe-trigger-btn': new FakeElement('globe-trigger-btn'),
      'weather-test-panel': new FakeElement('weather-test-panel'),
      'weather-test-toggle': new FakeElement('weather-test-toggle'),
      'app-hud': new FakeElement('app-hud'),
      'main-stage-content': new FakeElement('main-stage-content'),
    };

    const windowListeners: Record<string, Array<(e: unknown) => void>> = {};
    const docBody = new FakeElement('body');
    const docEl = new FakeElement('html');

    const fakeDocument = {
      readyState: 'complete',
      body: docBody,
      documentElement: docEl,
      activeElement: null,
      fullscreenElement: null,
      getElementById: (id: string) => elements[id] ?? null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    const fakeWindow = {
      matchMedia: () => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
      addEventListener: (type: string, fn: (e: unknown) => void) => {
        if (!windowListeners[type]) windowListeners[type] = [];
        windowListeners[type].push(fn);
      },
      removeEventListener: (type: string, fn: (e: unknown) => void) => {
        windowListeners[type] = (windowListeners[type] ?? []).filter((f) => f !== fn);
      },
      setInterval: vi.fn(() => 1),
      clearInterval: vi.fn(),
      setTimeout: vi.fn(() => 1),
      clearTimeout: vi.fn(),
      location: { origin: 'http://localhost' },
    };

    let nextRafId = 1;
    let pendingRaf: ((ts: number) => void) | null = null;
    const rafSpy = vi.fn((cb: (ts: number) => void) => {
      pendingRaf = cb;
      return nextRafId++;
    });
    const cancelRafSpy = vi.fn(() => {
      pendingRaf = null;
    });

    vi.stubGlobal('document', fakeDocument);
    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal('requestAnimationFrame', rafSpy);
    vi.stubGlobal('cancelAnimationFrame', cancelRafSpy);
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: vi.fn(),
    });
    vi.stubGlobal('navigator', { language: 'en-US' });
    vi.stubGlobal(
      'MutationObserver',
      class MockMutationObserver {
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );

    await import('../../main');

    const stepFrame = (ts: number) => {
      const cb = pendingRaf;
      pendingRaf = null;
      expect(cb).not.toBeNull();
      cb!(ts);
    };

    // Frame 1 (modal closed): renders sky and updates HUD + brand logo
    // (calm clear sky is paced to 30fps, so frames are 34ms apart)
    stepFrame(1000);
    expect(renderSpy).toHaveBeenCalledTimes(1);
    expect(hudUpdateSpy).toHaveBeenCalledTimes(1);
    expect(logoUpdateSpy).toHaveBeenCalledTimes(1);

    // Frame 2 (same second, modal closed): renders sky again, skips redundant HUD update
    stepFrame(1034);
    expect(renderSpy).toHaveBeenCalledTimes(2);
    expect(hudUpdateSpy).toHaveBeenCalledTimes(1);
    expect(logoUpdateSpy).toHaveBeenCalledTimes(1);

    // Open Globe modal (lazily imported on first open)
    elements['globe-trigger-btn'].dispatch('click');
    await vi.waitFor(() => {
      expect(elements['globe-modal'].classList.contains('hidden')).toBe(false);
    });

    // Opening pauses the scheduler: no pending rAF and no background work.
    expect(pendingRaf).toBeNull();
    vi.setSystemTime(new Date('2026-06-15T12:00:02.000Z'));
    expect(renderSpy).toHaveBeenCalledTimes(2);
    expect(hudUpdateSpy).toHaveBeenCalledTimes(1);
    expect(logoUpdateSpy).toHaveBeenCalledTimes(1);

    // Reset wall clock back to the exact same second as lastHudSec to prove hudDirty forces refresh
    vi.setSystemTime(new Date('2026-06-15T12:00:00.500Z'));

    // Close Globe modal via close button: resuming runs an immediate refresh tick.
    const closeBtn = elements['globe-modal'].querySelector('#globe-close-btn')!;
    expect(closeBtn).not.toBeNull();
    closeBtn.dispatch('click');
    expect(elements['globe-modal'].classList.contains('hidden')).toBe(true);
    expect(renderSpy).toHaveBeenCalledTimes(3);
    expect(hudUpdateSpy).toHaveBeenCalledTimes(2);
    expect(logoUpdateSpy).toHaveBeenCalledTimes(2);
    expect(pendingRaf).not.toBeNull();

    // Next rAF frame continues the loop.
    stepFrame(2068);
    expect(renderSpy).toHaveBeenCalledTimes(4);

    // Verify pagehide stops scheduling RAF even while modal is open
    elements['globe-trigger-btn'].dispatch('click');
    for (const fn of windowListeners['pagehide'] ?? []) fn({});
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(pendingRaf).toBeNull();
  });
});
