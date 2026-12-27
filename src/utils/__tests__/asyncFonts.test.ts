import { describe, expect, it, vi } from 'vitest';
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
