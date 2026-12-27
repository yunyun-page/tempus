import { describe, expect, it, vi } from 'vitest';
import { buildUrlWithState, parseUrlState, replaceUrlState } from '../urlState';

describe('urlState', () => {
  it('parses only whitelisted city and lang parameters', () => {
    expect(parseUrlState('?city=tokyo&lang=en')).toEqual({ city: 'tokyo', lang: 'en' });
    expect(parseUrlState('?city=seoul&lang=ko')).toEqual({ city: 'seoul', lang: 'ko' });
    expect(parseUrlState('?city=unknown&lang=fr')).toEqual({ city: null, lang: null });
    expect(parseUrlState('')).toEqual({ city: null, lang: null });
  });

  it('builds a relative URL while keeping unrelated params and hash', () => {
    expect(
      buildUrlWithState('https://tempus.yunyun.page/?utm_source=x#top', { city: 'tokyo' }),
    ).toBe('/?utm_source=x&city=tokyo#top');
    expect(
      buildUrlWithState('https://tempus.yunyun.page/?city=seoul&lang=ko', {
        city: null,
        lang: 'en',
      }),
    ).toBe('/?lang=en');
    expect(buildUrlWithState('https://tempus.yunyun.page/?city=seoul', { city: 'bogus' })).toBe(
      '/',
    );
    expect(buildUrlWithState('https://tempus.yunyun.page/?city=tokyo', { lang: undefined })).toBe(
      '/?city=tokyo',
    );
  });

  it('replaces the current history entry in place', () => {
    const replaceState = vi.fn();
    replaceUrlState(
      { city: 'seoul', lang: 'ko' },
      { replaceState } as unknown as History,
      { href: 'https://tempus.yunyun.page/?utm_source=x' } as Location,
    );
    expect(replaceState).toHaveBeenCalledWith(
      null,
      '',
      '/?utm_source=x&city=seoul&lang=ko',
    );

    const safeReplace = vi.fn();
    replaceUrlState(
      { city: 'seoul' },
      {
        replaceState: () => {
          throw new Error('blocked');
        },
      } as unknown as History,
      { href: 'https://tempus.yunyun.page/' } as Location,
    );
    expect(safeReplace).not.toHaveBeenCalled();

    expect(() => replaceUrlState({ city: 'seoul' }, null, null)).not.toThrow();
  });
});
