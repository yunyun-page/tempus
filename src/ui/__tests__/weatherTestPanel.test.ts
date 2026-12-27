import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18N, type Lang } from '../i18n';
import { WeatherTestPanel, type WeatherBaseline, type WeatherOverride } from '../weatherTestPanel';

function camelCase(attr: string): string {
  return attr.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

class FakeElement {
  tagName: string;
  id = '';
  className = '';
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  disabled = false;
  value = '';
  textContent = '';
  listeners: Record<string, Array<() => void>> = {};
  hidden = true;
  private _innerHTML = '';
  innerHTMLSetCount = 0;
  nodes: FakeElement[] = [];
  lastFocusOptions: FocusOptions | undefined;
  private onFocus?: (el: FakeElement) => void;

  classList = {
    toggle: (cls: string, force?: boolean) => {
      if (cls === 'hidden') {
        this.hidden = typeof force === 'boolean' ? force : !this.hidden;
      }
    },
  };

  constructor(tagName = 'div', onFocus?: (el: FakeElement) => void) {
    this.tagName = tagName.toLowerCase();
    this.onFocus = onFocus;
  }
  get innerHTML(): string {
    return this._innerHTML;
  }
  set innerHTML(html: string) {
    this.innerHTMLSetCount += 1;
    this._innerHTML = html;
    this.nodes = parseNodes(html, this.onFocus);
  }
  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
    if (name === 'id') this.id = value;
    if (name === 'class') this.className = value;
    if (name === 'value') this.value = value;
    if (name.startsWith('data-')) {
      this.dataset[camelCase(name.slice(5))] = value;
    }
  }
  getAttribute(name: string): string | null {
    return name in this.attrs ? this.attrs[name] : null;
  }
  removeAttribute(name: string): void {
    delete this.attrs[name];
  }
  addEventListener(type: string, fn: () => void): void {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(fn);
  }
  click(): void {
    if (this.disabled) return;
    this.focus();
    for (const fn of this.listeners.click ?? []) fn();
  }
  focus(options?: FocusOptions): void {
    if (!this.disabled) {
      this.lastFocusOptions = options;
      this.onFocus?.(this);
    }
  }
  contains(node: FakeElement | null): boolean {
    if (!node) return false;
    return node === this || this.nodes.includes(node);
  }
  matchesSelector(selector: string): boolean {
    const parts = selector.split(',').map((s) => s.trim());
    return parts.some((part) => {
      if (part === 'button:not(:disabled)') {
        return this.tagName === 'button' && !this.disabled;
      }
      if (part === 'input:not(:disabled)') {
        return this.tagName === 'input' && !this.disabled;
      }
      if (part.startsWith('#')) {
        return this.id === part.slice(1);
      }
      if (part.startsWith('.')) {
        return this.className.split(/\s+/).includes(part.slice(1));
      }
      const attrEq = part.match(/^\[([a-z0-9-]+)="([^"]+)"\]$/i);
      if (attrEq) {
        return this.attrs[attrEq[1]] === attrEq[2];
      }
      const attrPresence = part.match(/^\[([a-z0-9-]+)\]$/i);
      if (attrPresence) {
        return attrPresence[1] in this.attrs;
      }
      return false;
    });
  }
  querySelector(selector: string): FakeElement | null {
    return this.nodes.find((n) => n.matchesSelector(selector)) ?? null;
  }
  querySelectorAll(selector: string): FakeElement[] {
    return this.nodes.filter((n) => n.matchesSelector(selector));
  }
}

function parseNodes(html: string, onFocus?: (el: FakeElement) => void): FakeElement[] {
  const nodes: FakeElement[] = [];
  // #15 semantic markup adds <fieldset> and <legend> elements.
  const tagRegex = /<(h2|div|button|input|span|fieldset|legend)\b([^>]*?)\/?\s*>/gi;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(html)) !== null) {
    const el = new FakeElement(match[1], onFocus);
    const attrStr = match[2];
    const attrRegex = /([a-z0-9-]+)(?:="([^"]*)")?/gi;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRegex.exec(attrStr)) !== null) {
      const name = attrMatch[1];
      const val = attrMatch[2];
      if (name === 'disabled') {
        el.disabled = true;
      } else if (val !== undefined) {
        el.setAttribute(name, val);
      }
    }
    nodes.push(el);
  }
  return nodes;
}

function createHarness() {
  const fakeDocument: { activeElement: FakeElement | null } = { activeElement: null };
  const setFocus = (el: FakeElement) => {
    fakeDocument.activeElement = el;
  };
  vi.stubGlobal('document', fakeDocument);

  const container = new FakeElement('div', setFocus);
  const toggleBtn = new FakeElement('button', setFocus);
  let lastOverride: WeatherOverride | null = null;
  const onChangeOverride = vi.fn((next: WeatherOverride | null) => {
    lastOverride = next;
  });
  const onOpenChange = vi.fn();

  const panel = new WeatherTestPanel(
    container as unknown as HTMLElement,
    toggleBtn as unknown as HTMLElement,
    { onChangeOverride, onOpenChange },
  );

  return {
    panel,
    container,
    toggleBtn,
    fakeDocument,
    onChangeOverride,
    onOpenChange,
    getLastOverride: () => lastOverride,
  };
}

describe('WeatherTestPanel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports open-state transitions through openState and onOpenChange', () => {
    const { panel, onOpenChange } = createHarness();
    expect(panel.openState).toBe(false);

    panel.toggle(true);
    expect(panel.openState).toBe(true);
    expect(onOpenChange).toHaveBeenLastCalledWith(true);

    panel.toggle(true);
    expect(onOpenChange).toHaveBeenCalledTimes(1);

    panel.toggle(false);
    expect(panel.openState).toBe(false);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(onOpenChange).toHaveBeenCalledTimes(2);
  });

  // From PR #10: container aria-label must be localized even while closed.
  it('updates container aria-label from I18N.testPanelTitle even while closed', () => {
    const { panel, container } = createHarness();
    panel.update('ko', null);
    expect(container.getAttribute('aria-label')).toBe(I18N.ko.testPanelTitle);
    expect(container.innerHTMLSetCount).toBe(0);

    panel.update('en', null);
    expect(container.getAttribute('aria-label')).toBe(I18N.en.testPanelTitle);
    expect(container.innerHTMLSetCount).toBe(0);
  });

  it('mounts once on first open and preserves DOM node identity and focus across interactions', () => {
    const { panel, container, fakeDocument } = createHarness();
    panel.update('ko', null);
    expect(container.innerHTMLSetCount).toBe(0);

    panel.toggle(true);
    expect(container.innerHTMLSetCount).toBe(1);

    const rainBtn = container.querySelector('[data-test-cond="rain"]')!;
    expect(rainBtn).not.toBeNull();

    rainBtn.click();
    expect(container.innerHTMLSetCount).toBe(1);
    expect(container.querySelector('[data-test-cond="rain"]')).toBe(rainBtn);
    expect(fakeDocument.activeElement).toBe(rainBtn);
    expect(rainBtn.dataset.active).toBe('true');
    expect(rainBtn.getAttribute('aria-pressed')).toBe('true');

    // Closing and reopening does not remount
    panel.toggle(false);
    panel.toggle(true);
    expect(container.innerHTMLSetCount).toBe(1);
    expect(container.querySelector('[data-test-cond="rain"]')).toBe(rainBtn);
  });

  it('natively disables all intensity buttons under clear skies and re-enables them under rain', () => {
    const { panel, container } = createHarness();
    panel.toggle(true);

    const clearBtn = container.querySelector('[data-test-cond="clear"]')!;
    const rainBtn = container.querySelector('[data-test-cond="rain"]')!;
    const intensityBtns = container.querySelectorAll('[data-test-intensity]');
    expect(intensityBtns).toHaveLength(3);

    clearBtn.click();
    for (const btn of intensityBtns) {
      expect(btn.disabled).toBe(true);
    }
    // #15: the intensity fieldset also reflects the disabled state.
    expect(container.querySelector('.test-intensity-row')!.dataset.disabled).toBe('true');

    rainBtn.click();
    for (const btn of intensityBtns) {
      expect(btn.disabled).toBe(false);
    }
    expect(container.querySelector('.test-intensity-row')!.dataset.disabled).toBe('false');
  });

  it('keeps aria-pressed synchronized with data-active on every .test-chip-btn', () => {
    const { panel, container } = createHarness();
    panel.toggle(true);

    const assertAllChipsSynced = () => {
      const chips = container.querySelectorAll('.test-chip-btn');
      expect(chips.length).toBeGreaterThan(20);
      for (const chip of chips) {
        const expected = chip.dataset.active === 'true' ? 'true' : 'false';
        expect(chip.getAttribute('aria-pressed')).toBe(expected);
      }
    };

    assertAllChipsSynced();

    container.querySelector('[data-test-cond="rain"]')!.click();
    assertAllChipsSynced();

    container.querySelector('[data-special="storm"]')!.click();
    assertAllChipsSynced();

    container.querySelector('#weather-test-glass-toggle')!.click();
    assertAllChipsSynced();

    container.querySelector('#weather-test-live-btn')!.click();
    assertAllChipsSynced();
  });

  it('moves focus to an enabled fallback control inside the panel when live button becomes disabled', () => {
    const { panel, container, fakeDocument } = createHarness();
    panel.toggle(true);

    const rainBtn = container.querySelector('[data-test-cond="rain"]')!;
    const liveBtn = container.querySelector('#weather-test-live-btn')!;
    expect(liveBtn.disabled).toBe(true);

    rainBtn.click();
    expect(liveBtn.disabled).toBe(false);

    liveBtn.click();
    expect(liveBtn.disabled).toBe(true);
    expect(liveBtn.getAttribute('aria-disabled')).toBe('true');
    expect(fakeDocument.activeElement).not.toBe(liveBtn);
    expect(fakeDocument.activeElement).not.toBeNull();
    expect(container.nodes).toContain(fakeDocument.activeElement);
    expect(fakeDocument.activeElement?.disabled).toBe(false);
  });

  // From PR #15: semantic fieldsets with localized legends.
  it.each<Lang>(['ko', 'en'])(
    'renders all 7 control sections inside <fieldset> with localized <legend> labels (%s)',
    (lang) => {
      const { panel, container } = createHarness();
      panel.update(lang, null);
      panel.toggle(true);

      const html = container.innerHTML;
      expect(html.match(/<fieldset\b/g) ?? []).toHaveLength(7);

      const pack = I18N[lang];
      expect(html).toContain(`<legend class="sr-only" data-section-label="time">`);
      expect(html).toContain(`<legend class="sr-only" data-section-label="cloud">`);
      expect(html).toContain(`<legend class="sr-only" data-section-label="temp">`);
      expect(html).toContain(`<legend class="sr-only" data-section-label="condition">`);
      expect(html).toContain(`<legend class="sr-only" data-section-label="intensity">`);
      expect(html).toContain(`<legend class="sr-only" data-section-label="wind">`);
      expect(html).toContain(`<legend class="sr-only" data-section-label="special">`);
      expect(html).not.toContain('<div class="test-section-label">');

      expect(container.querySelector('[data-section-label="time"]')!.textContent).toBe(
        pack.timeSectionLabel,
      );
      expect(container.querySelector('[data-section-label="cloud"]')!.textContent).toBe(
        pack.cloudSectionLabel,
      );
      expect(container.querySelector('[data-section-label="temp"]')!.textContent).toBe(
        pack.tempSectionLabel,
      );
      expect(container.querySelector('[data-section-label="condition"]')!.textContent).toBe(
        pack.conditionSectionLabel,
      );
      expect(container.querySelector('[data-section-label="intensity"]')!.textContent).toBe(
        pack.intensitySectionLabel,
      );
      expect(container.querySelector('[data-section-label="wind"]')!.textContent).toBe(
        pack.windSectionLabel,
      );
      expect(container.querySelector('[data-section-label="special"]')!.textContent).toBe(
        pack.specialSectionLabel,
      );
      expect(container.querySelector('[data-section-caption="time"]')!.textContent).toBe(
        pack.timeSectionLabel,
      );
      expect(container.querySelector('[data-section-caption="cloud"]')!.textContent).toBe(
        pack.cloudSectionLabel,
      );
      expect(container.querySelector('[data-section-caption="temp"]')!.textContent).toBe(
        pack.tempSectionLabel,
      );
    },
  );

  it('updates legends and visible chip labels in place across language switches without remounting', () => {
    const { panel, container } = createHarness();
    panel.update('ko', null);
    panel.toggle(true);

    const conditionLegend = container.querySelector('[data-section-label="condition"]')!;
    const intensityLegend = container.querySelector('[data-section-label="intensity"]')!;
    const windLegend = container.querySelector('[data-section-label="wind"]')!;
    const specialLegend = container.querySelector('[data-section-label="special"]')!;
    const rainBtn = container.querySelector('[data-test-cond="rain"]')!;
    const titleEl = container.querySelector('.test-panel-title')!;
    const dawnBtn = container.querySelector('[data-time-hour]')!;
    const windName = container.querySelector('.test-wind-name')!;

    const expectLegends = (lang: Lang) => {
      expect(conditionLegend.textContent).toBe(I18N[lang].conditionSectionLabel);
      expect(intensityLegend.textContent).toBe(I18N[lang].intensitySectionLabel);
      expect(windLegend.textContent).toBe(I18N[lang].windSectionLabel);
      expect(specialLegend.textContent).toBe(I18N[lang].specialSectionLabel);
    };
    const expectVisibleLabels = (lang: Lang) => {
      expect(titleEl.textContent).toBe(I18N[lang].testPanelTitle);
      expect(rainBtn.textContent).toBe(I18N[lang].conditions.rain);
      expect(dawnBtn.textContent).toBe(I18N[lang].timePresetDawn);
      expect(windName.textContent).toBe(I18N[lang].windPresetCalm);
    };

    expectLegends('ko');
    expectVisibleLabels('ko');

    // ko -> en while open
    panel.update('en', null);
    expect(container.innerHTMLSetCount).toBe(1);
    expect(container.querySelector('[data-section-label="condition"]')).toBe(conditionLegend);
    expect(container.querySelector('[data-test-cond="rain"]')).toBe(rainBtn);
    expectLegends('en');
    expectVisibleLabels('en');

    // en -> ko while open
    panel.update('ko', null);
    expect(container.innerHTMLSetCount).toBe(1);
    expectLegends('ko');
    expectVisibleLabels('ko');

    // close, switch ko -> en while closed, then reopen
    panel.toggle(false);
    panel.update('en', null);
    panel.toggle(true);
    expect(container.innerHTMLSetCount).toBe(1);
    expectLegends('en');
    expectVisibleLabels('en');

    // close and reopen stays localized
    panel.toggle(false);
    panel.toggle(true);
    expect(container.innerHTMLSetCount).toBe(1);
    expectLegends('en');
    expectVisibleLabels('en');
  });

  it('renders preset buttons instead of range sliders and omits the redundant lightning button', () => {
    const { panel, container } = createHarness();
    panel.toggle(true);

    expect(container.querySelector('input')).toBeNull();
    expect(container.querySelector('.test-slider')).toBeNull();
    expect(container.querySelector('.test-slider-value')).toBeNull();
    expect(container.innerHTML).not.toContain('type="range"');
    expect(container.innerHTML).not.toContain('<input');
    expect(container.querySelector('#weather-test-strike-btn')).toBeNull();
    expect(container.innerHTML).not.toContain('번개 발생');

    expect(container.querySelectorAll('[data-time-hour]')).toHaveLength(5);
    expect(container.querySelectorAll('[data-cloud-preset]')).toHaveLength(5);
    expect(container.querySelectorAll('[data-temp-preset]')).toHaveLength(4);
  });

  it('emits preset overrides and updates inline value readouts on click without remounting', () => {
    const { panel, container, getLastOverride } = createHarness();
    panel.toggle(true);

    const timeLabel = container.querySelector('#weather-test-time-label')!;
    const cloudLabel = container.querySelector('#weather-test-cloud-label')!;
    const tempLabel = container.querySelector('#weather-test-temp-label')!;

    const noonBtn = container.querySelector('[data-time-hour="12.07"]')!;
    noonBtn.click();
    expect(getLastOverride()?.timeHour).toBe(12.07);
    expect(timeLabel.textContent).toBe('12:04');
    expect(noonBtn.dataset.active).toBe('true');
    expect(noonBtn.getAttribute('aria-pressed')).toBe('true');

    const cloudBtn = container.querySelector('[data-cloud-preset="75"]')!;
    cloudBtn.click();
    expect(getLastOverride()?.cloudCover).toBe(75);
    expect(cloudLabel.textContent).toBe('75%');
    expect(cloudBtn.dataset.active).toBe('true');
    expect(container.querySelector('[data-cloud-preset="0"]')!.dataset.active).toBe('false');

    const tempBtn = container.querySelector('[data-temp-preset="-15"]')!;
    tempBtn.click();
    expect(getLastOverride()?.temperatureC).toBe(-15);
    expect(tempLabel.textContent).toBe('-15°C');
    expect(tempBtn.dataset.active).toBe('true');

    expect(container.innerHTMLSetCount).toBe(1);
  });

  it('mirrors live baseline values in LIVE mode and preserves them when tweaking one preset', () => {
    const { panel, container, onChangeOverride, getLastOverride } = createHarness();
    const baseline: WeatherBaseline = {
      condition: 'cloudy',
      intensity: 'light',
      cloudCover: 54,
      windSpeedMs: 3,
      temperatureC: -2,
      hourFloat: 20.75,
    };
    panel.update('ko', null, baseline);
    panel.toggle(true);

    expect(container.querySelector('#weather-test-state')!.textContent).toBe('LIVE');
    expect(container.querySelector('#weather-test-time-label')!.textContent).toBe('20:45');
    expect(container.querySelector('#weather-test-cloud-label')!.textContent).toBe('54%');
    expect(container.querySelector('#weather-test-temp-label')!.textContent).toBe('-2°C');
    expect(container.querySelector('[data-test-cond="cloudy"]')!.dataset.active).toBe('true');
    expect(container.querySelector('[data-test-intensity="light"]')!.dataset.active).toBe('true');
    expect(container.querySelector('[data-wind-speed="3"]')!.dataset.active).toBe('true');
    expect(onChangeOverride).not.toHaveBeenCalled();

    container.querySelector('[data-cloud-preset="50"]')!.click();
    expect(getLastOverride()).toMatchObject({
      condition: 'cloudy',
      intensity: 'light',
      cloudCover: 50,
      windSpeedMs: 3,
    });
    expect(container.querySelector('#weather-test-state')!.textContent).toBe('SIM');
    expect(container.querySelector('#weather-test-cloud-label')!.textContent).toBe('50%');
    expect(container.querySelector('[data-cloud-preset="50"]')!.dataset.active).toBe('true');
    expect(container.querySelector('#weather-test-time-label')!.textContent).toBe('20:45');

    container.querySelector('#weather-test-live-btn')!.click();
    expect(onChangeOverride).toHaveBeenLastCalledWith(null);
    expect(container.querySelector('#weather-test-state')!.textContent).toBe('LIVE');
    expect(container.querySelector('#weather-test-cloud-label')!.textContent).toBe('54%');
    expect(container.querySelector('[data-cloud-preset="50"]')!.dataset.active).toBe('false');
  });

  it('renders two-line wind preset buttons with localized names and m/s metadata', () => {
    const { panel, container } = createHarness();
    panel.update('ko', null);
    panel.toggle(true);

    expect(container.querySelectorAll('.test-wind-meta')).toHaveLength(4);
    for (const speed of ['0.5', '3', '9', '16']) {
      expect(container.innerHTML).toContain(
        `<span class="test-wind-meta">${speed} m/s</span>`,
      );
    }
    expect(container.querySelector('.test-wind-name')!.textContent).toBe(I18N.ko.windPresetCalm);

    panel.update('en', null);
    expect(container.querySelector('.test-wind-name')!.textContent).toBe(I18N.en.windPresetCalm);
  });

  it('restores focus to #weather-test-toggle with preventScroll when closing while focus is inside the panel', () => {
    const { panel, container, toggleBtn, fakeDocument } = createHarness();
    panel.toggle(true);

    const rainBtn = container.querySelector('[data-test-cond="rain"]')!;
    rainBtn.focus();
    expect(fakeDocument.activeElement).toBe(rainBtn);

    panel.toggle(false);
    expect(container.hidden).toBe(true);
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(fakeDocument.activeElement).toBe(toggleBtn);
    expect(toggleBtn.lastFocusOptions).toEqual({ preventScroll: true });
  });

  it('does not steal focus from external controls like #zen-toggle-btn on programmatic close', () => {
    const { panel, container, toggleBtn, fakeDocument } = createHarness();
    const zenToggleBtn = new FakeElement('button', (el) => {
      fakeDocument.activeElement = el;
    });
    zenToggleBtn.id = 'zen-toggle-btn';

    panel.toggle(true);
    zenToggleBtn.focus();
    expect(fakeDocument.activeElement).toBe(zenToggleBtn);

    panel.toggle(false);
    expect(container.hidden).toBe(true);
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(fakeDocument.activeElement).toBe(zenToggleBtn);

    // Calling toggle(false) again while already closed also preserves external focus
    panel.toggle(false);
    expect(fakeDocument.activeElement).toBe(zenToggleBtn);
  });
});
