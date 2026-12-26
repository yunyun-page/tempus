# 03b. 하늘·기상 렌더러 OSS 심층 해부 (atmosphere · Eanpa-Sky · AllWeatherJS · sky-report · webgl-weather · Stellarium Web Engine)

> 대조 기준: Tempus `src/engine/three/*`(skyRenderer 556·weatherSystem 834·skyShader 287·cloudShader 160), `skyCanvas.ts`, `skyPalette.ts`
> 1차 출처: 각 저장소 README·PERFORMANCE.md·docs/details.md·LICENSE·package.json (raw.githubusercontent.com 직접 취득, 2026-12-26)

---

## D5. takustaqu/atmosphere (★10, MIT, v0.15.1, TypeScript)

### 1) 기능 완성도 및 엣지 케이스
- **단일 WebGL1 프래그먼트 셰이더, 의존성 0, DOM/프레임워크 비결합**(README·package.json `engines node>=18`, exports `.`/`./react` 분리).
- README "What it draws": 시간대(그라데이션·태양·노을·도시불빛), **밤하늘(Bortle 등급 광공해, 은하수 bulge/Great Rift, 유성우 ZHR·화구, 황도광)**, **달(천체력 위치·태양 방향 조명 → 위상/뿔 기울기 자동, earthshine·바다, 별 가림, 주간 달, 월식 시 지구 본영 비례 적동색)**, 오로라 커튼(북향, 녹색+붉은 상단, 활동↑ 시 머리 위까지), **10운형**(cirrus~cumulonimbus, 고도별 운평면 교차 원근), 적운 평평한 저면, 운립/권운 streaks, 적란운 anvil, 역광 silver lining, 구름 형태 진화(domain-warp 필드 이동), 강수(빗줄기 바람 기울기·눈·렌즈 물방울), 뇌우(번개·고풍 난류·virga/비 커튼), **광학 현상(22° halo, sun pillar, circumzenithal arc, parhelia, moon halo/corona, iridescence, 무지개+2차 무지개+Alexander's band)**, 해면(반사·스웰·백파·구름 그림자·무지개 반사), 가시거리(연무/박무/안개), 렌즈플레어, 색필터, 톤커브·원편광 에뮬레이션.
- **날씨 입력 계약**: 관측 단위 그대로(`cloudCover` 0..1, `clouds` 10운형별, `precipitation` mm/h, `precipitationType` rain/snow, `windSpeed` m/s, `thunder` 0..1, `visibility` km, `icePlates`, `convection`). `sky.set({...})` 호출 시 수 초에 걸쳐 부드럽게 전환. 프리셋도 동일 관측값 경관.
- **Tempus 대조**: Tempus는 10 keyframe(고정 RGB 4-stop)을 `getAnchoredKeyframes()`로 일출·일몰에 앵커링(`skyPalette.ts` 197-250행)하는 **팔레트 보간** 방식. atmosphere는 **물리·천문 절차 셰이더**로 하늘 자체를 계산. Tempus에 없는 것: Bortle/은하수/유성우/월식/22° halo/parhelia/무지개 2차/Alexander's band/해면/관측단위 날씨 계약/10운형 구분. Tempus에 있는 것: 12도시 전환, 위치 탐지, i18n, 테스트 패널, idle 크롬, 자동업데이트 — **Tempus는 '앱 셸·운영'이 강하고 atmosphere는 '렌더러'가 강함**.
- **경쟁 공백**: 단일 셰이더 렌더러로서 지도·위치 UI·데이터 동기화·i18n은 라이브러리 범위 밖(README "no DOM or framework" 명시) → Tempus가 이 계층을 이미 보유.

### 2) UX/UI 및 인터랙션 디자인
- 라이브러리이므로 자체 HUD 없음. 데모 사이트는 "roughly reproduces that sky" 목적. 설정 전환은 `sky.set()` 수 초 트랜지션으로 명시.
- Tempus 대조: Tempus의 `weatherOverride` 실시간 슬라이더(`weatherTestPanel.ts` 527-548행)는 이미 atmosphere의 `set()` 점진 전환 개념과 동일. 차이는 Tempus 전환이 `skyRenderer.ts` 527-530행 `phenomK = 1-exp(-dt/0.9)`(약 0.9s 시정수)로 **현상별 2초 근사 크로스페이드** — atmosphere README "few seconds"보다 빠름. 슬라이더 드래그 체감과 자연스러움 사이 tradeoff.

### 3) 아키텍처 및 코드베이스 설계
- 디렉토리: `src/`, `examples/`, `site/`, `test/`, `e2e/`(playwright), `benchmarks/`, `scripts/`; `PERFORMANCE.md` 별도. package.json exports `.` + `./react` + CSS 분리, sideEffects `**/*.css`만.
- **의존성 0·단일 셰이더·React 래퍼 별도 export** = Tempus `skyCanvas.ts` 파사드 + `three/skyRenderer.ts` 지연 청크 구조와 같은 "렌더러 분리" 철학. 차이: Tempus는 Three.js 의존(0.187, 번들 큼), atmosphere는 무의존 WebGL1(배포 core gzip 97,701B — PERFORMANCE.md). 
- Tempus 도입 패턴: (a) `WeatherSnapshot` → atmosphere 스타일 **관측 단위 계약 객체**(cloudCover 0..1, visibility km, thunder 0..1 등)로 정규화하는 adapter를 `effectiveWeather.ts` 위에 두면 렌더러 교체·테스트 용이; (b) exports/stub 없는 라이브러리 경계는 `skyCanvas.ts` 파사드가 이미 수행.

### 4) 성능 및 최적화 (수치 — PERFORMANCE.md 실측)
- 검증 조건: Apple M2 Max, Chrome/ANGLE Metal, WebGL1, 1280×720, sRGB, 30씬(9 날씨+야경+오로라+노을+halo+해+근거리 적란운+split+rays+cache+10운형+렌티큘러), 고정 상태·카메라·시간·바람, 씬별 3시점 화소 비교, GPU 타이머 30프레임×2라운드(2회차 순서 반전).
- **결과**: 90프레임 중 27/30 씬 전 화소 일치, 잔여 3씬 최대차 2/255(2 초과 화소 0), 총 비교 82,944,000화소 중 차이 71화소. 대표 중앙값: clear 0.825→0.475ms, night 2.474→1.538ms, aurora 4.065→2.715ms, sunset 3.606→2.675ms, rain 2.403→1.861ms, typhoon 3.498→2.429ms, overcast 2.175→1.218ms(2회차). 악화 씬도 정직하게 공개(fair 3.816→4.383, thunderstorm 6.283→6.952 1회차, tower-near 7.475→8.194 1회차).
- **최적화 기법**: (1) 사용하지 않는 구름(적운 vs 평면/렌티큘러)을 셰이더 컴파일 대상에서 제외(프로그램 캐시 상한 8 유지), (2) **변경된 설정값만 GPU 전송**(단일 패스 동일 상태 재렌더 시 float uniform 전송 0회), (3) **정지 시점·태양 판정 재사용**(역광/채운 425방향 매 프레임 검사 제거, Node 10,000회×5라운드 0.022ms→0.00003~0.00009ms), (4) 적란운 고정 부분 캐시(최근 1종만 유지), (5) 미사용 노이즈/환일 도형 계산 생략. Metal에서 적운+타운 혼합 제거가 오히려 느려지는 측정 결과는 조합 유지(플랫폼별 역효과 인지).
- **비용**: core bundle 330,067→333,592B(gzip 96,878→97,701B, +823B, 약 +0.85%), 신규 의존성 0. "실행 부하 경감이며 다운로드 크기 경감 아님" 명시.
- **Tempus 대조(병목 P-1/P-2)**: Tempus `skyRenderer.render()`는 매 프레임 `Object.keys(phenomTargets).forEach`로 9개 현상 uniform을 무조건 lerp·대입(`skyRenderer.ts` 528-538행), sky/cloud 셰이더 uniforms 전량 대입(429-569행), `uTime` 매 프레임 증가로 구름 노이즈 재계산. atmosphere의 "변경분만 GPU 전송 + 정지 상태 캐시" 패턴을 **skyRenderer에 직접 차용 가능**(uniform dirty 플래그). Tempus cloudShader도 FBM 노이즈 매 프레임 평가(`cloudShader.ts` 10행 주석 "raymarching, no domain-warp aurora") — 정적 상태 캐시(시간·바람·팔레트 키)로 재평가 절감 가능.

### 5) 안정성, 보안 및 운영성
- MIT 라이선스(전체 차용 가능). 테스트: 단위 375 + 실브라우저 17 + `bench:render` 재현 스크립트(`pnpm bench:render --baseline d2839e4 --rounds 2 --frames 30`), context loss 복귀 확인(PERFORMANCE.md 재현 절). 릴리스 0.15.1, 라이선스·저작자 명시.
- Tempus 대조: Tempus 테스트 197개(vitest, 단위·DOM)로 수는 있으나 **GPU 실브라우저 벤치·화소 회귀·context loss 복귀 자동화는 부재**. atmosphere의 벤치 프로토콜이 Track C 검증 기반으로 적합.

### 6) 실제 사용자 피드백 및 이탈 트리거
- ★10·포크 1 — 커뮤니티 규모는 작음(신규 2026-07 저장소). HN/Reddit 실사용자 스레드 **미확인**. npm 주간 다운로드 411(three-dynamic-sky 사례와 별개, atmosphere npm 수치는 검색 결과 미확인). 이슈 1건 open — 활성 피드백 부족 자체가 도입 리스크(장기 유지보수 불확실).

---

## D6. SkyeShark/Eanpa-Sky (★61, MIT, v0.2.1, JavaScript)

### 1) 기능 완성도 및 엣지 케이스
- Three.js WebGPU(TSL) 볼류메트릭 스카이+웨더 엔진. README: 3개 스카이박스(Earth / Orbital Halo — 변위·침식 지형·월식 / Shieldworld — 적색거성·파괴된 달), 8개 날씨 상태(clear→Dark Storm), 강제 번개 타격+지면 scorch 데칼, 시간대 슬라이더+주야 순환, NASA LROC 달 텍스처, 1인칭 사막 월드(침식 산지·식생 터치 반응·오르기 가능한 지그구라트), 레인 셸터·임팩트·젖음·웅덩이(근처 표면 형상 이용), 클라우드 섀도우(PBR 표면, 지형 콜백 불필요).
- **한계(정직 표기)**: "early 0.2 release — see KNOWN_ISSUES.md", **WebGPU 필수(Chrome/Edge)**, 오디오 일부 CC BY-NC-SA(상업적 사용 주의), three.js r186 vendored + 로컬 패치(`vendor/three/EANPA_PATCHES.md` 10행).
- **Tempus 대조**: Tempus `skyCanvas.ts` 56-66행에서 WebGL1/2 프로브 후 `webgl`/`webgl2` 사용, Three.js `WebGLRenderer` — WebGPU 미사용. Eanpa-Sky의 WebGPU/TSL 접근은 Tempus의 **향후 렌더러 세대교체** 옵션이나, 브라우저 점유율·fallback 비용으로 현 시점 즉시 도입은 리스크(아래 5항). 기능면: Tempus는 지면·식생·PBR 없이 하늘+파티클에 집중 — Eanpa는 3D 월드 특화.

### 2) UX/UI 및 인터랙션 디자인
- 인월드 온스크린 컨트롤, 품질 티어 패널(Balanced 60+ FPS 목표), 시작 단계 표시(v0.2.1 패치: "shows each startup stage", "reduces shader preparation delays"), WebGPU 파이프라인 워밍업 후 월드 노출.
- Tempus 대조: Tempus는 CSS 그라데이션 0ms 페인트→WebGL 3프레임 후 fade-in(`skyCanvas.ts` 140-143행)으로 **로딩 체감 제거**를 이미 구현. Eanpa의 "시작 단계 노출+워밍업"은 WebGPU 셰이더 컴파일 지연을 사용자에게 투명하게 보여주는 보완 패턴 — Tempus는 `engineLoading` sync label(`hud.ts` 229-231행 '동기화 중')로 유사하나 셰이더 준비 단계 세분화 없음.

### 3) 아키텍처 및 코드베이스 설계
- `engine/`, `src/`, `vendor/three`(패치 이력 문서화), `docs/`(SKY_SYSTEM_INTEGRATION.md, engine/RAIN.md), `qa/`(리뷰 캡처 갤러리·서버), `tests/`, `tools/`. REVIEW_*.md·OVERHAUL_REVIEW.md 등 **자체 리뷰 보고서를 저장소에 누적**하는 문서화 문화.
- Tempus 시사점: (a) `vendor/` 없이 npm three 0.187 사용 — 의존 업그레이드 추적성은 Tempus가 우위; (b) 리뷰/측정 보고서를 저장소에 남기는 프로세스는 Tempus `docs/`에 도입 가능; (c) 오디오 라이선스 혼재(CC0 + CC BY-NC-SA)는 자산 라이선스 대장 필요성을 보여줌(Tempus는 public 자산 자체 제작 또는 라이선스 명시 미확인 → 관리 필요).

### 4) 성능 및 최적화
- README: "Quality tiers in the panel; Balanced targets 60+ FPS. Performance periodically captures the volumetric clouds into a moving panorama to reduce GPU work. Cloud shadows, local reflections, lighting and weather effects remain active. Balanced and High render the cloud volume every frame." → **동적 품질 티어 + 볼류메트릭 클라우드 파노라마 캐시**(매 프레임 레이마칭 대신 주기적 캡처) 기법. Lively처럼 "fullscreen 시 0% GPU" 같은 절전 수치는 **미확인**.
- Tempus 대조: Tempus는 품질 티어가 사실상 2단(일반/reduced-motion 정적, DPR 1.75 고정)뿐 — **기기 성능별 3~4단 품질 자동 강등이 없음**(sky-report D8·Eanpa 공통 패턴). 클라우드 파노라마 캐시는 Tempus cloudShader(전체 화면 FBM 레이마칭, `cloudShader.ts`)의 직접 최적화 후보이나, Tempus 클라우드는 2D quad 1장이라 부하 프로파일은 실측 필요(Track C).

### 5) 안정성, 보안 및 운영성
- MIT 코드. Three.js 벤더 패치를 직접 관리(업스트림 추적 부담 리스크). WebGPU 요구 → **미지원 브라우저 사용자 전원 배제** 리스크(Chrome/Edge 한정 README 명시). Tempus는 WebGL1/2 폴백+CSS 그라데이션 폴백(`skyCanvas.ts` 36-38, 56-66행)으로 하위 호환 우위. 라이선스: 코드 MIT / 오디오 일부 NC / PBR Poly Haven·ambientCG CC0 / 달 NASA / 성도 Tycho.

### 6) 실제 사용자 피드백 및 이탈 트리거
- ★61·포크 6·open issues 3 (2026-12-22 push). HN/Reddit 스레드 **미확인**. 초기 0.2 버전·KNOWN_ISSUES 존재 → 프로덕션 채택 전 리스크 높음. "early 0.2" 자체가 이탈 트리거(버전 불안정).

---

## D7. maxliebscher/AllWeatherJS (★141, MIT, JavaScript)

### 1) 기능 완성도 및 엣지 케이스
- Three.js WebGPU & WebGL2 절차적 하늘·비·눈·**스테레오 사운드**. README: "AllWeatherJS gives your scene one weather simulation. The same wind moves the clouds, carries the rain and stirs the trees. The sky supplies cloud shadows and a reflection you can sample on water. Your materials can follow the water left on leaves, clothes and soil as each dries at its own rate." → **단일 바람·물기 시뮬레이션 상태가 구름·강수·식생·재질·물 반사에 공유**.
- 데모: 4계절 프리셋(summer/autumn/winter/spring/after/blue), 날씨 갤러리, 토네이도 예제, directed strikes(번개), 30초 Storm front 시퀀스(돌풍→정적→빗줄기, 천둥-번개 지연 사운드), 시간대 스크럽, Space 일시정지, Home 리셋, **주소창에 카메라·일시정지 포함 설정 유지**(URL state), 가시거리·유리 결빙·융해수.
- **Tempus 대조**: Tempus 특수현상 8종(`weatherTestPanel.ts` 92-115행)·windSystem(`windSystem.ts`)이 구름/파티클에만 작용하는 반면 AllWeatherJS는 물기·건조(drying rate) 상태까지 재질로 전파. Tempus는 DOM HUD+WebGL 하늘만 있어 3D 재질 전파는 범위 밖이나, **바람 상태를 `windSystem` 단일 소스로 통일**하는 원칙은 이미 `skyRenderer.ts` 466-468행(wind.update→uWarpClock·uWindNorm 공유)으로 부분 구현 — 확장 시 참조.
- **Gap**: 실시간 API 데이터 연동·위치·i18n은 없는 **데모/엔진 지향**(실기상 데이터 연동 근거 README 미확인). Tempus가 가진 실데이터·위치 계층이 차별점.

### 2) UX/UI 및 인터랙션 디자인
- **URL 상태 직렬화**(`?season=winter&time=16:43`, `?front=17.113&time=17:46&paused`), 키보드(Space 일시정지·Home 리셋·드래그 시점), 프리셋 버튼, 접근성: 트레일러 영상에 `prefers-reduced-motion` 대체 이미지(`<source media="(prefers-reduced-motion: reduce)" srcset="...jpg">`).
- Tempus 대조: URL 상태 없음(G-3) → **AllWeatherJS식 query 직렬화가 Track A/B 공유 딥링크의 직접 레퍼런스**. 키보드 Space/Home 단축키도 G-7 보완. `prefers-reduced-motion` 대체 미디어 패턴은 Tempus `motionPreference.ts` 정책과 합치.

### 3) 아키텍처 및 코드베이스 설계
- `src/`, `examples/`, `demo/`, `docs/`(webgpu.md, research.md), `test/`, `tools/`. README·docs에 WebGPU 마이그레이션·리서치 노트 분리.
- Tempus 시사점: 예제(`examples/tornado.html`, `directed-strikes.html`)처럼 **기능별 독립 실행 예제 + 연구 노트**를 저장소에 두는 구조는 Tempus `docs/benchmark-report/` 이후 개발 문서화에 차용 가능.

### 4) 성능 및 최적화
- WebGPU 우선 + WebGL2 폴백(README 제목 "WebGPU & WebGL 2"). 구체 FPS/프레임 예산 수치 **미확인**. Tempus 대조: Tempus는 WebGL 전용·DPR 클램프·정적 1Hz — 성능 수치 문서 없음(atmosphere처럼 재현 벤치 필요).

### 5) 안정성, 보안 및 운영성
- MIT, ★141·포크 25·open issues 0·최근 push 2026-12-16(활성도 높음). 테스트 디렉토리 존재(`test/`). Tempus와 동일하게 정적 사이트 배포 가능(GitHub Pages 데모).

### 6) 실제 사용자 피드백 및 이탈 트리거
- ★141(저장소 검색 결과 기준 최근 급상승 신규 프로젝트 2026-08~12). HN/Reddit 실사용자 스레드 **미확인**. 이슈 0건은 장점(안정)과 동시에 실전 피드백 부재 신호.

---

## D8. ramenprotokol/sky-report (MIT, TypeScript, Cloudflare Workers)

### 1) 기능 완성도 및 엣지 케이스
- **METAR 공항 실측 보고 → 레이마칭 하늘**. README 동작: ICAO 코드 입력(어디서든 타이핑) 또는 폰 화면 탭 → 최소 입력바 → Enter → 보고서의 공항·고도·관측시각·태양위치 라벨 갱신. 그룹(`BKN025`, `27015KT`) 호버/탭 시 1줄 의미+해당 층·연무·바람을 하늘에서 앰버 강조. "How this is drawn" 표로 각 시각 요소와 METAR 그룹 매핑 설명. METAR 통째 붙여넣기 가능. **12개 녹음 보고서 내장 → API 없이 오프라인 동작**, 항상 `RECORDED SAMPLE`/`LIVE` 구분 표기.
- 데이터→시각 계약(details.md): 운량 FEW/SCT/BKN/OVC → okta 중앙값(1.5/3.5/6/8 eighths) 실측 검증("every style of layer covers that amount to within half an okta"), 4층 이하, base 고도. 스타일·두께는 METAR에 없으므로 **명시적 'Style choice'** 표기. 연무/안개 Koschmieder 소멸계수 β=3.912÷visibility, VV 시 연무가 하늘을 가리는 깊이. 구름 이동=보고된 지표풍(돌풍 시 속도 맥동, VRB는 구간 중앙값 또는 임의 서풍임을 명시). 태양=NOAA(미): if 위치 미상 → 중성 주광·태양원 미표시.
- **한계 정직 표기**: 운형은 절차적, 바람은 지표풍(실제 구름은 고도풍), 태양은 관측시각 기준(보고서가 최대 1시간 지연일 수 있음, 라벨에 시각 표시), 4층만 그림(초과 층은 미표시로 나열), 별은 장식·달 없음, WebGL2 필요(미지원 시 보고서+설명은 플레인 그라데이션 위 유지).
- **Tempus 대조**: Tempus는 Open-Meteo **수치 모델** 기반, sky-report는 **실측 METAR**. Tempus에 없는 것: "데이터가 무엇이고 무엇을 그렸는지" 매핑 설명 UI, 오프라인 녹음 샘플, 품질 자동 강등, 미지원 환경 그라데이션 유지+정보 표시(부분 존재: CSS gradient 폴백 `skyCanvas.ts`). Tempus가 가진 것: 세계 도시 선택·i18n·날씨 테스트·실시간 위치.

### 2) UX/UI 및 인터랙션 디자인
- "30초 경험": 즉시 녹음 샘플 → 최근 공항 실시간 교체, 타이핑 즉시 검색, 항공차트 라벨 스타일(모노 B612 폰트 — Airbus 조종석용, SIL OFL 1.1), 그룹↔하늘 하이라이트 상호 연결, 설명 표. 쿠키·분석·계정 없음.
- Tempus 대조: Tempus `#hud-weather-grid`는 수치 나열(`hud.ts` 170-209행)이나 **각 수치가 하늘 시각 요소와 어떻게 연결되는지 설명이 없음**. sky-report의 "How this is drawn" 인터랙션은 Tempus 테스트 패널/관측 모달에 차용할 수 있는 **신뢰·교육 UX**(예: 마우스 호버로 태양·구름·강수 근거 표시).

### 3) 아키텍처 및 코드베이스 설계
- `src/`(shaders/sky.frag 등), `functions/`+`worker/`(Cloudflare Worker 프록시), `tests/`(unit+smoke), `docs/`, `wrangler.toml` — **Tempus와 동일한 Cloudflare Workers 정적+프록시 스택**. README: "The browser talks only to this site" → 브라우저는 자기 사이트만 호출하고 Worker가 업스트림(METAR)을 중계(개인정보·키 보호).
- Tempus 대조: Tempus는 브라우저가 3개 외부 API에 직접 호출(`public/_headers` connect-src). sky-report식 **Worker 프록시**를 도입하면 (a) upstream 장애·차단 시 캐시/폴백, (b) API 키 도입 시 비밀 보호, (c) Cloudflare 캐시로 rate limit 완화 가능 — Track C 핵심 레퍼런스.

### 4) 성능 및 최적화
- README: "steps down through four quality tiers on its own" — 성능에 따라 4단 품질 자동 강등. 셰이더: 단일 산란 구형 대기(Rayleigh·Mie·오존, Chapman airmass). 사이트 로딩 시 녹음 샘플 즉시 표시 후 실측 교체 = **SWR/stale-while-revalidate 체감**. 서버: Cloudflare 무료 플랜.
- Tempus 대조: 4단 자동 품질 강등 없음(2단). 로딩은 CSS gradient 0ms+WebGL fade-in으로 이미 즉시 체감 확보. **자동 품질 강등은 Tempus WebGL 셰이더 부하 추적에 직접 차용 가능**(Track C).

### 5) 안정성, 보안 및 운영성
- 테스트: METAR 파서를 **Aviation Weather Center 공식 디코더와 400개 실측 보고서 교차검증**(`tests/unit/metar-parse.test.ts`), 태양 계산을 **astropy와 0.03° 이내 교차검증**(`tests/unit/solar.test.ts`), 18개 스모크 보고서 운량 실측, headless Chrome 스모크. MIT. NOAA 공공 데이터. 폰트 B612 OFL. Cloudflare 무료 플랜.
- Tempus 대조: Tempus 테스트는 자체 기대값만 검증(교차구현 대조 없음). **외부 표준과 교차검증**(예: solar.ts vs SunCalc/NOAA/astropy)을 도입하면 solar 근사 오차·월령·TZ DST 리스크를 수치로 방어 가능(Track A/C).

### 6) 실제 사용자 피드백 및 이탈 트리거
- HN/Reddit 스레드 **미확인**. README 자체가 "AI 에이전트와 제작"을 명시. 이탈 트리거: 공항 ICAO 입력이라는 진입장벽(일반 사용자 대상 아님), 4층 제한·달 없음 등 의도적 한계 명시 → 특정 사용자군에는 신뢰, 대중에는 협소.

---

## D4. Stellarium/stellarium-web-engine (★676, C emscripten, **AGPL-3.0**)

### 1) 기능 완성도 및 엣지 케이스
- README 기능: 대기 시뮬레이션, **10억+ Gaia 별 DB**, HiPS surveys 렌더링, 고해상도 행성 텍스처, 별자리, 레이어·도형 추가 지원, 지형(landscape). 데스크톱 Stellarium(★10,275, GPL-2.0)의 웹 엔진.
- Tempus 대조: Tempus 밤하늘은 셰이더 별/달(달 위상 `getMoonPhase` `solar.ts` 245-249행)뿐, 항성 카탈로그·별자리·HiPS 없음. Stellarium은 **천문 정확도·데이터 레이어**에서 압도적. Tempus는 "날씨와 하늘 분위기"에 집중해 범위가 다름.

### 2) UX/UI 및 인터랙션 디자인
- HN 17906113: "Safari on iOS에서 great", "Qt UI 포팅이 아니라 실제 HTML UI를 WebGL 캔버스 위에 오버레이한 게 인상적"(microcolonel), "위치 설정을 더 쉽게 할 수 있으면"(stblack), "현지화 필요 — 별·별자리 이름이 라틴어 파생만"(timonoko).
- Tempus 대조: Tempus는 ko/en 완전 이중언어(`i18n.ts` 259행)로 현지화 우위. Stellarium의 위치 설정 마찰은 Tempus의 자동 GPS/IP(`weatherService.ts` 397-475행)+12도시 모달(`globeModal.ts`)이 더 단순.

### 3) 아키텍처 및 코드베이스 설계
- C++ 코어를 emscripten으로 wasm 빌드(`make js`), `apps/simple-html` 임베드 예제. 데이터 `data/`, `src/`, `ext_src/`. **AGPL-3.0** + 기여자 CLA 요구.
- Tempus 시사점: **AGPL-3.0 코드는 Tempus(배포 정적 사이트)에 복사·링크 시 전체 소스 공개 의무 리스크** → 개념(레이어 아키텍처, HiPS/타일링)만 참조, 코드 차용 금지. Phase 2 라이선스 기준과 일치.

### 4) 성능 및 최적화
- wasm+WebGL, 10억 별 DB는 스트리밍/타일 로딩 필요(구체 수치 README 미기재 → **미확인**). Tempus 대조: Tempus는 외부 대용량 카탈로그 없음 → 번들·네트워크 경량. 반대로 Tempus는 **별 카탈로그·천문 데이터 스트리밍 경험 부재**.

### 5) 안정성, 보안 및 운영성
- ★676·포크 193·open issues 104·최근 push 2026-12-15(활성). 라이선스 AGPL-3.0(위험). CLA 서명 필수. Tempus 라이선스는 저장소에 LICENSE 파일 **미확인**(package.json private, license 필드 없음) → Track A에서 라이선스 명시 필요.

### 6) 실제 사용자 피드백 및 이탈 트리거
- HN 17906113 칭찬: "데스크톱을 웹에서 그대로 — ARM 사내 기기에 축소 이식할 정도", "WebAssembly 덕분에 설치 없이 URL 하나로". 불만: 위치 설정 번거로움, 라틴어 이름만 노출되는 현지화 부족, "how accurate is this?"(정확도 불신 질문 pirvandrei → 정확도 표기 부재). Tempus 시사점: **정확도·데이터 출처 표기가 사용자 신뢰의 핵심**.

---

## D4b. HugoluizMTB/webgl-weather (MIT, TypeScript, Plain WebGL2)

- README: "animated background of the macOS (and iOS) Weather app" 재현 목표. **Plain WebGL2(GLSL ES 3.0), Three.js/렌더링 라이브러리 무사용**, TypeScript 엔진(`src/engine`)이 자체 루프로 동작하며 React와 무관, "React 18 only as a thin shell". 하늘·구름·해·달·별·번개·빗방울 전부 셰이더+빗방울 물리 시뮬레이션, 이미지/스프라이트/비디오 0.
- Tempus 대조: Tempus는 Three.js 의존으로 번들 큼(three 0.187). 무라이브러리 WebGL2 접근은 번들 절감 대안이나, Tempus가 쓰는 Three 추상화(Scene/ShaderMaterial/Geometry) 대비 유지보수 비용. **참고 가치**: Apple 날씨 배경 수준의 "빗방울 물리+유리창" 레퍼런스 — Tempus glass 셰이더(`weatherSystem.ts` 271-397행 유리 빗방울+frost)는 이미 유사 기능 보유. 
- 피드백: ★·HN 스레드 **미확인**.
