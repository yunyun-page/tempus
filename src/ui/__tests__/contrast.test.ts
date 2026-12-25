import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SKY_KEYFRAMES,
  interpolateSky,
  relativeLuminance,
  type RGB,
  type WeatherAtmosphereMod,
} from '../../engine/skyPalette';

const ROOT_DIR = resolve(import.meta.dirname, '../../..');
const indexHtml = readFileSync(resolve(ROOT_DIR, 'index.html'), 'utf8');
const mainCss = readFileSync(resolve(ROOT_DIR, 'src/styles/main.css'), 'utf8');

type RGBA = [number, number, number, number];

function compositeOver(fg: RGBA, bg: RGB): RGB {
  const [fr, fgC, fb, fa] = fg;
  return [
    Math.round(fr * fa + bg[0] * (1 - fa)),
    Math.round(fgC * fa + bg[1] * (1 - fa)),
    Math.round(fb * fa + bg[2] * (1 - fa)),
  ];
}

function contrastRatio(a: RGB, b: RGB): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

function parseRgba(value: string): RGBA {
  const match = value.match(
    /rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)/,
  );
  if (!match) {
    throw new Error(`Expected rgba(...) value, got: ${value}`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
}

function extractRuleBlock(css: string, selectorRegex: RegExp): string {
  const match = css.match(selectorRegex);
  if (!match) {
    throw new Error(`Could not find CSS block matching ${selectorRegex}`);
  }
  return match[1];
}

function extractCssVar(block: string, varName: string): string {
  const regex = new RegExp(`${varName}\\s*:\\s*([^;]+);`);
  const match = block.match(regex);
  if (!match) {
    throw new Error(`Could not find ${varName} in block`);
  }
  return match[1].trim();
}

describe('Shared surface scrim and raised muted ink (WCAG 2.2 SC 1.4.3 & 1.4.11)', () => {
  const darkBlock = extractRuleBlock(
    mainCss,
    /body\[data-sky-tone='dark'\]\s*\{([\s\S]*?)\}/,
  );
  const lightBlock = extractRuleBlock(
    mainCss,
    /body\[data-sky-tone='light'\]\s*\{([\s\S]*?)\}/,
  );
  const lowLightDayBlock = extractRuleBlock(
    mainCss,
    /html\[data-low-light='true'\]\s+body\[data-sky-tone='light'\]\s*\{([\s\S]*?)\}/,
  );

  it('defines theme-aware scrim tokens and raised --ink-muted for dark, light, and daytime low-light', () => {
    expect(extractCssVar(darkBlock, '--ink-muted')).toBe('rgba(226, 232, 240, 0.92)');
    expect(extractCssVar(darkBlock, '--chrome-scrim-bg')).toBe('rgba(15, 23, 42, 0.64)');
    expect(extractCssVar(darkBlock, '--chrome-scrim-border')).toMatch(/^rgba\(/);

    expect(extractCssVar(lightBlock, '--ink-muted')).toBe('rgba(15, 23, 42, 0.88)');
    expect(extractCssVar(lightBlock, '--chrome-scrim-bg')).toBe('rgba(248, 250, 252, 0.78)');
    expect(extractCssVar(lightBlock, '--chrome-scrim-border')).toMatch(/^rgba\(/);

    expect(extractCssVar(lowLightDayBlock, '--ink-muted')).toBe('rgba(226, 232, 240, 0.92)');
    expect(extractCssVar(lowLightDayBlock, '--chrome-scrim-bg')).toBe('rgba(15, 23, 42, 0.64)');
    expect(extractCssVar(lowLightDayBlock, '--chrome-scrim-border')).toMatch(/^rgba\(/);
  });

  it('applies translucent pill scrims with prefixed backdrop-filter to .obs-trigger-btn and .chrome-icon-btn while keeping .globe-card triggers unscrimmed', () => {
    const obsBlock = extractRuleBlock(mainCss, /\n\.obs-trigger-btn\s*\{([\s\S]*?)\}/);
    expect(obsBlock).toContain('background: var(--chrome-scrim-bg);');
    expect(obsBlock).toContain('border: 1px solid var(--chrome-scrim-border);');
    expect(obsBlock).toContain('border-radius: 9999px;');
    expect(obsBlock).toContain('backdrop-filter: blur(8px);');
    expect(obsBlock).toContain('-webkit-backdrop-filter: blur(8px);');

    const chromeBlock = extractRuleBlock(mainCss, /\n\.chrome-icon-btn\s*\{([\s\S]*?)\}/);
    expect(chromeBlock).toContain('background: var(--chrome-scrim-bg);');
    expect(chromeBlock).toContain('border: 1px solid var(--chrome-scrim-border);');
    expect(chromeBlock).toContain('border-radius: 9999px;');
    expect(chromeBlock).toContain('backdrop-filter: blur(8px);');
    expect(chromeBlock).toContain('-webkit-backdrop-filter: blur(8px);');

    const globeTriggerBlock = extractRuleBlock(
      mainCss,
      /\.globe-card\s+\.obs-trigger-btn\s*\{([\s\S]*?)\}/,
    );
    expect(globeTriggerBlock).toContain('background: transparent;');
    expect(globeTriggerBlock).toContain('border: none;');
    expect(globeTriggerBlock).toContain('backdrop-filter: none;');
  });

  it('removes opacity-90 from the #globe-trigger-btn SVG icon in index.html', () => {
    const globeBtnMatch = indexHtml.match(
      /<button[^>]*id="globe-trigger-btn"[\s\S]*?<\/button>/,
    );
    expect(globeBtnMatch).not.toBeNull();
    expect(globeBtnMatch![0]).not.toContain('opacity-90');
  });

  it('provides forced-colors and prefers-reduced-transparency / prefers-contrast rules', () => {
    expect(mainCss).toMatch(/@media\s*\(prefers-reduced-transparency:\s*reduce\),\s*\(prefers-contrast:\s*more\)/);
    expect(mainCss).toContain('rgba(15, 23, 42, 0.94)');
    expect(mainCss).toContain('rgba(248, 250, 252, 0.94)');

    expect(mainCss).toMatch(/@media\s*\(forced-colors:\s*active\)/);
    expect(mainCss).toContain('border: 1px solid ButtonBorder;');
    expect(mainCss).toContain('background: Canvas;');
    expect(mainCss).toContain('color: ButtonText;');
    expect(mainCss).toContain('color: CanvasText;');
    expect(mainCss).toContain('outline: 2px solid Highlight;');
  });

  it('guarantees >= 4.5:1 text and >= 3:1 icon contrast on scrimmed controls across all 10 SKY_KEYFRAMES and overcast states', () => {
    const tokensByTone = {
      dark: {
        scrim: parseRgba(extractCssVar(darkBlock, '--chrome-scrim-bg')),
        mutedInk: parseRgba(extractCssVar(darkBlock, '--ink-muted')),
        offInk: parseRgba(extractCssVar(darkBlock, '--control-ink-off')),
      },
      light: {
        scrim: parseRgba(extractCssVar(lightBlock, '--chrome-scrim-bg')),
        mutedInk: parseRgba(extractCssVar(lightBlock, '--ink-muted')),
        offInk: parseRgba(extractCssVar(lightBlock, '--control-ink-off')),
      },
    };

    const weatherStates: Array<WeatherAtmosphereMod | undefined> = [
      undefined,
      { condition: 'cloudy', intensity: 'moderate', cloudCover: 0.7 },
      { condition: 'cloudy', intensity: 'heavy', cloudCover: 1 },
      { condition: 'rain', intensity: 'heavy', cloudCover: 0.95 },
    ];

    for (const kf of SKY_KEYFRAMES) {
      for (const weather of weatherStates) {
        const sky = interpolateSky(kf.hour, SKY_KEYFRAMES, weather);
        const tokens = tokensByTone[sky.tone];

        for (const stop of sky.stops) {
          const scrimComposite = compositeOver(tokens.scrim, stop);
          const mutedFg = compositeOver(tokens.mutedInk, scrimComposite);
          const offFg = compositeOver(tokens.offInk, scrimComposite);

          const textContrast = contrastRatio(mutedFg, scrimComposite);
          const iconOffContrast = contrastRatio(offFg, scrimComposite);

          expect(
            textContrast,
            `Keyframe ${kf.id} (${sky.tone}, ${weather?.condition ?? 'clear'}) stop ${stop.join(',')} text contrast`,
          ).toBeGreaterThanOrEqual(4.5);

          expect(
            iconOffContrast,
            `Keyframe ${kf.id} (${sky.tone}, ${weather?.condition ?? 'clear'}) stop ${stop.join(',')} off-icon contrast`,
          ).toBeGreaterThanOrEqual(3.0);
        }
      }
    }
  });

  it('guarantees >= 4.5:1 contrast for unscrimmed .ui-ink-muted clock and sync labels under Clear Noon and Midnight', () => {
    const darkMuted = parseRgba(extractCssVar(darkBlock, '--ink-muted'));
    const lightMuted = parseRgba(extractCssVar(lightBlock, '--ink-muted'));

    // Clear Noon stops from audit / SKY_KEYFRAMES
    const noonMid: RGB = [181, 213, 243];
    const noonBottom: RGB = [236, 243, 248];
    expect(contrastRatio(compositeOver(lightMuted, noonMid), noonMid)).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(compositeOver(lightMuted, noonBottom), noonBottom),
    ).toBeGreaterThanOrEqual(4.5);

    // Midnight bottom stop from audit / SKY_KEYFRAMES
    const midnightBottomAudit: RGB = [57, 64, 110];
    const midnightBottomKf: RGB = [34, 53, 94];
    expect(
      contrastRatio(compositeOver(darkMuted, midnightBottomAudit), midnightBottomAudit),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(compositeOver(darkMuted, midnightBottomKf), midnightBottomKf),
    ).toBeGreaterThanOrEqual(4.5);
  });
});
