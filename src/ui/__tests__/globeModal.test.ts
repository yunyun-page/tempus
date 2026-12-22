import { afterEach, describe, expect, it, vi } from 'vitest';
import { WORLD_CITIES } from '../../engine/cities';
import { GlobeModal } from '../globeModal';
import { I18N, type Lang } from '../i18n';

class FakeElement {
  id = '';
  className = '';
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  textContent = '';
  focusCalls = 0;
  listeners: Record<string, Array<(e: unknown) => void>> = {};
  children: FakeElement[] = [];
  private _innerHTML = '';
  innerHTMLSetCount = 0;
  private classes = new Set<string>(['hidden']);
  private onFocus?: (el: FakeElement) => void;

  constructor(opts?: { id?: string; className?: string; onFocus?: (el: FakeElement) => void }) {
    if (opts?.id) this.id = opts.id;
    if (opts?.className) this.className = opts.className;
    this.onFocus = opts?.onFocus;
  }

  classList = {
    add: (cls: string) => {
      this.classes.add(cls);
    },
    remove: (cls: string) => {
      this.classes.delete(cls);
    },
    contains: (cls: string) => this.classes.has(cls),
  };

  get innerHTML(): string {
    return this._innerHTML;
  }

  set innerHTML(html: string) {
    this._innerHTML = html;
    this.innerHTMLSetCount += 1;
    this.children = [];

    // Populate the expected structure for querySelector lookups when GlobeModal renders
    if (html.includes('globe-card')) {
      const title = new FakeElement({ id: 'globe-modal-title', onFocus: this.onFocus });
      const subtitle = new FakeElement({ id: 'globe-modal-subtitle', onFocus: this.onFocus });
      const myLocBtn = new FakeElement({ id: 'globe-my-location-btn', onFocus: this.onFocus });
      const myLocLabel = new FakeElement({ id: 'globe-my-location-label', onFocus: this.onFocus });
      const closeBtn = new FakeElement({ id: 'globe-close-btn', onFocus: this.onFocus });
      const closeLabel = new FakeElement({ id: 'globe-close-label', onFocus: this.onFocus });
      const pillBar = new FakeElement({ id: 'globe-city-pills', onFocus: this.onFocus });

      this.children.push(title, subtitle, myLocBtn, myLocLabel, closeBtn, closeLabel, pillBar);

      for (const city of WORLD_CITIES) {
        const pinBtn = new FakeElement({ className: 'city-pin-btn', onFocus: this.onFocus });
        pinBtn.dataset.cityId = city.id;
        const pinName = new FakeElement({ className: 'city-pin-name', onFocus: this.onFocus });
        const pinTime = new FakeElement({ className: 'city-pin-time', onFocus: this.onFocus });
        pinBtn.children.push(pinName, pinTime);
        this.children.push(pinBtn);

        const pillBtn = new FakeElement({ className: 'city-pill-btn', onFocus: this.onFocus });
        pillBtn.dataset.cityId = city.id;
        const pillName = new FakeElement({ className: 'city-pill-name', onFocus: this.onFocus });
        const pillTime = new FakeElement({ className: 'city-pill-time', onFocus: this.onFocus });
        pillBtn.children.push(pillName, pillTime);
        this.children.push(pillBtn);
      }
    }
  }

  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }

  getAttribute(name: string): string | null {
    return name in this.attrs ? this.attrs[name] : null;
  }

  hasAttribute(name: string): boolean {
    return name in this.attrs;
  }

  removeAttribute(name: string): void {
    delete this.attrs[name];
  }

  addEventListener(type: string, fn: (e: unknown) => void): void {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(fn);
  }

  dispatch(type: string, event: unknown = {}): void {
    for (const fn of this.listeners[type] ?? []) fn(event);
  }

  focus(): void {
    this.focusCalls += 1;
    this.onFocus?.(this);
  }

  contains(el: unknown): boolean {
    if (el === this) return true;
    return this.children.some((c) => c === el || c.contains(el));
  }

  querySelector(selector: string): FakeElement | null {
    if (selector.startsWith('#')) {
      const id = selector.slice(1);
      return this.children.find((c) => c.id === id) ?? null;
    }
    const cityMatch = selector.match(/^\.(city-(?:pin|pill)-btn)\[data-city-id="([^"]+)"\]$/);
    if (cityMatch) {
      const [, cls, id] = cityMatch;
      return this.children.find((c) => c.className === cls && c.dataset.cityId === id) ?? null;
    }
    if (selector.startsWith('.')) {
      const cls = selector.slice(1);
      return this.children.find((c) => c.className === cls) ?? null;
    }
    return null;
  }

  querySelectorAll(): FakeElement[] {
    return this.children.filter(
      (c) =>
        c.id === 'globe-my-location-btn' ||
        c.id === 'globe-close-btn' ||
        c.className === 'city-pin-btn' ||
        c.className === 'city-pill-btn',
    );
  }
}

function setupModalDom() {
  const eventLog: string[] = [];
  let activeElement: FakeElement | null = null;
  const setActive = (el: FakeElement) => {
    activeElement = el;
  };

  const appHud = new FakeElement({ id: 'app-hud', onFocus: setActive });
  const origSetAttr = appHud.setAttribute.bind(appHud);
  const origRemoveAttr = appHud.removeAttribute.bind(appHud);
  appHud.setAttribute = (name: string, value: string) => {
    eventLog.push(`app-hud:setAttribute:${name}`);
    origSetAttr(name, value);
  };
  appHud.removeAttribute = (name: string) => {
    eventLog.push(`app-hud:removeAttribute:${name}`);
    origRemoveAttr(name);
  };

  const stage = new FakeElement({ id: 'main-stage-content', onFocus: setActive });
  const trigger = new FakeElement({ id: 'globe-trigger-btn', onFocus: setActive });
  const origTriggerFocus = trigger.focus.bind(trigger);
  trigger.focus = () => {
    eventLog.push('trigger:focus');
    origTriggerFocus();
  };

  const container = new FakeElement({ id: 'globe-modal', onFocus: setActive });
  const docListeners: Record<string, Array<(e: unknown) => void>> = {};

  const fakeDocument = {
    get activeElement() {
      return activeElement;
    },
    getElementById: (id: string) => {
      if (id === 'app-hud') return appHud;
      if (id === 'main-stage-content') return stage;
      if (id === 'globe-trigger-btn') return trigger;
      return null;
    },
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      if (!docListeners[type]) docListeners[type] = [];
      docListeners[type].push(fn);
    },
    removeEventListener: (type: string, fn: (e: unknown) => void) => {
      docListeners[type] = (docListeners[type] ?? []).filter((f) => f !== fn);
    },
  };

  vi.stubGlobal('document', fakeDocument);

  const callbacks = {
    onSelectCity: vi.fn(),
    onSelectMyLocation: vi.fn(),
    onClose: vi.fn(),
  };

  const modal = new GlobeModal(container as unknown as HTMLElement, callbacks);
  return { modal, container, appHud, stage, trigger, callbacks, eventLog, getActive: () => activeElement };
}

describe('GlobeModal', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sets inert on #app-hud when opening and removes inert before restoring focus on close', () => {
    const { modal, appHud, trigger, eventLog } = setupModalDom();

    modal.open('en', 'paris');
    expect(appHud.hasAttribute('inert')).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    eventLog.length = 0;
    modal.close();

    expect(appHud.hasAttribute('inert')).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.focusCalls).toBe(1);
    expect(eventLog.indexOf('app-hud:removeAttribute:inert')).toBeLessThan(
      eventLog.indexOf('trigger:focus'),
    );
  });

  it('updates localized strings, aria-pressed, and data-selected in place without replacing innerHTML or moving focus', () => {
    const { modal, container, getActive } = setupModalDom();

    modal.open('ko', 'seoul');
    expect(container.innerHTMLSetCount).toBe(1);

    const parisPill = container.querySelector('.city-pill-btn[data-city-id="paris"]')!;
    const seoulPill = container.querySelector('.city-pill-btn[data-city-id="seoul"]')!;
    const seoulPin = container.querySelector('.city-pin-btn[data-city-id="seoul"]')!;
    const parisPin = container.querySelector('.city-pin-btn[data-city-id="paris"]')!;

    expect(seoulPill.dataset.selected).toBe('true');
    expect(seoulPill.getAttribute('aria-pressed')).toBe('true');
    expect(seoulPin.getAttribute('aria-pressed')).toBe('true');
    expect(parisPill.dataset.selected).toBe('false');
    expect(parisPill.getAttribute('aria-pressed')).toBe('false');
    expect(parisPin.getAttribute('aria-pressed')).toBe('false');

    // Simulate user focusing the Paris pill button
    parisPill.focus();
    expect(getActive()).toBe(parisPill);

    // Live update switches language and selected city
    modal.update('en', 'paris');

    // DOM was NOT replaced and focus remained on the exact same button
    expect(container.innerHTMLSetCount).toBe(1);
    expect(getActive()).toBe(parisPill);

    // Localized strings and pressed states updated in place
    expect(container.querySelector('#globe-modal-title')?.textContent).toBe(I18N.en.globeTitle);
    expect(parisPill.dataset.selected).toBe('true');
    expect(parisPill.getAttribute('aria-pressed')).toBe('true');
    expect(parisPin.getAttribute('aria-pressed')).toBe('true');
    expect(parisPill.getAttribute('aria-label')).toMatch(/^Paris \d{2}:\d{2}$/);
    expect(seoulPill.dataset.selected).toBe('false');
    expect(seoulPill.getAttribute('aria-pressed')).toBe('false');
  });

  it('selects city and closes modal when clicking a city pill or map pin', () => {
    const { modal, container, callbacks, appHud } = setupModalDom();

    modal.open('en', 'seoul');
    const londonPill = container.querySelector('.city-pill-btn[data-city-id="london"]')!;
    londonPill.dispatch('click');

    expect(callbacks.onSelectCity).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'london' }),
    );
    expect(modal.openState).toBe(false);
    expect(appHud.hasAttribute('inert')).toBe(false);

    modal.open('en', 'london');
    const tokyoPin = container.querySelector('.city-pin-btn[data-city-id="tokyo"]')!;
    tokyoPin.dispatch('click');

    expect(callbacks.onSelectCity).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'tokyo' }),
    );
    expect(modal.openState).toBe(false);
  });

  it('synchronizes hover and focus highlights between map pins and city pills', () => {
    const { modal, container } = setupModalDom();

    modal.open('en', 'seoul');
    const parisPill = container.querySelector('.city-pill-btn[data-city-id="paris"]')!;
    const parisPin = container.querySelector('.city-pin-btn[data-city-id="paris"]')!;

    parisPill.dispatch('mouseenter');
    expect(parisPill.dataset.highlighted).toBe('true');
    expect(parisPin.dataset.highlighted).toBe('true');

    parisPill.dispatch('mouseleave');
    expect(parisPill.dataset.highlighted).toBe('false');
    expect(parisPin.dataset.highlighted).toBe('false');

    parisPin.dispatch('focus');
    expect(parisPill.dataset.highlighted).toBe('true');
    expect(parisPin.dataset.highlighted).toBe('true');

    parisPin.dispatch('blur');
    expect(parisPill.dataset.highlighted).toBe('false');
    expect(parisPin.dataset.highlighted).toBe('false');
  });

  // From PR #7: localized, visible-text-matching accessible names without parentheses.
  for (const lang of ['ko', 'en'] as Lang[]) {
    it(`aligns city pin aria-labels with visible labels and labels #globe-close-btn in ${lang}`, () => {
      const { modal, container } = setupModalDom();
      modal.open(lang, 'seoul');

      const closeBtn = container.querySelector('#globe-close-btn')!;
      expect(closeBtn.getAttribute('aria-label')).toBe(I18N[lang].globeCloseLabel);
      expect(closeBtn.getAttribute('aria-label')).toContain('ESC');

      for (const city of WORLD_CITIES) {
        const pin = container.querySelector(`.city-pin-btn[data-city-id="${city.id}"]`)!;
        const label = pin.querySelector('.city-pin-name')!;
        const time = pin.querySelector('.city-pin-time')!;
        const ariaLabel = pin.getAttribute('aria-label')!;
        expect(ariaLabel).toBe(`${label.textContent} ${time.textContent}`);
        expect(ariaLabel).not.toContain('(');
        expect(ariaLabel).not.toContain(')');
      }
    });
  }
});
