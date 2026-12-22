import { describe, expect, it, vi } from 'vitest';
import { I18N } from '../i18n';
import { WeatherTestPanel } from '../weatherTestPanel';

class FakePanelElement {
  attrs: Record<string, string> = {};
  innerHTML = '';
  classList = {
    toggle: vi.fn(),
  };

  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }

  addEventListener(): void {}
  querySelector(): null {
    return null;
  }
  querySelectorAll(): never[] {
    return [];
  }
}

describe('WeatherTestPanel', () => {
  it('updates container aria-label from I18N.testPanelTitle even while closed', () => {
    const container = new FakePanelElement();
    const toggleBtn = new FakePanelElement();
    const panel = new WeatherTestPanel(
      container as unknown as HTMLElement,
      toggleBtn as unknown as HTMLElement,
      {
        onChangeOverride: vi.fn(),
        onTriggerLightning: vi.fn(),
      },
    );

    panel.update('ko', null);
    expect(container.attrs['aria-label']).toBe(I18N.ko.testPanelTitle);
    expect(container.innerHTML).toBe('');

    panel.update('en', null);
    expect(container.attrs['aria-label']).toBe(I18N.en.testPanelTitle);
    expect(container.innerHTML).toBe('');
  });
});
