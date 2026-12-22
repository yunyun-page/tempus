import { WORLD_CITIES, type CityPreset } from '../engine/cities';
import { getLocalTimeParts } from '../engine/solar';
import { I18N, type Lang } from './i18n';

export interface GlobeModalCallbacks {
  onSelectCity: (city: CityPreset) => void;
  onSelectMyLocation: () => void;
  onClose: () => void;
}

/**
 * Stylized equirectangular continent silhouettes in exact (lon + 180, 90 - lat)
 * coordinate space (viewBox 0 0 360 180) so city pins align accurately.
 */
const WORLD_MAP_SVG = `
<svg viewBox="0 0 360 180" class="w-full h-full block" aria-hidden="true">
  <!-- Subtle Graticule -->
  <g stroke="rgba(186,212,244,0.1)" stroke-width="0.4" fill="none">
    <line x1="0" y1="30" x2="360" y2="30" />
    <line x1="0" y1="60" x2="360" y2="60" />
    <line x1="0" y1="90" x2="360" y2="90" stroke-dasharray="2 2" stroke="rgba(186,212,244,0.2)" />
    <line x1="0" y1="120" x2="360" y2="120" />
    <line x1="0" y1="150" x2="360" y2="150" />
    <line x1="60" y1="0" x2="60" y2="180" />
    <line x1="120" y1="0" x2="120" y2="180" />
    <line x1="180" y1="0" x2="180" y2="180" stroke-dasharray="2 2" />
    <line x1="240" y1="0" x2="240" y2="180" />
    <line x1="300" y1="0" x2="300" y2="180" />
  </g>
  <!-- Continents (Equirectangular x = lon + 180, y = 90 - lat) -->
  <g fill="rgba(148, 190, 232, 0.16)" stroke="rgba(186, 218, 252, 0.34)" stroke-width="0.65" stroke-linejoin="round">
    <!-- North America -->
    <path d="M 18 22 L 50 18 L 95 22 L 122 32 L 116 48 L 106 52 L 98 64 L 84 68 L 76 76 L 68 72 L 62 56 L 54 48 L 48 36 L 30 30 Z" />
    <!-- Greenland -->
    <path d="M 126 10 L 154 12 L 150 26 L 136 30 L 124 22 Z" />
    <!-- Iceland -->
    <path d="M 155 24 L 163 24 L 162 28 L 155 28 Z" />
    <!-- South America -->
    <path d="M 102 80 L 122 80 L 144 96 L 140 116 L 124 134 L 114 146 L 108 144 L 106 118 L 98 98 Z" />
    <!-- Europe -->
    <path d="M 171 36 L 184 30 L 194 22 L 210 22 L 218 32 L 214 44 L 198 50 L 186 48 L 174 52 L 170 46 Z" />
    <!-- UK / Ireland -->
    <path d="M 172 32 L 178 32 L 179 40 L 173 40 Z" />
    <!-- Africa -->
    <path d="M 164 56 L 186 52 L 214 58 L 222 72 L 230 82 L 220 104 L 208 124 L 196 124 L 188 106 L 182 90 L 164 82 L 162 68 Z" />
    <!-- Madagascar -->
    <path d="M 225 104 L 230 104 L 228 116 L 224 114 Z" />
    <!-- Asia -->
    <path d="M 214 22 L 260 18 L 312 22 L 342 26 L 336 38 L 316 44 L 308 54 L 298 66 L 284 74 L 278 86 L 268 78 L 258 76 L 252 66 L 236 68 L 224 60 L 214 48 Z" />
    <!-- Japan -->
    <path d="M 314 46 L 322 44 L 324 56 L 316 60 Z" />
    <!-- Maritime SE Asia -->
    <path d="M 278 88 L 296 88 L 304 96 L 284 96 Z" />
    <!-- Australia -->
    <path d="M 294 106 L 318 104 L 334 114 L 332 128 L 316 130 L 296 124 Z" />
    <!-- New Zealand -->
    <path d="M 346 126 L 354 126 L 352 138 L 345 136 Z" />
  </g>
</svg>
`;

interface CityControlRefs {
  city: CityPreset;
  pinBtn: HTMLButtonElement;
  pinName: HTMLElement;
  pinTime: HTMLElement;
  pillBtn: HTMLButtonElement;
  pillName: HTMLElement;
  pillTime: HTMLElement;
}

export class GlobeModal {
  private container: HTMLElement;
  private callbacks: GlobeModalCallbacks;
  private isOpen = false;
  private isRendered = false;
  private lang: Lang = 'ko';
  private selectedId = 'current';
  private hoveredCityId: string | null = null;
  private focusedCityId: string | null = null;
  private titleEl: HTMLElement | null = null;
  private subtitleEl: HTMLElement | null = null;
  private myLocationLabelEl: HTMLElement | null = null;
  private closeLabelEl: HTMLElement | null = null;
  private closeBtnEl: HTMLElement | null = null;
  private pillBarEl: HTMLElement | null = null;
  private cityRefs: CityControlRefs[] = [];

  constructor(container: HTMLElement, callbacks: GlobeModalCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.container.addEventListener('click', (e) => {
      if (e.target === this.container) {
        this.close();
      }
    });
  }

  public get openState(): boolean {
    return this.isOpen;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.isOpen || e.key !== 'Tab') return;
    const focusables = Array.from(
      this.container.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true');
    if (focusables.length === 0) {
      e.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (e.shiftKey) {
      if (!active || active === first || !this.container.contains(active)) {
        e.preventDefault();
        last.focus({ preventScroll: true });
      }
    } else if (!active || active === last || !this.container.contains(active)) {
      e.preventDefault();
      first.focus({ preventScroll: true });
    }
  };

  public open(lang: Lang, selectedId: string): void {
    const wasOpen = this.isOpen;
    this.lang = lang;
    this.selectedId = selectedId;
    this.isOpen = true;
    this.ensureRendered();
    this.syncContent();
    this.container.classList.remove('hidden');
    if (!wasOpen) {
      document.addEventListener('keydown', this.onKeyDown);
    }
    const appHud = document.getElementById('app-hud');
    if (appHud) appHud.setAttribute('inert', '');
    const stage = document.getElementById('main-stage-content');
    if (stage) stage.dataset.blurred = 'true';
    const trigger = document.getElementById('globe-trigger-btn');
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
    this.container.querySelector<HTMLElement>('#globe-close-btn')?.focus({ preventScroll: true });
  }

  public close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    document.removeEventListener('keydown', this.onKeyDown);
    this.container.classList.add('hidden');
    this.hoveredCityId = null;
    this.focusedCityId = null;
    this.syncHighlights();
    const stage = document.getElementById('main-stage-content');
    if (stage) stage.dataset.blurred = 'false';
    const appHud = document.getElementById('app-hud');
    if (appHud) appHud.removeAttribute('inert');
    const trigger = document.getElementById('globe-trigger-btn');
    if (trigger) {
      trigger.setAttribute('aria-expanded', 'false');
      trigger.focus({ preventScroll: true });
    }
    this.callbacks.onClose();
  }

  public update(lang: Lang, selectedId: string): void {
    this.lang = lang;
    this.selectedId = selectedId;
    if (this.isOpen) {
      this.ensureRendered();
      this.syncContent();
    }
  }

  private syncHighlights(): void {
    for (const ref of this.cityRefs) {
      const highlighted =
        ref.city.id === this.hoveredCityId || ref.city.id === this.focusedCityId ? 'true' : 'false';
      ref.pinBtn.dataset.highlighted = highlighted;
      ref.pillBtn.dataset.highlighted = highlighted;
    }
  }

  private ensureRendered(): void {
    if (this.isRendered) return;

    const pack = I18N[this.lang];

    const labelPosMap: Record<string, 'top' | 'bottom' | 'left' | 'right'> = {
      london: 'left',
      paris: 'bottom',
      seoul: 'left',
      tokyo: 'right',
      cairo: 'left',
      dubai: 'right',
    };

    const pinsHtml = WORLD_CITIES.map((city) => {
      const xPct = ((city.lon + 180) / 360) * 100;
      const yPct = ((90 - city.lat) / 180) * 100;
      const labelPos = labelPosMap[city.id] ?? 'top';

      return `
        <button
          type="button"
          class="city-pin-btn"
          data-city-id="${city.id}"
          data-label-pos="${labelPos}"
          data-selected="false"
          data-highlighted="false"
          aria-pressed="false"
          style="left: ${xPct.toFixed(2)}%; top: ${yPct.toFixed(2)}%;"
        >
          <span class="city-pin-ring" aria-hidden="true"></span>
          <span class="city-pin-core" aria-hidden="true"></span>
          <span class="city-pin-label">
            <span class="city-pin-name"></span> <span class="city-pin-time font-mono opacity-75 ml-0.5"></span>
          </span>
        </button>
      `;
    }).join('');

    const pillsHtml = WORLD_CITIES.map((city) => {
      return `
        <button
          type="button"
          class="city-pill-btn"
          data-city-id="${city.id}"
          data-selected="false"
          data-highlighted="false"
          aria-pressed="false"
        >
          <span class="city-pill-left">
            <span class="city-pill-dot" aria-hidden="true"></span>
            <span class="city-pill-name"></span>
          </span>
          <span class="city-pill-time font-mono"></span>
        </button>
      `;
    }).join('');

    this.container.innerHTML = `
      <div class="globe-card w-full max-w-4xl p-5 sm:p-7 flex flex-col gap-4">
        <div class="flex flex-wrap items-start justify-between gap-3 shrink-0">
          <div>
            <h2 id="globe-modal-title" class="text-base sm:text-lg font-semibold tracking-tight text-slate-50"></h2>
            <p id="globe-modal-subtitle" class="mt-0.5 text-xs sm:text-[13px] text-slate-300/80"></p>
          </div>

          <div class="flex items-center gap-2">
            <button
              type="button"
              id="globe-my-location-btn"
              class="obs-trigger-btn inline-flex flex-col items-center justify-center gap-1 px-1 py-1 text-xs font-medium cursor-pointer"
            >
              <span id="globe-my-location-label"></span>
              <span class="obs-trigger-indicator" aria-hidden="true"></span>
            </button>
            <button
              type="button"
              id="globe-close-btn"
              class="obs-trigger-btn inline-flex flex-col items-center justify-center gap-1 px-1 py-1 text-xs font-mono cursor-pointer"
              aria-label="${pack.globeCloseLabel}"
            >
              <span id="globe-close-label"></span>
              <span class="obs-trigger-indicator" aria-hidden="true"></span>
            </button>
          </div>
        </div>

        <div class="relative w-full aspect-[2/1] shrink-0 overflow-hidden bg-slate-950/60">
          ${WORLD_MAP_SVG}
          <div class="absolute inset-0">
            ${pinsHtml}
          </div>
        </div>

        <div id="globe-city-pills" class="city-pill-bar shrink-0" role="group">
          ${pillsHtml}
        </div>
      </div>
    `;

    this.titleEl = this.container.querySelector<HTMLElement>('#globe-modal-title');
    this.subtitleEl = this.container.querySelector<HTMLElement>('#globe-modal-subtitle');
    this.myLocationLabelEl = this.container.querySelector<HTMLElement>('#globe-my-location-label');
    this.closeLabelEl = this.container.querySelector<HTMLElement>('#globe-close-label');
    this.closeBtnEl = this.container.querySelector<HTMLElement>('#globe-close-btn');
    this.pillBarEl = this.container.querySelector<HTMLElement>('#globe-city-pills');

    this.container.querySelector('#globe-close-btn')?.addEventListener('click', () => {
      this.close();
    });

    this.container.querySelector('#globe-my-location-btn')?.addEventListener('click', () => {
      this.callbacks.onSelectMyLocation();
      this.close();
    });

    this.cityRefs = [];
    for (const city of WORLD_CITIES) {
      const pinBtn = this.container.querySelector<HTMLButtonElement>(
        `.city-pin-btn[data-city-id="${city.id}"]`,
      );
      const pillBtn = this.container.querySelector<HTMLButtonElement>(
        `.city-pill-btn[data-city-id="${city.id}"]`,
      );
      if (!pinBtn || !pillBtn) continue;

      const pinName = pinBtn.querySelector<HTMLElement>('.city-pin-name');
      const pinTime = pinBtn.querySelector<HTMLElement>('.city-pin-time');
      const pillName = pillBtn.querySelector<HTMLElement>('.city-pill-name');
      const pillTime = pillBtn.querySelector<HTMLElement>('.city-pill-time');
      if (!pinName || !pinTime || !pillName || !pillTime) continue;

      this.cityRefs.push({
        city,
        pinBtn,
        pinName,
        pinTime,
        pillBtn,
        pillName,
        pillTime,
      });

      const bindCityButton = (btn: HTMLButtonElement) => {
        btn.addEventListener('click', () => {
          this.callbacks.onSelectCity(city);
          this.close();
        });
        btn.addEventListener('mouseenter', () => {
          this.hoveredCityId = city.id;
          this.syncHighlights();
        });
        btn.addEventListener('mouseleave', () => {
          if (this.hoveredCityId === city.id) {
            this.hoveredCityId = null;
            this.syncHighlights();
          }
        });
        btn.addEventListener('focus', () => {
          this.focusedCityId = city.id;
          this.syncHighlights();
        });
        btn.addEventListener('blur', () => {
          if (this.focusedCityId === city.id) {
            this.focusedCityId = null;
            this.syncHighlights();
          }
        });
      };

      bindCityButton(pinBtn);
      bindCityButton(pillBtn);
    }

    this.isRendered = true;
  }

  private syncContent(): void {
    const pack = I18N[this.lang];
    const now = new Date();

    if (this.titleEl) this.titleEl.textContent = pack.globeTitle;
    if (this.subtitleEl) this.subtitleEl.textContent = pack.globeSubtitle;
    if (this.myLocationLabelEl) this.myLocationLabelEl.textContent = pack.globeMyLocation;
    if (this.closeLabelEl) this.closeLabelEl.textContent = pack.globeClose;
    this.closeBtnEl?.setAttribute('aria-label', pack.globeCloseLabel);
    if (this.pillBarEl) this.pillBarEl.setAttribute('aria-label', pack.globeCityListLabel);

    for (const ref of this.cityRefs) {
      const local = getLocalTimeParts(now, ref.city.timeZone);
      const isSelected = this.selectedId === ref.city.id;
      const selectedAttr = isSelected ? 'true' : 'false';
      const label = ref.city.name[this.lang];
      const ariaLabel = `${label} ${local.formattedHM}`;

      ref.pinBtn.dataset.selected = selectedAttr;
      ref.pinBtn.setAttribute('aria-pressed', selectedAttr);
      ref.pinBtn.setAttribute('aria-label', ariaLabel);
      ref.pinName.textContent = label;
      ref.pinTime.textContent = local.formattedHM;

      ref.pillBtn.dataset.selected = selectedAttr;
      ref.pillBtn.setAttribute('aria-pressed', selectedAttr);
      ref.pillBtn.setAttribute('aria-label', ariaLabel);
      ref.pillName.textContent = label;
      ref.pillTime.textContent = local.formattedHM;
    }
  }
}
