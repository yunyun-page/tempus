Last updated: 2026-12-26 | Base commit: ccc1471

# AGENTS.md

## Project Overview
Tempus is a browser-only, real-time sky and weather dashboard: a Vite + TypeScript raw WebGL2 frontend (no rendering library) served as static assets on Cloudflare Workers at `tempus.yunyun.page`. It renders a time-of-day/weather-driven WebGL sky with a CSS gradient fallback, live weather from Open-Meteo, IP/GPS location with BigDataCloud reverse geocoding, bilingual `ko`/`en` UI, and WCAG-oriented interactive chrome.

## Directory Map
| Path | Responsibility |
| --- | --- |
| `index.html` | App shell, HUD/modal/panel markup, CSP-relevant external font links (SRI-pinned). |
| `src/main.ts` | Bootstrap, state orchestration, rAF loop wiring, chrome visibility, event listeners. |
| `src/engine/` | Solar math, sky keyframes/palette, weather service & TTL cache, nowcast/state-persistence helpers, `SkyCanvasEngine` facade. |
| `src/engine/three/` | Raw WebGL2 sky/cloud/weather shaders, wind system, renderer (no Three.js). |
| `src/ui/` | HUD, GlobeModal, WeatherTestPanel, DynamicBrandLogo, i18n, live region, chrome inert helpers. |
| `src/utils/` | FrameScheduler, idleAutoHide, visibilityPoller, autoUpdate, motionPreference, asyncFonts, qualityTier, urlState. |
| `src/styles/main.css` | Adaptive ink tokens, HUD/panel/modal layout, reflow and reduced-motion styles. |
| `src/**/__tests__/` | Vitest unit tests for engine, UI, and utils; `src/__tests__/indexHtml.test.ts` checks CDN SRI. |
| `public/` | Static assets plus `_headers` (CSP/security headers), `404.html`, `robots.txt`, `sitemap.xml`. |
| `.github/workflows/` | `ci.yml` (verify on PR to `main`, docs-only ignored), `deploy.yml` (verify + Cloudflare Workers deploy on push to `main`/manual, docs-only ignored). |
| `vite.config.ts` | Tailwind plugin (skipped under Vitest), `version.json` build ID emission, `__APP_BUILD_ID__` define, `sourcemap: false`, Vitest `isolate: false`. |
| `wrangler.jsonc` | Worker name `tempus`, custom domain route `tempus.yunyun.page`, assets `./dist`. |

## Core Entry Points
- `index.html` → `src/main.ts` (app bootstrap)
- `src/engine/skyCanvas.ts` → `src/engine/three/skyRenderer.ts` (lazy WebGL sky)
- `vite.config.ts`, `package.json` (build/dev), `wrangler.jsonc` (deploy), `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`

## Commands
Verified from `package.json` and workflows (Node `>=22.12.0`; CI uses Node 24):
- `npm ci` — clean install (used by CI)
- `npm run dev` — Vite dev server
- `npm run typecheck` — `tsc --noEmit`
- `npm test` — `node scripts/run-vitest.mjs` (spawns `vitest run`, normalizes Windows drive-letter cwd)
- `npm run build:vite` — `vite build` only (CI/deploy after a separate `npm run typecheck`)
- `npm run build` — `tsc --noEmit && vite build`
- `npm run preview` — `vite preview`
- `npm run deploy` / `npx --yes wrangler@4.171.1 deploy` — Cloudflare Workers deploy (`wrangler` is not a project dependency; fetched on demand at deploy time)
- `npm audit --audit-level=high` — dependency audit (CI/deploy)
- No `lint` script is defined in `package.json`.

## Do Not Scan / Do Not Edit
- Never traverse or read: `node_modules/`, `.git/`, `dist/`, `.wrangler/`, `coverage/`, `.vite/`.
- Generated/lock files: `package-lock.json` (install-managed), `dist/version.json` (build-generated).
- Secrets: `.env`, `.env.*` (except `.env.example`), `.dev.vars`, `.dev.vars.*`, `*.pem`, `*.key`, `*.p12`, `*.pfx`. Never commit secrets; CI secrets are `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
- Binary/media assets under `public/` (`*.png`, `*.svg`): do not parse as text when editing docs.

## Key Conventions & Gotchas
- **TypeScript strict**: `strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`; DOM tests use Vitest with `vi.stubGlobal('document', ...)`.
- **CSP**: `public/_headers` restricts `connect-src` to `api.open-meteo.com`, `api.bigdatacloud.net`, `get.geojs.io`, `cloudflareinsights.com`, and `style-src`/`font-src` to `cdn.jsdelivr.net`, `fonts.googleapis.com`, `fonts.gstatic.com`. External font links in `index.html` must keep commit-SHA pinning + `sha384` `integrity` + `crossorigin="anonymous"` (enforced by `src/__tests__/indexHtml.test.ts`). `src/utils/asyncFonts.ts` promotes `media="print"` font links to `media="all"` without inline handlers.
- **i18n & accessibility**: `src/ui/i18n.ts` is the source of truth for `ko`/`en` text and ARIA labels; `index.html` initial `lang="ko"` strings are localized at runtime. Shared polite live region is `#sr-status-region` (`src/ui/liveRegion.ts`). Hidden chrome uses `inert` via `src/ui/chromeVisibility.ts`; `GlobeModal` toggles `inert` on `#app-hud` in `open()`/`close()`.
- **Motion & idle**: `src/utils/motionPreference.ts` persists `tempus_motion_v1` (`auto`|`reduced`|`full`); `src/utils/idleAutoHide.ts` owns the single timestamped 250ms idle timer with `isSuspended` injection; `keydown`/`focusin` wake chrome without altering pointer hover state.
- **Render budget & GPU**: `src/utils/frameScheduler.ts` paces rAF to `getTargetFps` (30 fps calm, 60 fps precipitation/preview/transitions) and `setPaused(true)` while `GlobeModal` is open; `SkyCanvasEngine` requests `powerPreference: 'default'`. Cloud shader noise comes from a 256×256 tileable FBM LUT (`src/engine/three/cloudNoiseLut.ts`) and clouds render into a 0.5× framebuffer composited over the sky; glass rain droplets/frost are static quad geometries with stateless vertex-shader animation (no per-pixel droplet loops).
- **LocalStorage keys** (verified): `tempus_lang_v1`, `tempus_autohide_v1`, `tempus_lowlight_v1`, `tempus_motion_v1`, `tempus_city_v1`, `tempus_weather_snapshot_v1`, `tempus_geocode_v1`. **SessionStorage keys**: `tempus_reloaded_build_v1`, `tempus_just_updated_v1`.
- **Auto-update**: `vite.config.ts` emits `dist/version.json` with `buildId`; `src/utils/autoUpdate.ts` polls it every 30 min (revalidating via `cache: 'no-cache'`) and reloads on new build. `sourcemap: false`.
- **CI/CD pinning**: GitHub Actions in `.github/workflows/*.yml` are pinned to 40-char commit SHAs; `.github/dependabot.yml` updates `github-actions` weekly. `ci.yml` runs on PRs to `main` only; `deploy.yml` is the sole verification + deploy pipeline on push to `main` and uses `npm run build:vite` after `typecheck`; both ignore `docs/**` and `*.md` paths. Deploy uses `npx --yes wrangler@4.171.1 deploy`.
