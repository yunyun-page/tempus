import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CITY, WORLD_CITIES } from '../../engine/cities';
import type { LocationInfo } from '../../engine/weatherService';

const ROOT_DIR = resolve(import.meta.dirname, '../../..');
const mainCss = readFileSync(resolve(ROOT_DIR, 'src/styles/main.css'), 'utf8');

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
  it('does not animate .city-pin-ring unconditionally', () => {
    const baseRingMatch = mainCss.match(/(?:^|\n)\.city-pin-ring\s*\{([^}]*)\}/);
    expect(baseRingMatch).not.toBeNull();
    expect(baseRingMatch![1]).not.toMatch(/\banimation\b/);
  });

  it('scopes pin-sonar animation to active and selected pin states', () => {
    expect(mainCss).toMatch(
      /\.city-pin-btn:hover\s+\.city-pin-ring,\s*\.city-pin-btn:focus-visible\s+\.city-pin-ring,\s*\.city-pin-btn\[data-highlighted='true'\]\s+\.city-pin-ring\s*\{[^}]*animation:\s*pin-sonar\s+2\.4s\s+cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)\s+infinite;[^}]*\}/,
    );
    expect(mainCss).toMatch(
      /\.city-pin-btn\[data-selected='true'\]\s+\.city-pin-ring\s*\{[^}]*border-color:\s*#fcd34d;[^}]*animation:\s*pin-sonar\s+1\.6s\s+cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)\s+infinite;[^}]*\}/,
    );
  });

  it('preserves prefers-reduced-motion override for active and selected pin rings', () => {
    const reducedMotionMatch = mainCss.match(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/,
    );
    expect(reducedMotionMatch).not.toBeNull();
    const block = reducedMotionMatch![1];
    expect(block).toContain('.city-pin-ring');
    expect(block).toContain('.city-pin-btn:hover .city-pin-ring');
    expect(block).toContain('.city-pin-btn:focus-visible .city-pin-ring');
    expect(block).toContain(".city-pin-btn[data-highlighted='true'] .city-pin-ring");
    expect(block).toContain(".city-pin-btn[data-selected='true'] .city-pin-ring");
    expect(block).toMatch(/animation:\s*none;/);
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
    stepFrame(16);
    expect(renderSpy).toHaveBeenCalledTimes(1);
    expect(hudUpdateSpy).toHaveBeenCalledTimes(1);
    expect(logoUpdateSpy).toHaveBeenCalledTimes(1);

    // Frame 2 (same second, modal closed): renders sky again, skips redundant HUD update
    stepFrame(32);
    expect(renderSpy).toHaveBeenCalledTimes(2);
    expect(hudUpdateSpy).toHaveBeenCalledTimes(1);
    expect(logoUpdateSpy).toHaveBeenCalledTimes(1);

    // Open Globe modal (lazily imported on first open)
    elements['globe-trigger-btn'].dispatch('click');
    await vi.waitFor(() => {
      expect(elements['globe-modal'].classList.contains('hidden')).toBe(false);
    });

    // Advance wall clock by 2 seconds while modal is open and tick multiple RAF frames
    vi.setSystemTime(new Date('2026-06-15T12:00:02.000Z'));
    stepFrame(1000);
    stepFrame(2000);
    stepFrame(2016);

    // Background rendering and HUD/logo updates must be paused while modal is open
    expect(renderSpy).toHaveBeenCalledTimes(2);
    expect(hudUpdateSpy).toHaveBeenCalledTimes(1);
    expect(logoUpdateSpy).toHaveBeenCalledTimes(1);
    // Loop remains scheduled so it resumes immediately on close
    expect(pendingRaf).not.toBeNull();

    // Reset wall clock back to the exact same second as lastHudSec to prove hudDirty forces refresh
    vi.setSystemTime(new Date('2026-06-15T12:00:00.500Z'));

    // Close Globe modal via close button
    const closeBtn = elements['globe-modal'].querySelector('#globe-close-btn')!;
    expect(closeBtn).not.toBeNull();
    closeBtn.dispatch('click');
    expect(elements['globe-modal'].classList.contains('hidden')).toBe(true);

    // First frame after close immediately resumes rendering AND forces HUD + logo refresh
    stepFrame(2032);
    expect(renderSpy).toHaveBeenCalledTimes(3);
    expect(hudUpdateSpy).toHaveBeenCalledTimes(2);
    expect(logoUpdateSpy).toHaveBeenCalledTimes(2);

    // Verify pagehide stops scheduling RAF even while modal is open
    elements['globe-trigger-btn'].dispatch('click');
    for (const fn of windowListeners['pagehide'] ?? []) fn({});
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(pendingRaf).toBeNull();
  });
});
