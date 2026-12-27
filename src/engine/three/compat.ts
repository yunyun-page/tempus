/**
 * Minimal three.js-compatible object shims for the raw WebGL2 engine.
 *
 * The weather layer keeps its three.js-flavoured scene/mesh/material code; these
 * shims hold the CPU-side data (attributes, uniforms, flags) exactly like three.js
 * did, and `glAdapter.ts` uploads them to WebGL buffers right before drawing.
 * Only the classes/constants actually used by this app are implemented.
 */
import { Vec2, Vec3, Color } from './math';
import type { ShaderMaterialSpec } from './gl';

export { Vec2 as Vector2, Vec3 as Vector3, Color };

export interface IUniform {
  value: unknown;
}

export const NoBlending = 0;
export const NormalBlending = 1;
export const AdditiveBlending = 2;
export const FrontSide = 0;
export const DoubleSide = 2;
export const StaticDrawUsage = 35044;
export const DynamicDrawUsage = 35048;

export class BufferAttribute {
  array: Float32Array | Uint16Array | Uint32Array;
  itemSize: number;
  count: number;
  needsUpdate = false;
  usage: number;

  constructor(array: Float32Array | Uint16Array | Uint32Array, itemSize: number, usage = StaticDrawUsage) {
    this.array = array;
    this.itemSize = itemSize;
    this.count = array.length / itemSize;
    this.usage = usage;
  }
}

export class BufferGeometry {
  attributes: Record<string, BufferAttribute> = {};
  index: BufferAttribute | null = null;
  drawRange = { start: 0, count: Infinity };
  boundingSphere: { radius: number } | null = null;

  setAttribute(name: string, attr: BufferAttribute): this {
    this.attributes[name] = attr;
    return this;
  }

  getAttribute(name: string): BufferAttribute | undefined {
    return this.attributes[name];
  }

  setIndex(attr: BufferAttribute): this {
    this.index = attr;
    return this;
  }

  getIndex(): BufferAttribute | null {
    return this.index;
  }

  setDrawRange(start: number, count: number): void {
    this.drawRange.start = start;
    this.drawRange.count = count;
  }

  computeBoundingSphere(): void {
    const pos = this.attributes['position'];
    if (!pos) {
      this.boundingSphere = { radius: 0 };
      return;
    }
    const a = pos.array as Float32Array;
    let maxR2 = 0;
    for (let i = 0; i + 2 < a.length; i += 3) {
      const x = a[i];
      const y = a[i + 1];
      const z = a[i + 2];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      const r2 = x * x + y * y + z * z;
      if (r2 > maxR2) maxR2 = r2;
    }
    this.boundingSphere = { radius: Number.isFinite(maxR2) ? Math.sqrt(maxR2) : 0 };
  }

  dispose(): void {}
}

export class PlaneGeometry extends BufferGeometry {
  constructor(width = 1, height = 1, widthSegments = 1, heightSegments = 1) {
    super();
    const width_half = width / 2;
    const height_half = height / 2;
    const gridX = Math.floor(widthSegments);
    const gridY = Math.floor(heightSegments);
    const gridX1 = gridX + 1;
    const gridY1 = gridY + 1;
    const segment_width = width / gridX;
    const segment_height = height / gridY;
    const indices: number[] = [];
    const vertices: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    for (let iy = 0; iy < gridY1; iy++) {
      const y = iy * segment_height - height_half;
      for (let ix = 0; ix < gridX1; ix++) {
        const x = ix * segment_width - width_half;
        vertices.push(x, -y, 0);
        normals.push(0, 0, 1);
        uvs.push(ix / gridX);
        uvs.push(1 - iy / gridY);
      }
    }
    for (let iy = 0; iy < gridY; iy++) {
      for (let ix = 0; ix < gridX; ix++) {
        const a = ix + gridX1 * iy;
        const b = ix + gridX1 * (iy + 1);
        const c = (ix + 1) + gridX1 * (iy + 1);
        const d = (ix + 1) + gridX1 * iy;
        indices.push(a, b, d);
        indices.push(b, c, d);
      }
    }
    this.setIndex(new BufferAttribute(new Uint16Array(indices), 1));
    this.setAttribute('position', new BufferAttribute(new Float32Array(vertices), 3));
    this.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
    this.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  }
}

export class ShaderMaterial {
  vertexShader: string;
  fragmentShader: string;
  uniforms: Record<string, IUniform>;
  transparent: boolean;
  depthWrite: boolean;
  depthTest: boolean;
  blending: number;
  side: number;

  constructor(options: {
    vertexShader: string;
    fragmentShader: string;
    uniforms?: Record<string, IUniform>;
    transparent?: boolean;
    depthWrite?: boolean;
    depthTest?: boolean;
    blending?: number;
    side?: number;
  }) {
    this.vertexShader = options.vertexShader;
    this.fragmentShader = options.fragmentShader;
    this.uniforms = options.uniforms ?? {};
    this.transparent = options.transparent ?? false;
    this.depthWrite = options.depthWrite ?? true;
    this.depthTest = options.depthTest ?? true;
    this.blending = options.blending ?? NormalBlending;
    this.side = options.side ?? FrontSide;
  }

  dispose(): void {}
}

export class MeshBasicMaterial {
  vertexColors = false;
  transparent = false;
  opacity = 1;
  blending = NormalBlending;
  depthWrite = true;
  depthTest = true;
  side = FrontSide;

  constructor(options: {
    vertexColors?: boolean;
    transparent?: boolean;
    opacity?: number;
    blending?: number;
    depthWrite?: boolean;
    depthTest?: boolean;
    side?: number;
  } = {}) {
    Object.assign(this, options);
  }

  dispose(): void {}
}

export class Mesh {
  geometry: BufferGeometry;
  material: ShaderMaterialSpec | ShaderMaterial | MeshBasicMaterial;
  visible = true;
  renderOrder = 0;
  frustumCulled = true;
  position = { x: 0, y: 0, z: 0, set: (x: number, y: number, z: number) => { this.position.x = x; this.position.y = y; this.position.z = z; } };
  scale = { x: 1, y: 1, z: 1, set: (x: number, y: number, z: number) => { this.scale.x = x; this.scale.y = y; this.scale.z = z; } };

  constructor(geometry: BufferGeometry, material: ShaderMaterialSpec | ShaderMaterial | MeshBasicMaterial) {
    this.geometry = geometry;
    this.material = material;
  }

  dispose(): void {}
}

export class Points extends Mesh {}

export class Scene {
  children: Mesh[] = [];

  add(obj: Mesh): this {
    this.children.push(obj);
    return this;
  }
}
