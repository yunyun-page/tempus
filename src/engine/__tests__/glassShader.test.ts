import { Color, Mesh, Scene, Vector2, type IUniform } from '../three/compat';
import { describe, expect, it } from 'vitest';
import {
  GLASS_DROPLET_FRAGMENT,
  GLASS_DROPLET_INSTANCES,
  GLASS_DROPLET_SLOTS,
  GLASS_DROPLET_VERTEX,
  GLASS_FROST_FRAGMENT,
  GLASS_FROST_VERTEX,
  GLASS_GHOSTS_PER_DROPLET,
  WeatherSystem,
} from '../three/weatherSystem';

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

function makeSharedUniforms(): Record<string, IUniform> {
  return {
    uTime: { value: 0 },
    uResolution: { value: new Vector2(1280, 720) },
    uPixelRatio: { value: 1 },
    uOvercast: { value: 0 },
    uGlassIntensity: { value: 0 },
    uFrostIntensity: { value: 0 },
    uFlash: { value: 0 },
    uFlashPos: { value: new Vector2(0.5, 0.78) },
    uWindOffset: { value: new Vector2(0, 0) },
    uWindNorm: { value: 0 },
    uPalette1: { value: new Color('#2d2a44') },
    uMouseUv: { value: new Vector2(0.5, 0.5) },
    uMouseVel: { value: new Vector2(0, 0) },
    uMouseSpeed: { value: 0 },
  };
}

describe('GLASS_DROPLET_VERTEX lifecycle and culling guards', () => {
  const mainBody = extractBlock(GLASS_DROPLET_VERTEX, 'void main()');

  it('guards the whole lifecycle behind the uGlassIntensity check', () => {
    const guard = mainBody.match(/if\s*\(\s*uGlassIntensity\s*<=\s*0\.001\s*\)/);
    const hashIdx = mainBody.search(/\bdropHash\s*\(/);
    expect(guard).not.toBeNull();
    expect(hashIdx).toBeGreaterThan(guard!.index!);
  });

  it('computes one droplet slot per vertex and handles ghost beads in the vertex shader', () => {
    expect(mainBody).toMatch(/\bdropHash\s*\(\s*slot\s*,/);
    expect(mainBody).toMatch(/if\s*\(\s*aGhost\s*>\s*0\.5\s*\)/);
    expect(mainBody).toMatch(/float\s+age\s*=\s*[\d.]+\s*\*\s*aGhost\s*;/);
  });

  it('dims droplets in the clock zone and culls invisible quads off-screen', () => {
    expect(mainBody).toMatch(/float\s+dim\s*=\s*1\.0\s*-\s*[^;]*czX\s*\*\s*czY\s*;/);
    expect(mainBody).toMatch(
      /float\s+finalAlpha\s*=\s*clamp\(\s*alpha\s*\*\s*uGlassIntensity[^;]*\)\s*;/,
    );
    expect(mainBody).toMatch(/if\s*\(\s*alpha\s*<=\s*0\.001\s*\|\|\s*finalAlpha\s*<=\s*0\.0\s*\)/);
    expect(
      mainBody.match(
        /gl_Position\s*=\s*vec4\(\s*2\.0\s*,\s*2\.0\s*,\s*2\.0\s*,\s*1\.0\s*\)\s*;/g,
      ),
    ).toHaveLength(2);
    expect(mainBody).toMatch(
      /gl_Position\s*=\s*vec4\(\s*uv\s*\*\s*2\.0\s*-\s*1\.0\s*,\s*0\.0\s*,\s*1\.0\s*\)\s*;/,
    );
  });

  it('keeps per-pixel work out of the fragment shader', () => {
    expect(GLASS_DROPLET_FRAGMENT).not.toMatch(/\bfor\s*\(/);
    expect(GLASS_DROPLET_FRAGMENT).not.toMatch(/\bdropHash\s*\(/);
    expect(GLASS_DROPLET_FRAGMENT).not.toMatch(/\blifecycleDrop\b/);
    expect(GLASS_DROPLET_FRAGMENT).not.toMatch(/\bsin\s*\(/);
  });
});

describe('GLASS_DROPLET_FRAGMENT shape and discard guards', () => {
  const mainBody = extractBlock(GLASS_DROPLET_FRAGMENT, 'void main()');

  it('discards early on zero vertex alpha and before final color mixing', () => {
    const earlyDiscard = mainBody.search(/if\s*\(\s*vAlpha\s*<=\s*0\.001\s*\)\s*discard\s*;/);
    const shapeIdx = mainBody.search(/float\s+body\s*=/);
    const alphaDiscard = mainBody.search(/if\s*\(\s*a\s*<\s*0\.004\s*\)\s*discard\s*;/);
    const colorMix = mainBody.search(/vec3\s+col\s*=\s*mix\s*\(/);
    const fragColor = mainBody.search(/gl_FragColor\s*=/);
    expect(earlyDiscard).toBeGreaterThan(-1);
    expect(shapeIdx).toBeGreaterThan(earlyDiscard);
    expect(alphaDiscard).toBeGreaterThan(earlyDiscard);
    expect(colorMix).toBeGreaterThan(alphaDiscard);
    expect(fragColor).toBeGreaterThan(colorMix);
  });
});

describe('GLASS_FROST_FRAGMENT corner guards', () => {
  const mainBody = extractBlock(GLASS_FROST_FRAGMENT, 'void main()');

  it('discards early when inactive and gates the corner mask and noise behind it', () => {
    const earlyDiscard = mainBody.search(
      /if\s*\(\s*uFrostIntensity\s*<=\s*0\.001\s*\)\s*discard\s*;/,
    );
    const cornersIdx = mainBody.search(/float\s+corners\s*=/);
    const cornerDiscard = mainBody.search(/if\s*\(\s*corners\s*<=\s*0\.001\s*\)\s*discard\s*;/);
    const noiseIdx = mainBody.search(/\bfbm\s*\(/);
    expect(earlyDiscard).toBeGreaterThan(-1);
    expect(cornersIdx).toBeGreaterThan(earlyDiscard);
    expect(cornerDiscard).toBeGreaterThan(cornersIdx);
    expect(noiseIdx).toBeGreaterThan(cornerDiscard);
    expect(mainBody).toMatch(/float\s+frostA\s*=\s*frost\s*\*\s*uFrostIntensity\s*\*/);
  });

  it('discards low-alpha fragments before final color mixing', () => {
    const alphaDiscard = mainBody.search(/if\s*\(\s*a\s*<\s*0\.004\s*\)\s*discard\s*;/);
    const colorMix = mainBody.search(/vec3\s+col\s*=\s*mix\s*\(/);
    const fragColor = mainBody.search(/gl_FragColor\s*=/);
    expect(alphaDiscard).toBeGreaterThan(-1);
    expect(colorMix).toBeGreaterThan(alphaDiscard);
    expect(fragColor).toBeGreaterThan(colorMix);
  });
});

describe('WeatherSystem glass geometry', () => {
  it('builds 21 instanced droplet quads (7 slots × main + 2 ghosts) and 4 corner frost quads', () => {
    expect(GLASS_DROPLET_SLOTS).toBe(7);
    expect(GLASS_GHOSTS_PER_DROPLET).toBe(2);
    expect(GLASS_DROPLET_INSTANCES).toBe(21);

    const scene = new Scene();
    const weather = new WeatherSystem(scene, makeSharedUniforms());

    const dropletMesh = scene.children.find((child) => {
      const geo = (child as Mesh).geometry;
      return geo?.getAttribute?.('aSlot') !== undefined;
    }) as Mesh | undefined;
    expect(dropletMesh).toBeDefined();
    expect(dropletMesh!.geometry.getAttribute('aSlot')!.count).toBe(GLASS_DROPLET_INSTANCES * 4);
    expect(dropletMesh!.geometry.getAttribute('aGhost')!.count).toBe(GLASS_DROPLET_INSTANCES * 4);
    expect(dropletMesh!.geometry.getIndex()?.count).toBe(GLASS_DROPLET_INSTANCES * 6);
    expect(dropletMesh!.geometry.getAttribute('position')!.itemSize).toBe(3);
    dropletMesh!.geometry.computeBoundingSphere();
    expect(Number.isFinite(dropletMesh!.geometry.boundingSphere!.radius)).toBe(true);

    const frostMesh = scene.children.find((child) => {
      const geo = (child as Mesh).geometry;
      return geo?.getAttribute?.('aUv') !== undefined;
    }) as Mesh | undefined;
    expect(frostMesh).toBeDefined();
    expect(frostMesh!.geometry.getAttribute('aUv')!.count).toBe(4 * 4);
    expect(frostMesh!.geometry.getIndex()?.count).toBe(4 * 6);
    expect(frostMesh!.geometry.getAttribute('position')!.itemSize).toBe(3);
    frostMesh!.geometry.computeBoundingSphere();
    expect(Number.isFinite(frostMesh!.geometry.boundingSphere!.radius)).toBe(true);
    expect(GLASS_FROST_VERTEX).toContain('gl_Position = vec4(aUv * 2.0 - 1.0, 0.0, 1.0);');

    weather.dispose();
  });
});
