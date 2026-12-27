import { describe, expect, it } from 'vitest';
import indexHtml from '../../index.html?raw';
import { I18N } from '../ui/i18n';

interface ParsedLinkTag {
  raw: string;
  attributes: Map<string, string>;
}

function parseLinkTags(html: string): ParsedLinkTag[] {
  const tags: ParsedLinkTag[] = [];
  const tagRegex = /<link\b[^>]*>/gi;
  const attrRegex = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

  for (const tagMatch of html.matchAll(tagRegex)) {
    const raw = tagMatch[0];
    const inner = raw.slice('<link'.length, raw.endsWith('/>') ? -2 : -1);
    const attributes = new Map<string, string>();

    for (const attrMatch of inner.matchAll(attrRegex)) {
      const name = attrMatch[1].toLowerCase();
      const value = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? '';
      attributes.set(name, value);
    }

    tags.push({ raw, attributes });
  }

  return tags;
}

function isStylesheet(tag: ParsedLinkTag): boolean {
  const rel = (tag.attributes.get('rel') ?? '').toLowerCase().split(/\s+/);
  return rel.includes('stylesheet');
}

describe('index.html jsDelivr stylesheet integrity', () => {
  const linkTags = parseLinkTags(indexHtml);

  it('pins every cdn.jsdelivr.net stylesheet to a 40-char commit SHA with sha384 SRI and crossorigin="anonymous"', () => {
    const jsdelivrStylesheets = linkTags.filter(({ attributes }) => {
      const rel = (attributes.get('rel') ?? '').toLowerCase().split(/\s+/);
      const href = attributes.get('href') ?? '';
      return rel.includes('stylesheet') && /^https:\/\/cdn\.jsdelivr\.net\//i.test(href);
    });

    expect(jsdelivrStylesheets.length).toBeGreaterThan(0);

    for (const { attributes } of jsdelivrStylesheets) {
      const href = attributes.get('href') ?? '';
      const integrity = attributes.get('integrity') ?? '';
      const crossorigin = attributes.get('crossorigin');

      expect(href).toMatch(/^https:\/\/cdn\.jsdelivr\.net\/gh\/[^/]+\/[^/@]+@[0-9a-f]{40}\//);
      expect(integrity).toMatch(/^sha384-[A-Za-z0-9+/]{64}$/);
      expect(crossorigin).toBe('anonymous');
    }
  });

  it('keeps an anonymous preconnect link for cdn.jsdelivr.net', () => {
    const preconnects = linkTags.filter(({ attributes }) => {
      const rel = (attributes.get('rel') ?? '').toLowerCase().split(/\s+/);
      const href = attributes.get('href') ?? '';
      return rel.includes('preconnect') && /^https:\/\/cdn\.jsdelivr\.net\/?$/i.test(href);
    });

    expect(preconnects.length).toBe(1);
    expect(preconnects[0].attributes.has('crossorigin')).toBe(true);
  });
});

describe('index.html API preconnect hints', () => {
  it('preconnects to the weather, geocoding, and IP location API origins', () => {
    const preconnectHosts = parseLinkTags(indexHtml)
      .filter(({ attributes }) => {
        const rel = (attributes.get('rel') ?? '').toLowerCase().split(/\s+/);
        return rel.includes('preconnect');
      })
      .map(({ attributes }) => attributes.get('href') ?? '');

    expect(preconnectHosts).toContain('https://api.open-meteo.com');
    expect(preconnectHosts).toContain('https://api.bigdatacloud.net');
    expect(preconnectHosts).toContain('https://get.geojs.io');
  });

  it('inlines the brand logo ring instead of loading logo-ring.svg', () => {
    expect(indexHtml).not.toContain('src="/logo-ring.svg"');
    const brandLogoMatch = indexHtml.match(
      /<span\b[^>]*\bid="tempus-brand-logo"[^>]*>([\s\S]*?)<\/span>/,
    );
    expect(brandLogoMatch).not.toBeNull();
    expect(brandLogoMatch![1]).toContain('<svg');
    expect(brandLogoMatch![1]).toContain('tempus-ring-gradient');
  });
});

describe('index.html async font stylesheet configuration', () => {
  const headMatch = indexHtml.match(/<head>([\s\S]*?)<\/head>/i);
  const headHtml = headMatch?.[1] ?? '';
  const noscriptMatches = [...headHtml.matchAll(/<noscript>([\s\S]*?)<\/noscript>/gi)];
  const noscriptHtml = noscriptMatches.map((m) => m[1]).join('\n');
  const headWithoutNoscript = headHtml.replace(/<noscript>[\s\S]*?<\/noscript>/gi, '');

  const primaryLinks = parseLinkTags(headWithoutNoscript);
  const noscriptLinks = parseLinkTags(noscriptHtml);

  it('loads Pretendard and JetBrains Mono asynchronously with media="print" and no inline onload', () => {
    const externalStylesheets = primaryLinks.filter(
      (tag) => isStylesheet(tag) && /^https?:\/\//i.test(tag.attributes.get('href') ?? ''),
    );

    expect(externalStylesheets).toHaveLength(2);

    const pretendard = externalStylesheets.find((tag) =>
      (tag.attributes.get('href') ?? '').includes('cdn.jsdelivr.net'),
    );
    const jetbrains = externalStylesheets.find((tag) =>
      (tag.attributes.get('href') ?? '').includes('fonts.googleapis.com'),
    );

    expect(pretendard).toBeDefined();
    expect(jetbrains).toBeDefined();
    expect(pretendard?.attributes.get('crossorigin')).toBe('anonymous');

    for (const tag of externalStylesheets) {
      expect(tag.attributes.get('media')).toBe('print');
      expect(tag.attributes.has('data-async-font-stylesheet')).toBe(true);
      expect(tag.attributes.has('onload')).toBe(false);
    }

    expect(jetbrains?.attributes.get('href')).toContain('display=swap');
    expect(headHtml).not.toMatch(/\sonload\s*=/i);
  });

  it('provides synchronous noscript fallbacks for both external font stylesheets', () => {
    const fallbackStylesheets = noscriptLinks.filter(
      (tag) => isStylesheet(tag) && /^https?:\/\//i.test(tag.attributes.get('href') ?? ''),
    );

    expect(fallbackStylesheets).toHaveLength(2);

    const pretendardFallback = fallbackStylesheets.find((tag) =>
      (tag.attributes.get('href') ?? '').includes('cdn.jsdelivr.net'),
    );
    const jetbrainsFallback = fallbackStylesheets.find((tag) =>
      (tag.attributes.get('href') ?? '').includes('fonts.googleapis.com'),
    );

    expect(pretendardFallback).toBeDefined();
    expect(jetbrainsFallback).toBeDefined();

    for (const tag of fallbackStylesheets) {
      expect(tag.attributes.get('media')).toBeUndefined();
      expect(tag.attributes.has('onload')).toBe(false);
    }

    expect(pretendardFallback?.attributes.get('crossorigin')).toBe('anonymous');
    expect(pretendardFallback?.attributes.get('integrity')).toMatch(/^sha384-[A-Za-z0-9+/]{64}$/);
  });
});

describe('index.html HUD accessibility structure', () => {
  it('wraps <dl id="hud-weather-grid"> without role="region" inside <section id="hud-weather-region">', () => {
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
});
