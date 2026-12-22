import { afterEach, describe, expect, it, vi } from 'vitest';
import { WORLD_CITIES } from '../../engine/cities';
import { GlobeModal } from '../globeModal';
import { I18N, type Lang } from '../i18n';

class FakeContainer {
  innerHTML = '';
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  classList = {
    add: () => {},
    remove: () => {},
  };

  addEventListener(): void {}
  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }
  contains(): boolean {
    return false;
  }
  querySelector(): null {
    return null;
  }
  querySelectorAll(): [] {
    return [];
  }
}

describe('GlobeModal accessible names', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function renderModal(lang: Lang): string {
    const container = new FakeContainer();
    vi.stubGlobal('document', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      getElementById: () => null,
      activeElement: null,
    });

    const modal = new GlobeModal(container as unknown as HTMLElement, {
      onSelectCity: () => {},
      onSelectMyLocation: () => {},
      onClose: () => {},
    });
    modal.open(lang, 'seoul');
    return container.innerHTML;
  }

  for (const lang of ['ko', 'en'] as const) {
    it(`aligns city pin aria-labels with visible labels and labels #globe-close-btn in ${lang}`, () => {
      const html = renderModal(lang);

      // Verify #globe-close-btn has a descriptive localized aria-label containing ESC
      const closeBtnMatch = html.match(/id="globe-close-btn"[\s\S]*?aria-label="([^"]+)"/);
      expect(closeBtnMatch?.[1]).toBe(I18N[lang].globeCloseLabel);
      expect(closeBtnMatch?.[1]).toContain('ESC');

      // Verify all 12 city pins match "${label} ${HH:MM}" without parentheses
      const pinMatches = Array.from(
        html.matchAll(
          /class="city-pin-btn"[\s\S]*?aria-label="([^"]+)"[\s\S]*?class="city-pin-label">\s*([^<]+?)\s*<span[^>]*>([^<]+)<\/span>/g,
        ),
      );
      expect(pinMatches.length).toBe(WORLD_CITIES.length);

      for (const [, ariaLabel, visibleCity, visibleTime] of pinMatches) {
        const visibleText = `${visibleCity.trim()} ${visibleTime.trim()}`;
        expect(ariaLabel).toBe(visibleText);
        expect(ariaLabel).not.toContain('(');
        expect(ariaLabel).not.toContain(')');
      }
    });
  }
});
