import { describe, expect, it, vi } from 'vitest';
import { I18N, type Lang } from '../i18n';
import { WeatherTestPanel, type WeatherOverride } from '../weatherTestPanel';

class FakeControl {
  id = '';
  value = '';
  textContent = '';
  disabled = false;
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  listeners: Record<string, Array<() => void>> = {};

  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }
  removeAttribute(name: string): void {
    delete this.attrs[name];
  }
  addEventListener(type: string, fn: () => void): void {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(fn);
  }
  dispatch(type: string): void {
    for (const fn of this.listeners[type] ?? []) fn();
  }
}

class FakePanelContainer {
  private _innerHTML = '';
  attrs: Record<string, string> = {};
  renderCount = 0;
  classList = {
    hidden: true,
    toggle: (cls: string, force?: boolean) => {
      if (cls === 'hidden') {
        this.classList.hidden = typeof force === 'boolean' ? force : !this.classList.hidden;
      }
    },
  };
  private controls = new Map<string, FakeControl>();

  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }

  get innerHTML(): string {
    return this._innerHTML;
  }

  set innerHTML(html: string) {
    this._innerHTML = html;
    this.renderCount += 1;
    this.controls.clear();

    // Parse slider inputs and their readout spans so input listeners can be exercised directly.
    for (const id of [
      'weather-test-live-btn',
      'weather-test-time-slider',
      'weather-test-time-label',
      'weather-test-cloud-slider',
      'weather-test-cloud-label',
      'weather-test-temp-slider',
      'weather-test-temp-label',
      'weather-test-glass-toggle',
      'weather-test-strike-btn',
    ]) {
      const ctrl = new FakeControl();
      ctrl.id = id;
      const tagMatch = html.match(new RegExp(`<[^>]*id="${id}"[^>]*>`));
      if (tagMatch) {
        const valMatch = tagMatch[0].match(/value="([^"]*)"/);
        if (valMatch) ctrl.value = valMatch[1];
        const vtMatch = tagMatch[0].match(/aria-valuetext="([^"]*)"/);
        if (vtMatch) ctrl.attrs['aria-valuetext'] = vtMatch[1];
      }
      const spanMatch = html.match(new RegExp(`<span id="${id}"[^>]*>([^<]*)</span>`));
      if (spanMatch) ctrl.textContent = spanMatch[1];
      this.controls.set(`#${id}`, ctrl);
    }
  }

  querySelector(selector: string): FakeControl | null {
    return this.controls.get(selector) ?? null;
  }
  querySelectorAll(): FakeControl[] {
    return [];
  }
}

function createPanel() {
  const container = new FakePanelContainer();
  const toggleBtn = new FakeControl();
  const onChangeOverride = vi.fn<(override: WeatherOverride | null) => void>();
  const onTriggerLightning = vi.fn();

  const panel = new WeatherTestPanel(
    container as unknown as HTMLElement,
    toggleBtn as unknown as HTMLElement,
    { onChangeOverride, onTriggerLightning },
  );

  return { container, toggleBtn, panel, onChangeOverride, onTriggerLightning };
}

// From PR #10: container aria-label must be localized from I18N.testPanelTitle even while closed.
it('updates container aria-label from I18N.testPanelTitle even while closed', () => {
  const { container, panel } = createPanel();

  panel.update('ko', null);
  expect(container.getAttribute('aria-label')).toBe(I18N.ko.testPanelTitle);
  expect(container.innerHTML).toBe('');

  panel.update('en', null);
  expect(container.getAttribute('aria-label')).toBe(I18N.en.testPanelTitle);
  expect(container.innerHTML).toBe('');
});

// From PR #15: semantic fieldsets, legends, and slider aria-valuetext.
describe('WeatherTestPanel semantic markup and slider aria-valuetext', () => {
  it.each<Lang>(['ko', 'en'])(
    'renders all 7 control sections inside <fieldset> with localized <legend> labels (%s)',
    (lang) => {
      const { container, panel } = createPanel();
      panel.update(lang, null);
      panel.toggle(true);

      const html = container.innerHTML;
      const fieldsets = html.match(/<fieldset\b/g) ?? [];
      expect(fieldsets).toHaveLength(7);

      const pack = I18N[lang];
      expect(html).toContain(`<legend class="test-section-label">${pack.timeSectionLabel}</legend>`);
      expect(html).toContain(`<legend class="test-section-label">${pack.cloudSectionLabel}</legend>`);
      expect(html).toContain(`<legend class="test-section-label">${pack.tempSectionLabel}</legend>`);
      expect(html).toContain(`<legend class="sr-only">${pack.conditionSectionLabel}</legend>`);
      expect(html).toContain(`<legend class="sr-only">${pack.intensitySectionLabel}</legend>`);
      expect(html).toContain(`<legend class="sr-only">${pack.windSectionLabel}</legend>`);
      expect(html).toContain(`<legend class="sr-only">${pack.specialSectionLabel}</legend>`);
      expect(html).not.toContain('<div class="test-section-label">');
    },
  );

  it('sets formatted aria-valuetext matching visible readouts on initial render and on input without re-rendering', () => {
    const { container, panel, onChangeOverride } = createPanel();
    panel.update('en', null);
    panel.toggle(true);

    expect(container.renderCount).toBe(1);

    const timeSlider = container.querySelector('#weather-test-time-slider')!;
    const timeLabel = container.querySelector('#weather-test-time-label')!;
    const cloudSlider = container.querySelector('#weather-test-cloud-slider')!;
    const cloudLabel = container.querySelector('#weather-test-cloud-label')!;
    const tempSlider = container.querySelector('#weather-test-temp-slider')!;
    const tempLabel = container.querySelector('#weather-test-temp-label')!;

    // Initial render values match visible readouts
    expect(timeSlider.getAttribute('aria-valuetext')).toBe('12:04');
    expect(timeLabel.textContent).toBe('12:04');
    expect(cloudSlider.getAttribute('aria-valuetext')).toBe('60%');
    expect(cloudLabel.textContent).toBe('60%');
    expect(tempSlider.getAttribute('aria-valuetext')).toBe('20°C');
    expect(tempLabel.textContent).toBe('20°C');

    // Continuous input events update aria-valuetext + readout without re-rendering
    timeSlider.value = '390';
    timeSlider.dispatch('input');
    expect(timeSlider.getAttribute('aria-valuetext')).toBe('06:30');
    expect(timeLabel.textContent).toBe('06:30');

    cloudSlider.value = '85';
    cloudSlider.dispatch('input');
    expect(cloudSlider.getAttribute('aria-valuetext')).toBe('85%');
    expect(cloudLabel.textContent).toBe('85%');

    tempSlider.value = '-5';
    tempSlider.dispatch('input');
    expect(tempSlider.getAttribute('aria-valuetext')).toBe('-5°C');
    expect(tempLabel.textContent).toBe('-5°C');

    expect(container.renderCount).toBe(1);
    expect(onChangeOverride).toHaveBeenCalledTimes(3);
  });

  it('preserves data-disabled on the intensity fieldset without setting native disabled', () => {
    const { container, panel } = createPanel();
    panel.update('en', { condition: 'clear', intensity: 'moderate' });
    panel.toggle(true);

    expect(container.innerHTML).toContain(
      '<fieldset class="test-intensity-row mt-3 pt-3" data-disabled="true">',
    );
    expect(container.innerHTML).not.toMatch(/<fieldset[^>]*\sdisabled\b/);
  });
});
