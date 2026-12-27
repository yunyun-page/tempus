import './styles/main.css';
import { DEFAULT_CITY, type CityPreset } from './engine/cities';
import {
  getAnchoredKeyframes,
  type SkyKeyframe,
} from './engine/skyPalette';
import { estimateSunAltitudeDeg } from './engine/solar';
import { FrameInputCache } from './engine/frameCache';
import {
  fetchLiveWeather,
  getCachedWeather,
  locationFromCity,
  queryGeolocationPermissionState,
  requestPreciseGeolocation,
  reverseGeocode,
  runLocationDetection,
  sliceUpcomingHours,
  watchGeolocationPermission,
  type LocationInfo,
  type WeatherSnapshot,
} from './engine/weatherService';
import { resolveEffectiveWeather } from './engine/effectiveWeather';
import { summarizePrecipNowcast, type PrecipNowcastSummary } from './engine/precipNowcast';
import {
  findCityById,
  loadPersistedCityId,
  loadPersistedWeather,
  savePersistedCityId,
  savePersistedWeather,
} from './engine/statePersistence';
import { SkyCanvasEngine } from './engine/skyCanvas';
import type { GlobeModal } from './ui/globeModal';
import { DynamicBrandLogo } from './ui/dynamicLogo';
import { HudController } from './ui/hud';
import type { WeatherTestPanel, WeatherOverride } from './ui/weatherTestPanel';
import { I18N, type Lang } from './ui/i18n';
import { isChromeFocusTarget, syncChromeInertState } from './ui/chromeVisibility';
import { announceStatus } from './ui/liveRegion';
import { activateAsyncFontStylesheets } from './utils/asyncFonts';
import { consumeJustUpdatedFlag, startAutoUpdate } from './utils/autoUpdate';
import {
  STORAGE_MOTION_KEY,
  computeEffectiveReducedMotion,
  cycleMotionMode,
  getInitialMotionMode,
  subscribeMediaQuery,
  type MotionMode,
} from './utils/motionPreference';
import { createFrameScheduler, type FrameScheduler } from './utils/frameScheduler';
import { createIdleAutoHide } from './utils/idleAutoHide';
import { startVisibilityPoller } from './utils/visibilityPoller';
import { createQualityMonitor, pickInitialQualityTier } from './utils/qualityTier';
import { parseUrlState, replaceUrlState } from './utils/urlState';

const STORAGE_LANG_KEY = 'tempus_lang_v1';
const STORAGE_AUTOHIDE_KEY = 'tempus_autohide_v1';
const STORAGE_LOW_LIGHT_KEY = 'tempus_lowlight_v1';

type LowLightMode = 'auto' | 'on' | 'off';
const WEATHER_REFRESH_MS = 15 * 60 * 1000;

interface AppState {
  lang: Lang;
  location: LocationInfo;
  weather: WeatherSnapshot | null;
  weatherCached: boolean;
  weatherFailed: boolean;
  weatherOverride: WeatherOverride | null;
  keyframes: SkyKeyframe[];
}

function computeNowcast(weather: WeatherSnapshot | null, nowMs: number): PrecipNowcastSummary | null {
  const slots = weather?.nowcast15;
  if (!weather || !slots || slots.length === 0) return null;
  const elapsedMin = (nowMs - weather.fetchedAt.getTime()) / 60_000;
  return summarizePrecipNowcast(
    slots.map((slot) => ({
      offsetMin: slot.offsetMin - elapsedMin,
      precipitationMm: slot.precipitationMm,
    })),
  );
}

function getInitialLowLightMode(): LowLightMode {
  try {
    const saved = localStorage.getItem(STORAGE_LOW_LIGHT_KEY);
    if (saved === 'auto' || saved === 'on' || saved === 'off') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'auto';
}

function getInitialAutoHideEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_AUTOHIDE_KEY) !== 'false';
  } catch {
    return true;
  }
}

function getInitialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_LANG_KEY);
    if (saved === 'ko' || saved === 'en') return saved;
  } catch {
    // Ignore storage errors
  }
  return (navigator.language || '').toLowerCase().startsWith('ko') ? 'ko' : 'en';
}

function bootstrap(): void {
  const canvasEl = document.getElementById('sky-canvas') as HTMLCanvasElement | null;
  const hubBrandLink = document.querySelector<HTMLElement>('.hub-brand-link');
  const langSwitcherGroup = document.getElementById('lang-switcher-group');
  const globeModalEl = document.getElementById('globe-modal');
  const globeTriggerBtn = document.getElementById('globe-trigger-btn');
  const testPanelEl = document.getElementById('weather-test-panel');
  const testToggleBtn = document.getElementById('weather-test-toggle');
  const zenToggleBtn = document.getElementById('zen-toggle-btn');
  const fullscreenToggleBtn = document.getElementById('fullscreen-toggle-btn');
  const brandEl = document.getElementById('app-brand');
  const headerControlsEl = document.getElementById('app-header-controls');
  const footerEl = document.getElementById('app-footer');
  const manualRestoreBtn = document.getElementById('manual-restore-btn') as HTMLButtonElement | null;
  const manualHintEl = document.getElementById('manual-hide-hint');
  const manualHintLabelEl = document.getElementById('manual-hide-hint-label');
  const updateToastEl = document.getElementById('app-update-toast');
  const updateToastLabelEl = document.getElementById('app-update-toast-label');
  const shareBtn = document.getElementById('share-btn');
  const shareCopiedLabelEl = document.getElementById('share-copied-label');
  const dataSourceEl = document.getElementById('hud-data-source');
  const autohideToggleBtn = document.getElementById('autohide-toggle-btn');
  const autohideBadgeEl = document.getElementById('autohide-badge');
  const lowlightToggleBtn = document.getElementById('lowlight-toggle-btn');
  const lowlightDimEl = document.getElementById('lowlight-dim');
  const motionToggleBtn = document.getElementById('motion-toggle-btn');
  const lowLightMq = window.matchMedia('(prefers-color-scheme: dark)');
  const reducedMotionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
  let autoHideEnabled = getInitialAutoHideEnabled();
  let lowLightMode: LowLightMode = getInitialLowLightMode();
  let lowLightActive = false;
  let motionMode: MotionMode = getInitialMotionMode();
  let effectiveReducedMotion = computeEffectiveReducedMotion(
    motionMode,
    reducedMotionMq.matches,
  );
  let lastDimTone = '';

  if (!canvasEl || !globeModalEl || !globeTriggerBtn || !testPanelEl || !testToggleBtn) {
    return;
  }

  const urlState = parseUrlState(window.location.search);
  const initialCityId = urlState.city ?? loadPersistedCityId();
  const initialCity = initialCityId ? findCityById(initialCityId) : null;
  const state: AppState = {
    lang: urlState.lang ?? getInitialLang(),
    location: initialCity
      ? locationFromCity(initialCity)
      : locationFromCity(DEFAULT_CITY, { source: 'default', isCurrentLocation: true }),
    weather: null,
    weatherCached: false,
    weatherFailed: false,
    weatherOverride: null,
    keyframes: getAnchoredKeyframes(),
  };

  // Instant first paint from the last persisted snapshot (offline-friendly);
  // a live fetch still runs in the background and replaces it.
  const persistedWeather = loadPersistedWeather(state.location.lat, state.location.lon);
  if (persistedWeather) {
    state.weather = persistedWeather.snapshot;
    state.weatherCached = true;
    if (persistedWeather.snapshot.timeZone) {
      state.location.timeZone = persistedWeather.snapshot.timeZone;
    }
    state.keyframes = getAnchoredKeyframes(
      persistedWeather.snapshot.sunriseHour,
      persistedWeather.snapshot.sunsetHour,
    );
  }

  const deviceSignals = {
    coarsePointer:
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches,
    hardwareConcurrency: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : undefined,
    deviceMemoryGb:
      typeof navigator !== 'undefined'
        ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
        : undefined,
    reducedMotion: effectiveReducedMotion,
  };
  const baseQualityTier = pickInitialQualityTier(deviceSignals);
  const qualityMonitor = createQualityMonitor({ initialTier: baseQualityTier });

  const canvasEngine = new SkyCanvasEngine(canvasEl, {
    reducedMotion: effectiveReducedMotion,
    qualityTier: qualityMonitor.tier,
  });
  let forecastPreviewHour: number | null = null;
  const hud = new HudController({
    onSelectForecastHour: (hour) => {
      forecastPreviewHour = hour;
      markHudDirty();
    },
  });
  const brandLogo = new DynamicBrandLogo(document.getElementById('tempus-brand-logo'));

  // Smooth sky hour transition when switching cities on the Globe map
  const frameCache = new FrameInputCache();
  let displayHourFloat = frameCache.getLocalTimeParts(new Date(), state.location.timeZone).hourFloat;
  let hudDirty = true;
  let scheduler: FrameScheduler | null = null;
  const markHudDirty = () => {
    hudDirty = true;
    scheduler?.requestUpdate();
  };

  // Latest phase/condition labels for the share sheet text.
  let sharePhaseName = '';
  let shareConditionLabel = '';

  const getEffectiveWeather = () =>
    resolveEffectiveWeather(state.weather, state.weatherOverride);

  let weatherRequestId = 0;

  async function syncWeatherForCurrentLocation(options?: {
    forceRefresh?: boolean;
  }): Promise<void> {
    const reqId = ++weatherRequestId;
    try {
      const snapshot = await fetchLiveWeather(
        state.location.lat,
        state.location.lon,
        state.location.timeZone,
        options,
      );
      if (reqId !== weatherRequestId) return;
      state.weather = snapshot;
      state.weatherCached = false;
      if (snapshot.timeZone) {
        state.location.timeZone = snapshot.timeZone;
      }
      state.keyframes = getAnchoredKeyframes(snapshot.sunriseHour, snapshot.sunsetHour);
      state.weatherFailed = false;
      savePersistedWeather(state.location.lat, state.location.lon, snapshot);
      markHudDirty();
    } catch {
      if (reqId !== weatherRequestId) return;
      // Keep last known weather; surface the failure only when nothing is loaded yet.
      state.weatherFailed = true;
      markHudDirty();
    }
  }

  let locationRequestId = 0;
  let preciseInFlight = false;
  let cancelPendingLocationGraceTimer: (() => void) | null = null;

  function cancelPendingGraceTimer(): void {
    cancelPendingLocationGraceTimer?.();
    cancelPendingLocationGraceTimer = null;
  }

  function enrichLocationNameInBackground(reqId: number, targetLocation: LocationInfo): void {
    if (targetLocation.source === 'default') return;

    void reverseGeocode(targetLocation.lat, targetLocation.lon, state.lang).then((geo) => {
      if (!geo) return;
      if (reqId !== locationRequestId) return;
      if (state.location !== targetLocation) return;
      if (targetLocation.source === 'ip' && state.location.source === 'gps') return;
      if (!state.location.isCurrentLocation) return;

      state.location.name = geo.name;
      state.location.country = geo.country;
      markHudDirty();
    });
  }

  async function applyDetectedLocation(nextLocation: LocationInfo, reqId: number): Promise<void> {
    state.location = nextLocation;
    forecastPreviewHour = null;
    markHudDirty();
    const weatherPromise = syncWeatherForCurrentLocation();
    enrichLocationNameInBackground(reqId, nextLocation);
    await weatherPromise;
    globeModal?.update(state.lang, state.location.id);
  }

  async function selectMyLocation(options?: { skipIpFallback?: boolean }): Promise<void> {
    const reqId = ++locationRequestId;
    cancelPendingGraceTimer();

    const shouldAllowIpFallback = !options?.skipIpFallback && state.location.source !== 'gps';

    preciseInFlight = true;
    await runLocationDetection({
      shouldAllowIpFallback,
      isStale: () => reqId !== locationRequestId,
      onCancelRegister: (cancel) => {
        cancelPendingLocationGraceTimer = cancel;
      },
      requestGps: async () => {
        try {
          return await requestPreciseGeolocation();
        } finally {
          preciseInFlight = false;
        }
      },
      onIpLocation: async (ipLoc) => {
        if (reqId !== locationRequestId || state.location.source === 'gps') return;
        await applyDetectedLocation(ipLoc, reqId);
      },
      onGpsLocation: async (gpsLoc) => {
        if (reqId !== locationRequestId) return;
        await applyDetectedLocation(gpsLoc, reqId);
      },
    });
  }

  async function selectCity(city: CityPreset): Promise<void> {
    ++locationRequestId;
    cancelPendingGraceTimer();
    state.location = locationFromCity(city);
    forecastPreviewHour = null;
    savePersistedCityId(city.id);
    replaceUrlState({ city: city.id });
    const cached = getCachedWeather(city.lat, city.lon);
    if (cached) {
      ++weatherRequestId;
      state.weather = cached;
      state.weatherCached = false;
      if (cached.timeZone) {
        state.location.timeZone = cached.timeZone;
      }
      state.keyframes = getAnchoredKeyframes(cached.sunriseHour, cached.sunsetHour);
      state.weatherFailed = false;
      savePersistedWeather(city.lat, city.lon, cached);
      markHudDirty();
      globeModal?.update(state.lang, state.location.id);
      return;
    }
    state.weather = null;
    state.weatherCached = false;
    state.weatherFailed = false;
    markHudDirty();
    await syncWeatherForCurrentLocation();
    globeModal?.update(state.lang, state.location.id);
  }

  // Globe modal and weather test panel are interaction-only; keep them out of
  // the initial bundle and load them on first use.
  let globeModal: GlobeModal | null = null;
  let globeModalPromise: Promise<GlobeModal> | null = null;
  const ensureGlobeModal = (): Promise<GlobeModal> => {
    if (globeModal) return Promise.resolve(globeModal);
    if (!globeModalPromise) {
      globeModalPromise = import('./ui/globeModal')
        .then(({ GlobeModal }) => {
          globeModal = new GlobeModal(globeModalEl, {
            onSelectCity: (city) => {
              void selectCity(city);
            },
            onSelectMyLocation: () => {
              savePersistedCityId(null);
              replaceUrlState({ city: null });
              void selectMyLocation();
            },
            onClose: () => {
              markHudDirty();
              scheduler?.setPaused(false);
              scheduleIdle();
            },
          });
          return globeModal;
        })
        .catch((err) => {
          globeModalPromise = null;
          throw err;
        });
    }
    return globeModalPromise;
  };

  let testPanel: WeatherTestPanel | null = null;
  let testPanelPromise: Promise<WeatherTestPanel> | null = null;
  const ensureTestPanel = (): Promise<WeatherTestPanel> => {
    if (testPanel) return Promise.resolve(testPanel);
    if (!testPanelPromise) {
      testPanelPromise = import('./ui/weatherTestPanel')
        .then(({ WeatherTestPanel }) => {
          const panel = new WeatherTestPanel(testPanelEl, testToggleBtn, {
            onChangeOverride: (override) => {
              state.weatherOverride = override;
              markHudDirty();
            },
            onTriggerLightning: () => {
              if (!effectiveReducedMotion) {
                canvasEngine.triggerLightning();
              }
            },
          });
          testPanel = panel;
          panel.update(state.lang, state.weatherOverride);
          return panel;
        })
        .catch((err) => {
          testPanelPromise = null;
          throw err;
        });
    }
    return testPanelPromise;
  };

  // UI Event Bindings
  globeTriggerBtn.addEventListener('click', () => {
    if (globeModal?.openState) {
      globeModal.close();
      return;
    }
    testPanel?.toggle(false);
    scheduler?.setPaused(true);
    void ensureGlobeModal()
      .then((modal) => {
        modal.open(state.lang, state.location.id);
      })
      .catch(() => {
        scheduler?.setPaused(false);
      });
  });

  const onTestToggleFirstClick = () => {
    testToggleBtn.removeEventListener('click', onTestToggleFirstClick);
    void ensureTestPanel()
      .then((panel) => {
        panel.toggle();
      })
      .catch(() => {});
  };
  testToggleBtn.addEventListener('click', onTestToggleFirstClick);

  const IDLE_HIDE_MS = 5000;
  const IDLE_HIDE_SECONDS = IDLE_HIDE_MS / 1000;
  let lastAutoHideLabel = '';

  const updateAutoHideLabel = (lang: Lang = state.lang) => {
    if (!autohideToggleBtn) return;
    const pack = I18N[lang];
    const badgeText = autohideBadgeEl?.textContent?.trim() || `${IDLE_HIDE_SECONDS}s`;
    const autoLabel = autoHideEnabled
      ? `${pack.autohideOnLabel} ${badgeText}`
      : pack.autohideOffLabel;
    if (autoLabel === lastAutoHideLabel) return;
    lastAutoHideLabel = autoLabel;
    autohideToggleBtn.setAttribute('aria-label', autoLabel);
    autohideToggleBtn.setAttribute('title', autoLabel);
  };

  const applyChromeLabels = (lang: Lang) => {
    const pack = I18N[lang];
    hubBrandLink?.setAttribute('aria-label', pack.hubLinkLabel);
    langSwitcherGroup?.setAttribute('aria-label', pack.languageGroupLabel);
    zenToggleBtn?.setAttribute('aria-label', pack.zenToggleLabel);
    zenToggleBtn?.setAttribute('title', pack.zenToggleLabel);
    fullscreenToggleBtn?.setAttribute('aria-label', pack.fullscreenToggleLabel);
    fullscreenToggleBtn?.setAttribute('title', pack.fullscreenToggleLabel);
    shareBtn?.setAttribute('aria-label', pack.shareLabel);
    shareBtn?.setAttribute('title', pack.shareLabel);
    updateAutoHideLabel(lang);
    if (lowlightToggleBtn) {
      const lowLabel =
        lowLightMode === 'auto'
          ? pack.lowlightAutoLabel
          : lowLightMode === 'on'
            ? pack.lowlightOnLabel
            : pack.lowlightOffLabel;
      lowlightToggleBtn.setAttribute('aria-label', lowLabel);
      lowlightToggleBtn.setAttribute('title', lowLabel);
    }
    if (motionToggleBtn) {
      const motionLabel =
        motionMode === 'auto'
          ? pack.motionAutoLabel
          : motionMode === 'reduced'
            ? pack.motionReducedLabel
            : pack.motionFullLabel;
      motionToggleBtn.setAttribute('aria-label', motionLabel);
      motionToggleBtn.setAttribute('title', motionLabel);
    }
    if (shareCopiedLabelEl) shareCopiedLabelEl.textContent = pack.shareCopiedLabel;
    if (manualHintLabelEl) manualHintLabelEl.textContent = pack.manualHideHintLabel;
    if (manualRestoreBtn) manualRestoreBtn.textContent = pack.manualRestoreLabel;
    if (updateToastLabelEl) updateToastLabelEl.textContent = pack.appUpdatedToastLabel;
    dataSourceEl?.setAttribute('title', pack.dataSourceLabel);
  };
  applyChromeLabels(state.lang);

  const setLang = (next: Lang) => {
    if (state.lang === next) return;
    state.lang = next;
    try {
      localStorage.setItem(STORAGE_LANG_KEY, next);
    } catch {
      // Ignore storage errors
    }
    replaceUrlState({ lang: next });
    applyChromeLabels(state.lang);
    globeModal?.update(state.lang, state.location.id);
    testPanel?.update(state.lang, state.weatherOverride);
    if (state.location.source !== 'default') {
      enrichLocationNameInBackground(locationRequestId, state.location);
    }
    markHudDirty();
  };

  document.getElementById('lang-ko-btn')?.addEventListener('click', () => setLang('ko'));
  document.getElementById('lang-en-btn')?.addEventListener('click', () => setLang('en'));

  // Wallpaper chrome controls: manual hide (button / double-click / Escape) and
  // 5s idle auto-hide, plus fullscreen. Keyboard input wakes idle chrome and
  // focus inside chrome suspends hiding. All timers/listeners are torn down on pagehide.
  const MANUAL_HINT_MS = 2000;
  let manualHidden = false;
  let manualHintTimer: number | undefined;
  const chromeCleanups: Array<() => void> = [];
  const chromeElements = {
    brandEl,
    headerControlsEl,
    footerEl,
    manualRestoreBtn,
  };

  const syncChromeInert = () => {
    syncChromeInertState(chromeElements, {
      idleHidden: document.body.dataset.idleHidden === 'true',
      manualHidden,
    });
  };
  syncChromeInert();

  const panelIsOpen = () => !testPanelEl.classList.contains('hidden');

  const focusInChrome = () => isChromeFocusTarget(document.activeElement);

  const setAutoHideBadge = (seconds: number) => {
    if (!autohideBadgeEl) return;
    const text = `${seconds}s`;
    if (autohideBadgeEl.textContent !== text) {
      autohideBadgeEl.textContent = text;
      if (autoHideEnabled) {
        updateAutoHideLabel();
      }
    }
  };

  const idleAutoHide = createIdleAutoHide({
    idleHideMs: IDLE_HIDE_MS,
    isEnabled: () => autoHideEnabled,
    isManualHidden: () => manualHidden,
    isPanelOpen: panelIsOpen,
    // #5: suspend idle hiding while the globe modal is open or focus is inside chrome.
    isSuspended: () => Boolean(globeModal?.openState) || focusInChrome(),
    onIdleHiddenChange: (hidden) => {
      document.body.dataset.idleHidden = String(hidden);
      syncChromeInert();
      if (hidden) {
        // No residual cursor refraction/interaction while the cursor is hidden.
        canvasEngine.clearPointer();
      }
    },
    onBadgeChange: setAutoHideBadge,
  });

  const clearIdleTimers = () => {
    idleAutoHide.clear();
  };

  const scheduleIdle = () => {
    idleAutoHide.schedule();
  };

  const isOverChromeTarget = (e?: Event): boolean => {
    const t = e?.target as HTMLElement | null | undefined;
    return typeof t?.closest === 'function'
      ? Boolean(t.closest('#app-header, #app-footer'))
      : false;
  };

  const hoveredChrome = new Set<HTMLElement>();
  for (const id of ['app-header', 'app-footer']) {
    const el = document.getElementById(id);
    if (!el) continue;
    const onChromeEnter = () => {
      hoveredChrome.add(el);
      idleAutoHide.setOverChrome(true);
    };
    const onChromeLeave = () => {
      hoveredChrome.delete(el);
      idleAutoHide.setOverChrome(hoveredChrome.size > 0);
    };
    el.addEventListener('pointerenter', onChromeEnter);
    el.addEventListener('pointerleave', onChromeLeave);
    chromeCleanups.push(() => {
      el.removeEventListener('pointerenter', onChromeEnter);
      el.removeEventListener('pointerleave', onChromeLeave);
    });
  }

  const noteActivity = (e?: Event) => {
    if (e) {
      // #5: keyboard/focus-in activity wakes idle chrome but must not change pointer hover state.
      if (e.type === 'keydown' || e.type === 'focusin') {
        idleAutoHide.noteActivity();
      } else {
        const over = isOverChromeTarget(e);
        if (!over) hoveredChrome.clear();
        idleAutoHide.noteActivity({ overChrome: over });
      }
    } else {
      idleAutoHide.noteActivity();
    }
  };

  const setManualHidden = (
    next: boolean,
    options?: { keyboardActivated?: boolean; restoreFocus?: boolean },
  ) => {
    const activeEl = document.activeElement as HTMLElement | null;
    const wasKeyboardFocused =
      Boolean(options?.keyboardActivated) ||
      Boolean(activeEl && typeof activeEl.matches === 'function' && activeEl.matches(':focus-visible'));

    manualHidden = next;
    document.body.dataset.manualHidden = String(next);
    zenToggleBtn?.setAttribute('aria-pressed', String(next));
    if (zenToggleBtn) zenToggleBtn.dataset.active = String(next);
    clearIdleTimers();
    if (next) {
      idleAutoHide.resetIdleHidden();
      testPanel?.toggle(false);
      syncChromeInert();
      if (wasKeyboardFocused && manualRestoreBtn) {
        manualRestoreBtn.focus({ preventScroll: true });
      } else if (activeEl && isChromeFocusTarget(activeEl) && typeof activeEl.blur === 'function') {
        activeEl.blur();
      }
      manualHintEl?.classList.add('manual-hint-visible');
      window.clearTimeout(manualHintTimer);
      manualHintTimer = window.setTimeout(() => {
        manualHintEl?.classList.remove('manual-hint-visible');
      }, MANUAL_HINT_MS);
    } else {
      syncChromeInert();
      manualHintEl?.classList.remove('manual-hint-visible');
      window.clearTimeout(manualHintTimer);
      if (options?.restoreFocus && zenToggleBtn) {
        zenToggleBtn.focus({ preventScroll: true });
      }
      scheduleIdle();
    }
  };

  const onZenToggleClick = (e: MouseEvent) =>
    setManualHidden(!manualHidden, { keyboardActivated: e.detail === 0 });
  zenToggleBtn?.addEventListener('click', onZenToggleClick);
  chromeCleanups.push(() => zenToggleBtn?.removeEventListener('click', onZenToggleClick));

  const onManualRestoreClick = () => setManualHidden(false, { restoreFocus: true });
  manualRestoreBtn?.addEventListener('click', onManualRestoreClick);
  chromeCleanups.push(() =>
    manualRestoreBtn?.removeEventListener('click', onManualRestoreClick),
  );

  const onDblClick = (e: MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (
      typeof target?.closest === 'function' &&
      target.closest('button, a, #globe-modal, #weather-test-panel, header, footer')
    ) {
      return;
    }
    if (globeModal?.openState) return;
    setManualHidden(!manualHidden);
  };
  window.addEventListener('dblclick', onDblClick);
  chromeCleanups.push(() => window.removeEventListener('dblclick', onDblClick));

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen().catch(() => {});
    }
  };
  fullscreenToggleBtn?.addEventListener('click', toggleFullscreen);
  chromeCleanups.push(() =>
    fullscreenToggleBtn?.removeEventListener('click', toggleFullscreen),
  );
  const onFullscreenChange = () => {
    const on = Boolean(document.fullscreenElement);
    if (fullscreenToggleBtn) {
      fullscreenToggleBtn.dataset.active = String(on);
      fullscreenToggleBtn.setAttribute('aria-pressed', String(on));
    }
  };
  document.addEventListener('fullscreenchange', onFullscreenChange);
  chromeCleanups.push(() =>
    document.removeEventListener('fullscreenchange', onFullscreenChange),
  );

  // Auto-hide preference: persisted, and the 5s idle timer only runs
  // while enabled (turning it off cancels the timer and un-hides chrome).
  const applyAutoHideState = () => {
    if (!autohideToggleBtn) return;
    autohideToggleBtn.dataset.active = String(autoHideEnabled);
    autohideToggleBtn.setAttribute('aria-pressed', String(autoHideEnabled));
    updateAutoHideLabel();
  };
  const onAutoHideToggle = () => {
    autoHideEnabled = !autoHideEnabled;
    try {
      localStorage.setItem(STORAGE_AUTOHIDE_KEY, String(autoHideEnabled));
    } catch {
      // Ignore storage errors; the in-memory state still applies.
    }
    applyAutoHideState();
    if (!autoHideEnabled) {
      clearIdleTimers();
      idleAutoHide.resetIdleHidden();
    } else {
      scheduleIdle();
    }
  };
  autohideToggleBtn?.addEventListener('click', onAutoHideToggle);
  chromeCleanups.push(() =>
    autohideToggleBtn?.removeEventListener('click', onAutoHideToggle),
  );
  applyAutoHideState();

  // Low-light: auto (follows OS dark mode) -> on -> off, persisted.
  const applyLowLight = () => {
    lowLightActive =
      lowLightMode === 'on' || (lowLightMode === 'auto' && lowLightMq.matches);
    document.documentElement.dataset.lowLight = String(lowLightActive);
    markHudDirty();
    if (lowlightToggleBtn) {
      lowlightToggleBtn.dataset.mode = lowLightMode;
      lowlightToggleBtn.setAttribute('aria-pressed', String(lowLightActive));
      const pack = I18N[state.lang];
      const label =
        lowLightMode === 'auto'
          ? pack.lowlightAutoLabel
          : lowLightMode === 'on'
            ? pack.lowlightOnLabel
            : pack.lowlightOffLabel;
      lowlightToggleBtn.setAttribute('aria-label', label);
      lowlightToggleBtn.setAttribute('title', label);
    }
  };
  const onLowLightToggle = () => {
    lowLightMode = lowLightMode === 'auto' ? 'on' : lowLightMode === 'on' ? 'off' : 'auto';
    try {
      localStorage.setItem(STORAGE_LOW_LIGHT_KEY, lowLightMode);
    } catch {
      // Ignore storage errors; the in-memory state still applies.
    }
    applyLowLight();
  };
  lowlightToggleBtn?.addEventListener('click', onLowLightToggle);
  chromeCleanups.push(() =>
    lowlightToggleBtn?.removeEventListener('click', onLowLightToggle),
  );
  const onLowLightSystemChange = () => {
    if (lowLightMode === 'auto') applyLowLight();
  };
  chromeCleanups.push(subscribeMediaQuery(lowLightMq, onLowLightSystemChange));
  applyLowLight();

  // Motion: auto (follows OS prefers-reduced-motion) -> reduced -> full, persisted.
  const applyMotionMode = () => {
    effectiveReducedMotion = computeEffectiveReducedMotion(
      motionMode,
      reducedMotionMq.matches,
    );
    document.documentElement.dataset.reducedMotion = String(effectiveReducedMotion);
    canvasEngine.setReducedMotion(effectiveReducedMotion);
    if (qualityMonitor.setTier(effectiveReducedMotion ? 'low' : baseQualityTier)) {
      canvasEngine.setQualityTier(qualityMonitor.tier);
    }
    markHudDirty();
    if (motionToggleBtn) {
      motionToggleBtn.dataset.mode = motionMode;
      motionToggleBtn.setAttribute('aria-pressed', String(effectiveReducedMotion));
      const pack = I18N[state.lang];
      const label =
        motionMode === 'auto'
          ? pack.motionAutoLabel
          : motionMode === 'reduced'
            ? pack.motionReducedLabel
            : pack.motionFullLabel;
      motionToggleBtn.setAttribute('aria-label', label);
      motionToggleBtn.setAttribute('title', label);
    }
  };
  const onMotionToggle = () => {
    motionMode = cycleMotionMode(motionMode);
    try {
      localStorage.setItem(STORAGE_MOTION_KEY, motionMode);
    } catch {
      // Ignore storage errors; the in-memory state still applies.
    }
    applyMotionMode();
  };
  motionToggleBtn?.addEventListener('click', onMotionToggle);
  chromeCleanups.push(() =>
    motionToggleBtn?.removeEventListener('click', onMotionToggle),
  );
  const onReducedMotionSystemChange = () => {
    if (motionMode === 'auto') applyMotionMode();
  };
  chromeCleanups.push(subscribeMediaQuery(reducedMotionMq, onReducedMotionSystemChange));
  applyMotionMode();

  // Share: OS share sheet on touch devices with Web Share API, otherwise
  // copy the site URL with a brief check + label feedback on the button.
  let shareFeedbackTimer: number | undefined;
  const copySiteLink = async () => {
    if (!navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(window.location.origin);
    } catch {
      return;
    }
    if (shareBtn) shareBtn.dataset.copied = 'true';
    announceStatus(I18N[state.lang].shareCopiedLabel, { force: true });
    window.clearTimeout(shareFeedbackTimer);
    shareFeedbackTimer = window.setTimeout(() => {
      if (shareBtn) delete shareBtn.dataset.copied;
    }, 1500);
  };
  const onShareClick = async () => {
    const isTouchDevice =
      window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window;
    if (isTouchDevice && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'TEMPUS',
          text: I18N[state.lang].shareText(sharePhaseName, shareConditionLabel),
          url: window.location.origin,
        });
        return;
      } catch (err) {
        // User dismissed the sheet: stay silent instead of copying.
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    void copySiteLink();
  };
  shareBtn?.addEventListener('click', onShareClick);
  chromeCleanups.push(() => {
    shareBtn?.removeEventListener('click', onShareClick);
    window.clearTimeout(shareFeedbackTimer);
  });

  const onIdleActivity = (e: Event) => noteActivity(e);
  const activityEvents: Array<[string, AddEventListenerOptions]> = [
    ['wheel', { passive: true }],
    ['touchstart', { passive: true }],
    ['keydown', { capture: true }],
    ['focusin', { capture: true }],
  ];
  for (const [type, opts] of activityEvents) {
    window.addEventListener(type, onIdleActivity, opts);
    chromeCleanups.push(() => window.removeEventListener(type, onIdleActivity, opts));
  }

  const onFocusOut = (e: FocusEvent) => {
    if (isChromeFocusTarget(e.relatedTarget)) {
      clearIdleTimers();
      setAutoHideBadge(IDLE_HIDE_SECONDS);
      return;
    }
    queueMicrotask(() => {
      scheduleIdle();
    });
  };
  window.addEventListener('focusout', onFocusOut);
  chromeCleanups.push(() => window.removeEventListener('focusout', onFocusOut));

  // Opening the weather panel suspends idle hiding; closing resumes it.
  const panelObserver = new MutationObserver(() => {
    if (panelIsOpen()) {
      clearIdleTimers();
    } else {
      scheduleIdle();
    }
  });
  if (testPanelEl) {
    panelObserver.observe(testPanelEl, { attributes: true, attributeFilter: ['class'] });
  }
  chromeCleanups.push(() => panelObserver.disconnect());

  scheduleIdle();

  if (consumeJustUpdatedFlag() && updateToastEl) {
    updateToastEl.classList.add('update-toast-visible');
    const updateToastTimer = window.setTimeout(() => {
      updateToastEl.classList.remove('update-toast-visible');
    }, 4000);
    chromeCleanups.push(() => window.clearTimeout(updateToastTimer));
  }

  if (import.meta.env.PROD && typeof __APP_BUILD_ID__ === 'string') {
    chromeCleanups.push(
      startAutoUpdate({
        currentBuildId: __APP_BUILD_ID__,
      }),
    );
  }

  const onPointerMove = (e: PointerEvent) => {
    noteActivity();
    if (effectiveReducedMotion) return;
    // Cursor physics/refraction only track fine pointers (mouse/pen);
    // touch movement never feeds the effects.
    if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
      canvasEngine.setPointer(e.clientX, e.clientY, true);
    }
  };
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  chromeCleanups.push(() => window.removeEventListener('pointermove', onPointerMove));

  const onPointerLeave = () => {
    canvasEngine.clearPointer();
  };
  window.addEventListener('pointerleave', onPointerLeave);
  chromeCleanups.push(() => window.removeEventListener('pointerleave', onPointerLeave));

  // Click / tap sky during thunderstorm triggers a lightning bolt above that X
  const onPointerDown = (e: PointerEvent) => {
    noteActivity(e);
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, #globe-modal, #weather-test-panel, header, footer')) {
      return;
    }
    const eff = getEffectiveWeather();
    if (!effectiveReducedMotion && eff.condition === 'thunderstorm') {
      canvasEngine.triggerLightning(e.clientX);
    }
  };
  window.addEventListener('pointerdown', onPointerDown);
  chromeCleanups.push(() => window.removeEventListener('pointerdown', onPointerDown));

  // Escape closes globe modal first, weather test panel second, and exits
  // manual hide mode (returning focus to #zen-toggle-btn) when both are closed.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    const target = e.target as HTMLElement | null;
    if (typeof target?.closest === 'function' && target.closest('input, textarea, [contenteditable]')) {
      return;
    }
    if (globeModal?.openState) {
      globeModal.close();
      return;
    }
    if (panelIsOpen()) {
      testPanel?.toggle(false);
      return;
    }
    if (manualHidden) {
      setManualHidden(false, { restoreFocus: true });
    }
  };
  window.addEventListener('keydown', onKeyDown);
  chromeCleanups.push(() => window.removeEventListener('keydown', onKeyDown));

  // Main Animation & Real-Time Loop
  let lastHudSec = -1;
  let wasTransitioning = false;

  const frame = (rawDt: number) => {
    if (globeModal?.openState) return;
    const now = new Date();
    const timeParts = frameCache.getLocalTimeParts(now, state.location.timeZone);

    // Smoothly interpolate displayHourFloat toward the target hour
    // (real time, a tick preview, a test-panel time override, or a city
    // switch on the Globe map). In static/reduced-motion mode, snap directly
    // to avoid multi-frame interpolation and HUD churn.
    const overrideHour = state.weatherOverride?.timeHour ?? forecastPreviewHour ?? undefined;
    const previewActive = overrideHour !== undefined;
    const targetHourFloat = overrideHour ?? timeParts.hourFloat;
    let diff = targetHourFloat - displayHourFloat;
    if (diff > 12) diff -= 24;
    if (diff < -12) diff += 24;
    if (effectiveReducedMotion || canvasEngine.failed) {
      displayHourFloat = targetHourFloat;
      diff = 0;
    } else if (Math.abs(diff) > 0.0005) {
      displayHourFloat = (displayHourFloat + diff * Math.min(1, rawDt * 4.5) + 24) % 24;
    } else {
      displayHourFloat = targetHourFloat;
    }

    const eff = getEffectiveWeather();
    const solarPos = frameCache.getSolarPosition(now, state.location.lat, state.location.lon);
    const solarElev = solarPos.elevationDeg;
    const sky = frameCache.interpolateSky(
      displayHourFloat,
      state.keyframes,
      eff.condition,
      eff.intensity,
      eff.cloudCover,
    );

    sharePhaseName = sky.phaseName[state.lang];
    shareConditionLabel =
      state.weather && state.weatherOverride === null
        ? state.weather.label[state.lang]
        : I18N[state.lang].conditions[eff.condition];

    // Sun altitude the shader shades with: preview-aware while ticking.
    const shaderSunAltitude =
      previewActive
        ? estimateSunAltitudeDeg(
            displayHourFloat,
            state.weather?.sunriseHour ?? 6.78,
            state.weather?.sunsetHour ?? 18.37,
          )
        : solarElev;

    // Low-light dim strength bucket follows the shaded sun altitude.
    const dimTone = shaderSunAltitude > 0 ? 'day' : 'night';
    if (dimTone !== lastDimTone) {
      lastDimTone = dimTone;
      lowlightDimEl?.setAttribute('data-tone', dimTone);
    }

    // Update Canvas
    if (!effectiveReducedMotion) {
      if (!canvasEngine.failed && qualityMonitor.sample(rawDt)) {
        canvasEngine.setQualityTier(qualityMonitor.tier);
      }
      canvasEngine.render(rawDt, {
        hourFloat: displayHourFloat,
        sunriseHour: state.weather?.sunriseHour ?? 6.78,
        sunsetHour: state.weather?.sunsetHour ?? 18.37,
        solarElevationDeg: solarElev,
        shaderSunAltitudeDeg:
          previewActive ? shaderSunAltitude : undefined,
        sunAzimuthDeg:
          previewActive
            ? undefined
            : solarPos.azimuthDeg,
        condition: eff.condition,
        intensity: eff.intensity,
        cloudCover: eff.cloudCover,
        windSpeedMs: eff.windSpeedMs,
        windDirectionDeg: eff.windDirectionDeg,
        paletteStops: sky.hexStops,
        latitude: state.location.lat,
        temperatureC: state.weatherOverride?.temperatureC ?? state.weather?.temperatureC,
        wmoCode: state.weather?.wmoCode ?? null,
        special: state.weatherOverride?.special ?? null,
        glassRain: state.weatherOverride?.glassRain,
      });
    }

    // Update HUD smoothly (every frame during city transition or once per second)
    const isTransitioning = Math.abs(diff) > 0.002;
    const transitionSettled = wasTransitioning && !isTransitioning;
    wasTransitioning = isTransitioning;

    if (hudDirty || timeParts.second !== lastHudSec || isTransitioning || transitionSettled) {
      hudDirty = false;
      lastHudSec = timeParts.second;
      hud.update({
        lang: state.lang,
        location: state.location,
        timeParts,
        sky,
        weather:
          state.weatherOverride?.temperatureC !== undefined && state.weather
            ? { ...state.weather, temperatureC: state.weatherOverride.temperatureC }
            : state.weather,
        weatherFailed: state.weatherFailed,
        weatherCached: state.weatherCached,
        reducedMotion: effectiveReducedMotion,
        upcomingHours: state.weather
          ? sliceUpcomingHours(state.weather.hourly, now.getTime(), state.weather.utcOffsetSeconds, 24)
          : [],
        nowcast: computeNowcast(state.weather, now.getTime()),
        selectedForecastHour: forecastPreviewHour,
        effectiveCondition: eff.condition,
        effectiveWindSpeedMs: eff.windSpeedMs,
        effectivePrecip: {
          precipitationMm: eff.precipitationMm,
          rainMm: eff.rainMm,
          snowfallCm: eff.snowfallCm,
        },
        isTestMode: state.weatherOverride !== null,
        lowLightActive,
        engineLoading: !effectiveReducedMotion && !canvasEngine.ready && !canvasEngine.failed,
        skyCanvasReady: canvasEngine.ready,
      });

      // Header logo + favicon follow the effective (incl. test-override)
      // condition; defer favicon encoding until hour transitions settle.
      brandLogo.update(
        {
          hours: timeParts.hour,
          minutes: timeParts.minute,
          condition: eff.condition,
          sunAltitudeDeg: solarElev,
          paletteStops: sky.hexStops,
        },
        { deferFavicon: isTransitioning },
      );
    }

  };

  scheduler = createFrameScheduler({
    onTick: frame,
    isStaticMode: () => effectiveReducedMotion || canvasEngine.failed,
    getTargetFps: () => {
      const eff = getEffectiveWeather();
      if (
        eff.condition === 'rain' ||
        eff.condition === 'thunderstorm' ||
        eff.condition === 'snow' ||
        state.weatherOverride !== null ||
        forecastPreviewHour !== null ||
        wasTransitioning
      ) {
        return 60;
      }
      return 30;
    },
  });
  scheduler.start();

  // Initial location detection & live weather fetch (skip IP detection when a
  // city was chosen via ?city= or persisted from the previous visit).
  if (initialCity) {
    void syncWeatherForCurrentLocation();
  } else {
    void selectMyLocation();
  }

  // Auto-upgrade to precise GPS immediately when user grants permission (no page reload)
  watchGeolocationPermission(() => {
    if (state.location.isCurrentLocation && state.location.source !== 'gps' && !preciseInFlight) {
      void selectMyLocation({ skipIpFallback: true });
    }
  });

  // Fallback for browsers (e.g. Safari) that don't fire permissions.onchange reliably
  const onWindowFocus = () => {
    if (
      !state.location.isCurrentLocation ||
      state.location.source === 'gps' ||
      preciseInFlight
    ) {
      return;
    }
    void queryGeolocationPermissionState().then((permState) => {
      if (permState === 'granted' && state.location.source !== 'gps' && !preciseInFlight) {
        void selectMyLocation({ skipIpFallback: true });
      }
    });
  };
  window.addEventListener('focus', onWindowFocus);
  chromeCleanups.push(() => window.removeEventListener('focus', onWindowFocus));

  chromeCleanups.push(
    startVisibilityPoller({
      intervalMs: WEATHER_REFRESH_MS,
      staleAfterMs: WEATHER_REFRESH_MS,
      getLastRunAt: () => state.weather?.fetchedAt.getTime() ?? null,
      onPoll: () => {
        void syncWeatherForCurrentLocation({ forceRefresh: true });
      },
    }),
  );

  window.addEventListener(
    'pagehide',
    () => {
      scheduler?.dispose();
      cancelPendingGraceTimer();
      clearIdleTimers();
      window.clearTimeout(manualHintTimer);
      for (const cleanup of chromeCleanups) cleanup();
      canvasEngine.dispose();
    },
    { once: true },
  );
}

activateAsyncFontStylesheets();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
