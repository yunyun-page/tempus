import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  RepeatWrapping,
  UnsignedByteType,
} from 'three';

/**
 * Precomposed tileable FBM lookup table for the cloud deck shader.
 *
 * The cloud fragment shader previously evaluated 20 `vnoise` octaves per
 * pixel (15 for density + 5 for the lighting shadow sample). This 256×256
 * RGBA texture packs four periodic FBM channels (R/G: 5 octaves, B: 3,
 * A: 2) with the same means as the analytic functions, turning those 20
 * octaves into five texture taps.
 *
 * Lattice period is 4 cells across the tile with a 90° rotation between
 * octaves so the texture tiles seamlessly under RepeatWrapping. Shaders
 * scale lookup coordinates by 0.25 to match the original feature size.
 */
export const CLOUD_NOISE_LUT_SIZE = 256;

function hash2(ix: number, iy: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function periodicValueNoise(x: number, y: number, period: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const ux = smooth(x - ix);
  const uy = smooth(y - iy);
  const wrap = (n: number) => ((n % period) + period) % period;
  const x0 = wrap(ix);
  const x1 = wrap(ix + 1);
  const y0 = wrap(iy);
  const y1 = wrap(iy + 1);
  const a = hash2(x0, y0);
  const b = hash2(x1, y0);
  const c = hash2(x0, y1);
  const d = hash2(x1, y1);
  const top = a + (b - a) * ux;
  const bottom = c + (d - c) * ux;
  return top + (bottom - top) * uy;
}

function periodicFbm(u: number, v: number, octaves: number, seed: number): number {
  let value = 0;
  let amp = 0.5;
  let px = u * 4 + seed * 0.37;
  let py = v * 4 + seed * 0.71;
  let period = 4;
  for (let i = 0; i < octaves; i += 1) {
    value += amp * periodicValueNoise(px, py, period);
    // 90-degree rotation preserves lattice periodicity; frequency doubles each octave.
    const nx = -py * 2;
    const ny = px * 2;
    px = nx + 1.7 * (i + 1) + seed * 1.3;
    py = ny + 3.3 * (i + 1) + seed * 2.1;
    period *= 2;
    amp *= 0.5;
  }
  return value;
}

let cachedLutData: Uint8Array | null = null;

function getLutData(): Uint8Array {
  if (cachedLutData) return cachedLutData;
  const size = CLOUD_NOISE_LUT_SIZE;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const i = (y * size + x) * 4;
      const quantize = (value: number) =>
        Math.round(Math.min(1, Math.max(0, value)) * 255);
      data[i] = quantize(periodicFbm(u, v, 5, 1));
      data[i + 1] = quantize(periodicFbm(u, v, 5, 7));
      data[i + 2] = quantize(periodicFbm(u, v, 3, 13));
      data[i + 3] = quantize(periodicFbm(u, v, 2, 19));
    }
  }
  cachedLutData = data;
  return data;
}

export function createCloudNoiseLut(): DataTexture {
  const size = CLOUD_NOISE_LUT_SIZE;
  const texture = new DataTexture(getLutData(), size, size, RGBAFormat, UnsignedByteType);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
