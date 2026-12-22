export const CHROME_FOCUS_SELECTOR =
  '#app-header, #app-footer, #weather-test-panel, #globe-modal';

export interface ChromeElements {
  brandEl: HTMLElement | null;
  headerControlsEl: HTMLElement | null;
  footerEl: HTMLElement | null;
  manualRestoreBtn: HTMLButtonElement | null;
}

export interface ChromeVisibilityState {
  idleHidden: boolean;
  manualHidden: boolean;
}

/**
 * Returns true if the given event target or active element is inside
 * any interactive chrome region (header, footer, weather test panel, or globe modal).
 */
export function isChromeFocusTarget(target: EventTarget | null | undefined): boolean {
  const el = target as { closest?: (selector: string) => unknown } | null | undefined;
  return typeof el?.closest === 'function' ? Boolean(el.closest(CHROME_FOCUS_SELECTOR)) : false;
}

/**
 * Synchronously updates `inert` and `hidden` states for chrome containers and
 * the manual-hide restore button so hidden controls never accept keyboard focus.
 */
export function syncChromeInertState(
  elements: ChromeElements,
  state: ChromeVisibilityState,
): void {
  const controlsHidden = state.idleHidden || state.manualHidden;
  if (elements.headerControlsEl) {
    elements.headerControlsEl.inert = controlsHidden;
  }
  if (elements.footerEl) {
    elements.footerEl.inert = controlsHidden;
  }
  if (elements.brandEl) {
    elements.brandEl.inert = state.manualHidden;
  }
  if (elements.manualRestoreBtn) {
    elements.manualRestoreBtn.hidden = !state.manualHidden;
    elements.manualRestoreBtn.inert = !state.manualHidden;
  }
}
