import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = resolve(import.meta.dirname, '../../..');
const indexHtml = readFileSync(resolve(ROOT_DIR, 'index.html'), 'utf8');
const mainCss = readFileSync(resolve(ROOT_DIR, 'src/styles/main.css'), 'utf8');

describe('HUD vertical reflow layout (WCAG 2.2 SC 1.4.10)', () => {
  it('enables vertical scrolling without horizontal overflow on <body>', () => {
    const bodyMatch = indexHtml.match(/<body\b[^>]*class="([^"]*)"/);
    expect(bodyMatch).not.toBeNull();
    const classes = bodyMatch![1].split(/\s+/);

    expect(classes).toContain('min-h-dvh');
    expect(classes).toContain('overflow-x-hidden');
    expect(classes).toContain('overflow-y-auto');
    expect(classes).not.toContain('overflow-hidden');
    expect(classes).not.toContain('min-h-screen');
  });

  it('uses min-h-dvh on #app-hud and keeps the sky backdrop fixed', () => {
    const hudMatch = indexHtml.match(/<div\b[^>]*id="app-hud"[^>]*class="([^"]*)"/);
    expect(hudMatch).not.toBeNull();
    const hudClasses = hudMatch![1].split(/\s+/);
    expect(hudClasses).toContain('min-h-dvh');
    expect(hudClasses).not.toContain('min-h-screen');

    expect(indexHtml).toMatch(
      /<div\b[^>]*class="[^"]*\bfixed\b[^"]*\binset-0\b[^"]*\boverflow-hidden\b[^"]*"[^>]*>\s*<div id="sky-gradient"/,
    );
  });

  it('un-fixes #app-header on short viewports and keeps 2-column weather reflow grid', () => {
    expect(mainCss).toMatch(
      /@media\s*\(max-height:\s*420px\)\s*\{[\s\S]*?#app-header\s*\{[\s\S]*?position:\s*relative;[\s\S]*?\}[\s\S]*?\}/,
    );
    expect(mainCss).toMatch(
      /@media\s*\(max-width:\s*639px\)\s*\{[\s\S]*?\.weather-mini-grid\s*\{[\s\S]*?display:\s*grid;[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);[\s\S]*?\}[\s\S]*?\}/,
    );
  });

  it('keeps #globe-modal card vertically scrollable with overscroll containment', () => {
    expect(mainCss).toMatch(
      /\.globe-card\s*\{[\s\S]*?max-height:\s*100%;[\s\S]*?overflow-y:\s*auto;[\s\S]*?overscroll-behavior:\s*contain;[\s\S]*?\}/,
    );
  });
});
