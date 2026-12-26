# 02. Discovery & Selection — 유사 서비스·오픈소스 전수 발굴 및 선정

> 조사 방법: GitHub Search API/저장소 1차 소스(README·LICENSE·package.json·이슈 검색), Hacker News Algolia API 원문 댓글, 웹 검색 + 공식 페이지 텍스트, Open-Meteo 공식 약관/가격 페이지, 각 서비스 1차 문헌.
> 자동 결정 원칙: Phase 1에서 확정한 Tempus의 본질("천문·기상 → 실시간 시각화 웹 경험, WebGL 하늘, 위치·i18n·a11y 크롬, 정적 배포")에 가장 높은 설계 차용 가치를 주는 후보를 수치 근거(기능 깊이, 코드 활성도, 성능 검증·테스트 유무, 라이선스 호환, 사용자 피드백)로 선정.

---

## 1. 발굴 범위 (4개 카테고리 전수 스캔 결과)

### 카테고리 1 — 직접 경쟁 상용 서비스 (동일 문제: 실시간/예보 기상·하늘 시각화)

| 후보 | 유형/URL | 1차 확인 사실 | 선정 |
|---|---|---|---|
| **Windy.com** | 웹/앱, https://www.windy.com | 50+ 레이어, 15+ 모델(ECMWF/GFS/ICON 등), 허리케인 트래커, Premium $24.99/yr(자동갱신)·$37.99/yr(1회) 공식 구독 페이지, 무료 티어 전 모델·레이어 무료 명시(AppSpicks 2026-11-05) | **선정(핵심)** |
| **Ventusky** | 웹/앱, https://www.ventusky.com | ECMWF/GFS/ICON/GEM, 16고도 기온·체감·강수·레이더·낙뢰·위성·돌풍·AQI·UV·오로라 확률 무료(AppSpicks), 프리미엄 $4.99/mo·$19.99/yr (US App Store 2026-12-22 기준 GodsView), 클라우드/기압/바람속도 등 페이월 | **선정(핵심)** |
| **Zoom Earth** | 웹/앱, https://zoom.earth (Neave Interactive) | 정지궤도 위성 10분 갱신(GOES/Himawari/Meteosat), NASA FIRMS 화재, ICON 13km/GFS 22km, 레이더 nowcasting, 허리케인 트래커(NHC/JTWC/NRL/IBTrACS), Pro $1.99/$11.99 앱스토어 | **선정(핵심)** |
| **earth.nullschool.net** | 웹(cambecc/earth OSS) | 지구본 3D 유체 시각화, NOAA GFS 3시간 갱신, 파티클 wind flow. HN 83pts/27c "living Earth" | **선정(OSS 교차)** |
| **timeanddate.com / suncalc.org** | 웹 천문 도구 | 일출일몰·월령·일조량 계산 표준. SunCalc OSS의 공식 벤치마크("matches timeanddate.com & USNO") | 참고(보조) |
| **Stellarium Web (stellarium-web.org)** | 웹 플라네타리움 | WebGL 천체 렌더러, 10억+ Gaia 별, HiPS, 대기 시뮬. HN 364pts | **선정(OSS 교차)** |
| **DarkSky(종료)/Apple WeatherKit, Merry Sky, briefsky** | 종료·대체 | Dark Sky API 2023-03-31 종료→WeatherKit JWT+$99/yr 멤버십 종료; Pirate Weather·briefsky 등 대체 생태계 | **실패/정체 사례 선정** |
| **meteoblue / WeatherSpark / MyRadar / RainViewer / Blitzortung** | 웹/앱 | 멀티모델 그래프, 기후 시각화, 레이더, 낙뢰망 | 제외(보조 참조만) |
| **Apple Weather / Google Weather / CARROT Weather** | 네이티브 | 하늘 애니메이션·다크스카이 대체 | 제외(웹 벤치마크 부적합) |

### 카테고리 2 — 최상위 오픈소스 저장소 (GitHub 실측: 2026-12-26 조회)

| 저장소 | ★ | 언어 | 라이선스 | 최근 push | 1차 확인 핵심 | 선정 |
|---|---|---|---|---|---|---|
| **takustaqu/atmosphere** | 10 | TypeScript | MIT | 2026-11-28 | 단일 WebGL1 프래그먼트 셰이더·의존성 0·DOM 비결합, 10운형·월령·오로라·유성우·일식·Bortle 광공해. v0.15.1, PERFORMANCE.md GPU 타이머 실측 표(30씬, 90프레임), E2E Playwright, 테스트375+17, core gzip 97,701B | **선정(최우선)** |
| **SkyeShark/Eanpa-Sky** | 61 | JavaScript | MIT | 2026-12-22 | Three.js WebGPU(TSL) 볼류메트릭 스카이+웨더 엔진 v0.2.1, 품질 티어, Balanced 60+ FPS 목표, 클라우드 볼륨 주기적 파노라마 캡처로 GPU 부하 절감, WebGPU 요구 | **선정** |
| **maxliebscher/AllWeatherJS** | 141 | JavaScript | MIT | 2026-12-16 | Three.js WebGPU&WebGL2 절차적 하늘·비·눈·스테레오 사운드, 하나의 바람 시뮬레이션이 구름·비·나무·물 반사 공유, URL에 카메라/일시정지 상태 저장, Space 일시정지, Home 복원 | **선정** |
| **HugoluizMTB/webgl-weather** | (미확인) | TypeScript | MIT | 미확인 | Plain WebGL2(GLSL ES3) 무라이브러리, React는 얇은 셸, 물리 기반 빗방울 | 선정(보조) |
| **ramenprotokol/sky-report** | (미확인) | TypeScript | MIT | 미확인 | METAR 공항 보고→레이마칭 하늘, 4단 품질 자동 강등, 18 테스트 보고서 정확도, 400 실측 파싱 교차검증, astropy와 태양각 0.03° 일치, 못 그리는 것을 명시("Honest Limitations") | **선정** |
| **Stellarium/stellarium-web-engine** | 676 | C(emscripten) | AGPL-3.0 | 2026-12-15 | JS 플라네타리움 엔진, 대기 시뮬, 10억+ Gaia, HiPS, CLA 필요. AGPL — 복사 차용 시 라이선스 주의 | **선정** |
| **cambecc/earth** | (미확인) | JS | MIT | 미확인(2014 copyright, 의존 express3.4/grunt) | nullschool.net 원본, wind 파티클·3D globe, HN "absolute wealth of meteorological data". **비활성·고연식 스택** | **선정(실패·정체 교차)** |
| **mourner/suncalc** | 3,529 | JavaScript | BSD-2 | 2026-11-10 | 의존성 0 미니 라이브러리, Jean Meeus Astronomical Algorithms 기반, timeanddate/USNO 일치 주장, 일출·일몰·박명·월위치·월출몰·월위상. 이슈: 월위상 정확도 버그(#최근), ra/dec 미노출 #105 | **선정(보조)** |
| **open-meteo/open-meteo** | 6,880 | Swift | AGPL-3.0 | 2026-12-25 | Tempus 데이터 소스. 16일 시간별, 11km/1.5km, 시간별 모델 갱신, 80년 히스토리, AQ/해양/지오코딩/홍수. API 응답 <10ms 주장. 무료 비상업 10k/day·5k/hour·600/min, CC-BY 4.0, Cloudflare 사용자별 완화 | **선정(데이터·약관)** |
| **vsergeev/briefsky** | 258 | TypeScript(Svelte5) | MIT | 2026-12-03 | Dark Sky 대체 OSS. 5개 공급자 어댑터(Open-Meteo 기본/VisualCrossing/Tomorrow/PirateWeather/Tempest), **모든 설정·다중 위치를 URL 파라미터에 보존**(북마크), 쿠키·광고·수집 없음, 지원 불가 공급자 사유 표 | **선정(최우선)** |
| vasturiano/globe.gl | 3,278 | HTML(ThreeJS) | MIT | 2026-08-22 | ThreeJS/WebGL glob 데이터 시각화 컴포넌트, day-night-cycle 예제, 132 issues | 선정(보조·인접) |
| CesiumGS/cesium | 16,130 | JS | Apache-2.0 | 2026-12-25 | 3D 지구본·매핑 표준, 1738 issues | 제외(과대·도메인 불일치) |
| pmndrs/drei | 10,346 | JS | MIT | 2026-12-08 | R3F 헬퍼(Sky/Stars/Cloud 예제) | 보조 참조(atmos가 사용) |
| basmilius/weather-icons (Meteocons) | 1,729 | TypeScript | MIT | 2026-04-12 | 애니메이션 SVG 날씨 아이콘 3.0 (clear-day/rain/tornado 등), Figma 원본 포함 | **선정(디자인 자산)** |
| erikflowers/weather-icons | 7,179 | CSS | (미확인/일반 오픈) | 2023-03-19 | 215 아이콘 폰트, 106 open issues — **정체** | 제외(대체 존재·정체) |
| parthchandak02/atmos | 0 | TypeScript | (README 라이선스 미기재 — 미확인) | 2026-12-23 | Open-Meteo→R3F 하늘 매핑 표(is_day→Sky dome, cloud_cover→볼륨클라우드 0~5, wind→drift/rain slant, humidity>75%→fog, temp→haze), localStorage 캐시+fallback 표시("cached"/"fallback"), reduced-motion 시 정지 | **선정(인접 참조)** |

### 카테고리 3 — 인접 도메인 베스트 프랙티스

| 후보 | 유형 | 1차 확인 사실 | 차용 포인트 |
|---|---|---|---|
| **briefsky URL 상태 직렬화** | OSS(MIT) | URL 파라미터만으로 다중 위치·공급자·설정 보존 | Tempus 공유 딥링크(G-3)·위치 지속성(G-2) |
| **rocksdanister/lively** | 데스크톱 라이브 월페이퍼 시스템, Ms-PL | "Wallpapers will completely pause playback(0% cpu & gpu usage) when fullscreen application/games are running.", 드래그앤드롭 HTML/웹/셰이더 | 월페이퍼 모드 절전 패턴(P-4) |
| **takustaqu/atmosphere PERFORMANCE.md** | 성능 방법론 | 동일 뷰포트·고정 시드 90프레임 전·후 화소 비교, 27/30 씬 완전 일치, GPU 타이머 중앙값 표, 신규 의존성 0 | 성능 회귀 방지 측정 프로토콜 |
| **atmosphere "사용하지 않는 코드 컴파일 제외" + static view/sun 판정 캐시** | 셰이더 최적화 | 425방향 매 프레임 재평가→0.022ms→0.00003ms, float uniform 전송 0회, 정적 시점 재사용 | Tempus uniforms 매 프레임 전량 재할당(P-1) |
| **sky-report "Honest Limitations" + 품질 자동 강등** | UX 신뢰 | 그리지 않는 것 명시, 4단 품질 자동 강등, 데이터 시각과 그린 것 구분 | Tempus 저사양·오프라인 폴백 |
| **AllWeatherJS URL 상태+키보드 Space/Home** | 인터랙션 | 주소창 상태 유지, Space 일시정지, Home 리셋 | G-3/G-7 |
| **Open-Meteo 약관/가격 구조** | 운영 | 무료 비상업 하루 10k·시간 5k·분 600, CC-BY 4.0, Cloudflare 사용자별 완화, 유료 99.9% uptime 목표 | Rate-limit·상업 전환 리스크 |
| **Meteocons 3.0** | 디자인 자산 | MIT 애니메이션 SVG, fill/outline | HUD 조건 아이콘(현재 텍스트만) |

### 카테고리 4 — 실패·정체 사례

| 사례 | 1차 확인 사실 | 실패·정체 원인(근거) |
|---|---|---|
| **Dark Sky 종료→WeatherKit** | HN 894pts/576c(2020 인수), 371pts/301c(앱 종료), API 2023-03-31 종료 후 WeatherKit 전환기 5xx 48시간 장애·응답 틱·$99/yr 멤버십+JWT(Ask HN 35389403), 사용자 "I don't think I'll ever forgive Apple's butchering it for spare parts"(HN 41109799) | 단일 공급자 종속, 인수 후 개발 중단, API 약관·인증 급변; 대체 생태계(Pirate Weather/briefsky/Merry Sky) 등장 |
| **cambecc/earth 정체** | package.json express 3.4(2014), node>=0.10, Grunt, LICENSE 2014, 사이트는 여전히 "classic" HN 83pts; HN 지적: 모든 회전·클릭이 브라우저 히스토리 오염("floods the browser navigation history"), 지도 확대 시 하천·풍향 표시 소실 | 2014년 JS 스택 방치, 히스토리/인터랙션 결함, 개인 프로젝트 유지보수 중단 |
| **erikflowers/weather-icons 정체** | 7,179★인데 최근 push 2023-03-19, 106 open issues | 폰트 아이콘 패키지 유지보수 정체, Meteocons 등 애니메이션 SVG 대체 |
| **Ventusky 사용자 이탈 트리거** | HN 13559581: 스크롤 확대 "gratuitous bouncing"(Firefox), 기본 화씨 불만, "Number one criteria is that they pin my CPU to 100%"(성능 냉소), meteoblue로 미전환 사유 "더 많은 기능·유사 UI·더 나은 모델"; 가격 인상·레이어 페이월(AppSpicks/Deshittify: 구독료 $4→$10~20 인상, 클라우드/기압/풍속 페이월) | 과도한 줌 바운스, CPU 부하 비판, 페이월 확대 |
| **Windy 사용자 칭찬/우려** | HN 37187760: 모델 6종 동시 비교 칭찬, "better radar than iOS Weather app", 반대로 "beautiful visualizations can make model output look more certain than it really is"(PositionIsEverything) | 시각화 신뢰도 과신 리스크 |

---

## 2. 선정 기준 및 최종 선정 (자동 결정 내역 포함)

### 선정 기준 (가중치 자동 결정)
1. **설계 패턴 차용도(35%)**: Tempus 코드에 직접 이식 가능한 아키텍처/셰이더/상태 설계가 1차 소스에서 확인되는가
2. **검증 가능성·품질 프로세스(25%)**: 테스트·벤치마크·성능 측정·문서화의 실체가 확인되는가
3. **도메인 근접도(20%)**: 천문·기상 시각화·하늘 렌더링·위치·i18n 영역과 겹치는가
4. **사용자 피드백 축적도(10%)**: HN·이슈 등 실사용자 반복 칭찬·불만 데이터가 존재하는가
5. **라이선스·운영 안정성(10%)**: MIT/BSD/Apache 차용 가능성, 활성도

### 최종 선정 대상 (Phase 3 심층 대상 12개)

| ID | 대상 | 카테고리 | 선정 사유 (한 줄) |
|---|---|---|---|
| D1 | Windy.com | 경쟁 상용 | 시각화·모델 비교·레이어 UX의 사실상 표준, 프리미엄 가격·기능 경계 명확 |
| D2 | Ventusky | 경쟁 상용 | 동일 도메인+프리미엄 페이월 실험, 사용자 불만(줌 바운스·CPU)까지 1차 확보 |
| D3 | Zoom Earth | 경쟁 상용 | "지금" 관측(위성 10분·레이더 nowcast) 포지셔닝, Tempus 실시간성 강화 레퍼런스 |
| D4 | Stellarium Web Engine | OSS | AGPL·C emscripten 천체 렌더러, 대기 시뮬·레이어 확장 구조 |
| D5 | takustaqu/atmosphere | OSS | Tempus와 가장 근접한 단일 셰이더 스카이, 10운형·월령·오로라, 성능 실측 문서 |
| D6 | SkyeShark/Eanpa-Sky | OSS | Three.js WebGPU TSL 볼류메트릭 스카이·웨더, 품질 티어·파노라마 캡처 최적화 |
| D7 | maxliebscher/AllWeatherJS | OSS | 통합 바람 시뮬레이션(구름·비·식생·물), URL 상태·사운드·키보드 |
| D8 | ramenprotokol/sky-report | OSS | 실측 METAR→하늘, 정직한 한계·품질 강등·교차검증 테스트 |
| D9 | vsergeev/briefsky | OSS | 다중 공급자 어댑터, URL 상태 불변성, 불가 공급자 사유 문서화 |
| D10 | cambecc/earth (nullschool) | OSS+정체 | 파티클 wind flow, 3D globe, 장수 서비스의 정체 원인 |
| D11 | mourner/suncalc + open-meteo | OSS(기반) | Tempus 태양·월 로직 및 데이터 소스의 상위 표준·약관 경계 |
| D12 | Dark Sky→WeatherKit / Ventusky/Windy 사용자 피드백 묶음 | 실패·피드백 | 공급자 종속·인수 후 종료·페이월·성능 비판 등 이탈 트리거 원천 |

### 제외 후보 및 사유
- **CesiumGS/cesium**: 3D 지구본 표준이나 16k★·1738 issues 규모와 Tempus의 "하늘 중심 1화면" 범위에 과대, 번들 부담 큼 → 인접 참조만.
- **pmndrs/drei**: React 전용, Tempus는 바닐라 TS → atmos 경유 간접 참조.
- **erikflowers/weather-icons**: 정체(2023 이후 무갱신, 106 issues), Meteocons로 대체.
- **meteoblue/WeatherSpark/MyRadar/RainViewer/Blitzortung**: 1차 문서·피드백 검증 깊이 대비 선정 12개 우선순위 낮음 → 보조 참조.
- **Apple Weather/Google Weather/CARROT**: 네이티브 전용, 웹 코드 차용 불가.
- **three.js 본체**: 이미 Tempus가 의존(0.187), 직접 차용 대상 아닌 기반.
- **Pirate Weather**: 데이터 공급자 대체(Dark Sky 호환)로 실패 사례 문맥에서만 인용, 렌더·UX 차용원 아님.

### 자동 결정 내역 (Phase 2)
| 결정 항목 | 선택 값 | 근거 |
|---|---|---|
| 카테고리별 후보 상한 | 카테고리당 8~10개 스캔, 핵심 12개 선정 | 1차 검증 가능성·Phase 4 매트릭스 가독성 |
| 선정 가중치 | 설계 차용 35 / 검증 25 / 근접 20 / 피드백 10 / 라이선스 10 | 코드 이식 가능성 우선 |
| 라이선스 기준 | MIT/BSD/Apache=차용 가능, AGPL=개념만 참조·코드 복사 금지, Ms-PL=참조만 | Stellarium Web(AGPL-3.0), Open-Meteo(AGPL 서버/CC-BY 데이터), Lively(Ms-PL) |
| 성능 수치 검증 기준 | 공식 PERFORMANCE.md 실측·테스트 명령 실재 여부 | atmosphere 벤치마크 표·E2E·375 테스트 확인 |
| 가격 기준일 | 2026-12-22~26 확인 값(App Store/공식 구독 페이지) | 변동 가능성 명시, 공식 페이지 확인 불가 항목은 "미확인" 표기 |
