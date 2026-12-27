import { Color, Mesh, Scene, Vector2, type IUniform } from 'three';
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

  it('guards the whole lifecycle behind uGlassIntensity > 0.001', () => {
    const guardIdx = mainBody.indexOf('if (uGlassIntensity <= 0.001)');
    const hashIdx = mainBody.indexOf('dropHash(slot, 3.7)');
    expect(guardIdx).toBeGreaterThan(-1);
    expect(hashIdx).toBeGreaterThan(guardIdx);
  });

  it('computes one droplet slot per vertex and handles the 2 ghost beads in the same vertex shader', () => {
    expect(mainBody).toContain('float period = 4.6 + dropHash(slot, 3.7) * 1.6;');
    expect(mainBody).toContain('if (aGhost > 0.5)');
    expect(mainBody).toContain('float age = 0.35 * aGhost;');
    expect(mainBody).toContain('alpha = env * (1.0 - age / 1.4) * 0.55;');
  });

  it('dims droplets in the clock zone and culls invisible quads off-screen', () => {
    expect(mainBody).toContain('float dim = 1.0 - 0.62 * czX * czY;');
    expect(mainBody).toContain('float finalAlpha = clamp(alpha * uGlassIntensity * dim * (1.0 + uOvercast * 0.3), 0.0, 1.0);');
    expect(mainBody).toContain('if (alpha <= 0.001 || finalAlpha <= 0.0)');
    expect(mainBody.match(/gl_Position = vec4\(2\.0, 2\.0, 2\.0, 1\.0\);/g)).toHaveLength(2);
    expect(mainBody).toContain('gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);');
  });

  it('has no per-pixel lifecycle loop or sine-heavy hash calls in the fragment shader', () => {
    expect(GLASS_DROPLET_FRAGMENT).not.toContain('for (');
    expect(GLASS_DROPLET_FRAGMENT).not.toContain('lifecycleDrop');
    expect(GLASS_DROPLET_FRAGMENT).not.toContain('dropHash');
    expect(GLASS_DROPLET_FRAGMENT).not.toContain('sin(');
  });
});

describe('GLASS_DROPLET_FRAGMENT shape and discard guards', () => {
  const mainBody = extractBlock(GLASS_DROPLET_FRAGMENT, 'void main()');

  it('discards early when the interpolated vertex alpha is zero', () => {
    const earlyDiscardIdx = mainBody.indexOf('if (vAlpha <= 0.001) discard;');
    const shapeIdx = mainBody.indexOf('float body =');
    expect(earlyDiscardIdx).toBeGreaterThan(-1);
    expect(shapeIdx).toBeGreaterThan(earlyDiscardIdx);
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

describe('GLASS_FROST_FRAGMENT corner guards', () => {
  const mainBody = extractBlock(GLASS_FROST_FRAGMENT, 'void main()');

  it('discards early when uFrostIntensity is inactive', () => {
    const earlyDiscardIdx = mainBody.indexOf('if (uFrostIntensity <= 0.001) discard;');
    const aspectIdx = mainBody.indexOf('float aspect');
    expect(earlyDiscardIdx).toBeGreaterThan(-1);
    expect(aspectIdx).toBeGreaterThan(earlyDiscardIdx);
  });

  it('guards corner mask and fbm behind the corner test', () => {
    const cornersIdx = mainBody.indexOf('float corners =');
    const cornerDiscardIdx = mainBody.indexOf('if (corners <= 0.001) discard;');
    const cuvIdx = mainBody.indexOf('vec2 cuv = vUv * vec2(aspect, 1.0);');
    const fbmIdx = mainBody.indexOf('fbm(cuv * 22.0)');
    expect(cornersIdx).toBeGreaterThan(-1);
    expect(cornerDiscardIdx).toBeGreaterThan(cornersIdx);
    expect(cuvIdx).toBeGreaterThan(cornerDiscardIdx);
    expect(fbmIdx).toBeGreaterThan(cuvIdx);
    expect(mainBody).toContain('float frostA = frost * uFrostIntensity * 0.44;');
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
    expect(dropletMesh!.geometry.getAttribute('aSlot').count).toBe(GLASS_DROPLET_INSTANCES * 4);
    expect(dropletMesh!.geometry.getAttribute('aGhost').count).toBe(GLASS_DROPLET_INSTANCES * 4);
    expect(dropletMesh!.geometry.getIndex()?.count).toBe(GLASS_DROPLET_INSTANCES * 6);
    expect(dropletMesh!.geometry.getAttribute('position').itemSize).toBe(3);
    dropletMesh!.geometry.computeBoundingSphere();
    expect(Number.isFinite(dropletMesh!.geometry.boundingSphere!.radius)).toBe(true);

    const frostMesh = scene.children.find((child) => {
      const geo = (child as Mesh).geometry;
      return geo?.getAttribute?.('aUv') !== undefined;
    }) as Mesh | undefined;
    expect(frostMesh).toBeDefined();
    expect(frostMesh!.geometry.getAttribute('aUv').count).toBe(4 * 4);
    expect(frostMesh!.geometry.getIndex()?.count).toBe(4 * 6);
    expect(frostMesh!.geometry.getAttribute('position').itemSize).toBe(3);
    frostMesh!.geometry.computeBoundingSphere();
    expect(Number.isFinite(frostMesh!.geometry.boundingSphere!.radius)).toBe(true);
    expect(GLASS_FROST_VERTEX).toContain('gl_Position = vec4(aUv * 2.0 - 1.0, 0.0, 1.0);');

    weather.dispose();
  });
});
