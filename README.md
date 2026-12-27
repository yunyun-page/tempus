# Tempus

Last updated: 2026-12-26

실시간 하늘·날씨를 보여주는 브라우저 대시보드입니다. https://tempus.yunyun.page/

- 시간대·날씨에 따라 변화하는 raw WebGL2 하늘 (CSS 그라데이션 폴백 포함)
- Open-Meteo 실시간 날씨 및 IP/GPS 위치 기반 도시 자동 감지
- 세계 주요 도시 선택 모달, 한국어/영어 전환
- 날씨 테스트 패널(프리셋·슬라이더·번개), 자동 숨김/저조도/모션 감소 토글
- 새 배포 감지 시 자동 리로드

## Tech Stack
- **Frontend**: Vite 6, TypeScript 5.8 (strict), Tailwind CSS 4, raw WebGL2 (의존성 없는 렌더러)
- **Testing**: Vitest 5
- **Infra**: Cloudflare Workers (static assets), Node.js `>=22.12.0` (CI: Node 24)

## Prerequisites & Setup
- Node.js `>=22.12.0` 및 npm
- 프론트엔드 런타임은 API 키가 필요 없습니다 (`api.open-meteo.com`, `api.bigdatacloud.net`, `get.geojs.io` 사용).
- 배포용 환경 변수는 `.env.example`에 정의되어 있으며 GitHub Actions Secrets로 관리합니다: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`. 비밀값은 커밋하지 않습니다.

```bash
npm ci
npm run dev
```

## Commands
| 명령 | 설명 |
| --- | --- |
| `npm run dev` | Vite 개발 서버 |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | `node scripts/run-vitest.mjs` (`vitest run`, Windows 경로 정규화 포함) |
| `npm run build:vite` | `vite build`만 실행 (`tsc`는 `typecheck`에서 1회만; CI/배포용) |
| `npm run build` | `tsc --noEmit && vite build` (`dist/version.json` 생성) |
| `npm run preview` | 프로덕션 빌드 로컬 미리보기 |
| `npm audit --audit-level=high` | 의존성 취약점 검사 (CI) |
| `npm run deploy` | `npx --yes wrangler@4.171.1 deploy` (wrangler는 배포 시 온디맨드 설치) |

## Project Structure
```text
index.html             # 앱 셸, HUD/모달/패널 마크업
src/
  main.ts              # 부트스트랩 및 상태·이벤트 오케스트레이션
  engine/              # 태양각, 하늘 팔레트, 날씨 서비스, SkyCanvasEngine
    three/              # raw WebGL2 렌더러 및 GLSL 셰이더
  ui/                  # HUD, GlobeModal, WeatherTestPanel, i18n, 접근성 헬퍼
  utils/               # FrameScheduler, idleAutoHide, autoUpdate, motionPreference 등
  styles/main.css      # 적응형 잉크 토큰 및 레이아웃
  **/__tests__/        # Vitest 테스트
public/                # 정적 자산, _headers (CSP), 404.html
.github/workflows/     # ci.yml, deploy.yml
vite.config.ts         # Tailwind, version.json 빌드 ID
wrangler.jsonc         # Cloudflare Workers 라우트 및 assets 설정
```

## Deployment
- `main` 대상 PR 시 `.github/workflows/ci.yml`이 `npm ci`, `npm audit --audit-level=high`, `npm run typecheck`, `npm test`, `npm run build:vite`를 실행합니다 (`docs/**`, `*.md`만 변경된 PR은 건너뜀).
- `main` 푸시 및 수동 실행(`workflow_dispatch`) 시 `.github/workflows/deploy.yml`이 동일 검증 후 `npx --yes wrangler@4.171.1 deploy`로 `tempus.yunyun.page`에 배포합니다 (`wrangler.jsonc`의 custom domain route). 문서만 변경된 푸시는 배포를 건너뜁니다.
