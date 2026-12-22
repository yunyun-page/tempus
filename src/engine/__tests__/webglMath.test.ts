import { describe, expect, it } from 'vitest';
import {
  Vec2,
  Vec3,
  createMat4,
  createRgbColor,
  makeLookAt,
  makeModelMatrix,
  makePerspective,
  multiplyMat4,
  parseHexColorToLinear,
  srgbChannelToLinear,
} from '../webgl/math';

function transformPoint(m: Float32Array, x: number, y: number, z: number): [number, number, number, number] {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
    m[3] * x + m[7] * y + m[11] * z + m[15],
  ];
}

describe('WebGL math helpers', () => {
  describe('makePerspective', () => {
    it('maps near and far planes to NDC -1 and +1 with 55 deg FOV', () => {
      const m = createMat4();
      const aspect = 16 / 9;
      const near = 0.1;
      const far = 160;
      makePerspective(55, aspect, near, far, m);

      const expectedF = 1 / Math.tan((55 * Math.PI) / 360);
      expect(m[5]).toBeCloseTo(expectedF, 6);
      expect(m[0]).toBeCloseTo(expectedF / aspect, 6);
      expect(m[11]).toBe(-1);
      expect(m[15]).toBe(0);

      // Point on near plane maps to z_ndc = -1
      const [, , nz, nw] = transformPoint(m, 0, 0, -near);
      expect(nz / nw).toBeCloseTo(-1, 5);

      // Point on far plane maps to z_ndc = +1
      const [, , fz, fw] = transformPoint(m, 0, 0, -far);
      expect(fz / fw).toBeCloseTo(1, 5);

      // Point at top edge of frustum at z = -10 maps to y_ndc = +1
      const halfH = Math.tan((55 * Math.PI) / 360) * 10;
      const [x, y, , w] = transformPoint(m, halfH * aspect, halfH, -10);
      expect(x / w).toBeCloseTo(1, 5);
      expect(y / w).toBeCloseTo(1, 5);
    });
  });

  describe('makeLookAt', () => {
    it('produces the expected view matrix for the default sky camera (z=8 looking at z=-10)', () => {
      const view = createMat4();
      makeLookAt(0, 0, 8, 0, 0, -10, view);

      // Camera eye maps to origin in view space
      const [ex, ey, ez] = transformPoint(view, 0, 0, 8);
      expect(ex).toBeCloseTo(0, 6);
      expect(ey).toBeCloseTo(0, 6);
      expect(ez).toBeCloseTo(0, 6);

      // Target at (0, 0, -10) sits at -18 along view -Z
      const [tx, ty, tz] = transformPoint(view, 0, 0, -10);
      expect(tx).toBeCloseTo(0, 6);
      expect(ty).toBeCloseTo(0, 6);
      expect(tz).toBeCloseTo(-18, 6);
    });

    it('keeps target centered on -Z when camera pans for cursor parallax', () => {
      const view = createMat4();
      makeLookAt(0.55, -0.35, 8, 0.165, -0.105, -10, view);

      const [tx, ty, tz] = transformPoint(view, 0.165, -0.105, -10);
      expect(tx).toBeCloseTo(0, 5);
      expect(ty).toBeCloseTo(0, 5);
      expect(tz).toBeLessThan(0);

      // Upper 3x3 basis rows are orthonormal
      const rx = Math.hypot(view[0], view[4], view[8]);
      const ry = Math.hypot(view[1], view[5], view[9]);
      const rz = Math.hypot(view[2], view[6], view[10]);
      expect(rx).toBeCloseTo(1, 5);
      expect(ry).toBeCloseTo(1, 5);
      expect(rz).toBeCloseTo(1, 5);
    });
  });

  describe('makeModelMatrix and multiplyMat4', () => {
    it('composes translation, scale, and view matrices accurately', () => {
      const view = createMat4();
      const model = createMat4();
      const mv = createMat4();
      makeLookAt(0, 0, 8, 0, 0, -10, view);
      makeModelMatrix(0, -3, -7, 20, 10, 1, model);
      multiplyMat4(view, model, mv);

      // Top-right corner of unit quad (0.5, 0.5, 0) -> world (10, 2, -7) -> view (10, 2, -15)
      const [vx, vy, vz, vw] = transformPoint(mv, 0.5, 0.5, 0);
      expect(vx).toBeCloseTo(10, 5);
      expect(vy).toBeCloseTo(2, 5);
      expect(vz).toBeCloseTo(-15, 5);
      expect(vw).toBeCloseTo(1, 5);
    });
  });

  describe('parseHexColorToLinear', () => {
    it('converts black, white, and mid-tones from sRGB hex to linear RGB', () => {
      const black = createRgbColor('#000000');
      expect(black[0]).toBe(0);
      expect(black[1]).toBe(0);
      expect(black[2]).toBe(0);

      const white = createRgbColor('#ffffff');
      expect(white[0]).toBeCloseTo(1, 6);
      expect(white[1]).toBeCloseTo(1, 6);
      expect(white[2]).toBeCloseTo(1, 6);

      // #808080 -> sRGB ~0.50196 -> linear ~0.21586
      const mid = parseHexColorToLinear('#808080', createRgbColor());
      const expectedMid = srgbChannelToLinear(128 / 255);
      expect(mid[0]).toBeCloseTo(expectedMid, 6);
      expect(mid[0]).toBeCloseTo(0.21586, 4);
      expect(mid[1]).toBeCloseTo(expectedMid, 6);
      expect(mid[2]).toBeCloseTo(expectedMid, 6);
    });

    it('supports 3-digit shorthand hex and low-end linear segment', () => {
      const c = parseHexColorToLinear('#0f8', createRgbColor());
      expect(c[0]).toBe(0);
      expect(c[1]).toBeCloseTo(1, 6);
      expect(c[2]).toBeCloseTo(srgbChannelToLinear(0x88 / 255), 6);

      // Low sRGB values (< 0.04045) use the linear slope 1/12.92
      expect(srgbChannelToLinear(0.02)).toBeCloseTo(0.02 / 12.92, 6);
    });
  });

  describe('Vec2 and Vec3', () => {
    it('supports set, lerp, multiplyScalar, length, and normalize', () => {
      const v2 = new Vec2(3, 4);
      expect(v2.length()).toBeCloseTo(5, 6);
      v2.multiplyScalar(2);
      expect(v2.x).toBe(6);
      expect(v2.y).toBe(8);
      v2.lerp(new Vec2(10, 12), 0.5);
      expect(v2.x).toBe(8);
      expect(v2.y).toBe(10);

      const v3 = new Vec3(0, 3, 4).normalize();
      expect(v3.x).toBe(0);
      expect(v3.y).toBeCloseTo(0.6, 6);
      expect(v3.z).toBeCloseTo(0.8, 6);
    });
  });
});
