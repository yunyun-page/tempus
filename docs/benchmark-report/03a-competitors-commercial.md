# 03a. 상용 경쟁·실패 사례 심층 해부 (Windy · Ventusky · Zoom Earth · Dark Sky/WeatherKit · earth 정체)

> 대조 기준: Tempus 현재 코드베이스 (`docs/benchmark-report/01-as-is-baseline.md`)
> 1차 출처: 각 서비스 공식 페이지, HN Algolia 원문 댓글(수집 2026-12-26), GitHub API/저장소 파일, 보조 3자 비교 기사(명시)

---

## D1. Windy.com (windy.com)

### 1) 기능 완성도 및 엣지 케이스
- **확인된 기능**: 50+ 기상 레이어, 15+ 예보 모델(ECMWF·GFS·ICON 및 지역 모델), 모델 동시 비교, 허리케인 트래커(예측 원뿔 오버레이), 웹캠 레이어, 공항/항공(airgram)·해양(meteogram) 포인트 예보, 위성·레이더·낙뢰, 사용자 알림, 즐겨찾기(계정 필요) — 출처: HN 37187760 댓글("ability to switch between the 6 forecast models or even see all of them at the same time"), PositionIsEverything 2026-05-17, WorldEye 2026-10 비교, Liuhuo 2026-09-01(즐겨찾기·알림 계정 필요).
- **엣지/복구**: 유료 API(api.windy.com, HN 댓글), 프리미엄(1시간 스텝, 10일 전망, 하루 4회+ 갱신, 레이더/위성 12시간 루프·1년 아카이브, 상세 예보 지도 — 공식 https://www.windy.com/subscription 텍스트 확인).
- **경쟁작 미해결 공백(Gap)**: "아름다운 시각화가 모델 출력을 실제보다 더 확실해 보이게 만든다 — 공식 경보와 함께 써야 한다"(PositionIsEverything). 즉 불확실성 표현(신뢰구간·앙상블 스프레드)이 사용자 인지 부담으로 남음.
- **Tempus 1:1 대조**: Tempus는 현재 시점 단일 모델 데이터(Open-Meteo best_match, `src/engine/weatherService.ts` 520-529행)로 **시공간 예보 레이어 전무**. 대신 "한 화면 하늘 경험"에 특화. Windy의 '모델 비교 UI'는 Tempus 범위 밖이나, **레이어 토글+타임라인 스크러버** 패턴은 테스트 패널 시간 슬라이더(`weatherTestPanel.ts` 323-335행)와 결합 가능.

### 2) UX/UI 및 인터랙션 디자인
- 정보 구조: 지도 중심 + 좌하단 레이어 피커 + 하단 타임라인 + 상단 검색. 한국어 포함 다국어.
- 인터랙션: 레이어 즉시 전환, 애니메이션 파티클, 포인트 예보 팝업(meteogram).
- Tempus 대비: Tempus는 "월페이퍼처럼 비워두는" 미니멀 HUD(시계·기상 4열·swatch)로 정보 밀도가 낮고, Windy는 지도 밀도가 높음. **상호 배타적 포지션**. Tempus가 차용할 것은 지도가 아니라 **컨트롤 상태의 명시적 피드백**(활성 레이어 강조, 키보드 접근) 패턴.
- 접근성: Windy 웹은 지도 캔버스 중심 — HN에서 접근성 칭찬 근거 미확인. Tempus는 `aria-pressed`, `inert`, `#sr-status-region`(`index.html` 575-582행), 포커스 트랩(`globeModal.ts` 104-127행)으로 이미 앞섬.

### 3) 아키텍처 및 코드베이스 설계
- 클로즈드 소스(비공개). 공개 확인: 소비자 앱과 별도 개발자 API(api.windy.com) 분리. 아키텍처 내부는 **미확인**.
- Tempus 시사점: 데이터 공급자/표현 레이어 분리는 이미 `weatherService.ts`(공급자) ↔ `skyPalette.ts`/`skyRenderer.ts`(표현)로 유사 구조. 공급자 어댑터 계층은 부재(briefsky D9 참조).

### 4) 성능 및 최적화
- 50+ 레이어·전 모델 비교를 웹에서 구동 → 클라이언트 렌더 부하 큼. 공식 성능 수치는 **미확인**. Tempus는 단일 씬·DPR 1.75 클램프(`skyRenderer.ts` 185행)·정적 모드 1Hz(`frameScheduler.ts` 96-105행)로 저부하 지향 — 방향 자체가 다름.

### 5) 안정성, 보안 및 운영성
- 계정/구독(자동갱신 $24.99/yr, 1회 $37.99/yr — 공식 subscription 페이지 확인), Premium에도 오프라인 아님(Plimsoll 2026-09). 라이선스: 독점.
- Tempus: 인증 불필요 퍼블릭 정적, CSP/HSTS(`public/_headers`). 운영 리스크는 데이터 약관(Open-Meteo 비상업 조항, D11 참조).

### 6) 실제 사용자 피드백 및 이탈 트리거
- **반복 칭찬**: "sailing outings의 1단계 — 대부분 예보 공급자와 잘 통합, iOS 날씨보다 나은 레이더"(LiamMcCalloway), "geeks를 위한 이상적 날씨 앱 — 6개 모델 동시 비교"(IAmGraydon), "구름·비·눈 패턴 움직임을 보는 게 최고"(nelblu), "다양한 상세 레이더 뷰를 가진 다른 사이트를 못 찾음"(mfrommil) — HN 37187760.
- **최악 불만/이탈 트리거**: (1) 시각화 과신 리스크(PositionIsEverything), (2) 과거 가격 인상 이력($25.99→$34.99 커뮤니티 문서, iosapplists), (3) 프리미엄 게이트(1시간 스텝·장기 아카이브), (4) "다른 날씨 앱들처럼 망가지지 않길" 우려(nelblu — weather.com 품질 하락 언급).

---

## D2. Ventusky (ventusky.com, Ventusky s.r.o.)

### 1) 기능 완성도 및 엣지 케이스
- **확인**: ECMWF·GFS·ICON·GEM 4모델, 16고도 기온, 체감, 강수·레이더·낙뢰·위성·돌풍·AQI·UV·**오로라 확률**, 공식 페이지(AppSpicks 2026-11-05). 프리미엄 페이월: 구름량, 16고도 풍속, 기압, CAPE/시어, 해양(파고·조류·조석·해일), 습도, 이슬점, 적설, 결빙고도, 가시거리, 7일 초과 예보.
- **Gap**: "무료 Ventusky는 Windy보다 적은 레이어, 유료는 대부분 레이어를 따라잡고 모바일 통합을 더함"(AppSpicks 요약). 즉 무료 대비 가치 차별화가 약해짐.
- **Tempus 대조**: Tempus 특수현상 8종(shader: aurora/dust/rainbow/heat/frost/hail/storm/blizzard, `skyRenderer.ts` 489-526행)은 Ventusky '오로라 확률' 같은 **실데이터 레이어를 시각 경험으로 승화**하는 방향과 동일. 단 Tempus aurora는 위도 60도 이상만 실시간 발현(`skyRenderer.ts` 498행) — 한국 사용자에게 '실시간 오로라 확률' 제공은 차별화 기회(외부 Kp 데이터 연동 필요).

### 2) UX/UI 및 인터랙션 디자인
- 지도+타임라인+레이어 메뉴의 3분할. 사용자 불만: 스크롤 휠 줌 시 **과도한 바운싱**(CamperBob2, Firefox 48), 기본 단위 화씨 불만(davidjgraph), ISO 날짜 형식 혼란(davidjgraph) — HN 13559581.
- Tempus 대조: 단위/로캘 문제는 Tempus도 유사 리스크 — **섭씨 고정, m/s 고정, ℉/mph 미지원**(`i18n.ts` windUnit `m/s`, `hud.ts` 173행 `°C`). 글로벌 확장 시 단위 토글 필요.

### 3) 아키텍처 및 코드베이스 설계
- 독점, 내부 구조 **미확인**. 모델 데이터(ICON/DWD 등) 의존.
- Tempus 대조: Tempus는 Open-Meteo 단일 의존 → Ventusky처럼 다모델 전환은 구조 변경 필요(`weatherService.ts` 공급자 추상화).

### 4) 성능 및 최적화
- HN 댓글 "Number one criteria I look for in weather sites is that they pin my CPU to 100%"(mrestko, 반어) — 풀스크린 애니메이션 지도가 CPU를 포화시킨다는 사용자 인식. 성능 벤치 공식 수치 **미확인**.
- Tempus 대조: Tempus는 풀스크린 WebGL이지만 DPR 클램프 + visibility 중단 + reduced-motion 정적 모드(1Hz setInterval 대체)로 **저부하 설계**가 이미 코드에 존재. Ventusky가 놓친 '조용한 백그라운드'를 Tempus는 이미 보유. 다만 Tempus도 globe modal open 중 rAF 유지(`main.ts` 855행만 return) — 개선 여지.

### 5) 안정성, 보안 및 운영성
- 가격: US App Store 2026-12-22 기준 Premium $4.99/mo·$19.99/yr, Premium+ $5.99/mo·$24.99/yr(GodsView). 공식 my.ventusky.com/premium 페이지 가격은 "-"로 미표시(지역별 변동, 자체 확인). 과거 $4/yr 구독자 인상 통지(Deshittify 2026-02). 라이선스 독점. 앱스토어 소개상 앱에 Google Analytics/Firebase 포함(europeanpurpose 요약 — 1차 앱 문서로 미검증 → **미확인**).

### 6) 실제 사용자 피드백 및 이탈 트리거
- 칭찬: "Weather.com·AccuWeather보다 훨씬 낫다"(finid), 히말라야 지형 시각화 예시(a-ve), Dark Sky 경쟁자 인식(nathancahill) — HN 13559581.
- **이탈 트리거**: (1) 줌 바운싱, (2) 기본 단위 불일치, (3) "meteoblue가 더 많은 기능·유사 UI·유럽 모델 우위"라며 미전환(jojoo), (4) 페이월 확대·구독료 인상(Deshittify/GodsView), (5) CPU 포화 불만(mrestko). "라이브 월페이퍼로 쓰고 싶다"(aneidon)는 **수요 신호** — Tempus의 zen/fullscreen/idle-autohide 포지션과 정확히 일치.

---

## D3. Zoom Earth (zoom.earth, Neave Interactive)

### 1) 기능 완성도 및 엣지 케이스
- **확인(공식 페이지 텍스트)**: 정지궤도 위성(GOES/Himawari/Meteosat) 10분 주기, NASA 극궤도 HD 위성 하루 2회, NASA FIRMS 화재·열점(하루 1회), 강수/눈 레이더+nowcasting, 허리케인 추적(NHC/JTWC/NRL/IBTrACS), ICON 13km·GFS 22km 예보 모델, 측정 도구(거리/면적), 검색/내 위치, Pro 구독. 출처: zoom.earth 홈 텍스트, WorldEye 2026-10, PlaceInsights 2026-07.
- **Gap**: 예보 모델 수 적음(ICON/GFS), "포인트 예보는 지도 예보 수준"(WorldEye 비교표 Partial).
- **Tempus 대조**: Tempus는 "내 위치 한 점의 하늘" — Zoom Earth는 "지구 전역 관측". 두 제품의 **시간축**이 다름. Tempus가 차용할 것은 **타임라인 스크러버 + '관측 시각' 라벨** ("A report can be up to an hour old, and the label shows its time"과 동일 원칙이 Tempus sync label `LIVE · hh:mm`에 이미 구현됨 `hud.ts` 221-242행).

### 2) UX/UI 및 인터랙션 디자인
- 즉시 지도 노출, 회원가입 불필요, 타임라인/시계/UTC 토글, 레이어 패널. "The product itself is the strongest proof asset — visitors can test the experience before registering"(PlaceInsights).
- Tempus 대조: Tempus도 즉시 하늘+자동 위치, 가입 없음. 단 **타임라인 스크러버·과거루프**가 없어 '지금'만 보여줌(Zoom Earth 레이더 루프 vs Tempus 정적 현재). 

### 3) 아키텍처 및 코드베이스 설계
- 독점. 데이터 파이프라인(위성 타일·레이더 타일·모델 그리드) 중심. 내부 구조 **미확인**.
- Tempus 대조: 정적 Workers 자산 서빙(`wrangler.jsonc`) — 위성/레이더 타일 서빙을 하려면 Workers+캐시 레이어 필요. Phase 4 Track C 참조.

### 4) 성능 및 최적화
- 위성 10분 주기 타일 갱신, 히트스팟 일 1회 등 **데이터 갱신 주기와 UI 표시 주기 분리**가 명시됨(zoom.earth 홈 "updated daily, not live"). Tempus 대조: weather TTL 10분(`weatherService.ts` 21행), autoUpdate version 폴링(`autoUpdate.ts`) — 갱신 주기 분리 원칙 자체는 유사하나 Tempus는 일출·일몰·복사 외 데이터가 없음.

### 5) 안정성, 보안 및 운영성
- Pro 가격 $1.99/$11.99 앱스토어 2티어(WorldEye 2026-10, 청구 기간 미표기). 약관상 데이터 재사용 경계 명확(PlaceInsights). Tempus는 전부 무료·API 키 없음(`README.md` 20행) — 비용 구조 우위.

### 6) 실제 사용자 피드백 및 이탈 트리거
- 공식 대비 평판: "강력한 nowcast·허리케인 추적, 설정 거의 없는 깔끔한 인터페이스 vs Windy의 맥시멀리즘"(WorldEye 2026-10). 이탈 트리거 1차 HN 데이터는 검색 결과에서 유의미한 스레드 **미확인**(HN Algolia 상위 히트 없음).

---

## D12a. 실패 사례: Dark Sky → Apple WeatherKit (종료·공급자 종속)

- **사실(1차)**: Apple 2020-03-31 Dark Sky 인수(HN 894pts/576c), Dark Sky iOS 앱 2022-12-31 종료(HN 371pts/301c), 개발자 API 2023-03-31 종료. WeatherKit 전환 요구: Apple Developer Program $99/yr 멤버십 + ES256 JWT 서명, 무료 50만 calls/월 이후 100만 $49.99 등 구간 요금(TechCrunch 2022-06-06), REST도 계정/JWT 필요(DEV.to 2023-04-20), Dark Sky 대비 누락 필드(`temperatureHigh` 대응 없음, HN 32818658).
- **전환기 실패 모드**: WeatherKit 출시 직후 수일간 502/503/504 및 수십 초 지연, 공식 상태 페이지 "Available" 표기 불일치, 지원 채널 무응답 48시간(Ask HN 35389403, 2023-03-31). 역사 데이터 제한(2021-08-01 이전 요청이 성공 응답으로 8/1 데이터 반환 — runalyze 댓글).
- **사용자 이탈·애도**: "내가 쓴 가장 대체 불가능한 앱", "Dark Sky의 정밀 강수 알림('5분 뒤 그침')이 사라졌다", "UI가 좋지 않으면 통계를 결론짓기 어렵다"(HN 41109799 다수). 대안: Carrot(Anubis 레이아웃), Merry Sky, briefsky(D9), Pirate Weather API(Dark Sky 호환).
- **Tempus 시사점**:
  1. **공급자 종속 리스크**: Tempus는 Open-Meteo + BigDataCloud + geojs.io 3개 외부 API에 직접 결합(`weatherService.ts` 241-247, 340, 521-529행). Open-Meteo 약관(비상업 10k/day, CC-BY 4.0) 위반/차단 시 대체 경로 없음. briefsky식 공급자 어댑터(D9)가 직접 해법.
  2. **데이터 신뢰 표기**: Dark Sky의 핵심 가치는 '언제 비가 그치는지'였다. Tempus 히어로는 '현재 하늘'이며 미래 강수 종료 시각이 없음 → Track B 기회.
  3. **인수·종료 후에도 살아남는 것은 오픈소스/자체 호스팅**(briefsky "open source / self hostable", HN 41109799).

## D12b. 실패·정체 사례: cambecc/earth (earth.nullschool.net)

- **사실**: MIT, LICENSE 2014, package.json express 3.4.4·swig 1.2.2·grunt 0.4(2014년 스택), `node >= 0.10.21`. HN 49299364(2026-08) 83pts — 여전히 "rare resource", "wind animations so soothing". **결함**: 회전·클릭이 브라우저 히스토리를 다량 오염("pretty much floods the browser navigation history" — firefoxd), 확대 시 하천/풍향 일부 소실(taftster), 레이어 데이터 "custom protocol to compress"(me_vinayakakv). 2026년 포크(earth-clock)가 등장할 정도로 원본은 기능 정체.
- **Tempus 대조**: Tempus는 히스토리 오염 없음(SPA 상태 단일, hash/query 미사용) — **문제는 오히려 반대**: 상태를 URL에 전혀 저장하지 않아 공유 불가(G-3). earth가 정체된 원인은 (a) 2014 스택 방치, (b) 히스토리/상태 관리 결함, (c) 개인 프로젝트 유지보수 한계. Tempus는 MIT·최신 Vite/TS 스택·자동업데이트/CI로 (a)는 해소되어 있으나, 1인 프로젝트 유사 리스크(단일 main.ts 974행 결합)는 남음.
