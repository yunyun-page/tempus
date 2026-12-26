import type { WeatherCondition, WeatherIntensity } from '../engine/skyPalette';

export type Lang = 'ko' | 'en';

export interface I18nPack {
  docTitle: string;
  hubLinkLabel: string;
  languageGroupLabel: string;
  weatherGridLabel: string;
  loadingWeather: string;
  weatherError: string;
  sunriseLabel: string;
  sunsetLabel: string;
  windLabel: string;
  windUnit: string;
  tempGridLabel: string;
  weatherConditionGridLabel: string;
  precipLabel: string;
  rainLabel: string;
  snowLabel: string;
  syncLive: (timeStr: string) => string;
  syncCached: (timeStr: string) => string;
  dataSourceLabel: string;
  forecastRegionLabel: string;
  forecastHourLabel: string;
  forecastNowLabel: string;
  nowcastStarts: (minutes: number) => string;
  nowcastStops: (minutes: number) => string;
  nowcastContinues: string;
  detailsRegionLabel: string;
  detailFeelsLikeLabel: string;
  detailHumidityLabel: string;
  detailDewPointLabel: string;
  detailPressureLabel: string;
  detailGustLabel: string;
  detailUvLabel: string;
  detailVisibilityLabel: string;
  testToggleLabel: string;
  testActiveLabel: string;
  testPanelTitle: string;
  testLiveBtn: string;
  testStrikeBtn: string;
  globeTitle: string;
  globeSubtitle: string;
  globeMyLocation: string;
  globeClose: string;
  globeCityListLabel: string;
  globeCloseLabel: string;
  weatherRecovered: (timeStr: string) => string;
  swatchCopiedAnnouncement: (hex: string) => string;
  zenToggleLabel: string;
  fullscreenToggleLabel: string;
  shareLabel: string;
  autohideOnLabel: string;
  autohideOffLabel: string;
  lowlightAutoLabel: string;
  lowlightOnLabel: string;
  lowlightOffLabel: string;
  motionAutoLabel: string;
  motionReducedLabel: string;
  motionFullLabel: string;
  windPresetCalm: string;
  windPresetBreeze: string;
  windPresetGale: string;
  windPresetStorm: string;
  presetStorm: string;
  presetBlizzard: string;
  presetHail: string;
  presetAurora: string;
  presetDust: string;
  presetRainbow: string;
  presetHeat: string;
  presetFrost: string;
  glassToggleLabel: string;
  timeSectionLabel: string;
  cloudSectionLabel: string;
  tempSectionLabel: string;
  conditionSectionLabel: string;
  intensitySectionLabel: string;
  windSectionLabel: string;
  specialSectionLabel: string;
  timePresetDawn: string;
  timePresetSunrise: string;
  timePresetNoon: string;
  timePresetSunset: string;
  timePresetMidnight: string;
  shareCopiedLabel: string;
  shareText: (phaseName: string, conditionLabel: string) => string;
  manualHideHintLabel: string;
  manualRestoreLabel: string;
  appUpdatedToastLabel: string;
  copiedLabel: string;
  engineLoadingLabel: string;
  conditions: Record<WeatherCondition, string>;
  intensities: Record<WeatherIntensity, string>;
}

export const I18N: Record<Lang, I18nPack> = {
  ko: {
    docTitle: 'Tempus · 실시간 하늘과 날씨',
    hubLinkLabel: '윤윤 서비스 허브로 이동',
    languageGroupLabel: '언어 선택',
    weatherGridLabel: '현재 날씨',
    loadingWeather: '실시간 날씨 동기화 중...',
    weatherError: '실시간 날씨를 불러오지 못했습니다. 잠시 후 다시 시도합니다.',
    sunriseLabel: '일출',
    sunsetLabel: '일몰',
    windLabel: '바람',
    windUnit: 'm/s',
    tempGridLabel: '기온',
    weatherConditionGridLabel: '상태',
    precipLabel: '강수',
    rainLabel: '강우',
    snowLabel: '강설',
    syncLive: (t) => `실시간 · ${t} 동기화`,
    syncCached: (t) => `저장됨 · ${t} 동기화`,
    dataSourceLabel: '날씨 데이터: Open-Meteo (CC BY 4.0) · 역지오코딩: BigDataCloud · IP 위치: GeoJS',
    forecastRegionLabel: '시간별 예보',
    forecastHourLabel: '시간별 예보 시간 선택',
    forecastNowLabel: '지금',
    nowcastStarts: (m) => m === 0 ? '곧 비가 시작됩니다' : `${m}분 뒤 비가 시작됩니다`,
    nowcastStops: (m) => m === 0 ? '곧 비가 그칩니다' : `${m}분 뒤 비가 그칩니다`,
    nowcastContinues: '90분 이상 비가 계속됩니다',
    detailsRegionLabel: '상세 기상 지표',
    detailFeelsLikeLabel: '체감',
    detailHumidityLabel: '습도',
    detailDewPointLabel: '이슬점',
    detailPressureLabel: '기압',
    detailGustLabel: '돌풍',
    detailUvLabel: '자외선',
    detailVisibilityLabel: '가시거리',
    testToggleLabel: '기상 테스트',
    testActiveLabel: '테스트 중',
    testPanelTitle: '기상 효과 테스트 도구',
    testLiveBtn: '실시간 복귀',
    testStrikeBtn: '번개 발생',
    globeTitle: '세계 주요 도시 실시간 관측',
    globeSubtitle: '도시 핀을 선택하면 해당 위치의 실시간 시각·하늘·날씨로 전환됩니다.',
    globeMyLocation: '현재 위치로',
    globeClose: 'ESC',
    globeCityListLabel: '세계 주요 도시 목록',
    globeCloseLabel: '세계 도시 선택 닫기 ESC',
    weatherRecovered: (t) => `실시간 날씨 동기화가 복구되었습니다 (${t})`,
    swatchCopiedAnnouncement: (hex) => `${hex} 복사됨`,
    zenToggleLabel: 'UI 숨기기',
    fullscreenToggleLabel: '전체화면',
    shareLabel: '공유하기',
    autohideOnLabel: '자동 숨김 켜짐',
    autohideOffLabel: '자동 숨김 꺼짐',
    lowlightAutoLabel: '저조도: 자동 (시스템 연동)',
    lowlightOnLabel: '저조도: 켜짐',
    lowlightOffLabel: '저조도: 꺼짐',
    motionAutoLabel: '움직임: 자동 (시스템 연동)',
    motionReducedLabel: '움직임: 줄임',
    motionFullLabel: '움직임: 전체',
    windPresetCalm: '고요 0.5m/s',
    windPresetBreeze: '산들 3m/s',
    windPresetGale: '강풍 9m/s',
    windPresetStorm: '폭풍 16m/s',
    presetStorm: '폭풍/태풍',
    presetBlizzard: '눈보라',
    presetHail: '우박',
    presetAurora: '오로라',
    presetDust: '황사',
    presetRainbow: '무지개',
    presetHeat: '폭염',
    presetFrost: '혹한',
    glassToggleLabel: '유리창 빗방울',
    timeSectionLabel: '시간대 시뮬레이션',
    cloudSectionLabel: '운량 / 흐림도',
    tempSectionLabel: '기온',
    conditionSectionLabel: '날씨 상태',
    intensitySectionLabel: '강도',
    windSectionLabel: '바람 세기',
    specialSectionLabel: '특수 기상 효과',
    timePresetDawn: '새벽',
    timePresetSunrise: '일출',
    timePresetNoon: '정오',
    timePresetSunset: '일몰',
    timePresetMidnight: '심야',
    shareCopiedLabel: '링크 복사됨',
    shareText: (phaseName, conditionLabel) =>
      `${phaseName} 하늘 · ${conditionLabel} 날씨 — 실시간 월페이퍼 TEMPUS`,
    manualHideHintLabel: '화면 더블클릭 또는 Esc 키로 UI 표시',
    manualRestoreLabel: 'UI 표시',
    appUpdatedToastLabel: '새 기상 전선이 도착해 하늘을 새로 단장했습니다',
    copiedLabel: '복사됨',
    engineLoadingLabel: '동기화 중',
    conditions: {
      clear: '맑음',
      cloudy: '구름',
      fog: '안개',
      rain: '비',
      snow: '눈',
      thunderstorm: '천둥 · 번개',
    },
    intensities: {
      light: '약함',
      moderate: '보통',
      heavy: '강함',
    },
  },
  en: {
    docTitle: 'Tempus · Real-Time Sky & Weather',
    hubLinkLabel: 'Go to Yunyun Service Hub',
    languageGroupLabel: 'Language',
    weatherGridLabel: 'Current weather',
    loadingWeather: 'Syncing live weather...',
    weatherError: 'Could not load live weather. Please try again shortly.',
    sunriseLabel: 'Sunrise',
    sunsetLabel: 'Sunset',
    windLabel: 'Wind',
    windUnit: 'm/s',
    tempGridLabel: 'Temp',
    weatherConditionGridLabel: 'Condition',
    precipLabel: 'Precip',
    rainLabel: 'Rain',
    snowLabel: 'Snow',
    syncLive: (t) => `LIVE · Synced ${t}`,
    syncCached: (t) => `CACHED · Synced ${t}`,
    dataSourceLabel: 'Weather data: Open-Meteo (CC BY 4.0) · Reverse geocoding: BigDataCloud · IP location: GeoJS',
    forecastRegionLabel: 'Hourly forecast',
    forecastHourLabel: 'Choose an hourly forecast time',
    forecastNowLabel: 'Now',
    nowcastStarts: (m) => m === 0 ? 'Rain starting soon' : `Rain starting in ${m} min`,
    nowcastStops: (m) => m === 0 ? 'Rain stopping soon' : `Rain stopping in ${m} min`,
    nowcastContinues: 'Rain continues for 90+ min',
    detailsRegionLabel: 'Detailed weather metrics',
    detailFeelsLikeLabel: 'Feels',
    detailHumidityLabel: 'Humidity',
    detailDewPointLabel: 'Dew pt',
    detailPressureLabel: 'Pressure',
    detailGustLabel: 'Gusts',
    detailUvLabel: 'UV',
    detailVisibilityLabel: 'Visibility',
    testToggleLabel: 'Weather Lab',
    testActiveLabel: 'Testing',
    testPanelTitle: 'Weather Effect Test Tool',
    testLiveBtn: 'Back to Live',
    testStrikeBtn: 'Strike Bolt',
    globeTitle: 'Observe World Cities Live',
    globeSubtitle: 'Select a city pin to switch to its real-time local sky and weather.',
    globeMyLocation: 'My Location',
    globeClose: 'ESC',
    globeCityListLabel: 'World cities list',
    globeCloseLabel: 'Close world cities modal ESC',
    weatherRecovered: (t) => `Live weather sync restored (${t})`,
    swatchCopiedAnnouncement: (hex) => `${hex} copied`,
    zenToggleLabel: 'Hide UI',
    fullscreenToggleLabel: 'Fullscreen',
    shareLabel: 'Share',
    autohideOnLabel: 'Auto-hide: On',
    autohideOffLabel: 'Auto-hide: Off',
    lowlightAutoLabel: 'Low-light: Auto',
    lowlightOnLabel: 'Low-light: On',
    lowlightOffLabel: 'Low-light: Off',
    motionAutoLabel: 'Motion: Auto',
    motionReducedLabel: 'Motion: Reduced',
    motionFullLabel: 'Motion: Full',
    windPresetCalm: 'Calm 0.5m/s',
    windPresetBreeze: 'Breeze 3m/s',
    windPresetGale: 'Gale 9m/s',
    windPresetStorm: 'Storm 16m/s',
    presetStorm: 'Storm/Typhoon',
    presetBlizzard: 'Blizzard',
    presetHail: 'Hail',
    presetAurora: 'Aurora',
    presetDust: 'Yellow dust',
    presetRainbow: 'Rainbow',
    presetHeat: 'Heat haze',
    presetFrost: 'Deep freeze',
    glassToggleLabel: 'Rain on glass',
    timeSectionLabel: 'Time of day',
    cloudSectionLabel: 'Cloud cover / overcast',
    tempSectionLabel: 'Temperature',
    conditionSectionLabel: 'Weather condition',
    intensitySectionLabel: 'Intensity',
    windSectionLabel: 'Wind presets',
    specialSectionLabel: 'Special phenomena',
    timePresetDawn: 'Dawn',
    timePresetSunrise: 'Sunrise',
    timePresetNoon: 'Noon',
    timePresetSunset: 'Sunset',
    timePresetMidnight: 'Midnight',
    shareCopiedLabel: 'Link copied',
    shareText: (phaseName, conditionLabel) =>
      `${phaseName} sky · ${conditionLabel} — realtime wallpaper by TEMPUS`,
    manualHideHintLabel: 'Double-click or press Esc to show UI',
    manualRestoreLabel: 'Show UI',
    appUpdatedToastLabel: 'A fresh weather front arrived — sky updated',
    copiedLabel: 'Copied',
    engineLoadingLabel: 'Syncing',
    conditions: {
      clear: 'Clear',
      cloudy: 'Cloudy',
      fog: 'Fog',
      rain: 'Rain',
      snow: 'Snow',
      thunderstorm: 'Thunderstorm',
    },
    intensities: {
      light: 'Light',
      moderate: 'Moderate',
      heavy: 'Heavy',
    },
  },
};
