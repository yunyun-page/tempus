/** Minimal math helpers replacing the 16 Three.js symbols used by the sky engine. */

export class Vec2 {
  constructor(
    public x = 0,
    public y = 0,
  ) {}

  public set(x: number, y: number): this {
    this.x = x;
    this.y = y;
    return this;
  }

  public lerp(target: Vec2, alpha: number): this {
    this.x += (target.x - this.x) * alpha;
    this.y += (target.y - this.y) * alpha;
    return this;
  }

  public multiplyScalar(scalar: number): this {
    this.x *= scalar;
    this.y *= scalar;
    return this;
  }

  public length(): number {
    return Math.hypot(this.x, this.y);
  }
}

export class Vec3 {
  constructor(
    public x = 0,
    public y = 0,
    public z = 0,
  ) {}

  public set(x: number, y: number, z: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }

  public normalize(): this {
    const len = Math.hypot(this.x, this.y, this.z);
    if (len > 0) {
      this.x /= len;
      this.y /= len;
      this.z /= len;
    }
    return this;
  }
}

/** Column-major 4x4 matrix stored in a Float32Array(16). */
export type Mat4 = Float32Array;

export function createMat4(): Mat4 {
  const m = new Float32Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  return m;
}

/**
 * Right-handed OpenGL/WebGL perspective projection matrix (clip Z in [-1, 1]),
 * matching Three.js PerspectiveCamera.updateProjectionMatrix().
 */
export function makePerspective(
  fovDeg: number,
  aspect: number,
  near: number,
  far: number,
  out: Mat4,
): Mat4 {
  const f = 1 / Math.tan((fovDeg * Math.PI) / 360);
  const nf = 1 / (near - far);

  out[0] = f / Math.max(aspect, 1e-6);
  out[1] = 0;
  out[2] = 0;
  out[3] = 0;

  out[4] = 0;
  out[5] = f;
  out[6] = 0;
  out[7] = 0;

  out[8] = 0;
  out[9] = 0;
  out[10] = (far + near) * nf;
  out[11] = -1;

  out[12] = 0;
  out[13] = 0;
  out[14] = 2 * far * near * nf;
  out[15] = 0;

  return out;
}

/**
 * Right-handed camera view matrix looking from `eye` toward `target` with
 * world up `(upX, upY, upZ)` (default Y-up), matching Three.js camera.lookAt().
 */
export function makeLookAt(
  eyeX: number,
  eyeY: number,
  eyeZ: number,
  targetX: number,
  targetY: number,
  targetZ: number,
  out: Mat4,
  upX = 0,
  upY = 1,
  upZ = 0,
): Mat4 {
  let zx = eyeX - targetX;
  let zy = eyeY - targetY;
  let zz = eyeZ - targetZ;
  let len = Math.hypot(zx, zy, zz);
  if (len === 0) {
    zz = 1;
  } else {
    zx /= len;
    zy /= len;
    zz /= len;
  }

  let xx = upY * zz - upZ * zy;
  let xy = upZ * zx - upX * zz;
  let xz = upX * zy - upY * zx;
  len = Math.hypot(xx, xy, xz);
  if (len === 0) {
    xx = 1;
    xy = 0;
    xz = 0;
  } else {
    xx /= len;
    xy /= len;
    xz /= len;
  }

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  out[0] = xx;
  out[1] = yx;
  out[2] = zx;
  out[3] = 0;

  out[4] = xy;
  out[5] = yy;
  out[6] = zy;
  out[7] = 0;

  out[8] = xz;
  out[9] = yz;
  out[10] = zz;
  out[11] = 0;

  out[12] = -(xx * eyeX + xy * eyeY + xz * eyeZ);
  out[13] = -(yx * eyeX + yy * eyeY + yz * eyeZ);
  out[14] = -(zx * eyeX + zy * eyeY + zz * eyeZ);
  out[15] = 1;

  return out;
}

/** Column-major TRS model matrix with translation and scale (no rotation). */
export function makeModelMatrix(
  tx: number,
  ty: number,
  tz: number,
  sx: number,
  sy: number,
  sz: number,
  out: Mat4,
): Mat4 {
  out[0] = sx;
  out[1] = 0;
  out[2] = 0;
  out[3] = 0;

  out[4] = 0;
  out[5] = sy;
  out[6] = 0;
  out[7] = 0;

  out[8] = 0;
  out[9] = 0;
  out[10] = sz;
  out[11] = 0;

  out[12] = tx;
  out[13] = ty;
  out[14] = tz;
  out[15] = 1;

  return out;
}

/** Column-major 4x4 matrix multiplication: `out = a * b`. (`out` must not alias `a` or `b`.) */
export function multiplyMat4(a: Mat4, b: Mat4, out: Mat4): Mat4 {
  for (let col = 0; col < 4; col++) {
    const c = col * 4;
    const b0 = b[c];
    const b1 = b[c + 1];
    const b2 = b[c + 2];
    const b3 = b[c + 3];
    out[c] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

/** Linear-sRGB RGB triplet stored in a Float32Array(3). */
export type RgbColor = Float32Array;

export function createRgbColor(hex?: string): RgbColor {
  const out = new Float32Array(3);
  if (hex) parseHexColorToLinear(hex, out);
  return out;
}

/** IEC 61966-2-1 sRGB channel [0..1] to linear-sRGB [0..1] (matches Three.js SRGBToLinear). */
export function srgbChannelToLinear(c: number): number {
  return c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);
}

/**
 * Parses a CSS hex color (`#rgb`, `#rrggbb`, or `rgb(r, g, b)`) from sRGB
 * into linear RGB floats in `[0, 1]` into `out`.
 */
export function parseHexColorToLinear(input: string, out: RgbColor): RgbColor {
  const s = input.trim();
  let r = 0;
  let g = 0;
  let b = 0;

  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      r = parseInt(hex[0] + hex[0], 16) / 255;
      g = parseInt(hex[1] + hex[1], 16) / 255;
      b = parseInt(hex[2] + hex[2], 16) / 255;
    } else if (hex.length >= 6) {
      r = parseInt(hex.slice(0, 2), 16) / 255;
      g = parseInt(hex.slice(2, 4), 16) / 255;
      b = parseInt(hex.slice(4, 6), 16) / 255;
    }
  } else if (s.startsWith('rgb')) {
    const m = s.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
    if (m) {
      r = Number(m[1]) / 255;
      g = Number(m[2]) / 255;
      b = Number(m[3]) / 255;
    }
  }

  out[0] = srgbChannelToLinear(Number.isFinite(r) ? Math.max(0, Math.min(1, r)) : 0);
  out[1] = srgbChannelToLinear(Number.isFinite(g) ? Math.max(0, Math.min(1, g)) : 0);
  out[2] = srgbChannelToLinear(Number.isFinite(b) ? Math.max(0, Math.min(1, b)) : 0);
  return out;
}
