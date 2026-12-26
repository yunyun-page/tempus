# 00. FINAL REVIEW — Tempus 벤치마킹 종합 검토물 및 고도화 청사진

> 작성일: 2026-12-26 · 입력: `01-as-is-baseline.md`, `02-discovery-and-selection.md`, `03-deep-dive-analysis.md`(+`03a`/`03b`/`03c`)
> 기준: Tempus main(origin/main과 동기) + 작업 트리 reevaluate, 테스트 197/197 통과(vitest 5.1.2, 26파일 1.73s), 프로덕션 빌드 실측(저장소 외부 임시 출력).
> 원칙: 확인 불가 항목은 `미확인` 표기. 모든 수치·인용은 1차 출처(코드·README·공식 페이지·HN 원문) 근거.

---

## 1. Executive Summary

### 1-1. Tempus의 객관적 위치
Tempus는 **"현재 시점의 하늘을 실시간으로 재현하는 브라우저 경험(월페이퍼 지향)"** 영역에서 **렌더러·크롬·접근성·운영 기본기**가 이미 상위권인 초기(0.1.0) 제품이다.

- **강점(코드·실측 근거)**:
  1. WebGL 하늘 + CSS 그라데이션 0ms 폴백 + 3프레임 후 페이드인(`src/engine/skyCanvas.ts` 81-98, 140-143행) — "빈 화면 없음" 구조.
  2. 특수현상 8종(storm·blizzard·hail·aurora·dust·rainbow·heat·frost) 셰이더 발현 + 실데이터 조건부 발현(`src/engine/three/skyRenderer.ts` 489-526행) + 유리창 빗방울/성에(`src/engine/three/weatherSystem.ts` 271-397행) + GPU 파티클·번개·바람(`windSystem.ts`).
  3. 저부하 런타임: reduced-motion 시 WebGL 비활성 + 1Hz 정적 스케줄(`src/utils/frameScheduler.ts` 96-105행), 탭 hidden 시 정지, DPR 1.75 클램프(`skyRenderer.ts` 185행), 초당 캐시(`src/engine/frameCache.ts`)·Intl formatter 캐시(`src/engine/solar.ts` 41행).
  4. 접근성·i18n: `inert` 크롬 숨김(`src/ui/chromeVisibility.ts`), 포커스 트랩·복귀(`globeModal.ts` 104-127, 164행), polite live region(`liveRegion.ts`), ko/en 완전 이중언어(`i18n.ts` 259행), SRI 폰트(`index.html` 36-64행) + CSP/HSTS(`public/_headers`).
  5. 테스트 197개 통과, CI(감사·타입·테스트·빌드), 자동 업데이트(`autoUpdate.ts`), Actions SHA 핀.
- **약점(구조적)**: 현재 시점 데이터만 사용 → **미래 예보/추세/예측 종료 시각 전무**, 위치·설정 상태 비지속·비공유, Open-Meteo 단일 의존(비상업 약관·출처 표기 없음), `main.ts` 974행 단일 오케스트레이션, 자동 품질 강등·GPU 실측 벤치 부재, 번들 주 청크 572.03kB(gzip 145.56kB) > Vite 500kB 경고 실측.
- **시장 포지션**: Windy/Ventusky/Zoom Earth(지도·다모델·관측)와 **정면 경쟁이 아니라 상호 보완**. Ventusky HN 댓글 "이걸 라이브 월페이퍼로 쓰고 싶다"(aneidon)와 Lively의 월페이퍼 수요가 Tempus 포지션의 시장 존재를 입증. 경쟁작의 공통 약점(정보 과밀·CPU 포화·페이월·위치 불확실)이 Tempus 강점과 반대편에 있음.

### 1-2. 가장 치명적인 격차 Top 5
| 순위 | 격차 | 현재 근거(파일·행) | 벤치마크 대비 | 치명도 근거 |
|---|---|---|---|---|
| 1 | **데이터 깊이·미래 예보 전무** | `weatherService.ts` 520-529행: current 8필드 + daily sunrise/sunset만 | Open-Meteo가 16일 시간별·minutely_15·기압·습도·돌풍·UV·AQI 제공; briefsky HN "기압 시간별 예보 없음" 불만; Dark Sky 핵심 "비 언제 그침" 상실감 | 실사용 목적(우산·외출)을 못 채워 '보기용'에 머묾 |
| 2 | **상태 지속·공유 불가(위치/설정/딥링크)** | localStorage 키 7종에 city 없음; share는 origin URL만(`main.ts` 697-731행) | briefsky "모든 설정을 URL 파라미터에 보존→다중 위치 북마크"; AllWeatherJS 주소창 상태; atmos localStorage 캐시+cached/fallback | reload 시 도시·테스트 소실, 공유 시 상대가 다른 하늘을 봄 |
| 3 | **단일 데이터 공급자·약관/출처 미표기** | Open-Meteo+BigDataCloud+geojs.io direct call 3개(`public/_headers` 2행); CC-BY 출처 UI 없음 | Open-Meteo 약관: 비상업 10k/일·5k/시·600/분, CC-BY 4.0, Cloudflare 권장; Dark Sky→WeatherKit 공급자 종속 실패; briefsky 5개 공급자 어댑터+사유 문서 | 약관 위반·차단·종료 시 서비스 전체 정지 |
| 4 | **성능 실측·품질 강등·최적화 여지** | 매 프레임 phenom 9종 lerp·uniform 전량 대입(`skyRenderer.ts` 528-538, 429-569행); 품질 2단(DPR 1.75 고정); modal open 중 rAF 유지(`main.ts` 855행만 return); skyRenderer 청크 572.03kB/gzip 145.56kB 실측·Vite 500kB 경고 | atmosphere: 변경분만 GPU 전송(정지 상태 전송 0회)·정지 판정 캐시·GPU 타이머 벤치·30씬 화소 회귀; Eanpa: 품질 티어·구름 파노라마 캐시; sky-report: 4단 자동 강등; Lively: fullscreen 시 0% GPU | 저사양·모바일 체감 품질 편차, 회귀 감지 수단 없음 |
| 5 | **아키텍처 결합·검증 공백** | `main.ts` 974행 단일 클로저(크롬 9종·위치·날씨·프레임·공유·업데이트); `weatherService.ts` 521행에 공급자·캐시·위치탐지·역지오코딩 4책임; lint 0; E2E·axe·context-loss 테스트 0; LICENSE 파일 없음(저장소 루트) | briefsky `providers/`·`geocoders/` 계층; sky-report Worker 프록시·교차검증 테스트(astropy 0.03°, 400 METAR); atmosphere context loss 검증·375 테스트; SunCalc 이슈가 보여준 정밀도 신뢰 | 기능 추가마다 회귀 위험·공급자 교체 불가·법적/보안 문서 미비 |

### 1-3. 가장 강력한 벤치마크 톱 3
1. **takustaqu/atmosphere (D5, MIT)** — Tempus와 가장 동등한 "단일 하늘 렌더러"이면서 Tempus가 놓친 **관측 단위 날씨 계약**, 10운형·월령·월식·광학 현상, **재현 가능한 GPU 벤치마크(PERFORMANCE.md)** 와 uniform dirty/정지 캐시 최적화를 1차 문서로 보유. 즉시 이식 가능.
2. **vsergeev/briefsky (D9, MIT)** — 데이터 계층의 정답: `providers/`·`geocoders/` 어댑터, **URL 상태 불변성**, 미지원 공급자 사유 문서화, 사용자 불만(기압·텍스트 요약·단위·위치 표시)이 Tempus Track A/B 우선순위와 정확히 일치.
3. **ramenprotokol/sky-report (D8, MIT, 동일 Cloudflare Workers 스택)** — 신뢰·운영의 정답: **4단 자동 품질 강등**, 녹음 샘플 오프라인 폴백, "How this is drawn" 데이터↔시각 설명, 교차검증 테스트, Worker 프록시, Honest Limitations 명시.

*(준우수: Eanpa-Sky의 품질 티어·파노라마 캐시, Open-Meteo 공식 약관의 Cloudflare 친화 한도, SunCalc의 박명·월출몰 API, Meteocons의 MIT 애니메이션 아이콘.)*

### 1-4. 자동 결정 내역 (전 Phase 통합)
| # | Phase | 결정 항목 | 선택 값 | 근거 |
|---|---|---|---|---|
| 1 | 1 | 기준 커밋 | origin/main 최신(ccc1471 이후 작업 트리) + AGENTS/README 미추적 파일은 읽기만 | git status 확인, 수정 금지 |
| 2 | 2 | 후보 스캔 범위 | 4카테고리, GitHub/웹/HN/공식 문서 병행, 카테고리당 8~10개 | 1차 검증 가능성 |
| 3 | 2 | 선정 가중치 | 설계 차용 35 / 검증 프로세스 25 / 도메인 근접 20 / 피드백 10 / 라이선스 10 | 코드 이식 가능성 최우선 |
| 4 | 2 | 라이선스 정책 | MIT/BSD/Apache=코드 차용 가능, **AGPL-3.0(Stellarium Web, Open-Meteo 서버)=개념만**, Ms-PL(Lively)=참조만, CC BY-NC-SA 오디오(Eanpa)=미사용 | 배포 정적 사이트 전염·비상업 제약 회피 |
| 5 | 2 | 가격 기준일 | 2026-12-22~26 확인값(App Store/공식 구독 페이지) | 시점차 명시, 공식 페이지 미표기 항목은 미확인 처리 |
| 6 | 3 | 직접 대조 기준 | Phase 1 파일·행 번호를 모든 대상 대조의 기준선 | 재현성 |
| 7 | 3 | HN 피드백 사용 범위 | 스토리·댓글 원문(Algolia API)만 인용, 2차 블로그는 보조 표기 | 1차 출처 원칙 |
| 8 | 4 | Track 분류 기준 | Track A=기존 구조 유지로 1주 내 가능·파일 1~2개 국소 변경; Track B=신규 데이터·UI 흐름·차별화; Track C=레이어/렌더러/배포 구조 개편 | "즉시 투입·고임팩트" 정의 |
| 9 | 4 | 번들 수치 | 저장소 밖 `%TEMP%/tempus-bench-dist`로 `vite build --outDir` 실측(Node/Vite 동일) | 기존 산출물·dist 무수정 원칙 |
| 10 | 4 | Breaking Change 판정 | 공개 API/저장 키/URL 계약 변경만 Breaking으로 표기; 내부 리팩토링은 비파괴 | 사용자 영향 기준 |
| 11 | 전 Phase | 미확인 처리 | 1차 소스에서 확인 안 된 수치·기능은 추측하지 않고 `미확인` 명시 | 지시 규칙 5 |

---

## 2. 종합 비교 매트릭스 (1:1)

> 열: 기능 / UX·디자인 / 아키텍처 / 성능 전략 / 라이선스·가격 / 핵심 강점 / 핵심 약점. Tempus를 첫 행에 고정.

| 대상 | 기능(대조 핵심) | UX/디자인 | 아키텍처 | 성능 전략 | 라이선스/가격 | 핵심 강점 | 핵심 약점 |
|---|---|---|---|---|---|---|---|
| **현재 Tempus** | 현재 순간 날씨 8필드+일출일몰, 12도시, 테스트 패널(특수현상 8), ko/en, 특수현상 실데이터 조건 발현 | 미니멀 HUD(시계·4열 그리드·HEX swatch), zen/idle/fullscreen, a11y·i18n 강함, 예보/아이콘·단위 토글·URL 상태 없음, 월령/박명 UI 없음 | Vite6+TS strict+Three0.187, `main.ts` 974행 오케스트레이션, engine/ui/utils 분리, `skyCanvas` 파사드 지연 청크, 공급자 1개 | 0ms CSS 폴백, 3프레임 페이드인, FrameScheduler(rAF/정적 1Hz), FrameInputCache, DPR≤1.75, reduced-motion WebGL off, **uniform 매 프레임 전량·품질 2단·벤치 없음**, 번들 실측 main 27.89kB gzip+skyRenderer 145.56kB gzip+CSS 8.59kB | 코드 MIT 계열(three 등), **LICENSE 파일 없음**, 무료·API키 0, Open-Meteo 비상업 약관·출처 미표기 | 하늘 경험·a11y·i18n·저부하·자동업데이트·197 테스트 | 예보·상태 지속/공유·공급자 다변화·성능 실측 부재 |
| Windy.com | 50+ 레이어, 15+ 모델 비교, 허리케인, 웹캠, 항공/해양, 레이더/위성/낙뢰, 알림 | 지도 중심 컨트롤 밀도, 타임라인, 다국어; 시각화 과신 리스크(보조 기사) | 클로즈드, 소비자/개발자 API 분리(내부 미확인) | 대규모 클라이언트 지도 렌더(수치 미확인) | 독점; Premium $24.99/yr 자동갱신·$37.99 1회(공식); 무료 핵심 | 모델 비교·레이어·레이더 깊이 | 과밀·과신 리스크·프리미엄 게이트·가격 변동 |
| Ventusky | 4모델, 16고도, 돌풍, AQI·UV·**오로라 확률**, 프리미엄: 구름·기압·풍속·해양·습도·가시거리 | 지도+타임라인, 줌 바운싱·기본 화씨·날짜 형식 불만(HN) | 클로즈드(미확인) | 풀 애니메이션 지도 CPU 포화 비판(HN 반어) | 독점; Premium $4.99/mo·$19.99/yr(US App Store 2026-12-22), Premium+ $5.99/$24.99; 과거 $4/yr→인상 | 레이어 수·오로라 확률·가격대 | 페이월·단위 강제·줌 불만·CPU 비판 |
| Zoom Earth | 위성 10분·HD 하루2회·FIRMS 일1회·레이더 nowcast·허리케인·ICON/GFS | 즉시 지도·가입 불필요·타임라인·측정 도구 | 클로즈드 타일/데이터 파이프라인(미확인) | 갱신 주기·표시 주기 분리("updated daily, not live" 명시) | 독점; Pro $1.99/$11.99 앱스토어(기간 미표기) | '지금' 관측·허리케인 | 모델 수 적음·포인트 예보 약함 |
| briefsky | 다중 공급자 5종, Dark Sky풍 시간별/일별, 다중 위치 북마크, 10일 | 가볍고 정보 밀도 좋은 UI, 위치 표시 약점(HN), 단위 자동 미흡 | **Svelte5+TS, `providers/`·`geocoders/` 계층, URL 상태 불변** | 클라이언트 전용, Vite6, 공급자별 캐시 분리 | MIT; 무료·키 없이 Open-Meteo; 쿠키/광고 없음 | 어댑터·URL 상태·공급자 사유 문서 | 렌더 경험 없음·기압/텍스트 요약 부재 |
| atmosphere | 단일 셰이더: 10운형·월령·월식·오로라·유성우·22° halo·무지개·해면·가시거리, 관측 단위 날씨 계약 | 라이브러리(UI 없음), `set()` 수초 전환, 데모 | 무의존 WebGL1·단일 프래그먼트·React 래퍼 분리·e2e/bench | **PERFORMANCE.md**: GPU 타이머 30씬 90프레임, 27/30 화소 일치, 변경분만 uniform(정지 0회), 정지 판정 0.022ms→0.00003ms, gzip 97,701B(+0.85%) | MIT; ★10(소규모), 테스트 375+E2E 17 | 렌더 물리·천문·광학·검증 문화 | 커뮤니티 규모 작음·앱 기능(위치/데이터/i18n) 없음 |
| Eanpa-Sky | WebGPU TSL 스카이+8날씨+번개+3세계+PBR 월드·비/자국·웅덩이 | 인월드 UI·품질 티어·시작 단계 표시 | vendored three r186 패치·engine/docs/qa 분리·리뷰 보고서 누적 | **품질 티어·구름 파노라마 캐시·Balanced 60+ FPS 목표**, WebGPU 전용 | MIT 코드, 오디오 일부 CC BY-NC-SA, 3D 자산 CC0/NASA/Tycho; ★61 | 볼류메트릭·최적화 티어·문서화 | early 0.2·WebGPU 전용·한국어/데이터 없음 |
| AllWeatherJS | 절차적 하늘·비·눈·스테레오 사운드, 단일 바람·물기 시뮬레이션 전파, 4계절·토네이도·번개 | **URL 상태·Space/Home·reduced-motion 대체 미디어**·프리셋 | WebGPU&WebGL2·examples/docs/research 분리·test | 구체 수치 미확인 | MIT; ★141, 이슈 0, 활성 | 통합 시뮬레이션·URL/키보드 UX | 실데이터·위치·i18n 없음 |
| sky-report | METAR 실측→레이마칭, 4층·연무(Koschmieder)·지표풍·태양, 12녹음 오프라인, "How this is drawn" | 30초 경험·그룹↔하늘 하이라이트·B612 차트 라벨·쿠키0 | **Cloudflare Workers 프록시**·functions/worker/tests/docs | **4단 자동 품질 강등**·단일산란 대기·녹음 SWR | MIT; NOAA 공공; Workers 무료 플랜 | 신뢰·정직성·교차검증·동일 인프라 | 공항 ICAO 협소·달 없음·4층 제한 |
| Stellarium Web | 대기 시뮬·10억+ Gaia·HiPS·별자리·레이어 | HTML UI 캔버스 오버레이, 위치 설정 번거로움·현지화 부족(HN) | C++→wasm(emscripten)·CLA | 수치 미확인 | **AGPL-3.0**(복사 금지)·GPL 계열 | 천문 데이터·정확도 | 라이선스 전염·무거움 |
| earth(nullschool) | 풍향 파티클·3D globe·NOAA GFS 3시간·다층 데이터 | 상태/히스토리 오염·확대 결함(HN) | 2014 스택(express3/grunt), 개인 유지보수 | 파티클 시각화(수치 미확인) | MIT | 장수·데이터 풍부·"living Earth" | 정체·구식 스택·결함 방치 |
| suncalc / open-meteo | 일출·박명 3단·월출몰·월위상 / 16일 시간별·80년·80+ 모델·AQI·해양 | 라이브러리/API | 무의존 단일파일 / Swift 서버+글로벌 엣지 | 순수 삼각함수 / <10ms 주장·GeoDNS | BSD-2 / AGPL 서버·**데이터 CC-BY 4.0**·비상업 10k/5k/600·유료 1M/5M/50M+ | 표준 계산·데이터 범위·Cloudflare 친화 | SunCalc 월위상 오차 이슈·약관 경계 |
| Dark Sky→WeatherKit(실패) | 종료된 앱·API → JWT+유료 WeatherKit | "데이터 시각화 걸작" 애도(HN) | 단일 공급자 종속 | 전환기 48h 장애 | $99/yr 멤버십+호출 요금 | 교훈: 종속·종료 리스크 | 서비스 상실·데이터 누락·지원 부재 |

---

## 3. 차용할 베스트 프랙티스 vs 절대 피해야 할 안티패턴

### 차용 (Best Practices)
| 영역 | 베스트 프랙티스 | 출처 | Tempus 적용 지점 |
|---|---|---|---|
| 렌더러 성능 | uniforms 변경분만 GPU 전송, 정지 상태 판정 캐시, 화소 비교+GPU 타이머 회귀 벤치 | atmosphere PERFORMANCE.md | `skyRenderer.render()` 429-569행 |
| 품질 적응 | 성능 기반 3~4단 자동 품질 강등, reduced-motion 정지 | sky-report 4단, atmosphere, Eanpa 티어, Tempus 기존 reduced-motion | `skyRenderer` DPR·파티클·클라우드 단계 |
| 렌더 계약 | 관측 단위 날씨 계약(cloudCover 0..1, visibility km, thunder 0..1, precipitation mm/h) | atmosphere README | `effectiveWeather.ts`/`WeatherSnapshot` 정규화 |
| 데이터 계층 | `providers/`·`geocoders/` 어댑터, 미지원 사유 문서, URL 파라미터 불변 상태(다중 위치) | briefsky README, AllWeatherJS | `weatherService.ts`, `main.ts` |
| 신뢰 UX | "How this is drawn" 데이터↔시각 매핑, 녹음 샘플 오프라인, `cached/fallback` 스탬프, Honest Limitations | sky-report, atmos | HUD/테스트 패널/모달 |
| 운영 | Worker 프록시로 업스트림 보호·캐시, 공공데이터 출처·CC-BY 표기, 약관 한도 내 호출 | sky-report, Open-Meteo terms | 신규 Worker 함수, HUD footer |
| 테스트 | 외부 표준 교차검증(astropy 0.03°, 400 METAR), context-loss 복귀, Playwright E2E, 375 단위 | sky-report, atmosphere | `solar.ts`/`skyPalette.ts`/`skyCanvas.ts` |
| 상태 절전 | 타 앱 전체화면/백그라운드 시 0% GPU 정지 후 즉시 복원 | Lively README, Tempus 기존 scheduler | `frameScheduler.ts`/`main.ts` |
| 디자인 자산 | MIT 애니메이션 SVG + reduced-motion 정적 대체 | Meteocons | HUD 조건 아이콘 |
| 천문 정밀도 | 일출·일몰·박명 3단·월출몰·굴절 보정, DST 정확 약어 | SunCalc, Intl | `solar.ts` |

### 절대 피할 안티패턴
1. **단일 데이터 공급자·약관 무시 종속** — Dark Sky API 종료·WeatherKit 전환기 48시간 장애(HN 35389403). Tempus의 현재 Open-Meteo 직접 호출+CC-BY 미표기가 씨앗.
2. **정보 과밀·시각화 과신** — Windy "시각화가 모델 불확실성을 가린다"(PositionIsEverything), Ventusky CPU 포화 비판(HN). Tempus는 미니멀 유지, 지표 추가는 접기/설명 계층으로.
3. **과도한 인터랙션 장식** — Ventusky 스크롤 줌 바운싱(HN), earth 히스토리 오염(HN). 줌·휠·상태 전환은 절제 + history.replaceState.
4. **무검증 렌더·상태 회귀** — atmosphere가 측정하지 않은 최적화를 경계하고 악화 씬을 그대로 공개한 반면, Tempus는 GPU·화소 회귀 측정 자체가 없음.
5. **라이선스 혼재·불투명** — Eanpa 오디오 CC BY-NC-SA, Stellarium AGPL 코드 복사 금지, Tempus 루트 LICENSE 부재. 자산·코드 라이선스 대장 없이 차용 금지.
6. **상태 소실 UX** — briefsky "위치 불명확", Tempus reload 시 도시 소실. 어느 위치·언제 데이터인지·캐시 여부를 항상 표기.
7. **웹 전용 강제** — Eanpa WebGPU 필수(Chrome/Edge)처럼 하위 호환 폴백 없이 신기술 전면 채택 금지(Tempus는 CSS 폴백 보유 → 유지).

---

## 4. 현재 코드베이스 적용 고도화 청사진 (To-Be Upgrade Plan)

> 각 항목 형식: **[벤치마크 출처] / [현재 문제점·실제 파일·행] / [구체적 구현·리팩토링 방안] / [기대 효과] / [도입 리스크·Breaking Change 여부]**

### Track A — 즉시 투입·고임팩트 (기존 구조 유지)

#### A1. Open-Meteo CC-BY 출처 표기 + 저장소 라이선스/린트 게이트
- **벤치마크 출처**: Open-Meteo 공식 Terms(CC-BY 4.0 수락, 비상업 한도·Cloudflare 권장) · briefsky의 공급자/라이선스 문서화 · SunCalc/Stellarium의 출처·정확도 신뢰 이슈.
- **현재 문제점**: `src/engine/weatherService.ts` 521-529행 Open-Meteo 직접 호출, `src/ui/i18n.ts`·`index.html`에 출처 문구 없음. 저장소 루트 `LICENSE` 파일 부재(읽기 전용 스캔 확인), `package.json` 9-16행 lint 스크립트 없음, CI(`.github/workflows/ci.yml` 32-45행) lint 없음.
- **구현 방안**: (1) footer 우측 `#hud-sync-label` 옆 또는 테스트 패널 하단에 "Data: Open-Meteo (CC BY 4.0) · BigDataCloud · GeoJS" 정적 링크/텍스트(`i18n.ts` ko/en 키 추가, `index.html` 309-314행 영역). (2) 루트 `LICENSE`(MIT 또는 명시 정책) + `THIRD_PARTY_NOTICES.md` 작성. (3) `eslint`+`@typescript-eslint` 또는 Biome 설정 + `package.json` `"lint"` + `ci.yml` step 추가.
- **기대 효과**: 약관 준수·법적 안전, 기여/재사용 가능성 명시, 회귀 정적 검사 강화.
- **리스크·Breaking**: 없음(문구·파일·CI 추가). UI 카피 변경은 i18n 테스트 `i18n.test.ts` 기대 키만 추가.

#### A2. 상태 지속성: 선택 도시·언어·테스트 모드·날씨 스냅샷 localStorage 캐시(캐시 상태 표기)
- **벤치마크 출처**: atmos README(localStorage 캐시+`cached`/`fallback` 스탬프) · briefsky URL 다중 위치 · Tempus `weatherService.ts` TTL 10분 캐시의 휘발성.
- **현재 문제점**: `src/main.ts` 44-46,51-58행 AppState가 메모리 전용, `getInitialLang`만 지속. selected city는 reload 시 사라짐(`selectCity` 256-278행), 날씨 캐시 Map(`weatherService.ts` 31행)도 reload 소멸, API 실패 시 메모리 last-known만 유지(`main.ts` 182-187행).
- **구현 방안**: `src/engine/statePersistence.ts` 신설(기존 `tempus_*_v1` 키 규칙): `tempus_location_v1`(CityPreset id + 좌표 스냅샷), `tempus_weather_snapshot_v1`(lat/lon 키 + fetchedAt ISO + 15필드, 저장 시각 기록). 부팅 시 저장 도시 있으면 즉시 하늘/CSS 그라데이션 복원 후 백그라운드 refresh. `WeatherSnapshot.fetchedAt`이 `Date`→직렬화 필요(`weatherService.ts` 103행). sync label에 `hud.ts` 226-246행 `cached` 상태(예: `LIVE · hh:mm` / `CACHED · hh:mm`) 추가.
- **기대 효과**: reload 즉시 같은 하늘, 오프라인/API 장애 시에도 마지막 날씨 표시, 사용자 이탈 감소.
- **리스크·Breaking**: 저장 스키마 버전 키(v1)로 롤백 안전. TTL 초과 캐시 표기 로직 테스트(`weatherService.test.ts`, `hud.test.ts`) 추가 필요. Breaking 없음.

#### A3. URL 공유 딥링크(`?city=…&lang=…&t=…` 선택적, `history.replaceState`)
- **벤치마크 출처**: briefsky "모든 설정을 URL 파라미터에 보존" · AllWeatherJS `?season=winter&time=16:43` · earth의 history 오염 반례.
- **현재 문제점**: `src/main.ts` 697-731행 공유는 `window.location.origin` 복사/Web Share 텍스트뿐 — 도시·하늘 상태 공유 불가. `globeModal` 도시 선택 시 URL 미갱신.
- **구현 방안**: `src/utils/urlState.ts` 신설 — 허용 키 `city`(12 프리셋 id 또는 없음), `lang`, `t`(테스트 모드일 때만 테스트 override 시간대, 실시간은 생략). `selectCity`·`setLang`에서 `history.replaceState`로 갱신(히스토리 오염 금지 — earth 교훈). 부팅 시 파싱해 초기 상태 적용, 잘못된 id는 무시. `share` 호출 시 현재 URL 전달(`main.ts` 719-722행 `url: window.location.href`). CSP 변경 없음.
- **기대 효과**: 공유 시 상대방이 동일 도시·언어 하늘을 봄, 바이럴 루프·북마크 습관.
- **리스크·Breaking**: URL 쿼리 파라미터 계약 신규(기존 동작에 영향 없음). lang 쿼리가 localStorage보다 우선인지 정책 테스트 필요. Breaking 없음.

#### A4. 프레임 절전·uniform dirty 최적화 + rAF 정지(모달/오프스크린)
- **벤치마크 출처**: atmosphere PERFORMANCE.md(정지 상태 uniform 전송 0회, 정지 판정 캐시 0.022ms→0.00003ms) · Lively "fullscreen 시 0% CPU/GPU" 개념 · sky-report 4단 품질의 출발점.
- **현재 문제점**: `src/engine/three/skyRenderer.ts` 528-538행 `Object.keys(phenomTargets).forEach` 매 프레임 9현상 lerp·uniform 대입, 429-569행 매 프레임 uniforms 전량 대입. `src/main.ts` 854-855행 `frame()` 첫 줄 `if (globeModal.openState) return;`은 canvas 렌더만 건너뛰고 scheduler RAF(`frameScheduler.ts`)는 계속 돎. `src/utils/autoUpdate.ts`·visibilityPoller 외 절전 조건 없음.
- **구현 방안**: (1) `skyRenderer.ts`에 `lastPhenom`·`lastSkyInputKey` 비교 후 변경 시에만 uniform·재계산(`phenomK` 접근 시 목표값 변화 없고 모든 phenom이 목표에 근접(`<1e-4`)하면 skip), `applyResize` 외 정적 uniform 재대입 제거. (2) `globeModal.openState` 동안 `scheduler`를 suspend/resume하는 `setSuspended(bool)` API를 `frameScheduler.ts`에 추가하고 `main.ts` onSelect/onClose 훅(280-291행)과 `globeModal.openState` 전환 지점에 연결. (3) `document.fullscreenElement`·`window` blur 시 일시정지는 기존 visibilityChange로 부족한 fullscreen 앱 케이스 보완(가능 범위는 Page Visibility + `hasFocus`).
- **기대 효과**: GPU 전송·CPU 보간 감소, 모달 열람 중 배터리/발열 절감, atmosphere식 회귀 측정 기반 마련.
- **리스크·Breaking**: 애니메이션 미세 차이(수치 동등성 테스트 `skyRenderer.test.ts`·`frameScheduler.test.ts` 갱신). Breaking 없음.

#### A5. 천문·시간 교차검증 + DST 약어 교정
- **벤치마크 출처**: sky-report astropy 0.03° 교차검증·SunCalc README(timeanddate/USNO 일치)·SunCalc 이슈(월위상 1~3h 오차).
- **현재 문제점**: `src/engine/solar.ts` 14-28행 `TZ_ABBR_MAP` 고정(London GMT全年, Paris CET全年, New York EST全年, Sydney AEDT全年 — DST 미반영), 155-222행 굴절 미보정 Simplified NOAA, 245-249행 `getMoonPhase` 단순 synodic 평균.
- **구현 방안**: (1) `getLocalTimeParts`(`solar.ts` 94-114행)에서 `timeZoneName: 'short'` 파트를 **항상** tzAbbr로 채택(고정 맵은 fallback), DST 테스트 케이스 추가(7월 뉴욕 EDT, 런던 BST). (2) `src/engine/__tests__/solar.crosscheck.test.ts` 신설 — 알려진 NOAA/USNO 기준점(예: 2026-06-21 서울 정오 고도 등 공개 표) 및 SunCalc(BSD-2) 결과와 고도·방위·일출일몰 오차 허용치(예: 고도 ±0.5°, 시각 ±2분) 비교. (3) `getMoonPhase`는 교차검증 결과에 따라 정밀식 교체 또는 UI 표기 시 "근사" 명시.
- **기대 효과**: 시간대·천문 표기 신뢰 확보, 회귀 방지, 추후 박명·월출몰 기능(B5)의 기반.
- **리스크·Breaking**: `tzAbbr` 값이 일부 도시에서 계절별로 달라짐(의도된 수정, `solar.test.ts` 기대값 갱신). Breaking 없음.

#### A6. 모바일/저사양 1차 품질 스위치(자동 DPR·파티클 예산) + reduced-motion 동등성
- **벤치마크 출처**: sky-report 4단 자동 강등 · Eanpa 품질 티어(Balanced 60+ FPS) · Tempus 기존 `motionPreference.ts`.
- **현재 문제점**: `skyRenderer.ts` 185,195,255,265행 `Math.min(devicePixelRatio, 1.75)` 고정, 품질 단계 없음. `weatherSystem.ts` 파티클 수 고정(세부 상수는 미확인이나 품질 연동 인자 없음).
- **구현 방안**: `src/utils/qualityTier.ts` 신설 — 초기 신호(`navigator.hardwareConcurrency`, `deviceMemory`, `pointer: coarse`, reducedMotion)로 `high|medium|low` 결정 후 `skyRenderer`에 `pixelRatioCap`(1.75/1.4/1.0)·파티클 배수·클라우드 옥타브 전달(기존 `setReducedMotion` 호출 경로 `main.ts` 662행 확장). rAF dt EMA로 지속 저프레임 시 1단 하향(low에서 정지 아님).
- **기대 효과**: 모바일 발열·프레임 저하 완화, "weather sites pin CPU" 불만(Ventusky HN) 회피.
- **리스크·Breaking**: 시각 품질 차이·테스트 스텁 필요. Breaking 없음.

---

### Track B — 핵심 기능·UX 고도화 및 차별화

#### B1. 시간별 예보 타임라인 + "비 언제 그침" 나우캐스트 (Dark Sky 공백 공략)
- **벤치마크 출처**: Open-Meteo 공식 README/문서(시간별 16일, minutely_15 강수) · briefsky HN "시간별 기압 없음"·"강수 종료 시각 상실" (Dark Sky 애도 HN 41109799) · Zoom Earth 타임라인·관측시각 라벨 원칙.
- **현재 문제점**: `weatherService.ts` 520-529행 `hourly`·`minutely_15` 미요청. `hud.ts` 170-209행 현재값만 표시. `weatherTestPanel.ts` 시간 슬라이더(323-335행)–`main.ts` `displayHourFloat` 보간(863-876행)은 이미 시간 이동 인프라 보유.
- **구현 방안**: (1) `fetchLiveWeather` 쿼리에 `&hourly=temperature_2m,precipitation_probability,precipitation,cloud_cover,wind_speed_10m,weather_code,is_day&forecast_days=2` 및 `&minutely_15=precipitation` 추가, `WeatherSnapshot`에 `hourly[]`·`minutely15[]` 선택 필드(기존 15필드 불변)와 `mapWmoCode` 재사용. (2) `src/ui/forecastStrip.ts` 신설 — HUD 하단 접이식(기본 접힘) 24시간 스트립: 현재→+24h 12~24칸, 클릭/키보드 화살표로 `displayHourFloat` 프리뷰(기존 `weatherOverride.timeHour` 무충돌 위해 별도 `previewHour` 또는 override patch 재사용). (3) 나우캐스트 배지: minutely_15 강수 시작/종료 시각 계산 유틸(`src/engine/precipNowcast.ts`) → "비 15분 뒤 그침" ko/en 문구(`i18n.ts` 키 추가). (4) sync label `LIVE · hh:mm` 유지(관측시각·예보시각 구분 표기).
- **기대 효과**: Tempus 최대 기능 격차(G-1) 해소, '보기용'→'쓰는 도구' 전환, Dark Sky 계승 니즈 흡수, 경쟁작 대비 차별점(미니멀 유지+예보).
- **리스크·Breaking**: API 호출·응답 크기 증가(캐시 TTL 유지), `WeatherSnapshot` 확장은 선택 필드로 기존 테스트 호환. 오프라인/실패 시 스트립 숨김. Breaking 없음(내부 타입 확장).

#### B2. 지표 확장(체감·습도·이슬점·기압·돌풍·UV) + "How this is drawn" 근거 패널
- **벤치마크 출처**: Open-Meteo current 변수(apparent_temperature, relative_humidity_2m, dew_point_2m, pressure_msl, wind_gusts_10m, uv_index 등) · sky-report "How this is drawn" 그룹↔하늘 하이라이트 · briefsky 불만(기압) · atmosphere 관측 단위 계약.
- **현재 문제점**: `weatherService.ts` 525행 `current=` 8필드 한정, `hud.ts` 170-209행 4~5열(기온·상태·풍속·일출몰·강수). 각 값이 하늘/셰이더에 어떻게 반영되는지 UI 설명 없음(`windSystem.ts`, `skyRenderer.ts` 489-526행 매핑은 코드에만 존재).
- **구현 방안**: (1) `current=`에 `apparent_temperature,relative_humidity_2m,dew_point_2m,pressure_msl,wind_gusts_10m,uv_index,visibility` 추가, `WeatherSnapshot` 선택 필드화, `hud.ts` `columns` 배열(170-196행)에 2차 그리드(접기 토글 또는 테스트 패널 하단)로 배치 — 정보 밀도 제어 위해 1차 4열은 유지. (2) `src/ui/howItsDrawn.ts` 신설: 테스트 패널 또는 정보 버튼에서 현재 조건의 근거(예: "WMO 95 → thunderstorm · 강풍 12m/s↑ → storm shader 1.0 · 기온 33℃↑ → heat")를 행 목록으로 표시 — `skyRenderer` phenomTargets 로직을 순수 함수 `src/engine/phenomRules.ts`로 추출해 단일 소스화 후 UI와 렌더러가 공유.
- **기대 효과**: 데이터 깊이+신뢰·교육 UX, 파워유저 만족, 렌더 규칙 테스트 용이.
- **리스크·Breaking**: `hud.ts` 그리드 렌더 로직 변경 → `hud.test.ts` 기대 갱신. 접힘 기본으로 레이아웃 시프트 방지. Breaking 없음.

#### B3. 도시 검색·좌표 입력 + 실제 3D 글로브 또는 정밀 도시 확장
- **벤치마크 출처**: briefsky 좌표 붙여넣기·다중 위치 · globe.gl(ThreeJS 3D globe, day-night-cycle) · Zoom Earth 검색/내 위치 · Stellarium HN "위치 설정 번거로움".
- **현재 문제점**: `src/engine/cities.ts` 16-113행 12개 고정, `src/ui/globeModal.ts` 12-60행 평면 equirect SVG(명칭 'Globe'와 불일치), 검색·좌표 입력 없음, labelPosMap 192-199행 하드코딩.
- **구현 방안**: (1) 모달 상단 입력 추가: Open-Meteo Geocoding API(`geocoding-api.open-meteo.com` — CSP connect-src 추가 필요) 또는 오프라인 좌표 파서(`lat,lon` 정규식) — 검색 결과 상위 8개 리스트 + 최근 도시 5개(localStorage). (2) `globeModal` 내 `WORLD_CITIES` 외 사용자 선택 위치 핀 추가(selectedId='current' 또는 `custom`). (3) 선택: 차기 단계에서 globe.gl/ThreeJS 구체로 교체하거나, 번들·복잡도 고려 시 표면을 유지하고 등시선/국경 정밀 SVG로 개선(자동 결정: 1단계는 검색+좌표+CSP 추가로 한정, 3D 교체는 Track C 검토).
- **기대 효과**: 접근 가능 도시 12→전 세계, Stellarium/Ventusky식 위치 마찰 제거.
- **리스크·Breaking**: CSP `connect-src` 변경(`public/_headers` 2행) 및 `indexHtml.test` 없음(신규 테스트), 외부 geocoding 약관 확인 필요(미확인). Breaking 없음.

#### B4. Meteocons 애니메이션 조건 아이콘 + reduced-motion 정적 대체
- **벤치마크 출처**: basmilius/weather-icons v3.0(MIT, fill/outline, Figma 원본) · 대안 erikflowers 정체 교훈.
- **현재 문제점**: `hud.ts` 176-183행 조건은 텍스트만, 테스트 패널 조건 버튼(`weatherTestPanel.ts` 233-243행)도 텍스트만.
- **구현 방안**: `public/icons/`에 사용 조건(6종 × day/night + 강수 등)만 선별 복사(라이선스 고지 `THIRD_PARTY_NOTICES.md`), `hud.ts` 그리드 조건 셀·테스트 패널에 `<img>`/인라인 SVG. `prefers-reduced-motion`·`effectiveReducedMotion` 시 정적(fill) 아이콘 또는 애니메이션 정지 CSS. 아이콘 수십 개 동시 애니메이션 금지.
- **기대 효과**: 시각 전달력·인지 속도 향상, 디자인 완성도.
- **리스크·Breaking**: 아이콘 용량·DOM 비용 → 선별 12~20개로 제한. Breaking 없음.

#### B5. 달 위상·월출몰·박명 단계 HUD/정보 확장
- **벤치마크 출처**: SunCalc(getTimes 박명, getMoonPosition/Times/Illumination) · atmosphere 천체력 기반 달 위상/월식 · Tempus `solar.ts` `getMoonPhase` 기계 계산만 존재.
- **현재 문제점**: `main.ts` 933행 `wmoCode`·`temperatureC`만 셰이더 전달, `getMoonPhase` 결과는 `skyRenderer.ts` 443행 `uMoonPhase`로만 사용 — HUD/모달 미노출. 일출·일몰만 표시(`hud.ts` 142-143행), 박명·월출몰 없음.
- **구현 방안**: `solar.ts`에 SunCalc식 `getSunTimes`(일출/일몰/시민·항해·천문 박명), `getMoonTimes`(월출/월몰) 선택 추가(교차검증 A5와 함께). HUD meta/툴팁 또는 테스트 패널 정보 영역에 달 위상명·조도%·월출몰 표시. 시각적으로는 기존 `uMoonPhase`와 정합.
- **기대 효과**: 천문 관측 사용자 니즈 충족, "심야/황혼" 라벨과 수치 일관성, 차별화.
- **리스크·Breaking**: 계산 정밀도·극지 예외(월출 없음) 처리. Breaking 없음.

#### B6. 키보드 단축키·도움말 + PWA 오프라인(매니페스트·녹음 샘플 폴백)
- **벤치마크 출처**: AllWeatherJS Space/Home·URL 상태 · sky-report 12녹음 샘플 오프라인·"RECORDED SAMPLE" 항상 표기 · Lively 절전 · Tempus `motionPreference`/`chromeVisibility`.
- **현재 문제점**: `main.ts` 827-848행 Esc만, 단축키 목록 UI 없음, `manifest.json`/service worker 없음(grep 0건), 오프라인 시 CSS 그라데이션+공백 HUD.
- **구현 방안**: (1) `?`/`/` 도움말 오버레이, Space=애니메이션 일시정지(테스트 override 아님·reduced 토글), `G`=Globe, `T`=테스트 패널, `Z`=zen, `L`=언어, `F`=fullscreen — `main.ts` onKeyDown 확장 + `i18n.ts` 도움말 키. (2) `public/manifest.webmanifest`(name/theme/start_url/display standalone/icons 192·512 — og-image 재활용 가능 확인 필요) + `sw.js`(precache 앱 셸·assets, navigation fallback) — `public/_headers` CSP는 SW self 허용. (3) 마지막 정상 WeatherSnapshot을 A2 localStorage로 보여주고 sync label에 `CACHED/오프라인` 표기(sky-report의 RECORDED SAMPLE 원칙).
- **기대 효과**: 접근성·파워유저 단축, 오프라인/불안정 네트워크에서도 하늘 유지, 설치 가능.
- **리스크·Breaking**: 자동 업데이트(`autoUpdate.ts`)와 SW 캐시 충돌 주의(새 buildId 시 캐시 무효화·skipWaiting 전략 필요, 새 테스트). CSP·`dist` 파일 증가. Breaking 없음(opt-in 설치).

#### B7. 실시간 오로라 확률(Kp)·특수현상 실데이터 확장 (차별화 실험)
- **벤치마크 출처**: Ventusky 무료 오로라 확률 레이어(AppSpicks) · Tempus `skyRenderer.ts` 495-500행 aurora가 위도 60°↑·야간·운량<35%에서만 실발현.
- **현재 문제점**: 한국(위도 37.5) 등 중위도 사용자는 오로라를 테스트 패널로만 볼 수 있음. 대기질/황사(dust)도 조건부.
- **구현 방안**: Open-Meteo Air Quality/Geomagnetic? — **오로라 Kp 데이터 공급원은 1차 확인 필요(미확인)**. 후보: NOAA SWPC planetary K-index JSON(공개) — CSP connect-src 추가·약관 확인 후 `src/engine/auroraService.ts`로 Kp 폴링(30~60분 TTL)하고 `skyRenderer` aurora 타깃에 `kp>=5` 시 중위도 확률 반영. 불가 시 테스트 패널 유지.
- **기대 효과**: "지금 내 하늘" 차별 기능, Ventusky 대비 경험 우위.
- **리스크·Breaking**: 신규 외부 의존·약관 미확인 → 도입 전 검증 필수. Breaking 없음.

---

### Track C — 구조적 리팩토링·성능 스케일링

#### C1. 데이터 계층 분리: `providers/`·`geocoders/` 어댑터 + Cloudflare Worker 프록시
- **벤치마크 출처**: briefsky `src/providers/`·`src/geocoders/` · sky-report `functions/`+`worker/` "browser talks only to this site" · Open-Meteo 약관(Cloudflare 사용자별 완화·CC-BY 4.0) · Dark Sky→WeatherKit 공급자 종속 실패.
- **현재 문제점**: `src/engine/weatherService.ts` 521행 단일 파일에 Open-Meteo fetch·캐시·위치탐지(`runLocationDetection` 397-475행)·역지오코딩(224-281행) 공존. 외부 3개 API 브라우저 직접 호출(`public/_headers` 2행). 대체 공급자 경로 없음.
- **구현 방안**: (1) `src/engine/providers/weatherProvider.ts` 인터페이스(`fetchSnapshot(lat,lon,opts): Promise<WeatherSnapshot>`) + `openMeteoProvider.ts`(현 로직 이동)·`openMeteoGeocoder.ts`·`bigDataCloudGeocoder.ts`·`geoJsLocator.ts` 분리, `weatherService.ts`는 오케스트레이션·캐시·dedupe만 유지(공개 export 유지로 내부 호환). (2) Cloudflare Worker `src/worker/index.ts`(wrangler `main` 또는 Pages Functions) — `/api/weather`가 Open-Meteo를 중계+`caches.default` 캐시(좌표·TTL 키), 응답 헤더에 `X-Data-Source`. Worker 도입 시 CSP `connect-src`를 self 단일로 축소 가능(보안 강화). (3) 약관·차단 대응으로 Pirate Weather 등 보조 공급자 어댑터 스텁(키는 Worker secret).
- **기대 효과**: 공급자 교체·폴백 가능, 키 보호, 엣지 캐시로 API 호출 절감(약관 리스크 완화), CSP 축소.
- **리스크·Breaking**: Worker 배포 경로 추가·`wrangler.jsonc` 변경, Worker 장애 시 단일 장애점 되지 않도록 브라우저 직접 fallback 플래그. `weatherService` 공개 API 유지 시 Breaking 없음; Worker URL 도입은 테스트·CSP(`public/_headers`·`indexHtml.test`) 수정.

#### C2. `main.ts` 분해(앱 컨트롤러 모듈화) + `weatherService.ts` 책임 분리
- **벤치마크 출처**: briefsky 계층 구조 · atmosphere 렌더러/React 래퍼 분리 · sky-report 관심사 분리(worker/parser/renderer).
- **현재 문제점**: `src/main.ts` 974행(1-1057 실제)이 부트스트랩·상태·위치·날씨·크롬 9종 이벤트·프레임 루프·공유·업데이트·정리까지 단일 클로저(51-1057행). 새 기능마다 파일 비대·회귀 위험.
- **구현 방안**: `src/app/` 신설 후 순수 이동(동작 불변): `chromeControls.ts`(388-735행 크롬 토글·공유·fullscreen·lowlight·motion), `idleChrome.ts`(388-777행 idle/zen/restore), `frameLoop.ts`(854-992행 frame·scheduler), `weatherSync.ts`(144-291행 날씨/위치 구독). `main.ts`는 DI 와이어링(~150행 목표). 단계적으로 테스트(`hud.test`/`chromeVisibility.test`/`idleAutoHide.test` 유지) 통과 확인하며 이동.
- **기대 효과**: 가독성·테스트 가능성·기능 추가 속도, 신규 기여 진입장벽 완화.
- **리스크·Breaking**: 대규모 이동 리팩토링 회귀 리스크 → 동작 불변(behavior-preserving) PR 분할, 기존 197 테스트 그대로 통과 기준. 공개 API 없음 → Breaking 없음.

#### C3. 렌더러 성능 거버넌스: 자동 품질 4단 + GPU/화소 회귀 벤치 하네스
- **벤치마크 출처**: atmosphere PERFORMANCE.md(30씬×3시점 화소 비교, GPU 타이머 중앙값 2라운드, 악화 씬 공개, `pnpm bench:render` 재현) · sky-report 4단 자동 강등 · Eanpa 품질 티어·파노라마 캐시 · Lively fullscreen 0%.
- **현재 문제점**: Track A A6의 1차 품질 스위치 이후에도 **측정·회귀 자동화 부재**. `frameScheduler`/`skyRenderer` 성능 수치 문서 없음. 빌드 실측: `skyRenderer-*.js` 572.03kB(gzip 145.56kB)로 Vite 500kB 경고.
- **구현 방안**: (1) `scripts/bench-render.mjs`+Playwright(headless GPU 가능 환경)로 고정 시드·시각·팔레트 20~30 상태의 프레임 시간(performance.now 샘플)과 스크린샷 해시/화소 diff, 결과 JSON을 `docs/benchmarks/`에 저장(CI는 임계 회귀 시 실패). (2) `qualityTier.ts`를 4단(ultra/high/medium/low)으로 확장: DPR cap, 클라우드 레이마칭 스텝/옥타브, 파티클 수, `uMouse` 패럴랙스 비활성 여부. (3) 클라우드 셰이더 정적 캐시(입력 키 동일 시 프레임 재평가 생략 또는 저주파 갱신 — atmosphere 정지 캐시 원리, Eanpa 파노라마 캐시 응용). (4) 번들: skyRenderer 청크 내 three 사용 서브셋 점검(three 예제 모듈 유입 여부 확인), `manualChunks`로 three 분리·장기 캐시(`/assets/*` immutable 이미 적용), 500kB 경고 정책 명시.
- **기대 효과**: 성능 회귀 조기 감지, 저사양 대응, atmosphere 수준 실측 신뢰 문서 확보.
- **리스크·Breaking**: CI GPU 가용성(headless 소프트웨어 렌더러 편차) → 절대 수치 아닌 상대 추세 기준. Breaking 없음.

#### C4. 관측 단위 렌더 계약(`WeatherRenderContract`) + WebGPU/TSL 탐색(선택)
- **벤치마크 출처**: atmosphere weather 입력 계약(cloudCover 0..1, clouds 10운형, visibility km, thunder 0..1) · Eanpa WebGPU TSL·AllWeatherJS WebGPU&WebGL2 · hugoluiz Plain WebGL2.
- **현재 문제점**: `skyRenderer.ts` 22-42행 `SkyRenderState`가 UI/날씨 필드 혼합(wmoCode, special, glassRain 등). `effectiveWeather.ts` 4-13행은 renderer 계약과 별개. 클라우드 1레이어 FBM(`cloudShader.ts` 10행 "raymarching, no domain-warp aurora")으로 atmosphere 10운형 대비 표현력 제한.
- **구현 방안**: (1) `skyRenderer` 입력을 `WeatherRenderContract`(0..1 정규화 cloudCover, precipitation mm/h, visibility km → fog density, thunder 0..1, windSpeed m/s, windDir, tempC, special)로 명시하고 `effectiveWeather.ts`가 어댑터. (2) `cloudShader.ts`에 정적 캐시·운형 파라미터(층운/적운/적란운 3~4종 블렌드) 추가 실험 — atmosphere README "10운형" 개념 참조(코드 복사 아님). (3) WebGPU/TSL은 별도 브랜치 스파이크: `WebGPURenderer`가 WebGL2 폴백 제공하나 1차 확인은 Eanpa/AllWeatherJS README 수준 → **실브라우저 호환·번들 영향 미확인** 상태로 프로토타입 후 결정(자동 결정: 현행 Three WebGLRenderer 유지, 스파이크만).
- **기대 효과**: 렌더러 교체·테스트 용이, 하늘 표현력 확장, 미래 WebGPU 대비.
- **리스크·Breaking**: `SkyRenderState` 내부 타입 변경 → `skyRenderer.test.ts`·`skyCanvas.ts` 갱신, `weatherTestPanel` override 변환. Breaking 없음(외부 공개 API 아님). WebGPU 스파이크는 프로덕션 미반영.

#### C5. 테스트·관측성 확장: E2E·a11y 자동화·시각 회귀·라이브 상태 표시
- **벤치마크 출처**: atmosphere E2E 17·context loss 복귀 · sky-report headless Chrome 스모크·교차검증 · sky-report/atmos 정직 상태 표시 · Tempus 기존 197 테스트.
- **현재 문제점**: E2E 0(Playwright 미도입), axe 등 a11y 자동 0, 시각 회귀 0, `skyCanvas` context-loss 복귀 자동 테스트 없음(`skyCanvas.test.ts` 존재하나 실제 WebGL 손실 이벤트 복귀 검증 범위 미확인), WebGL 셰이더는 소스 문자열 검증(`glassShader.test.ts` 45-58행)만.
- **구현 방안**: (1) Playwright 도입: 부팅→위치 mock→도시 전환→테스트 패널 override→globe modal focus trap→공유 URL 복원(A3) E2E, `prefers-reduced-motion`·저사양 qualityTier 경로. (2) `@axe-core/playwright` WCAG 스캔을 HUD·모달·테스트 패널 상태별 실행. (3) context loss 테스트: `WEBGL_lose_context` 확장으로 `skyCanvas` failed 전환→CSS 폴백 유지→복구 시도 확인. (4) `docs/benchmarks/` 결과·`/version.json` 빌드 감시 외 RUM은 개인정보 없이 선택(미도입 권장).
- **기대 효과**: 회귀·접근성 회귀 자동 차단, atmosphere/sky-report 수준 검증 문화.
- **리스크·Breaking**: CI 시간 증가(캐시·병렬화), Playwright 브라우저 설치. Breaking 없음.

---

## 5. 검증된 1차 출처 목록

### A. 현재 프로젝트(직접 읽기)
- `C:\Users\qqeew\Projects\tempus\index.html`, `package.json`, `vite.config.ts`, `public/_headers`, `.github/workflows/ci.yml`, `README.md`, `AGENTS.md`
- `src/main.ts`, `src/engine/skyCanvas.ts`, `src/engine/skyPalette.ts`, `src/engine/solar.ts`, `src/engine/weatherService.ts`, `src/engine/effectiveWeather.ts`, `src/engine/frameCache.ts`, `src/engine/cities.ts`, `src/engine/three/skyRenderer.ts`, `src/engine/three/weatherSystem.ts`(관련 grep), `src/ui/hud.ts`, `src/ui/globeModal.ts`, `src/ui/weatherTestPanel.ts`, `src/ui/i18n.ts`, `src/utils/frameScheduler.ts`
- 실측: `npm test` 26파일 197통과(1.73s), `npx --no-install vite build --outDir %TEMP%/tempus-bench-dist` → index JS 86.81kB(gzip 27.89kB), skyRenderer JS 572.03kB(gzip 145.56kB), CSS 40.41kB(gzip 8.59kB), index.html 25.90kB(gzip 5.91kB), 500kB 경고

### B. GitHub 저장소 1차 소스 (raw README/LICENSE/package.json/PERFORMANCE.md/docs, 검색·API 2026-12-26)
- https://github.com/open-meteo/open-meteo · https://raw.githubusercontent.com/open-meteo/open-meteo/main/README.md
- https://github.com/mourner/suncalc · https://raw.githubusercontent.com/mourner/suncalc/master/README.md · 이슈: https://github.com/mourner/suncalc/issues/105 , https://github.com/mourner/suncalc/issues/41 (검색 결과), moon phase 정확도 이슈(검색 스니펫, 2026 USNO 대조)
- https://github.com/Stellarium/stellarium-web-engine · https://raw.githubusercontent.com/Stellarium/stellarium-web-engine/master/README.md · LICENSE-AGPL-3.0.txt(파일 목록 확인) · https://github.com/Stellarium/stellarium
- https://github.com/takustaqu/atmosphere · https://raw.githubusercontent.com/takustaqu/atmosphere/main/README.md · https://raw.githubusercontent.com/takustaqu/atmosphere/main/PERFORMANCE.md · https://raw.githubusercontent.com/takustaqu/atmosphere/main/LICENSE · package.json
- https://github.com/SkyeShark/Eanpa-Sky · https://raw.githubusercontent.com/SkyeShark/Eanpa-Sky/main/README.md · LICENSE · 파일 목록(KNOWN_ISSUES.md, OVERHAUL_REVIEW.md 등)
- https://github.com/maxliebscher/AllWeatherJS · https://raw.githubusercontent.com/maxliebscher/AllWeatherJS/main/README.md · LICENSE
- https://github.com/HugoluizMTB/webgl-weather · README.md · LICENSE
- https://github.com/ramenprotokol/sky-report · README.md · https://raw.githubusercontent.com/ramenprotokol/sky-report/main/docs/details.md · LICENSE
- https://github.com/vsergeev/briefsky · README.md · LICENSE · package.json
- https://github.com/cambecc/earth · https://raw.githubusercontent.com/cambecc/earth/master/README.md · LICENSE.md · package.json
- https://github.com/parthchandak02/atmos · README.md
- https://github.com/vasturiano/globe.gl · README.md
- https://github.com/pmndrs/drei · repo metadata
- https://github.com/basmilius/weather-icons · README.md(dev 브랜치) · repo metadata
- https://github.com/erikflowers/weather-icons · repo metadata
- https://github.com/rocksdanister/lively · README.md(Ms-PL 명시) · repo metadata
- https://github.com/CesiumGS/cesium · repo metadata
- https://github.com/glass/... (해당 없음)
- GitHub Search API: https://api.github.com/search/repositories?q=open-meteo+weather+api 외 다수(검색 결과 인용)
- GitHub 이슈 검색: https://github.com/open-meteo/open-meteo/issues/1847 , https://github.com/open-meteo/open-meteo/issues/852 (검색 결과 원문)

### C. 공식 문서·약관·가격 페이지
- https://open-meteo.com/en/terms (비상업 10k/day·5k/hour·600/min, CC-BY 4.0, IP 차단, Cloudflare 권장 — 직접 fetch 본문 확인)
- https://open-meteo.com/en/pricing (유료 1M/5M/50M+, 99.9% uptime 목표, customer-api 도메인 — 직접 fetch 확인)
- https://www.windy.com/subscription (Premium $24.99/yr 자동갱신·$37.99/yr 1회, 1시간 스텝·10일·4회/일·12h 루프·1년 아카이브 — 검색 결과 본문 인용)
- https://www.ventusky.com/premium , https://my.ventusky.com/premium (가격 "-" 표시 — 직접 fetch 확인) · https://apps.apple.com/at/app/ventusky-weather-forecast/id1280984498 (연 €19.99/€24.99 — 검색 결과) · US 가격 $4.99/$19.99·$5.99/$24.99 (GodsView 2026-12-22 검색 결과)
- https://zoom.earth/ (직접 fetch 텍스트 확인: ICON 13km/GFS 22km, 타임라인/측정/검색/Pro UI 요소)
- https://briefsky.app/ (README 링크)
- https://www.windy.com/ · https://www.ventusky.com/ (직접 fetch)

### D. Hacker News 원문 (Algolia API `https://hn.algolia.com/api/v1/items/{id}` 직접 fetch)
- Windy: https://news.ycombinator.com/item?id=37187760 (387pts/128c) · https://news.ycombinator.com/item?id=28486389 (1052pts) · https://news.ycombinator.com/item?id=15094639
- Ventusky: https://news.ycombinator.com/item?id=13559581 (849pts/108c)
- Dark Sky: https://news.ycombinator.com/item?id=22739839 (894pts/576c) · https://news.ycombinator.com/item?id=35263115 · https://news.ycombinator.com/item?id=41109799 (378pts/196c) · https://news.ycombinator.com/item?id=32817555 · https://news.ycombinator.com/item?id=35389403 (WeatherKit 전환 장애) · https://news.ycombinator.com/item?id=32818658 · https://news.ycombinator.com/item?id=34329988 (Pirate Weather, 1149pts/195c) · https://news.ycombinator.com/item?id=37189804
- Stellarium Web: https://news.ycombinator.com/item?id=17906113 (364pts/48c) · https://news.ycombinator.com/item?id=40716856
- Earth.nullschool: https://news.ycombinator.com/item?id=49299364 (83pts/27c) · https://news.ycombinator.com/item?id=38370872
- Briefsky: https://news.ycombinator.com/item?id=34972839 (172pts/71c) · https://news.ycombinator.com/item?id=34948049
- Open-Meteo: https://news.ycombinator.com/item?id=46589849 (112pts)

### E. 보조 2차 문헌 (검색 결과 스니펫 — 1차 교차검증 필요 항목)
- https://www.positioniseverything.net/the-best-weather-sites/ (2026-05-17, Windy 시각화 과신)
- https://placeinsights.io/windy-vs-zoom-earth/ (2026-07-17, Zoom Earth 위성 10~15분·약관)
- https://appspicks.com/articles/windy-vs-ventusky (2026-11-05, 무료/유료 레이어 경계)
- https://worldeye.app/compare/zoom-earth-vs-windy · https://worldeye.app/compare/ventusky-vs-zoom-earth (2026-10, WorldEye 비교표·Pro 가격)
- https://iosapplists.com/windy-com-review (Windy $24.99/$29.99, Ventusky $19.99/$24.99)
- https://plimsollhq.com/articles/best-marine-weather-apps-commercial-vessels-inland-towing-2026 (Windy $24.99, 오프라인 아님)
- https://godsviewai.com/blog/ventusky-alternatives (2026-12-22 US App Store Ventusky 가격)
- https://deshittify.io/products/ventusky (2026-02 구독료 인상·페이월 이력)
- https://europeanpurpose.com/tool/ventusky (Ventusky 가격 미표시·앱 분석 도구 언급)
- https://vortexgrowthlabs.com/tool-profiles/windy , https://stack.liuhuo.org/en/discover/windy , https://lazysurfer.app/compare/is-surfline-premium-worth-it-2026.html (Windy 가격 변동 이력)
- https://nightingaledvs.com/dark-sky-weather-data-viz/ (Dark Sky eulogy, HN 35263115 링크)
- https://dev.to/jpda/darksky-to-weatherkit-from-api-keys-to-signed-jwts-269j (WeatherKit JWT)
- https://techcrunch.com/2022/06/06/finally-apples-ipad-has-a-default-weather-app/ (WeatherKit 50만 무료·구간 요금)
- https://docs.pirateweather.net/en/dev/ (Pirate Weather 문서)
- https://threejs.org/docs/ (미호출 — Three.js API는 프로젝트 의존 코드 확인 범위만)

### F. 미확인으로 남긴 항목 (추측 금지 준수)
- Windy·Ventusky·Zoom Earth 내부 아키텍처·정확한 성능 수치, Windy 웹 접근성 평가
- Ventusky 앱의 Google Analytics/Firebase 포함 여부(2차 요약만)
- Open-Meteo 실제 rate limit 임계 동작(이슈 사례만), BigDataCloud·geojs.io 약관·한도
- NOAA SWPC Kp 공개 API 약관·CORS(B7 도입 전 확인 필요)
- atmosphere npm 주간 다운로드 수, Eanpa/Hugoluiz/sky-report 별 수(검색 시점 API 한도로 일부 미취득)
- Tempus 기존 LICENSE 부재는 루트 파일 목록 기준(하위 라이선스 파일 미확인)
- Playwright/headless GPU 벤치 측정 가능 범위(본 조사 환경 미실행)
