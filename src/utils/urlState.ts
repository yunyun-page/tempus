import { findCityById } from '../engine/statePersistence';
import type { Lang } from '../ui/i18n';

export interface UrlState {
  city: string | null;
  lang: Lang | null;
}

/** Parse only whitelisted URL parameters (`city` preset id, `lang` ko|en). */
export function parseUrlState(search: string): UrlState {
  const params = new URLSearchParams(search);
  const cityRaw = params.get('city');
  const city = cityRaw && findCityById(cityRaw) ? cityRaw : null;
  const langRaw = params.get('lang');
  const lang: Lang | null = langRaw === 'ko' || langRaw === 'en' ? langRaw : null;
  return { city, lang };
}

/**
 * Build the next URL string keeping unrelated existing params (e.g. UTM tags)
 * while setting/removing `city` and `lang`. Returns a relative path+query+hash.
 */
export function buildUrlWithState(
  currentHref: string,
  state: { city?: string | null; lang?: Lang | null },
): string {
  let url: URL;
  try {
    url = new URL(currentHref, 'https://tempus.local/');
  } catch {
    return '/';
  }
  if (state.city !== undefined) {
    if (state.city && findCityById(state.city)) url.searchParams.set('city', state.city);
    else url.searchParams.delete('city');
  }
  if (state.lang !== undefined) {
    if (state.lang === 'ko' || state.lang === 'en') url.searchParams.set('lang', state.lang);
    else url.searchParams.delete('lang');
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

function defaultHistory(): History | null {
  try {
    return typeof history !== 'undefined' ? history : null;
  } catch {
    return null;
  }
}

/**
 * Update the address bar in place (no new history entry — avoids the
 * history-pollution issue seen in other weather explorers).
 */
export function replaceUrlState(
  state: { city?: string | null; lang?: Lang | null },
  historyImpl: History | null = defaultHistory(),
  locationImpl: Location | null = typeof location !== 'undefined' ? location : null,
): void {
  if (!historyImpl || !locationImpl) return;
  try {
    const href = locationImpl.href || 'https://tempus.local/';
    const next = buildUrlWithState(href, state);
    if (historyImpl.replaceState) {
      historyImpl.replaceState(null, '', next);
    }
  } catch {
    // Ignore history/security errors (sandboxed iframes, file://).
  }
}
