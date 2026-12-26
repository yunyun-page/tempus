import { describe, expect, it, vi } from 'vitest';
import indexHtml from '../../../index.html?raw';
import {
  ASYNC_FONT_STYLESHEET_SELECTOR,
  activateAsyncFontStylesheets,
  type AsyncFontLinkElement,
} from '../asyncFonts';

interface MockLink extends AsyncFontLinkElement {
  triggerLoad: () => void;
  addEventListenerSpy: ReturnType<typeof vi.fn>;
}

function createMockLink(options: { media?: string; sheet?: object | null } = {}): MockLink {
  let loadListener: (() => void) | null = null;
  let onceOption = false;

  const addEventListenerSpy = vi.fn(
    (type: 'load', listener: () => void, listenerOptions?: AddEventListenerOptions | boolean) => {
      if (type === 'load') {
        loadListener = listener;
        onceOption = typeof listenerOptions === 'object' ? Boolean(listenerOptions.once) : false;
      }
    },
  );

  return {
    media: options.media ?? 'print',
    sheet: options.sheet ?? null,
    addEventListener: addEventListenerSpy,
    addEventListenerSpy,
    triggerLoad() {
      const listener = loadListener;
      if (onceOption) {
        loadListener = null;
      }
      listener?.();
    },
  };
}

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

describe('activateAsyncFontStylesheets', () => {
  it('flips media to "all" immediately when sheet is already populated', () => {
    const loadedLink = createMockLink({ media: 'print', sheet: {} });
    const root = {
      querySelectorAll: vi.fn().mockReturnValue([loadedLink]),
    };

    activateAsyncFontStylesheets(root);

    expect(root.querySelectorAll).toHaveBeenCalledWith(ASYNC_FONT_STYLESHEET_SELECTOR);
    expect(loadedLink.media).toBe('all');
    expect(loadedLink.addEventListenerSpy).not.toHaveBeenCalled();
  });

  it('waits for a one-time load event before flipping media to "all" when sheet is pending', () => {
    const pendingLink = createMockLink({ media: 'print', sheet: null });
    const root = {
      querySelectorAll: vi.fn().mockReturnValue([pendingLink]),
    };

    activateAsyncFontStylesheets(root);

    expect(pendingLink.media).toBe('print');
    expect(pendingLink.addEventListenerSpy).toHaveBeenCalledTimes(1);
    expect(pendingLink.addEventListenerSpy).toHaveBeenCalledWith('load', expect.any(Function), {
      once: true,
    });

    pendingLink.triggerLoad();
    expect(pendingLink.media).toBe('all');
  });

  it('skips links that are already active with media="all"', () => {
    const activeLink = createMockLink({ media: 'all', sheet: null });
    const root = {
      querySelectorAll: vi.fn().mockReturnValue([activeLink]),
    };

    activateAsyncFontStylesheets(root);

    expect(activeLink.media).toBe('all');
    expect(activeLink.addEventListenerSpy).not.toHaveBeenCalled();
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

  it('aligns crossorigin between cdn.jsdelivr.net preconnect and Pretendard stylesheet links', () => {
    const jsdelivrPreconnect = primaryLinks.find(
      (tag) =>
        (tag.attributes.get('rel') ?? '').toLowerCase().split(/\s+/).includes('preconnect') &&
        /^https:\/\/cdn\.jsdelivr\.net\/?$/i.test(tag.attributes.get('href') ?? ''),
    );
    const pretendardPrimary = primaryLinks.find(
      (tag) =>
        isStylesheet(tag) && (tag.attributes.get('href') ?? '').includes('cdn.jsdelivr.net'),
    );

    expect(jsdelivrPreconnect?.attributes.has('crossorigin')).toBe(true);
    expect(pretendardPrimary?.attributes.get('crossorigin')).toBe('anonymous');
  });
});
