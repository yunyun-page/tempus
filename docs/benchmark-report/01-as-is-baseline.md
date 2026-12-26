# 01. As-Is Baseline — Tempus 프로젝트 정밀 진단

> 작성: 시니어 프로덕트 아키텍트 · 수석 UX 리서처 · 시스템 성능 엔지니어
> 근거: 워크스페이스 코드베이스 직접 스캔 (2026-12-26, base commit ccc1471 이후 작업 트리)
> 조사 범위: `index.html`, `src/**` 전수, `public/`, `vite.config.ts`, `wrangler.jsonc`, `.github/workflows/*`, `package.json`

---

## 0. 프로젝트 개요 (제품 정의)

- **제품**: Tempus — 브라우저 전용 실시간 하늘·날씨 대시보드 (https://tempus.yunyun.page/)
- **포지셔닝**: "현재 위치의 실시간 시각, 태양 고도, 날씨에 따라 하늘과 대기가 살아 움직이는 인터랙티브 웹 경험" (`index.html` 8-10행 og:description)
- **런타임**: Vite + TypeScript(strict) + Three.js WebGL 단일 페이지, Cloudflare Workers 정적 자산 서빙 (`wrangler.jsonc` assets `./dist`, custom domain route)
- **버전**: 0.1.0 (`package.json` 3행) — 초기 단계
- **의존성**: three ^0.187.0 (유일 런타임 의존성), devDeps vite ^6.3.5 / typescript ^5.8.3 / tailwindcss ^4.1.4 + @tailwindcss/vite ^4.1.4 / vitest ^5.1.2 / wrangler ^4.171.1 / @types/three ^0.187.0 (Node >=22.12.0, CI Node 24)

**핵심 가치 제안**: CSS 그라데이션 즉시 페인트(0ms) 후 WebGL 씬 페이드인(1s)이라는 "blank frame 없음" 구조 (`src/engine/skyCanvas.ts` 13-17행), 시분초·태양고도·날씨 연동 하늘, 12개 세계 도시 라이브 관측, ko/en 이중언어, WCAG 지향 인터랙티브 크롬.

---

## 1. 제품 정의 및 실제 기능 인벤토리

### 1-1. 현재 동작하는 기능 (검증 완료 — 파일·모듈 경로 근거)

| # | 기능 | 구현 위치 (파일·모듈) | 검증 근거 |
|---|---|---|---|
| F1 | CSS 4-stop sky gradient 즉시 렌더 + WebGL 레이어 페이드인 | `src/engine/skyPalette.ts` `interpolateSky()` (450행 gradientCss), `src/engine/skyCanvas.ts` (13-17행 주석, 140-143행 framesRendered>=3 → is-ready) | 코드 직접 확인 |
| F2 | WebGL 하늘: sky quad + FBM cloud quad + GPU 파티클(rain/snow/hail/dust/glass+frost) + lightning | `src/engine/three/skyRenderer.ts` 전역, `weatherSystem.ts` (834행, 20-23행 phenom interface) | 코드 직접 확인 |
| F3 | 태양 고도/방위 NOAA 근사 + 월령 계산 | `src/engine/solar.ts` `getSolarPosition()`(211행) `getMoonPhase()`(245행) | 코드 직접 확인 |
| F4 | 시간대 로컬 시계(HH:MM:SS, tz약어, metaDate) | `src/engine/solar.ts` `getLocalTimeParts()`(85행), Intl formatter 캐시 (41-83행) | 코드 직접 확인 |
| F5 | Open-Meteo 실시간 날씨(current + daily sunrise/sunset) | `src/engine/weatherService.ts` `fetchLiveWeather()`(495행, URL 520-529행) | 코드 직접 확인 |
| F6 | 날씨 캐시 TTL 10분 LRU 32 + in-flight 중복 제거 + 강제 refresh | `weatherService.ts` 21-22,31,50-67,508-517행 | 테스트 `weatherService.test.ts` 468행(4-switch→2 requests) 통과 |
| F7 | IP 위치(GPS fallback) + GPS 권한 그레이스 윈도우 1500ms | `weatherService.ts` `runLocationDetection()`(397행, GPS_GRACE_WINDOW_MS=1500 24행), `detectIpOrDefaultLocation()`(335행 get.geojs.io) | 코드 직접 확인 |
| F8 | Reverse geocode ko/en 이중 BigDataCloud 호출 | `weatherService.ts` `reverseGeocode()`(224행, 241-247행 Promise.all ko+en) | 코드 직접 확인 |
| F9 | 12개 세계 도시 Globe 모달(핀+pills, 탭 트랩, hover/focus sync highlight) | `src/ui/globeModal.ts` (12-60행 SVG, 104-127 Tab trap, 363-392 syncContent) | 코드 직접 확인 |
| F10 | HUD: meta line(날짜·phase)·대형 시계·4열 mini grid(temp/condition/wind/sunrise-sunset, 강수 시 5열) | `src/ui/hud.ts` 152-209행 | 코드 직접 확인 |
| F11 | Footer: live 4-stop HEX swatch(클릭 복사, aria), sync label(LIVE·에러·로딩 상태), 크롬 버튼 9종 | `src/ui/hud.ts` 211-260행 swatch, `index.html` 298-547행 | 코드 직접 확인 |
| F12 | Weather Test Panel: 조건·강도·바람·특수현상(8종)·유리빗방울·번개·시간/운량/기온 슬라이더+프리셋 | `src/ui/weatherTestPanel.ts` 전역(SPECIAL_PRESETS 92-115행, WIND_PRESETS 117-125행, sliders 527-548행) | 코드 직접 확인 |
| F13 | 특수현상 8종 렌더 (storm/blizzard/hail/aurora/dust/rainbow/heat/frost) + 실시간 조건부 발현(고위도 aurora, temp>=33 heat 등) | `src/engine/three/skyRenderer.ts` 489-526행 phenomTargets, shader uniform 반영 531-538행 | 코드 직접 확인 |
| F14 | 크롬 제어: zen hide(수동)·dblclick/Esc 복귀·fullscreen·share(Web Share→clipboard fallback)·autohide 5s idle·lowlight auto/on/off·motion auto/reduced/full | `src/main.ts` 388-849행 전역 (IDLE_HIDE_MS=5000 316행) | 코드 직접 확인 |
| F15 | i18n ko/en 전환(문서 lang, title, aria-label 전부 재적용) | `src/ui/i18n.ts` 259행 pack, `src/main.ts` setLang 371-383행 | 코드 직접 확인 |
| F16 | 자동 업데이트: version.json buildId 폴링→reload, toast, justUpdated flag | `src/utils/autoUpdate.ts`, `vite.config.ts` emitVersionJson(8-19행) | 코드 직접 확인 |
| F17 | 공유 live region `#sr-status-region` polite announcements(복사·에러·복구) | `src/ui/liveRegion.ts`, `index.html` 575-582행 | 코드 직접 확인 |
| F18 | 저조도 dim 레이어 day/night tone 분기(셰이더 태양고도 연동) | `src/main.ts` 905-910행 dimTone | 코드 직접 확인 |
| F19 | 헤더 브랜드 로고+파비콘 조건·시간 연동 동적 갱신(deferFavicon 전환 중 지연) | `src/ui/dynamicLogo.ts`, `src/main.ts` 972-984행 | 코드 직접 확인 |
| F20 | CSP/보안 헤더(`public/_headers`), SRI-pinned 폰트, noscript fallback | `public/_headers` 1-25행, `index.html` 36-64행 | 코드 직접 확인 |

### 1-2. 미완성·임시 처리 영역 (코드 내 명시적 TODO/fallback 근거)

| 영역 | 상태 | 근거 (파일:행) |
|---|---|---|
| T-1 WebGL 실패/미지원 폴백 | CSS gradient만 유지, canvasEngine.failed=true → static mode snap | `skyCanvas.ts` 36-38행 hasWebGL false→failed; `main.ts` 869-871행 failed→snap |
| T-2 날씨 fetch 실패 | last known weather 유지, weatherFailed=true, HUD `LIVE · hh:mm · !` | `main.ts` 182-187행 catch; `hud.ts` 236-238행 |
| T-3 reverseGeocode 실패 | null 반환, 이름 '현재 위치' fallback 문자열 | `weatherService.ts` 277-280행 catch→null; 268-270행 fallback |
| T-4 IP fallback 전체 실패 | DEFAULT_CITY(서울)로 폴백 | `weatherService.ts` 368행 `locationFromCity(DEFAULT_CITY...)` |
| T-5 sunrise/sunset 파싱 실패 | 하드코드 6.78/18.37 기본값 | `weatherService.ts` 540-541행 `?? 6.78` `?? 18.37`; `main.ts` 900-902행 동일 |
| T-6 Open-Meteo 필드 누락 | numOr() fallback 기온 15℃/풍속 2m/s/풍향 220도 등 | `weatherService.ts` 175-177,548-554행 |
| T-7 WebGL context lost | preventDefault 후 failed=true, 재초기화 가능(initPromise=null) | `skyCanvas.ts` 39-49행 |
| T-8 localStorage 비활성/에러 | try/catch 무시, 메모리 상태 유지 | `main.ts` 60-86,374-378행 등 전역 |
| T-9 Safari permissions.onchange 미발생 | window focus 재조회 fallback | `main.ts` 1004-1024행 |
| T-10 저위도 aurora | 실시간 발현 조건 latAbs>=60 (`skyRenderer.ts` 498행) → 한국(37.5°) 실사용자는 테스트 패널로만 확인 가능 | 코드 직접 확인 |

### 1-3. 빠져 있는 핵심 사용자 흐름 (Gap 후보 — Phase 3 대조 대상)

- G-1 **예보/추세 정보 전무**: 현재 순간(current) 1포인트 + 오늘 일출/일몰만. 시간별 강수 예보·일출일몰 내일 이후·경보(alerts)·AQI/UV/습도/기압/체감/가시거리 전부 미구현 (`weatherService.ts` 520-529행 요청 필드: current 8종 + daily sunrise,sunset 뿐)
- G-2 **위치 지속성 없음**: 선택 도시/현재위치 localStorage 미저장 (키 7종 확인, city 없음) → reload마다 위치 재탐지+재fetch, 테스트 override 초기화
- G-3 **공유 딥링크 없음**: share = origin URL 복사 or Web Share 제목/텍스트만 (`main.ts` 697-731행); 도시·조건·시간 상태를 URL/query로 공유 불가
- G-4 **모바일 터치 탐색 최소**: globe 모달 drag/pan/zoom 없음, 도시 검색 없음(12개 고정, `cities.ts` 16-113행), 핀 라벨 겹침 처리 `labelPosMap` 12개 하드코딩(`globeModal.ts` 192-199행)
- G-5 **PWA/오프라인 부재**: manifest.json/service worker 없음(전수 grep 0건), 오프라인 시 아무것도 표시 불가 (폰트 CDN·API 전부 외부 CSP 허용)
- G-6 **월령 UI 노출 부재**: `getMoonPhase()` 계산·`uMoonPhase` 셰이더 연동 있으나 HUD/모달에 달 위상 텍스트 없음 (grep `uMoonPhase` skyRenderer.ts 443행 only)
- G-7 **키보드 단축키 가이드 부재**: Esc/dblclick/manual-restore만 존재, 단축키 목록 UI/help 없음
- G-8 **날씨 데이터 히스토리/그래프 부재**: 강수·기온 변화 그래프 없음, sunrise/sunset 내일 표시 없음
- G-9 **사용자 설정 동기화 부재**: lang/autohide/lowlight/motion localStorage 키 있으나 계정·클라우드 동기화 없음 (1인 로컬)

---

## 2. 아키텍처 및 기술 스택

### 2-1. 레이어 구조 (실제 디렉터리 기준)

```
index.html (602행 shell/HUD 마크업)
src/main.ts (974행) — 부트스트랩·상태·이벤트 오케스트레이션 (AppState 51-58행)
├── src/engine/          — 도메인 로직 (skyPalette 446, solar 287, weatherService 521, effectiveWeather 120, cities 115, frameCache 114, skyCanvas 138)
│   └── src/engine/three/ — WebGL (weatherSystem 834, skyRenderer 556, skyShader 287, cloudShader 160, windSystem, glslNoise)
├── src/ui/              — 크롬 (hud 344, globeModal 358, weatherTestPanel 649, i18n 256, dynamicLogo 169, chromeVisibility, liveRegion)
├── src/utils/           — 런타임 인프라 (frameScheduler 184, idleAutoHide 133, autoUpdate, visibilityPoller, motionPreference, asyncFonts)
└── src/styles/main.css  (1251행)
src/**/__tests__/        26개 파일 / 197 테스트
```

### 2-2. 상태 관리
- **단일 모듈 스코프 상태**: `src/main.ts` `AppState`(51-58행) 6필드(lang/location/weather/weatherFailed/weatherOverride/keyframes) + 클로저 변수(autoHideEnabled/lowLightMode/motionMode/displayHourFloat/hudDirty...). 전역 store/상태관리 라이브러리 **없음**.
- UI 컴포넌트는 각각 자체 상태(isOpen/mounted/override...) + last*Key 디바운스 비교로 DOM 쓰기 최소화 (`hud.ts` lastGridKey 204행, lastHexKey 212행, elCache 54행).
- 데이터 모델: `WeatherSnapshot` 15필드(87-104행), `LocationInfo` 9필드(4-13행), `CityPreset` 8필드, `SkyKeyframe` 10개 고정+anchored 재배치.

### 2-3. API/통신 계층
- Open-Meteo forecast v1 (GET, 10s abort timeout, 8s default fetchWithTimeout 165-173행), BigDataCloud reverse-geocode-client ko/en 2병렬, geojs.io IP geo. **전부 클라이언트 direct call, CSP connect-src 화이트리스트** (`public/_headers` 2행).
- 요청 최적화: LRU TTL 캐시(10분) + in-flight Promise dedupe + 세대(generation) 무효화(`clearWeatherCache` 69-73행) + 좌표 4자리 반올림 키.
- race 안전: `weatherRequestId`/`locationRequestId` monotonic 비교(stale drop), `isStale()` 콜백.

### 2-4. 모듈 결합도 및 구조적 한계 (실증)
- L-1 **main.ts 974행 단일 오케스트레이션**: 크롬 이벤트·로케이션·날씨·프레임 루프·공유·토스트 전부 1클로저. 컴포넌트 간 소통은 콜백 주입(`GlobeModalCallbacks`, `WeatherTestCallbacks`)뿐.
- L-2 **UI 컴포넌트 innerHTML 재생성**: `globeModal.ensureRendered()`는 최초 1회(캐시 isRendered)지만 `weatherTestPanel.mount()`는 toggle마다 isMounted 1회; DOM refs 전부 재질의 — 모듈 자체 결합은 낮으나 재랜더링 패턴은 imperative.
- L-3 **WebGL 렌더러 매 프레임 풀 씬 render** (`skyRenderer.render()` 578행 `renderer.render(scene,camera)` 1회/프레임) — 분할 렌더링/레이어 컴포지트 없음.
- L-4 **정적 TZ 약어 맵 DST 무시**: `solar.ts` 14-28행 TZ_ABBR_MAP 고정(London GMT全年, Paris CET全年, New York EST全年, Sydney AEDT全年) → 서머타임 기간 약어 오표기 리스크 상시.
- L-5 **CSS gradient fallback tone sync**: canvas ready 전까지 gradient 유지(`hud.ts` 85-91행 `!input.skyCanvasReady` 조건) — 전환 순간 이중 페인트 구조상 OK.
- L-6 **테스트 전용 코드 프로덕션 번들 포함**: `WeatherTestPanel`·`WeatherOverride`는 배포 빌드에서도 로드(import.meta.env 분기 없음, `main.ts` 26행 항상 import) — 번들/공격면 증가.

---

## 3. UX/UI 현황

### 3-1. 정보 구조(IA)
Layer1-3 fullscreen sky(canvas+gradient+dim) / Layer4 `#app-hud`(header·main stage·footer) / modal z-50 globe / panel z-40 test panel (`index.html` 68-72,75,552-558행 주석). HUD 좌측 editorial(meta·clock·weather grid), 우측 헤더 크롬(globe trigger+lang), footer 좌 swatches 우 크롬 9종.

### 3-2. 주요 플로우
1. 진입 → `selectMyLocation()` (995행) IP/GPS 탐지(grace 1500ms) → weather sync → sky fade-in.
2. 도시 전환: globe trigger click → modal open → pin/pill click → `selectCity` cache-hit 즉시 반영 else fetch → modal close focus 복귀(`globeModal.close()` 164행 trigger.focus).
3. 테스트 패널: footer toggle → slider input 실시간 override(`weatherTestPanel.ts` 527-548행) → frame loop preview(`main.ts` 863-903 previewActive 분기).
4. zen hide: toggle/dblclick → manualHidden, inert sync, 2s hint(`main.ts` 517-521행 MANUAL_HINT_MS 391행 2000), restore focus.
5. 에러: weatherFailed → sync label `!` + live region announce error/recovered(`hud.ts` 262-278행 announceStatus).

### 3-3. 상태 피드백(로딩·에러·빈 상태·낙관적 업데이트)
- 로딩: sync label '동기화 중'(engineLoading)/'실시간 날씨 동기화 중...'(loadingWeather), pulse-bars live dot(`hud.ts` 121-124행 dataset.tone live/test).
- 에러: `LIVE · hh:mm · !` + `weatherError` announce; fetch 실패 시 last-known 유지(낙관적 아님, 실패만 표면).
- 빈 상태: weather null → grid '—'(173,179,187행), sunrise/sunset fallback 06:47/18:22(`formatHourToHM(6.78)`).
- 낙관적 업데이트: 도시 전환 cache-hit 즉시 반영(271행 return 전 markHudDirty) — cache miss시 기다림(스켈레톤 없음, gradient 유지). **스켈레톤 UI 없음**(CSS gradient가 배경 역할).
- 스트리밍: WebGL chunk lazy import fade-in 1s(`skyCanvas.ts` 81-98행) — 일종의 점진적 로딩.

### 3-4. 디자인 일관성 및 마찰 지점
- 디자인 시스템: Tailwind 4 유틸 + CSS 변수 ink tokens(`src/styles/main.css`), adaptive skyTone light/dark 분기(`hud.ts` 93-97행 dataset.skyTone). 다크모드: lowlight auto=OS dark follow(`main.ts` 611-614행).
- 마찰: (M-1) 크롬 버튼 9종×aria-label/title 2중 set 반복(`main.ts` applyChromeLabels 333-368행) 유지보수 중복; (M-2) weather grid 강수 열 조건부 삽입으로 레이아웃 shift(`hud.ts` 197-203행 push 후 render) — CLS 후보; (M-3) share touch 분기 `(pointer: coarse)` 휴리스틱(`main.ts` 715-717행); (M-4) test panel W 340px 고정 `w-[min(340px,calc(100vw-2rem))]` 협소 폰트; (M-5) 12개 도시 핀 라벨 위치 하드코딩.

---

## 4. 성능·안정성 병목 후보 (실증 근거)

### 4-1. 렌더링/프레임
- P-1 WebGL 1 scene full re-render 매 프레임 + CPU 측 uniforms 전량 재할당 루프(Object.keys phenomTargets forEach 528-530행) — 파티클 시스템 834행 weatherSystem.update 매 프레임.
- P-2 DPR clamp 1.75 고정(`skyRenderer.ts` 185행) 저사양 기기 GPU 부하 경감 장치 있으나 해상도 타협 tradeoff 명시 안 됨.
- P-3 ResizeObserver+window resize+dpr MQL 3중 resize 경로 중복(`skyRenderer.ts` 258-321행) queueResize 중복 호출 가능.
- P-4 visibilityState hidden에서 render early-return(`skyRenderer.ts` 374행) + scheduler cancel(`frameScheduler.ts` 87-91행) — 백그라운드 절전 OK. 단 `main.ts` frame()은 globeModal.openState면 return(855행) — modal open 중 canvasEngine.render skip이지만 scheduler RAF 유지(불필요 RAF 지속).

### 4-2. 번들
- B-1 three.js 0.187 전체 번들(트리쉐이킹 한계) + 테스트 패널 포함. `sourcemap:false`(`vite.config.ts` 32행) 확인. **code splitting 수동**: skyRenderer chunk만 dynamic import(`skyCanvas.ts` 83행) — three.js 단일 청크 fallback gradient 동시 로딩 구조. 정확 번들 크기 빌드 필요(미확정, Phase 4에서 `npm run build` 출력 검증 예정).
- B-2 외부 폰트 Pretendard variable dynamic-subset + JetBrains Mono SRI pinned, media=print→asyncFonts promote all(`src/utils/asyncFonts.ts`) — FOUT/FOIT 최소화 장치 있음.

### 4-3. 쿼리/네트워크
- Q-1 reverseGeocode ko/en 2병렬 항상 호출(241-247행) — 도시 전환 enrich마다 2 HTTP. BigDataCloud rate limit 임계 미확인(미확인).
- Q-2 weather refresh 주기 = TTL 10분(`main.ts` 49행 WEATHER_REFRESH_MS=WEATHER_CACHE_TTL_MS) visibility poller interval 동일 — 탭 백그라운드에서 폴링 동작(`visibilityPoller.ts`) resume 시 stale 체크.
- Q-3 IP geo geojs.io 8s timeout; 실패 시 서울 fallback(368행) — 오탐 위치 리스크(미확인 빈도).

### 4-4. 메모리/동시성
- M-1 formatterCache Map 무제한 성장 가능(IANA tz 문자열 키) `solar.ts` 41행 — 12도시+사용자 tz 소수로 실무 OK.
- M-2 chromeCleanups 배열 pagehide 1회 cleanup(`main.ts` 1037-1048행) — SPA 아니므로 이탈 시 정리 OK. 다만 dblclick/Esc 복귀 후 focus restore 예외처리 많음.
- M-3 weatherCache LRU 32 eviction oldest-by-insertion(`setCachedWeather` 78-82행 keys().next() = 삽입순 oldest 아님 LRU 재삽입 시 delete+set으로 순서 갱신 63-66행 hit refresh) — 구현상 LRU 유지됨(테스트 통과).

### 4-5. 에러 복구 및 테스트 공백
- T-cov: 26파일 197테스트 전수 통과(실행: `npm test` 1.73s, vitest 5.1.2 isolate 26 workers). 커버리지: engine 11파일, ui 8, utils 6, indexHtml 1. **공백**: E2E(browser) 0, 시각회귀 0, WebGL 런타임 셰이더 실행 테스트 0(GLSL은 소스 텍스트 추출 검증 `glassShader.test.ts` 45-58행), a11y 자동화(axe) 0, 번들 크기 임계 테스트 0, 오프라인/네트워크 throttle 테스트 0(`fetchWithTimeout` abort 케이스 weatherService.test 부분), 성능 프로파일링 테스트 `globeModalPerf.test.ts` 1건 존재.
- R-1 context lost 복구 후 재초기화 시 framesRendered=0 ready=false 재페이드인 OK(`skyCanvas.ts` 39-49행) 단 renderer 재생성 dispose 누수 경로 1회 검증 필요(미확인).
- R-2 Open-Meteo HTTP 에러 throw→catch weatherFailed=true→10분 후 재시도(`visibilityPoller` onPoll forceRefresh) — 재시도 backoff 없음(즉시 10분 후 1회).

---

## 5. 운영·배포·보안 현황

- 배포: GitHub Actions `deploy.yml` main push+dispatch → `npx --no-install wrangler deploy` (`wrangler.jsonc` name tempus, route tempus.yunyun.page, assets ./dist). CI(`ci.yml`) npm ci→audit high→typecheck→test→build, Actions SHA-pinned, dependabot weekly(`.github/dependabot.yml`).
- 보안: CSP default-src self, script self+cf insights, connect-src 4개 API, HSTS 63072000 includeSubDomains, frame-ancestors none, Permissions-Policy geolocation=(self)(`public/_headers`). 폰트 SRI sha384 commit-SHA pin enforced by test(`src/__tests__/indexHtml.test.ts`).
- 라이선스: three.js MIT(`node_modules/three` package.json 확인 생략 — 미확인), Tailwind MIT, Vite MIT — 오픈소스 차용 호환 문제 낮음(Phase 3 라이선스 열 상세).
- 인증/인가: 불필요(퍼블릭 정적). 입력 검증: 좌표 유효성(isValidCoordinates 35-44행) latitude/longitude encodeURIComponent, numOr 방어. 레이트 리미팅: 서버 없음 — 클라이언트 캐시가 유일한 throttle(Open-Meteo free tier 10k/day 미확인).
- 데이터 격리: localStorage 키 prefix tempus_* 7종, 민감 데이터 없음.

---

## 6. Phase 1 결론 — 벤치마킹 관점 본질

Tempus의 본질 = **"시간·천문·기상 → 실시간 시각적 스카이/웨더 경험"** 단일 페이지. 핵심 문제 도메인: (a) 천문 시각화(solar/moon/phase), (b) 기상 데이터 실시간 동기화+캐시, (c) WebGL 실시간 대기 렌더링, (d) 위치 탐지+i18n+a11y 크롬, (e) '월페이퍼/관상' 감성 UX(zen/fullscreen/share/swatch copy).

Phase 2 발굴 기준(Phase 1 근거): 직경쟁 = 천문·기상 시각화 웹 서비스(실시간 하늘·일출일몰·월령·구름·별자리); 최상위 OSS = WebGL sky/weather renderer·solar 계산·location stack 레퍼런스; 인접 = 지도/글로브·PWA 오프라인·스트리밍 피드백 베스트 프랙티스; 실패 사례 = WebGL 월페이퍼·"live wallpaper"류 정체 원인.

*(이 파일은 Phase 2~4의 대조 기준점으로 사용됨)*
