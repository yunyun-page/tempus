import { describe, expect, it } from 'vitest';
import { I18N } from '../i18n';

function keyShape(value: unknown): unknown {
  if (typeof value === 'string') return 'string';
  if (typeof value === 'function') return 'function';
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, keyShape(v)]),
    );
  }
  return typeof value;
}

describe('i18n packs', () => {
  it('keeps ko/en key shapes identical', () => {
    expect(keyShape(I18N.en)).toEqual(keyShape(I18N.ko));
  });

  it('has no empty user-facing strings', () => {
    const walk = (value: unknown) => {
      if (typeof value === 'string') expect(value.trim()).not.toBe('');
      else if (value && typeof value === 'object') Object.values(value).forEach(walk);
    };
    walk(I18N.ko);
    walk(I18N.en);
  });

  it('includes localized motion toggle labels in both ko and en', () => {
    for (const lang of ['ko', 'en'] as const) {
      expect(I18N[lang].motionAutoLabel.trim()).not.toBe('');
      expect(I18N[lang].motionReducedLabel.trim()).not.toBe('');
      expect(I18N[lang].motionFullLabel.trim()).not.toBe('');
    }
  });

  it('provides distinct localized ARIA labels for ko and en', () => {
    const ariaKeys = [
      'hubLinkLabel',
      'languageGroupLabel',
      'weatherGridLabel',
      'testPanelTitle',
    ] as const;
    for (const key of ariaKeys) {
      expect(I18N.ko[key].trim()).not.toBe('');
      expect(I18N.en[key].trim()).not.toBe('');
      expect(I18N.ko[key]).not.toBe(I18N.en[key]);
    }
  });
});
