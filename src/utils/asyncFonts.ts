export const ASYNC_FONT_STYLESHEET_SELECTOR = 'link[data-async-font-stylesheet]';

export interface AsyncFontLinkElement {
  media: string;
  readonly sheet: CSSStyleSheet | object | null;
  addEventListener(
    type: 'load',
    listener: () => void,
    options?: AddEventListenerOptions | boolean,
  ): void;
}

export interface AsyncFontRoot {
  querySelectorAll(selector: string): Iterable<AsyncFontLinkElement>;
}

/**
 * Promotes non-blocking external font stylesheets (`media="print"`) to `media="all"`
 * without relying on inline `onload` handlers (which production CSP blocks).
 */
export function activateAsyncFontStylesheets(
  root: AsyncFontRoot | null = typeof document !== 'undefined' ? document : null,
): void {
  if (!root) return;

  for (const link of root.querySelectorAll(ASYNC_FONT_STYLESHEET_SELECTOR)) {
    if (link.media === 'all') continue;

    if (link.sheet) {
      link.media = 'all';
    } else {
      link.addEventListener(
        'load',
        () => {
          link.media = 'all';
        },
        { once: true },
      );
    }
  }
}
