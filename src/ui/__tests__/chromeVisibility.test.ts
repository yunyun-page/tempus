import { describe, expect, it } from 'vitest';
import {
  CHROME_FOCUS_SELECTOR,
  isChromeFocusTarget,
  syncChromeInertState,
} from '../chromeVisibility';

function makeFakeElement(matchingSelectors: string[] = []): HTMLElement {
  return {
    inert: false,
    hidden: false,
    closest(selector: string) {
      const parts = selector.split(',').map((s) => s.trim());
      return parts.some((part) => matchingSelectors.includes(part)) ? this : null;
    },
  } as unknown as HTMLElement;
}

describe('chromeVisibility', () => {
  it('detects focus targets inside header, footer, weather test panel, and globe modal', () => {
    expect(CHROME_FOCUS_SELECTOR).toContain('#app-header');
    expect(CHROME_FOCUS_SELECTOR).toContain('#app-footer');
    expect(CHROME_FOCUS_SELECTOR).toContain('#weather-test-panel');
    expect(CHROME_FOCUS_SELECTOR).toContain('#globe-modal');

    expect(isChromeFocusTarget(makeFakeElement(['#app-header']))).toBe(true);
    expect(isChromeFocusTarget(makeFakeElement(['#app-footer']))).toBe(true);
    expect(isChromeFocusTarget(makeFakeElement(['#weather-test-panel']))).toBe(true);
    expect(isChromeFocusTarget(makeFakeElement(['#globe-modal']))).toBe(true);
    expect(isChromeFocusTarget(makeFakeElement(['#main-stage-content']))).toBe(false);
    expect(isChromeFocusTarget(null)).toBe(false);
    expect(isChromeFocusTarget(undefined)).toBe(false);
  });

  it('keeps header controls and footer active and restore button hidden when chrome is visible', () => {
    const brandEl = makeFakeElement();
    const headerControlsEl = makeFakeElement();
    const footerEl = makeFakeElement();
    const manualRestoreBtn = makeFakeElement() as HTMLButtonElement;

    syncChromeInertState(
      { brandEl, headerControlsEl, footerEl, manualRestoreBtn },
      { idleHidden: false, manualHidden: false },
    );

    expect(brandEl.inert).toBe(false);
    expect(headerControlsEl.inert).toBe(false);
    expect(footerEl.inert).toBe(false);
    expect(manualRestoreBtn.hidden).toBe(true);
    expect(manualRestoreBtn.inert).toBe(true);
  });

  it('marks header controls and footer inert during idle hide while keeping brand accessible', () => {
    const brandEl = makeFakeElement();
    const headerControlsEl = makeFakeElement();
    const footerEl = makeFakeElement();
    const manualRestoreBtn = makeFakeElement() as HTMLButtonElement;

    syncChromeInertState(
      { brandEl, headerControlsEl, footerEl, manualRestoreBtn },
      { idleHidden: true, manualHidden: false },
    );

    expect(brandEl.inert).toBe(false);
    expect(headerControlsEl.inert).toBe(true);
    expect(footerEl.inert).toBe(true);
    expect(manualRestoreBtn.hidden).toBe(true);
    expect(manualRestoreBtn.inert).toBe(true);
  });

  it('marks brand, header controls, and footer inert during manual hide and activates restore button', () => {
    const brandEl = makeFakeElement();
    const headerControlsEl = makeFakeElement();
    const footerEl = makeFakeElement();
    const manualRestoreBtn = makeFakeElement() as HTMLButtonElement;

    syncChromeInertState(
      { brandEl, headerControlsEl, footerEl, manualRestoreBtn },
      { idleHidden: false, manualHidden: true },
    );

    expect(brandEl.inert).toBe(true);
    expect(headerControlsEl.inert).toBe(true);
    expect(footerEl.inert).toBe(true);
    expect(manualRestoreBtn.hidden).toBe(false);
    expect(manualRestoreBtn.inert).toBe(false);
  });
});
