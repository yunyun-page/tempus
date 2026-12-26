# 03. Deep Dive Analysis — 6대 축 대조 인덱스

Phase 3는 분량·대상군별 가독성을 위해 3개 하위 문서로 분할 저장했다. 모든 하위 문서는 6대 축(① 기능 완성도·엣지 케이스 ② UX/UI·인터랙션 ③ 아키텍처·코드베이스 설계 ④ 성능·최적화 ⑤ 안정성·보안·운영성·라이선스 ⑥ 실제 사용자 피드백·이탈 트리거)을 각 대상마다 Tempus 현재 코드베이스와 1:1 대조한다.

## 하위 문서

### [03a-competitors-commercial.md](./03a-competitors-commercial.md)
- **D1 Windy.com** — 50+ 레이어·15+ 모델, Premium $24.99/yr(자동갱신)·$37.99(1회), HN 칭찬(모델 비교·레이더)과 시각화 과신 리스크
- **D2 Ventusky** — 4모델·16고도·오로라 확률, Premium $4.99/mo·$19.99/yr(US App Store 2026-12-22), 줌 바운싱·단위 불만·CPU 포화 비판·페이월 확대
- **D3 Zoom Earth** — 위성 10분·NASA FIRMS 일 1회·레이더 nowcast·허리케인, "updated daily, not live" 표기 원칙
- **D12a 실패: Dark Sky→WeatherKit** — API 2023-03-31 종료, JWT+$99/yr, 전환기 48시간 장애, 공급자 종속 리스크
- **D12b 정체: cambecc/earth(nullschool)** — 2014년 스택 방치, 히스토리 오염, 상태 관리 결함

### [03b-oss-sky-renderers.md](./03b-oss-sky-renderers.md)
- **D5 takustaqu/atmosphere** — 단일 WebGL1 셰이더·의존성 0, 10운형·월령·월식·오로라·유성우·22° halo·무지개, PERFORMANCE.md 실측 표(30씬, GPU 중앙값, 27/30 화소 일치, gzip 97,701B), uniform 변경분만 전송, 정지 판정 캐시
- **D6 SkyeShark/Eanpa-Sky** — Three.js WebGPU TSL, 품질 티어·Balanced 60+ FPS·구름 파노라마 캐시, WebGPU 전용(Chrome/Edge)·early 0.2·오디오 라이선스 혼재
- **D7 maxliebscher/AllWeatherJS** — 통합 바람·물기 시뮬레이션(구름·비·식생·재질), URL 상태(`?season=winter&time=16:43`), Space/Home 키보드, reduced-motion 미디어 대체
- **D8 ramenprotokol/sky-report** — METAR 실측→레이마칭 하늘, 4단 품질 자동 강등, 12개 녹음 샘플 오프라인, "How this is drawn" 매핑 UI, 400개 디코더 교차검증·astropy 0.03°, Workers 프록시, Honest Limitations
- **D4 Stellarium/stellarium-web-engine** — WebGL 천문 엔진, 10억+ Gaia·HiPS·대기 시뮬, AGPL-3.0+CLA(복사 금지), HN 위치 설정·현지화 지적
- **D4b HugoluizMTB/webgl-weather** — Plain WebGL2 무라이브러리, 물리 빗방울

### [03c-weather-apps-and-adjacent.md](./03c-weather-apps-and-adjacent.md)
- **D9 vsergeev/briefsky** — 공급자 5종 어댑터(`src/providers/`, `src/geocoders/`), URL 파라미터에 전 설정 보존, 미지원 공급자 사유 문서, HN 불만(기압·텍스트 요약·단위·위치 표시)
- **D11a mourner/suncalc** — Meeus 기반, 일출/일몰/박명 3단·월출몰·월위상, SunCalc 이슈의 월위상 1~3h 오차·ra/dec 미노출
- **D11b open-meteo/open-meteo** — 16일 시간별·80년 히스토리·80+ 모델, 공식 약관(비상업 10k/day·5k/hour·600/min, CC-BY 4.0, Cloudflare 사용자별 제한), 유료 1M/5M/50M+, Tempus가 현재 필드 극소수만 사용
- **D10b Meteocons(weather-icons)** — MIT 애니메이션 SVG v3.0, reduced-motion 정지 필요성
- **D10c parthchandak02/atmos** — Open-Meteo→R3F 매핑표, localStorage 캐시+`cached/fallback` 스탬프
- **D10d globe.gl** — ThreeJS 3D 지구본 컴포넌트(day-night-cycle 예제)
- **D10e rocksdanister/lively** — "fullscreen 시 0% CPU/GPU" 일시정지 원칙(Ms-PL)
- **D12c 피드백 종합** — 반복 칭찬 5, 최악 불만 Top 5(단위·성능·데이터 공백·페이월·위치/상태 소실), 이탈 결정 계기, Tempus 취약 지점 5

## 6대 축 핵심 갭 요약 (Phase 4 입력)

| 축 | Tempus 현재(근거) | 외부 레퍼런스 우위 | 도입 후보 |
|---|---|---|---|
| ① 기능·엣지 | 현재 시점+일출일몰만(weatherService.ts 520-529행), localStorage 위치/캐시 없음, reload 시 도시 소실 | Open-Meteo 시간별 16일·minutely_15·기압·습도·돌풍·UV; briefsky URL 다중 위치; atmos localStorage 캐시 | 예보 타임라인+강수 종료 예측, localStorage 상태/캐시, URL 딥링크 |
| ② UX·인터랙션 | 텍스트 상태만, 키보드 Esc/dblclick만, URL 상태 없음, 재현 테스트 부재 | sky-report "How this is drawn"·4단 품질, AllWeatherJS URL+Space/Home, Meteocons SVG, Windy 컨트롤 피드백 | 설명 인터랙션, 단위 토글, 키보드 단축키, 상태 공유 |
| ③ 아키텍처 | main.ts 974행 단일 클로저, weatherService 4책임 결합, 공급자 1개 | briefsky providers/geocoders 계층, sky-report Workers 프록시, atmosphere 렌더러/앱 분리 | provider/geocoder 분리, Worker 프록시, main.ts 분해 |
| ④ 성능 | 매 프레임 uniform 전량 대입(P-1), 품질 2단(DPR 1.75), GPU 벤치 없음, modal open 중 rAF 유지 | atmosphere 변경분 전송·정지 캐시·GPU 벤치, Eanpa 파노라마 캐시·품질 티어, sky-report 4단 자동 강등, Lively fullscreen 0% | uniform dirty, 자동 품질 강등, rAF 정지, 벤치 프로토콜 |
| ⑤ 안정성·운영 | Open-Meteo 단일·CC-BY 출처 미표기·AGPL 무관, lint 부재, WebGL context loss 복귀 테스트 없음, LICENSE 파일 없음 | Open-Meteo 약관(Cloudflare 권장·출처), sky-report 교차검증·Worker, atmosphere context loss 검증 | 출처 표기, lint, 교차검증 테스트, LICENSE, context loss 자동화 |
| ⑥ 피드백·이탈 | 저부하·a11y·i18n·가입0 강점 | 이탈 요인: 단위 불일치·데이터 공백·페이월·위치 불확실·성능 퇴행 | 미래 강수 종료 시각, 기압/습도/체감, "근거" 표시 |
