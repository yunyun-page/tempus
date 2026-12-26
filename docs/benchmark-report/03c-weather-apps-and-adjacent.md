# 03c. 데이터·날씨 앱·인접 도메인 심층 해부 (briefsky · suncalc · open-meteo · Meteocons · atmos · globe.gl · Lively · 실패/피드백 종합)

> 대조 기준: Tempus `weatherService.ts`(521행), `i18n.ts`, `hud.ts`, `main.ts`, `globeModal.ts`
> 1차 출처: 저장소 README/LICENSE/package.json, Open-Meteo 공식 terms·pricing 페이지, HN Algolia 댓글, 각 서비스 공식 페이지

---

## D9. vsergeev/briefsky (★258, MIT, Svelte 5 + Vite + Tailwind, v1.6.0)

### 1) 기능 완성도 및 엣지 케이스
- README: "free weather frontend to a variety of weather providers, with an interface reminiscent of the late Dark Sky". **모든 설정을 URL 파라미터에 보존 → 다중 위치·공급자를 북마크 가능**. 클라이언트 사이드, 사용자 정보 수집·광고·쿠키 없음. 지원 공급자 5종: Open-Meteo(기본), Visual Crossing, Tomorrow.io, Pirate Weather, WeatherFlow Tempest(일부는 무료 키 필요).
- **미지원 공급자와 사유를 표로 문서화**: NWS(사용 가능한 컨디션 아이콘·일출일몰 누락), OpenWeather(무료 일간 예보 없음, One Call 시간별 48시간뿐), Meteomatics(CORS 미지원, 체감·습도·이슬점 누락), Weatherbit(무료 시간별 없음), Weatherstack·AccuWeather(시간별 12시간뿐), Stormglass(일간 없음). → **데이터 소스 선택 기준의 투명성**.
- **Tempus 대조**: Tempus는 Open-Meteo 단일 + 좌표 유효성 검사(`weatherService.ts` 35-44행) + in-flight dedupe + TTL 10분 LRU 32 + 세대 무효화. briefsky에는 있으나 Tempus에 없는 것: **공급자 어댑터 추상화(providers/ 디렉토리)**, URL 상태 보존(다중 위치), 공급자 불가 사유 문서. Tempus에 있으나 briefsky에 없는 것: 위치 자동탐지(GPS/IP 3단), 역지오코딩 ko/en, 12도시 프리셋, 하늘 렌더링.

### 2) UX/UI 및 인터랙션 디자인
- HN 34972839(Show HN 172pts/71c): "Dark Sky 클론을 오래 기다렸다"(WraithM), "가볍고 유익한 UI 디자인에 특별히 감사"(eps), "현재 로드한 위치가 표시되면 좋겠다"(KerryJones), 좌표 붙여넣기("coord,coord") 자동 분리 요청(Zetice), 유럽에서 섭씨·km 자동 기본값 요청(Gys).
- **Tempus 대조**: Tempus HUD는 위치를 최상단에 `country · city`로 표시(`hud.ts` 100-107행) — briefsky의 '위치 미표시' 단점을 이미 회피. 반대로 Tempus는 **단위 설정 없음**(°C·m/s 고정), 좌표 직접 입력·검색 없음(12개 프리셋만, `cities.ts`), URL 북마크 불가. 
- Tempus 차용: (1) URL 파라미터에 `city`, `lang`, `time`, `condition(테스트 모드)` 직렬화 → 공유 활성화; (2) 좌표 붙여넣기/도시 검색 입력. 

### 3) 아키텍처 및 코드베이스 설계
- 파일 구조(README): `src/components/`(primitives/), `src/providers/`(Weather Providers), `src/geocoders/`(Location Geocoders). Svelte 5 + Tailwind 3 + Vite 6 + TS. `providers/`와 `geocoders/`의 **명시적 계층 분리**가 핵심.
- Tempus 대조: `src/engine/weatherService.ts`에 공급자 호출·캐시·위치탐지·역지오코딩 4책임이 단일 파일에 결합(521행). `providers/`·`geocoders/` 분리 + 공통 `WeatherSnapshot` 인터페이스로 어댑터화하면 Open-Meteo 장애 시 Pirate Weather/Tomorrow.io 폴백이 가능해짐 — **Track C 최우선 구조 차용**.

### 4) 성능 및 최적화
- 순수 클라이언트 사이드 + Vite 빌드, Svelte 5 컴파일러로 반응성 오버헤드 낮음(구체 번들 수치 README 미기재 → **미확인**). Tempus 대조: Tempus는 Three.js 청크 지연 로드(`skyCanvas.ts` 83행)로 초기 경로 분리. briefsky의 **provider 캐시 분리** 개념은 Tempus 캐시 키(`lat.toFixed(4),lon.toFixed(4)`)에 provider 차원 추가로 확장.

### 5) 안정성, 보안 및 운영성
- MIT, 2023-02~2025 저작권, 최근 push 2026-12-03(활성), open issues 10, 포크 30. `eslint`·`prettier`·`svelte-check` 스크립트 존재(package.json), 쿠키·추적 없음. 공급자별 무료 키 사용자 입력. Tempus 대조: Tempus는 ESLint 스크립트 없음(`package.json` 9-16행 dev/typecheck/build/preview/test/deploy만), CI에 lint 부재. briefsky 수준의 lint 게이트는 Track A 쉬운 보강.

### 6) 실제 사용자 피드백 및 이탈 트리거
- HN 34972839 불만: "기압 시간별 예보가 없다 — 편두통 환자에게 필수"(jnovek), "10일 예보에 짧은 텍스트 설명이 있는 Dark Sky 대체 API가 있나"(goplayoutside), "유럽에서 ℃ 기본값 자동으로 안 됨"(Gys), "지오로케이션 비활성 시 어느 위치 예보인지 불분명"(eps/askvictor), "Open-Meteo만 키 없이 가능 — 유럽 중심 모델 아니냐"는 지적(redavni).
- **이탈 트리거 → Tempus 적용**: Tempus의 미래 기회 = (a) **시간별 기압/이슬점/체감·습도** 데이터 표시, (b) **짧은 텍스트 요약**("5분 뒤 비 그침" 류 — Open-Meteo minutely_15 강수 데이터로 산출 가능), (c) 단위 자동/토글, (d) 위치 불확실 시 명시적 표기(현재 위치명 `현재 위치` fallback `weatherService.ts` 268-270행 — 위치 불명확 표시 여지).

---

## D11a. mourner/suncalc (★3,529, BSD-2-Clause, JavaScript)

### 1) 기능 완성도 및 엣지 케이스
- README: 의존성 없는 소형 라이브러리, **Jean Meeus *Astronomical Algorithms* 공식 기반**, timeanddate.com·USNO와 정확도/관례 일치 주장. API: `getPosition`(겉보기 굴절 보정 태양 고도·방위), `getTimes`(일출/일몰/박명 3단계 등 sunlight phases; height·utcOffset 선택), `getMoonPosition`, `getMoonIllumination`(phase 0..1 fraction·angle·fraction), `getMoonTimes`(moonrise/moonset).
- **Tempus 대조**: Tempus `solar.ts`는 NASA/NOAA Simplified公式(단일 패스 declination·eqTime·trueSolarTime, 155-222행) — 굴절 보정 없음, 박명 단계·월출몰 시각 없음, 월령은 단순 synodic 평균(`getMoonPhase` 240-249행). SunCalc는 (a) 겉보기 굴절 보정 고도, (b) **일출/일몰/시민·항해·천문 박명 시각** (Open-Meteo daily에 없거나 계산 필요), (c) 월출·월몰. Tempus HUD는 일출/일몰만 Open-Meteo값 표시(`hud.ts` 142-143행) — **박명 단계·월출몰·달 위상 표시 공백**.
- **한계(이슈)**: moon phase 시각 정확도 — `getMoonIllumination().phase`가 실제 new/full 시점과 1~3시간 어긋난다는 최근 이슈(USNO 데이터 대조), `getMoonPosition`에 ra/dec 미반환 요청 #105(2017 오픈), 특정 월령 시각 조회 #41(2015 오픈, +1 3). → SunCalc도 달 위상은 근사임.

### 2) UX/UI 및 인터랙션 디자인
- 라이브러리(UI 없음). Tempus 적용: suncalc의 `getTimes` 출력으로 **일출·일몰·골든아워·블루아워·박명 카운트다운**을 HUD/테스트 패널에 표시하면 `getAnchoredKeyframes`의 앵커(일출/일몰)와 정합.

### 3) 아키텍처 및 코드베이스 설계
- 단일 파일·무의존. Tempus `solar.ts`와 동일하게 순수 함수 모음. **교차검증 테스트**가 가능한 외부 기준 구현. Tempus가 직접 차용할 코드는 적지만(BSD-2 허용), **검증 오라클**로서 가치가 큼: suncalc 결과와 Tempus `getSolarPosition`/`estimateSunAltitudeDeg`를 수치 비교하는 테스트 추가 권장.

### 4) 성능 및 최적화
- 무의존·경량, 계산은 순수 삼각함수. Tempus는 `FrameInputCache`(`frameCache.ts`)로 초당 1회 캐시 + `formatterCache`(`solar.ts` 41행)로 Intl 재생성 방지 — SunCalc 호출을 추가해도 캐시 계층에 넣으면 프레임 비용 영향 미미.

### 5) 안정성, 보안 및 운영성
- BSD-2-Clause(MIT 계열 호환), ★3,529·최근 push 2026-11-10, open issues 13. Tempus `solar.ts`의 TZ 약어 고정 맵 DST 버그(`TZ_ABBR_MAP` 14-28행 — 썸머타임 미반영)는 SunCalc 범위 밖이지만 **Intl 기반으로 교정** 필요(예: `timeZoneName: 'short'` 파트 활용, 이미 `getLocalTimeParts` 100행에서 미지원 TZ에만 사용 중 → 항상 사용하도록 변경).

### 6) 실제 사용자 피드백 및 이탈 트리거
- 이슈 반복 주제: **달 위상 정확도·월출몰 시각·천문 정밀도** 요구(#41, #105, 최근 phase 버그). → 사용자는 천문 수치의 정밀도를 검증하고 불일치 시 신뢰를 잃음. Tempus의 "심야/황혼" 등 phase 라벨(`skyPalette.ts` 41-162행)은 미적 목적이지만, 일출·일몰·달 위상을 표시하는 순간 **정확도 표기·출처**가 필요.

---

## D11b. open-meteo/open-meteo (★6,880, Swift 서버 AGPL-3.0, 데이터 CC-BY 4.0)

### 1) 기능 완성도 및 엣지 케이스 (Tempus 관점)
- README: 시간별 예보 최대 16일, 11km 글로벌·최소 1.5km 지역 모델, 유럽/북미 매시간 모델 갱신, **80년 히스토리 API**, 모델 NOAA GFS+HRRR·DWD ICON·MeteoFrance Arome/Arpege·ECMWF IFS·JMA·GEM HRDPS·MET Norway, 해양·AQI·지오코딩·표고·홍수 API, "below 10ms" 응답 주장(서버 유럽/북미 GeoDNS).
- **Tempus 현재 요청**(`weatherService.ts` 520-529행): `current=temperature_2m,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,precipitation,rain,snowfall,is_day` + `daily=sunrise,sunset` + `wind_speed_unit=ms&timezone=auto&forecast_days=1`. → **Open-Meteo 기능의 극히 일부만 사용**: 시간별(16일), minutely_15(강수 nowcast), apparent_temperature, relative_humidity_2m, dew_point_2m, pressure_msl, visibility, uv_index, wind_gusts_10m, daily(weather_code/temp max min/precip prob), alerts 미사용.
- **경쟁 Gap**: 사용자가 기대하는 "다음 비 언제 그치나"(Dark Sky 핵심)는 minutely_15 precipitation + 현재 강수로 구현 가능하나 Tempus 미구현.

### 2) UX/UI 및 인터랙션 디자인
- API이므로 UI 없음. 공식 문서 사이트에 애니메이션/변수 설명. Tempus: HUD 4열 grid(`hud.ts` 170-209행)에 추가 지표(체감·습도·기압·UV)를 넣을 여지, 단 정보 밀도 제어 필요(Windy/Ventusky식 지도는 지양).

### 3) 아키텍처 및 코드베이스 설계
- 서버 AGPL-3.0(자체 호스팅 시 소스 제공 의무), API 사용은 별도 약관. Swift 서버 + Docker 가능. 클라이언트는 REST만 사용하므로 Tempus 코드에 AGPL 전염 없음. **Cloudflare Workers 프록시**(sky-report 방식)와 결합하면 캐시·약관 준수에 유리.

### 4) 성능 및 최적화
- 서버 응답 <10ms 주장, 유럽/북미 리전. Tempus는 `encodeURIComponent(lat.toFixed(4))`로 4자리 반올림, TTL 10분 캐시, in-flight dedupe. **추가 최적화**: 요청에 `&models=best_match` 기본, 응답 필드 최소화(이미 current만), Workers Cache API로 같은 좌표 응답 엣지 캐시(선택).

### 5) 안정성, 보안 및 운영성 — **약관 경계가 최대 리스크**
- 공식 Terms(https://open-meteo.com/en/terms): 무료 API 비상업 용도 전용, **하루 10,000회·시간당 5,000회·분당 600회 미만**, **CC-BY 4.0 라이선스 수락**, 남용 시 사전 통지 없이 차단 가능, IP·애플리케이션 단위 제한. "Vercel/Netlify/Render/Google Sheets는 예상보다 빨리 제한될 수 있음 — **Cloudflare Workers 사용 권장(Cloudflare 사용자별 제한 적용)**". 비상업 정의: 구독·광고 없는 개인/비영리·연구·교육·자발적 기부(팁 재 허용). 상업적 사용은 유료 라이선스(customer-api.open-meteo.com, API key) — Standard 1M/월, Professional 5M/월, Enterprise 50M+ (https://open-meteo.com/en/pricing 텍스트), 유료 99.9% uptime 목표·예약 인스턴스.
- **Tempus 위치**: 현재 광고·구독 없음 → 비상업 무료 티어 대상. 그러나 (a) 도메인 공개 서비스가 커지면 호출량 변동, (b) **CC-BY 4.0 출처 표기(attribution)가 UI에 없음**(grep `open-meteo`는 `weatherService.ts` URL뿐) → 약관상 출처 고지 보강 필요, (c) 상업화(광고·구독·SaaS) 시 즉시 유료 전환 필요. GitHub 이슈 #1847: 일일 한도 초과 IP 차단 사례(개인 트레이딩 봇 1,440회/일, 실제 한도 이하이나 누적 초과), #852: 공유 서버 일일 한도.
- **Tempus 자체 보안**: CSP connect-src에 3 API 화이트리스트(`public/_headers` 2행), HSTS 2년, frame-ancestors none. Workers 프록시 도입 시 origin 은닉·캐시로 추가 강화.

### 6) 실제 사용자 피드백 및 이탈 트리거
- HN 46589849(2026-01, 112pts) "무료 오픈소스 비상업 날씨 API"; HN 35389403 Dark Sky→WeatherKit 장애 스레드에서 개발자가 Open-Meteo를 대안으로 추천받음("covers most of WeatherKit features... host your own"). HN 44590165/35310441/38288818 소규모. **불만 축**: 무료 한도·상업 라이선스 경계, 자체 호스팅 필요성(AGPL), 데이터 정확도는 공개 모델(GFS/ICON 등) 수준.

---

## D10b. 인접: Meteocons (basmilius/weather-icons, ★1,729, MIT, v3.0)

- README: 무료 애니메이션 SVG 날씨 아이콘, fill/outline 2종, Figma `.ai` 원본 포함, 수작업 제작. 예: `clear-day.svg`, `partly-cloudy-day.svg`, `rain.svg`, `tornado.svg`. 최근 push 2026-04-12, open issues 10.
- **Tempus 대조**: Tempus HUD/글랜스 뷰는 **텍스트 상태 라벨만**(`hud.ts` 176-183행 "맑음/비/천둥 · 번개" 등)이고 조건 아이콘 없음. Meteocons를 MIT로 채택하면 (a) HUD/공유 카드/테스트 패널 조건 버튼에 애니메이션 아이콘, (b) reduced-motion 시 정적 SVG(fill)로 대체 가능.
- **경고**: 아이콘 1개당 SVG 애니메이션 비용(CPU/GPU) 존재 → `prefers-reduced-motion`에서 정지 애니메이션/정적 버전 사용, DOM에 수십 개 동시 렌더 지양. 이전 세대 `erikflowers/weather-icons`(★7,179, 2023 정체)는 참고하지 않음.

---

## D10c. 인접: parthchandak02/atmos (TypeScript, React Three Fiber + drei + Open-Meteo, Cloudflare Pages)

- README "How it works" 데이터→시각 매핑표(1차):
  | Open-Meteo 필드 | 구동 대상 |
  |---|---|
  | `is_day` | 주간:drei `Sky` 돔+로컬시각(`utc_offset_seconds`) 태양 배치+방향광; 야간:별 4,000개+달 |
  | `cloud_cover` | 볼륨 클라우드 개수(0~5)와 불투명도 |
  | `wind_speed_10m` | 구름 이동 속도, 빗줄기 기울기 |
  | `weather_code` | 씬 상태: clear/mainly clear/partly cloudy(태양 감광)/overcast/fog/3,500 비 파티클(drizzle~showers)/천둥 번개 |
  | `relative_humidity_2m` | 습도 >75%일 때 안개 거리 |
  | `temperature_2m` | 좌상단 큰 수치+낮 대기 turbidity(haze) |
- **엣지/복구**: API 실패 시 **마지막 읽기를 localStorage에 저장 → 그 값, 그다음 내장 기본값**, 좌하단 스탬프가 `live` 대신 `cached`/`fallback` 표시. `prefers-reduced-motion` 시 구름·비 정지, 별 희소화. 60초 폴링. 탭하면 패널(바람·습도·운량·상태), 3초 후 페이드. Cloudflare Pages 배포.
- **Tempus 대조**: (1) Tempus는 API 실패 시 메모리 last-known만 유지(`main.ts` 182-187행) — **reload하면 사라짐**, localStorage 캐시+`cached/fallback` 상태 표기 없음. (2) Tempus `hud.ts` sync label은 LIVE/error/loading 3상태(`hud.ts` 226-246행) — '캐시됨' 상태 추가 여지. (3) Tempus WMO→sky 매핑(`skyPalette.ts`+`effectiveWeather.ts`)은 코드 테이블이고 atmos는 README 표로 문서화 — 문서화 관례. (4) 습도→안개 거리 등 **누락 기상 필드의 시각 활용** 사례.

## D10d. 인접: vasturiano/globe.gl (★3,278, MIT, ThreeJS/WebGL)

- ThreeJS/WebGL 기반 Globe 데이터 시각화 UI 컴포넌트, `day-night-cycle` 예제 포함, 132 open issues. Tempus `GlobeModal`은 명칭과 달리 **평면 정거장도 SVG**(viewBox 360×180 equirectangular, `globeModal.ts` 12-60행)다. globe.gl은 실제 3D 구체·궤적·링·라벨 API를 제공하므로, "Globe"라는 이름에 걸맞은 3D 도시 지구본 전환 시 참조. 단 번들·런타임 비용(three 별도) 및 Tempus의 단순성 유지 판단 필요 → Phase 4 Track B(선택) 제안.

## D10e. 인접: rocksdanister/lively (라이브 월페이퍼 시스템, **Ms-PL**)

- README: 비디오/GIF/에뮬레이터/HTML/웹/셰이더/게임을 Windows 바탕화면으로. **핵심: "Wallpapers will completely pause playback (0% cpu & gpu usage) when fullscreen application/games are running."** 드래그앤드롭, Reddit/Discord 커뮤니티, 다국어 번역.
- **Tempus 대조**: Tempus는 브라우저 월페이퍼 지향 제품(zen hide·fullscreen·idle autohide)이지만 **다른 창이 전체화면일 때 감지·일시정지 없음** — Page Visibility API 의존(`frameScheduler.ts` 33-35, `skyRenderer.ts` 374행). Lively의 "fullscreen 시 0% GPU" 원칙은 Tempus frameScheduler에 `document.fullscreenElement`/`visibilityState` 외 **Window Focus/Idle 감지** 추가 여지를 시사. Ms-PL은 파일 단위 약한 카피레프트 — 코드 복사 아닌 개념 참조만.
- Tempus에는 이미 `motionPreference`(auto/reduced/full)와 `frameScheduler` 정적 1Hz 모드가 있어 "정지 모드" 기반은 존재. 부재한 것은 '타 앱 전체화면/백그라운드 탭 장기 체류 시 완전 정지 후 즉시 복귀' 정책의 명시적 문서·테스트.

---

## D12c. 실제 사용자 피드백 종합 — 반복 칭찬·불만 Top 5·이탈 결정 계기 (Tempus 관점)

### 반복 칭찬 (경쟁/레퍼런스 공통)
1. **한눈에 보는 시각화**: Windy "구름·비·눈 패턴 구경"(HN), Ventusky "Weather.com보다 훨씬 낫다"(HN), nullschool "wind animations so soothing"(HN).
2. **다크스카이식 즉시 이해 UI**: "UI가 좋지 않으면 통계로 결론짓기 어렵다"(Dark Sky 애도 HN 41109799), briefsky "light and informative UI"(HN).
3. **모델/데이터 투명성**: Windy 모델 6종 동시 비교(HN), sky-report "How this is drawn", atmosphere 관측 단위 계약.
4. **진입 장벽 0**: 로그인 불필요(Zoom Earth, briefsky, Tempus), 즉시 URL 하나(Stellarium Web HN).
5. **저부하/조용함**: Lively "fullscreen 시 0% CPU/GPU", Tempus reduced-motion·정적 모드.

### 최악의 불만 Top 5 (1차 인용)
1. **단위·로캘 불일치**: Ventusky 기본 화씨·ISO 날짜(HN), briefsky 유럽 ℃ 미자동·좌표 파싱(HN).
2. **성능/발열**: "weather sites = CPU 100%"(Ventusky HN), Windy 레이어 과밀, Eanpa 초기 0.2·WebGPU 전용.
3. **데이터 공백/신선도**: briefsky 시간별 기압 없음, 강수 종료 시각 없음(Dark Sky 상실감 HN), "실시간"과 실제 갱신 주기 괴리(Zoom Earth 위성 10~15분, 열점 일 1회).
4. **페이월·가격 인상**: Ventusky $4→$10~20 인상·레이어 잠금, Windy Premium 게이트, Dark Sky→WeatherKit $99/yr+JWT.
5. **위치 불확실·상태 소실**: briefsky "어느 위치인지 모르겠다", 지오로케이션 오탐, earth "브라우저 히스토리 오염", Dark Sky 데이터 히스토리 제한.

### 이탈 결정 계기 (switching triggers)
- **기능 제거/종료** (Dark Sky API 종료→48시간 장애→Pirate/briefsky/Merry Sky 이주), **가격 인상·페이월**(Ventusky Premium+·Deshittify), **UI/성능 퇴행**("weather.com처럼 망가지지 않길" HN, Weather Underground 인수 후 품질 하락 언급), **불확실성"(어느 위치/언제 데이터인지) 표기 부재**.
- **Tempus 현 위치 평가**: 시각 경험·a11y·i18n·저부하·가입0은 이미 경쟁 우위. 취약 지점은 (1) **데이터 깊이·미래 예보 부재**(G-1), (2) **상태 지속성·공유 부재**(G-2/G-3), (3) **단일 데이터 공급자·약관/출처 미표기**(D11), (4) **자동 품질 강등·성능 실측 부재**(D5/D8), (5) **위치·데이터 불확실성 표기 부족**.
