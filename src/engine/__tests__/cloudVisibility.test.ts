import { describe, expect, it } from 'vitest';
import { CLOUD_FRAGMENT_SHADER } from '../three/cloudShader';
import { CLOUD_VISIBILITY_THRESHOLD, stepCloudOpacity } from '../three/skyRenderer';

describe('stepCloudOpacity', () => {
  it('hides cloudMesh on clear skies with zero cloud cover', () => {
    const step = stepCloudOpacity(0, 'clear', 0, 0.016);
    expect(step.cover).toBe(0);
    expect(step.targetOpacity).toBe(0);
    expect(step.opacity).toBe(0);
    expect(step.visible).toBe(false);
  });

  it('snaps cloudy fade-outs to zero and hides cloudMesh once below threshold', () => {
    let opacity = 1;
    let visible = true;
    let frames = 0;

    while (visible && frames < 400) {
      const step = stepCloudOpacity(opacity, 'clear', 0, 0.016);
      opacity = step.opacity;
      visible = step.visible;
      frames++;
    }

    expect(frames).toBeLessThan(400);
    expect(visible).toBe(false);
    expect(opacity).toBe(0);
  });

  it('does not snap low non-zero fade-ins to zero before crossing threshold', () => {
    // 1% cloud cover -> targetOpacity = 0.015; first 16ms step is ~0.00048 < 0.003.
    let opacity = 0;
    const first = stepCloudOpacity(opacity, 'clear', 1, 0.016);
    expect(first.opacity).toBeGreaterThan(0);
    expect(first.opacity).toBeLessThan(CLOUD_VISIBILITY_THRESHOLD);
    expect(first.visible).toBe(false);

    opacity = first.opacity;
    let visible = first.visible;
    for (let i = 0; i < 60 && !visible; i++) {
      const step = stepCloudOpacity(opacity, 'clear', 1, 0.016);
      opacity = step.opacity;
      visible = step.visible;
    }
    expect(visible).toBe(true);
    expect(opacity).toBeGreaterThanOrEqual(CLOUD_VISIBILITY_THRESHOLD);
  });

  it('keeps cloudMesh visible for weather conditions with non-zero cloud floors', () => {
    for (const condition of ['cloudy', 'fog', 'rain', 'snow', 'thunderstorm'] as const) {
      const step = stepCloudOpacity(0, condition, 0, 0.05);
      expect(step.cover).toBeGreaterThan(0);
      expect(step.opacity).toBeGreaterThanOrEqual(CLOUD_VISIBILITY_THRESHOLD);
      expect(step.visible).toBe(true);
    }
  });
});

describe('CLOUD_FRAGMENT_SHADER early discards', () => {
  const mainBody = CLOUD_FRAGMENT_SHADER.slice(CLOUD_FRAGMENT_SHADER.indexOf('void main()'));
  const firstDensityIdx = mainBody.indexOf('cloudDensity(');
  const secondDensityIdx = mainBody.indexOf('cloudDensity(', firstDensityIdx + 1);

  it('discards on uOpacity < 0.003 before ray projection or cloudDensity', () => {
    const opacityDiscardIdx = mainBody.indexOf('if (uOpacity < 0.003) discard;');
    expect(opacityDiscardIdx).toBeGreaterThan(-1);
    expect(opacityDiscardIdx).toBeLessThan(firstDensityIdx);
  });

  it('discards on maxAlpha < 0.003 after rayDir and before the first cloudDensity call', () => {
    const rayDirIdx = mainBody.indexOf('vec3 rayDir');
    const maxAlphaDiscardIdx = mainBody.indexOf('if (maxAlpha < 0.003) discard;');
    expect(rayDirIdx).toBeGreaterThan(-1);
    expect(maxAlphaDiscardIdx).toBeGreaterThan(rayDirIdx);
    expect(maxAlphaDiscardIdx).toBeLessThan(firstDensityIdx);
  });

  it('discards on coverage alpha < 0.003 between the first and second cloudDensity calls', () => {
    const alphaDiscardIdx = mainBody.indexOf('if (a < 0.003) discard;');
    expect(firstDensityIdx).toBeGreaterThan(-1);
    expect(secondDensityIdx).toBeGreaterThan(firstDensityIdx);
    expect(alphaDiscardIdx).toBeGreaterThan(firstDensityIdx);
    expect(alphaDiscardIdx).toBeLessThan(secondDensityIdx);
  });

  it('removes any trailing discard after the second cloudDensity call', () => {
    const trailingDiscardIdx = mainBody.indexOf('discard;', secondDensityIdx);
    expect(trailingDiscardIdx).toBe(-1);
  });
});
