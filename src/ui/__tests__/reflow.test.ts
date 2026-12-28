import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { elementClasses, findCssRule, parseCssBlocks } from './helpers/cssTestUtils';

const ROOT_DIR = resolve(import.meta.dirname, '../../..');
const indexHtml = readFileSync(resolve(ROOT_DIR, 'index.html'), 'utf8');
const mainCss = readFileSync(resolve(ROOT_DIR, 'src/styles/main.css'), 'utf8');
const cssBlocks = parseCssBlocks(mainCss);

describe('HUD vertical reflow layout (WCAG 2.2 SC 1.4.10)', () => {
  it('enables vertical scrolling without horizontal overflow on <body>', () => {
    const classes = elementClasses(indexHtml, 'body');
    expect(classes).not.toBeNull();

    expect(classes).toContain('min-h-dvh');
    expect(classes).toContain('overflow-x-hidden');
    expect(classes).toContain('overflow-y-auto');
    expect(classes).not.toContain('overflow-hidden');
    expect(classes).not.toContain('select-none');
    expect(classes).not.toContain('min-h-screen');
  });

  it('uses min-h-dvh on #app-hud and keeps the sky backdrop fixed', () => {
    const hudClasses = elementClasses(indexHtml, 'div', 'id="app-hud"');
    expect(hudClasses).not.toBeNull();
    expect(hudClasses).toContain('min-h-dvh');
    expect(hudClasses).not.toContain('min-h-screen');

    // A fixed inset-0 overflow-hidden backdrop directly wraps #sky-gradient.
    const skyDivIdx = indexHtml.indexOf('id="sky-gradient"');
    expect(skyDivIdx).toBeGreaterThan(-1);
    const skyDivOpen = indexHtml.lastIndexOf('<div', skyDivIdx);
    const wrapperOpen = indexHtml.lastIndexOf('<div', skyDivOpen - 1);
    const wrapperTag = indexHtml.slice(wrapperOpen, indexHtml.indexOf('>', wrapperOpen) + 1);
    const backdropClasses = (wrapperTag.match(/\bclass="([^"]*)"/)?.[1] ?? '')
      .split(/\s+/)
      .filter(Boolean);
    expect(backdropClasses).toEqual(expect.arrayContaining(['fixed', 'inset-0', 'overflow-hidden']));
  });

  it('un-fixes #app-header on short viewports and keeps 2-column weather reflow grid', () => {
    const shortViewport = findCssRule(cssBlocks, '#app-header', /@media\s*\(max-height:\s*420px\)/);
    expect(shortViewport?.declarations.position).toBe('relative');

    const narrowGrid = findCssRule(
      cssBlocks,
      '.weather-mini-grid',
      /@media\s*\(max-width:\s*639px\)/,
    );
    expect(narrowGrid?.declarations.display).toBe('grid');
    expect(narrowGrid?.declarations['grid-template-columns']).toBe('repeat(2, minmax(0, 1fr))');
  });

  it('keeps #globe-modal card vertically scrollable with overscroll containment', () => {
    const card = findCssRule(cssBlocks, '.globe-card');
    expect(card).not.toBeNull();
    expect(card!.declarations['max-height']).toBeTruthy();
    expect(card!.declarations['overflow-y']).toBe('auto');
    expect(card!.declarations['overscroll-behavior']).toBe('contain');
  });

  it('keeps #hud-sync-label visible and wrappable inside #app-footer at narrow viewports', () => {
    const syncClasses = elementClasses(indexHtml, 'span', 'id="hud-sync-label"');
    expect(syncClasses).not.toBeNull();

    expect(syncClasses).not.toContain('hidden');
    expect(syncClasses).toContain('ui-ink-muted');
    expect(syncClasses).toContain('basis-full');
    expect(syncClasses).toContain('md:basis-auto');

    // The wrapping footer row that holds the sync label must allow wrapping.
    const labelIdx = indexHtml.indexOf('id="hud-sync-label"');
    const wrapperStart = indexHtml.lastIndexOf('<div', labelIdx);
    expect(wrapperStart).toBeGreaterThan(-1);
    const wrapperClasses = (
      indexHtml.slice(wrapperStart, labelIdx).match(/\bclass="([^"]*)"/)?.[1] ?? ''
    )
      .split(/\s+/)
      .filter(Boolean);
    expect(wrapperClasses).toEqual(
      expect.arrayContaining(['flex-wrap', 'min-w-0', 'max-w-full']),
    );

    const syncRule = findCssRule(cssBlocks, '#hud-sync-label');
    expect(syncRule).not.toBeNull();
    expect(syncRule!.declarations['max-width']).toBe('100%');
    expect(syncRule!.declarations['overflow-wrap']).toBe('anywhere');
    expect(syncRule!.declarations['line-height']).toBeTruthy();
  });

  it('keeps #hud-test-badge hidden via the hidden attribute class and only flexes when not hidden', () => {
    const badgeClasses = elementClasses(indexHtml, 'span', 'id="hud-test-badge"');
    expect(badgeClasses).not.toBeNull();
    expect(badgeClasses).toContain('hidden');
    expect(badgeClasses).not.toContain('inline-flex');

    const badgeRule = findCssRule(cssBlocks, '.test-badge:not(.hidden)');
    expect(badgeRule?.declarations.display).toBe('inline-flex');
  });

  it('sizes the weather test panel within its footer containing block without slider rules', () => {
    const panelClasses = elementClasses(indexHtml, 'div', 'id="weather-test-panel"');
    expect(panelClasses).not.toBeNull();
    expect(panelClasses!.some((cls) => cls.startsWith('w-['))).toBe(false);

    const panelRule = findCssRule(cssBlocks, '.weather-test-panel');
    expect(panelRule?.declarations.width).toBe('min(380px, calc(100% - 2rem))');
    expect(panelRule?.declarations['max-height']).toContain('var(--panel-max-h');
    expect(findCssRule(cssBlocks, '.test-slider')).toBeNull();

    const heroClasses = elementClasses(indexHtml, 'section', 'hero-readable');
    expect(heroClasses).toContain('min-w-0');
    expect(heroClasses).toContain('w-full');
  });

  it('lays out the hourly forecast as a non-scrolling 6-column grid with no horizontal drag', () => {
    const stripRule = findCssRule(cssBlocks, '.hud-forecast-strip');
    expect(stripRule).not.toBeNull();
    expect(stripRule!.declarations.display).toBe('grid');
    expect(stripRule!.declarations['grid-template-columns']).toBe('repeat(6, minmax(0, 1fr))');
    expect(stripRule!.declarations['overflow-x']).toBeUndefined();
    expect(stripRule!.declarations.overflow).toBe('visible');
    expect(stripRule!.declarations['scroll-snap-type']).toBeUndefined();
    expect(stripRule!.declarations['touch-action']).toBe('pan-y');

    const chipRule = findCssRule(cssBlocks, '.forecast-chip');
    expect(chipRule?.declarations['min-width']).toBe('0');
    expect(chipRule?.declarations['scroll-snap-align']).toBeUndefined();

    const stripClasses = elementClasses(indexHtml, 'div', 'id="hud-forecast-strip"');
    expect(stripClasses).toContain('hud-forecast-strip');
    expect(stripClasses!.some((cls) => cls.startsWith('overflow-x'))).toBe(false);
  });

  it('uses a 3-column forecast and 44px targets on narrow screens', () => {
    const narrowForecast = findCssRule(
      cssBlocks,
      '.hud-forecast-strip',
      /@media\s*\(max-width:\s*639px\)/,
    );
    expect(narrowForecast?.declarations['grid-template-columns']).toBe(
      'repeat(3, minmax(0, 1fr))',
    );

    const touchTargets = findCssRule(
      cssBlocks,
      '.forecast-chip',
      /@media\s*\(pointer:\s*coarse\)/,
    );
    expect(touchTargets?.declarations['min-width']).toBe('var(--touch-target-min)');
    expect(touchTargets?.declarations['min-height']).toBe('var(--touch-target-min)');
  });

  it('keeps a 2px focus indicator on simulation controls', () => {
    const chipFocus = findCssRule(cssBlocks, '.test-chip-btn:focus-visible');
    expect(chipFocus?.declarations.outline).toBe(
      'var(--focus-ring-width) solid var(--panel-focus-ring)',
    );
  });
});
