import { describe, expect, it } from 'vitest';
import { GLASS_FRAGMENT } from '../three/weatherSystem';

/** Extract the brace-delimited body immediately following a matching header. */
function extractBlock(source: string, header: string): string {
  const headerIdx = source.indexOf(header);
  if (headerIdx === -1) return '';
  const openIdx = source.indexOf('{', headerIdx + header.length);
  if (openIdx === -1) return '';
  let depth = 0;
  for (let i = openIdx; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) return source.slice(openIdx + 1, i);
    }
  }
  return '';
}

describe('GLASS_FRAGMENT shader guards', () => {
  const mainBody = extractBlock(GLASS_FRAGMENT, 'void main()');

  it('discards early when both uGlassIntensity and uFrostIntensity are inactive', () => {
    const earlyDiscardIdx = mainBody.indexOf(
      'if (uGlassIntensity <= 0.001 && uFrostIntensity <= 0.001) discard;',
    );
    const aspectIdx = mainBody.indexOf('float aspect');
    expect(earlyDiscardIdx).toBeGreaterThan(-1);
    expect(aspectIdx).toBeGreaterThan(earlyDiscardIdx);
  });

  it('guards the 7-slot lifecycleDrop loop and clock-zone dimming behind uGlassIntensity > 0.001', () => {
    const glassBlock = extractBlock(mainBody, 'if (uGlassIntensity > 0.001)');
    expect(glassBlock).toContain('for (int i = 0; i < 7; i++)');
    expect(glassBlock).toContain('lifecycleDrop(');
    expect(glassBlock).toContain('glassA = drops * uGlassIntensity;');

    // Ensure lifecycleDrop is not called outside the uGlassIntensity guard in main().
    const outsideGlass = mainBody.replace(glassBlock, '');
    expect(outsideGlass).not.toContain('lifecycleDrop(');
  });

  it('guards corner mask calculation behind uFrostIntensity > 0.001', () => {
    const frostBlock = extractBlock(mainBody, 'if (uFrostIntensity > 0.001)');
    expect(frostBlock).toContain('float corners =');
    expect(frostBlock).toContain('logoD');

    const outsideFrost = mainBody.replace(frostBlock, '');
    expect(outsideFrost).not.toContain('logoD');
  });

  it('guards cuv and fbm(cuv * 22.0) behind corners > 0.001 inside the frost guard', () => {
    const frostBlock = extractBlock(mainBody, 'if (uFrostIntensity > 0.001)');
    const cornersBlock = extractBlock(frostBlock, 'if (corners > 0.001)');
    expect(cornersBlock).toContain('vec2 cuv = vUv * vec2(aspect, 1.0);');
    expect(cornersBlock).toContain('fbm(cuv * 22.0)');
    expect(cornersBlock).toContain('frostA = frost * uFrostIntensity * 0.44;');

    // Ensure fbm is not called anywhere outside the corners > 0.001 guard in main().
    const outsideCorners = mainBody.replace(cornersBlock, '');
    expect(outsideCorners).not.toContain('fbm(');
    expect(outsideCorners).not.toContain('vec2 cuv');
  });

  it('discards low-alpha fragments before final color mixing', () => {
    const alphaDiscardIdx = mainBody.indexOf('if (a < 0.004) discard;');
    const colorMixIdx = mainBody.indexOf('vec3 col = mix(');
    const fragColorIdx = mainBody.indexOf('gl_FragColor =');
    expect(alphaDiscardIdx).toBeGreaterThan(-1);
    expect(colorMixIdx).toBeGreaterThan(alphaDiscardIdx);
    expect(fragColorIdx).toBeGreaterThan(colorMixIdx);
  });
});
