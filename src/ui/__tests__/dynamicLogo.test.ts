import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DynamicBrandLogo,
  buildTempusLogoSvg,
  logoClockProgress,
  resolveLogoTimeBand,
  resolveRingGradient,
  type DynamicLogoInput,
} from '../dynamicLogo';

const PALETTE = ['#151825', '#22233A', '#3A3552', '#564F63'] as const;

function input(overrides: Partial<DynamicLogoInput> = {}): DynamicLogoInput {
  return {
    hours: 12,
    minutes: 0,
    condition: 'clear',
    sunAltitudeDeg: 40,
    paletteStops: PALETTE,
    ...overrides,
  };
}

describe('buildTempusLogoSvg', () => {
  it('builds the three-layer 64x64 ring mark from the live palette', () => {
    const svg = buildTempusLogoSvg(input());
    expect(svg).toContain('viewBox="0 0 64 64"');
    expect(svg).toContain('<rect x="2" y="2" width="60" height="60" rx="16" fill="#151825"/>');
    expect(svg).toContain(
      '<circle cx="32" cy="32" r="19" fill="none" stroke="rgba(255, 255, 255, 0.12)" stroke-width="9"/>',
    );
    expect(svg).toContain('stroke-linecap="round"');
    expect(svg).toContain('stroke-dasharray="119.38"');
    expect(svg).toContain('transform="rotate(-90 32 32)"');
    // 12:00 sharp is a full ring on the 12-hour cycle.
    expect(svg).toContain('stroke-dashoffset="0.00"');
    expect(svg).toContain('stop-color="#FDE047"');
    expect(svg).toContain('stop-color="#FB923C"');
  });

  it('omits the plate for the header mark when withBackground is false', () => {
    const header = buildTempusLogoSvg(input(), { withBackground: false });
    expect(header).not.toContain('<rect');
    expect(header).toContain('stroke="rgba(255, 255, 255, 0.12)"');
    expect(header).toContain('stroke-dasharray="119.38"');
    // Default (favicon) keeps the dark rounded plate.
    expect(buildTempusLogoSvg(input())).toContain('<rect');
  });

  it('runs on a 12-hour cycle: full at 12:00/00:00, 3% floor just after', () => {
    expect(logoClockProgress(0, 0)).toBe(1);
    expect(logoClockProgress(12, 0)).toBe(1);
    expect(logoClockProgress(0, 1)).toBe(0.03);
    expect(logoClockProgress(12, 1)).toBe(0.03);
    expect(logoClockProgress(6, 0)).toBe(0.5);
    // 21:16 is 9:16 on a 12-hour dial: just past the 9 o'clock mark.
    expect(logoClockProgress(21, 16)).toBeCloseTo(556 / 720);
    expect(logoClockProgress(23, 59)).toBeCloseTo(719 / 720);

    const midnight = buildTempusLogoSvg(
      input({ hours: 0, minutes: 0, sunAltitudeDeg: -30 }),
    );
    expect(midnight).toContain('stroke-dashoffset="0.00"');
    // Night + clear gradient.
    expect(midnight).toContain('stop-color="#93C5FD"');
    expect(midnight).toContain('stop-color="#E2E8F0"');

    const evening = buildTempusLogoSvg(
      input({ hours: 21, minutes: 16, sunAltitudeDeg: -30 }),
    );
    expect(evening).toContain('stroke-dashoffset="27.19"');
  });

  it('falls back to the default plate color, track stays fixed translucent', () => {
    const svg = buildTempusLogoSvg({
      hours: 6,
      minutes: 30,
      condition: 'rain',
      sunAltitudeDeg: 0,
    });
    expect(svg).toContain('fill="#151825"');
    expect(svg).toContain('stroke="rgba(255, 255, 255, 0.12)"');
    // Twilight + rain gradient.
    expect(svg).toContain('stop-color="#60A5FA"');
    expect(svg).toContain('stop-color="#4F46E5"');
  });
});

describe('logo time band & gradient mapping', () => {
  it('splits bands at solar altitude +6 / -6', () => {
    expect(resolveLogoTimeBand(6.01)).toBe('day');
    expect(resolveLogoTimeBand(6)).toBe('twilight');
    expect(resolveLogoTimeBand(0)).toBe('twilight');
    expect(resolveLogoTimeBand(-6)).toBe('twilight');
    expect(resolveLogoTimeBand(-6.01)).toBe('night');
  });

  it('maps every weather condition to its spec gradient per band', () => {
    expect(resolveRingGradient('clear', 'day')).toEqual(['#FDE047', '#FB923C']);
    expect(resolveRingGradient('clear', 'twilight')).toEqual(['#F59E84', '#C084FC']);
    expect(resolveRingGradient('clear', 'night')).toEqual(['#93C5FD', '#E2E8F0']);
    // 'cloudy' in app terms is the spec's 'clouds' row.
    expect(resolveRingGradient('cloudy', 'day')).toEqual(['#CBD5E1', '#64748B']);
    expect(resolveRingGradient('cloudy', 'twilight')).toEqual(['#D8B4FE', '#94A3B8']);
    expect(resolveRingGradient('cloudy', 'night')).toEqual(['#CBD5E1', '#64748B']);
    expect(resolveRingGradient('fog', 'twilight')).toEqual(['#CBD5E1', '#64748B']);
    expect(resolveRingGradient('fog', 'night')).toEqual(['#E2E8F0', '#94A3B8']);
    expect(resolveRingGradient('rain', 'night')).toEqual(['#38BDF8', '#1D4ED8']);
    expect(resolveRingGradient('snow', 'day')).toEqual(['#FFFFFF', '#BAE6FD']);
    expect(resolveRingGradient('thunderstorm', 'day')).toEqual(['#FACC15', '#7C3AED']);
    expect(resolveRingGradient('thunderstorm', 'night')).toEqual(['#FDE047', '#4C1D95']);
  });
});

describe('DynamicBrandLogo', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function installFakeDom() {
    const slot = { innerHTML: '' };
    const link = { href: '' };
    vi.stubGlobal('document', {
      querySelector: () => link,
      createElement: () => ({ setAttribute: () => {} }),
      head: { appendChild: () => {} },
    });
    return { slot: slot as unknown as HTMLElement, link };
  }

  it('syncs header + favicon and only rebuilds when the key changes', () => {
    const { slot, link } = installFakeDom();
    const logo = new DynamicBrandLogo(slot);

    expect(logo.update(input())).toBe(true);
    expect(slot.innerHTML).toContain('viewBox="0 0 64 64"');
    // Header mark is plate-less; the favicon keeps the dark rounded plate.
    expect(slot.innerHTML).not.toContain('<rect');
    expect(link.href).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    const faviconSvg = decodeURIComponent(link.href.split(',')[1]);
    expect(faviconSvg).toContain('<rect x="2" y="2" width="60" height="60" rx="16"');
    expect(faviconSvg).not.toBe(slot.innerHTML);

    // Same minute / weather / band / background: no DOM churn.
    expect(logo.update(input())).toBe(false);

    // Weather-test override (same minute, new condition) rebuilds immediately.
    expect(logo.update(input({ condition: 'rain' }))).toBe(true);
    expect(decodeURIComponent(link.href.split(',')[1])).toContain('#38BDF8');

    // Minute rollover rebuilds.
    expect(logo.update(input({ condition: 'rain', minutes: 1 }))).toBe(true);

    // Coming back to live weather in the same minute rebuilds again.
    expect(logo.update(input({ minutes: 1 }))).toBe(true);
    expect(decodeURIComponent(link.href.split(',')[1])).toContain('#FDE047');
  });

  function installTrackedDom() {
    let innerHtmlValue = '';
    let headerWrites = 0;
    const slot = {
      get innerHTML() {
        return innerHtmlValue;
      },
      set innerHTML(val: string) {
        headerWrites += 1;
        innerHtmlValue = val;
      },
    };

    let hrefValue = '';
    let faviconWrites = 0;
    const link: { href: string; isConnected?: boolean } = {
      get href() {
        return hrefValue;
      },
      set href(val: string) {
        faviconWrites += 1;
        hrefValue = val;
      },
    };

    const querySelector = vi.fn(() => link);
    const createElement = vi.fn(() => ({ setAttribute: () => {}, href: '' }));
    const appendChild = vi.fn();

    vi.stubGlobal('document', {
      querySelector,
      createElement,
      head: { appendChild },
    });

    return {
      slot: slot as unknown as HTMLElement,
      link,
      querySelector,
      createElement,
      appendChild,
      getHeaderWrites: () => headerWrites,
      getFaviconWrites: () => faviconWrites,
    };
  }

  it('skips headerSlot.innerHTML on palette-only updates and reuses cached <link>', () => {
    const dom = installTrackedDom();
    const logo = new DynamicBrandLogo(dom.slot);

    expect(logo.update(input())).toBe(true);
    expect(dom.getHeaderWrites()).toBe(1);
    expect(dom.getFaviconWrites()).toBe(1);
    expect(dom.querySelector).toHaveBeenCalledTimes(1);

    // Palette-only change updates favicon without touching headerSlot.innerHTML
    // and without re-querying document.querySelector (even when isConnected is omitted).
    expect(logo.update(input({ paletteStops: ['#203040'] }))).toBe(true);
    expect(dom.getHeaderWrites()).toBe(1);
    expect(dom.getFaviconWrites()).toBe(2);
    expect(dom.querySelector).toHaveBeenCalledTimes(1);
    expect(decodeURIComponent(dom.link.href.split(',')[1])).toContain('fill="#203040"');

    // If the cached <link> becomes disconnected, re-query document.querySelector.
    dom.link.isConnected = false;
    expect(logo.update(input({ paletteStops: ['#304050'] }))).toBe(true);
    expect(dom.getHeaderWrites()).toBe(1);
    expect(dom.getFaviconWrites()).toBe(3);
    expect(dom.querySelector).toHaveBeenCalledTimes(2);
  });

  it('defers favicon writes while deferFavicon is true and flushes on settle', () => {
    const dom = installTrackedDom();
    const logo = new DynamicBrandLogo(dom.slot);

    // Initial settled render.
    expect(logo.update(input({ paletteStops: ['#101010'] }))).toBe(true);
    expect(dom.getHeaderWrites()).toBe(1);
    expect(dom.getFaviconWrites()).toBe(1);

    // Palette-only change while deferred: neither header nor favicon is written.
    expect(logo.update(input({ paletteStops: ['#202020'] }), { deferFavicon: true })).toBe(false);
    expect(dom.getHeaderWrites()).toBe(1);
    expect(dom.getFaviconWrites()).toBe(1);
    expect(decodeURIComponent(dom.link.href.split(',')[1])).toContain('fill="#101010"');

    // Header change while deferred: header updates, favicon stays deferred.
    expect(
      logo.update(input({ condition: 'rain', paletteStops: ['#303030'] }), { deferFavicon: true }),
    ).toBe(true);
    expect(dom.getHeaderWrites()).toBe(2);
    expect(dom.getFaviconWrites()).toBe(1);

    // Return to original minute/condition with a new zenith color, then settle:
    // lastFaviconKey stayed stale during deferral so the settled flush must write.
    expect(
      logo.update(input({ condition: 'clear', paletteStops: ['#404040'] }), { deferFavicon: true }),
    ).toBe(true);
    expect(dom.getHeaderWrites()).toBe(3);
    expect(dom.getFaviconWrites()).toBe(1);

    expect(
      logo.update(input({ condition: 'clear', paletteStops: ['#404040'] }), { deferFavicon: false }),
    ).toBe(true);
    expect(dom.getHeaderWrites()).toBe(3);
    expect(dom.getFaviconWrites()).toBe(2);
    expect(decodeURIComponent(dom.link.href.split(',')[1])).toContain('fill="#404040"');

    // Subsequent settled frame with identical state is a no-op.
    expect(logo.update(input({ condition: 'clear', paletteStops: ['#404040'] }))).toBe(false);
    expect(dom.getHeaderWrites()).toBe(3);
    expect(dom.getFaviconWrites()).toBe(2);
  });

  it('bounds 120-frame transition to <= 1 header write and 1 settled favicon write', () => {
    // 1. City switch: 120 interpolated frames with a new time/condition + 1 settle frame.
    const cityDom = installTrackedDom();
    const cityLogo = new DynamicBrandLogo(cityDom.slot);
    // Establish baseline before transition.
    cityLogo.update(input({ hours: 10, minutes: 0, condition: 'clear', paletteStops: ['#000000'] }));
    const initialHeaderWrites = cityDom.getHeaderWrites();
    const initialFaviconWrites = cityDom.getFaviconWrites();

    for (let i = 1; i <= 120; i += 1) {
      const hex = `#${i.toString(16).padStart(6, '0')}`;
      cityLogo.update(
        input({ hours: 15, minutes: 30, condition: 'cloudy', paletteStops: [hex] }),
        { deferFavicon: true },
      );
    }
    // Settle pass with final zenith color.
    cityLogo.update(
      input({ hours: 15, minutes: 30, condition: 'cloudy', paletteStops: ['#abcdef'] }),
      { deferFavicon: false },
    );

    expect(cityDom.getHeaderWrites() - initialHeaderWrites).toBe(1);
    expect(cityDom.getFaviconWrites() - initialFaviconWrites).toBe(1);
    expect(cityDom.querySelector).toHaveBeenCalledTimes(1);
    expect(decodeURIComponent(cityDom.link.href.split(',')[1])).toContain('fill="#abcdef"');

    // 2. Time-slider drag: 120 interpolated frames with palette changes only + 1 settle frame.
    const sliderDom = installTrackedDom();
    const sliderLogo = new DynamicBrandLogo(sliderDom.slot);
    sliderLogo.update(input({ paletteStops: ['#111111'] }));
    const sliderBaseHeader = sliderDom.getHeaderWrites();
    const sliderBaseFavicon = sliderDom.getFaviconWrites();

    for (let i = 1; i <= 120; i += 1) {
      const hex = `#${(i + 128).toString(16).padStart(6, '0')}`;
      sliderLogo.update(input({ paletteStops: [hex] }), { deferFavicon: true });
    }
    sliderLogo.update(input({ paletteStops: ['#fedcba'] }), { deferFavicon: false });

    expect(sliderDom.getHeaderWrites() - sliderBaseHeader).toBe(0);
    expect(sliderDom.getFaviconWrites() - sliderBaseFavicon).toBe(1);
    expect(sliderDom.querySelector).toHaveBeenCalledTimes(1);
    expect(decodeURIComponent(sliderDom.link.href.split(',')[1])).toContain('fill="#fedcba"');
  });
});
