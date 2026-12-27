import { Gl, ShaderMaterialSpec, uploadUniforms } from './gl';
import type { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial, MeshBasicMaterial } from './compat';
import { Points, AdditiveBlending, NoBlending, NormalBlending, DoubleSide } from './compat';

interface Mats {
  model: Float32Array;
  modelView: Float32Array;
  view: Float32Array;
  proj: Float32Array;
  cameraX: number;
  cameraY: number;
  cameraZ: number;
}

const geoBuffers = new WeakMap<BufferGeometry, Map<string, WebGLBuffer>>();
const geoIndex = new WeakMap<BufferGeometry, WebGLBuffer>();
const geoIndexType = new WeakMap<BufferGeometry, number>();
const attrUploaded = new WeakMap<BufferAttribute, boolean>();

function attrGLType(attr: BufferAttribute): number {
  if (attr.array instanceof Uint16Array) return 5123;
  if (attr.array instanceof Uint32Array) return 5125;
  return 5126;
}

function ensureBuffers(gl: Gl, geo: BufferGeometry): void {
  let map = geoBuffers.get(geo);
  if (!map) {
    map = new Map();
    geoBuffers.set(geo, map);
  }
  const g = gl.gl;
  for (const [name, attr] of Object.entries(geo.attributes)) {
    let buf = map.get(name);
    if (!buf) {
      buf = gl.createBuffer(attr.array as unknown as BufferSource, attr.usage === 35048 ? 35048 : 35044);
      map.set(name, buf);
      attrUploaded.set(attr, true);
    } else if (attr.needsUpdate || attrUploaded.get(attr) === false) {
      g.bindBuffer(g.ARRAY_BUFFER, buf);
      g.bufferData(g.ARRAY_BUFFER, attr.array as unknown as BufferSource, attr.usage === 35048 ? 35048 : 35044);
      attr.needsUpdate = false;
      attrUploaded.set(attr, true);
    }
  }
  if (geo.index) {
    let ibuf = geoIndex.get(geo);
    if (!ibuf) {
      ibuf = gl.createIndexBuffer(geo.index.array as unknown as BufferSource);
      geoIndex.set(geo, ibuf);
      geoIndexType.set(geo, attrGLType(geo.index));
      geo.index.needsUpdate = false;
    } else if (geo.index.needsUpdate) {
      g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, ibuf);
      g.bufferData(g.ELEMENT_ARRAY_BUFFER, geo.index.array as unknown as BufferSource, 35044);
      geo.index.needsUpdate = false;
    }
  }
}

function blendMode(material: { blending?: number | string; transparent?: boolean }): 'none' | 'normal' | 'additive' {
  const b = material.blending ?? NormalBlending;
  if (b === 'none' || b === NoBlending) return 'none';
  if (b === 'additive' || b === AdditiveBlending) return 'additive';
  if (b === NormalBlending || b === 'normal') return material.transparent === false ? 'none' : 'normal';
  return 'normal';
}

function sideMode(material: { side?: number | string }): 'front' | 'double' {
  const s = material.side ?? 0;
  if (s === 'double' || s === DoubleSide) return 'double';
  return 'front';
}

/** Collects the shader spec from either a ShaderMaterialSpec or a compat ShaderMaterial. */
function specOf(material: ShaderMaterialSpec | ShaderMaterial | MeshBasicMaterial): ShaderMaterialSpec | null {
  const m = material as unknown as ShaderMaterialSpec;
  if (m.vertexShader && m.fragmentShader) {
    return {
      vertexShader: m.vertexShader,
      fragmentShader: m.fragmentShader,
      uniforms: m.uniforms ?? {},
      transparent: m.transparent,
      blending: m.blending,
      side: m.side,
    };
  }
  return null;
}

const BOLT_VERTEX = `
attribute vec3 color;
varying vec3 vColor;
void main() {
  vColor = color;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const BOLT_FRAGMENT = `
varying vec3 vColor;
uniform float opacity;
void main() {
  gl_FragColor = vec4(vColor, opacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function modelMatsFor(
  mesh: { position: { x: number; y: number; z: number }; scale: { x: number; y: number; z: number } },
  view: Float32Array,
): { model: Float32Array; modelView: Float32Array } {
  const sx = mesh.scale.x;
  const sy = mesh.scale.y;
  const sz = mesh.scale.z;
  const tx = mesh.position.x;
  const ty = mesh.position.y;
  const tz = mesh.position.z;
  const model = new Float32Array([
    sx, 0, 0, 0,
    0, sy, 0, 0,
    0, 0, sz, 0,
    tx, ty, tz, 1,
  ]);
  // modelView = view * model (column-major)
  const v = view;
  const m = model;
  const mv = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += v[k * 4 + row] * m[col * 4 + k];
      mv[col * 4 + row] = sum;
    }
  }
  return { model, modelView: mv };
}

export function drawObject(
  gl: Gl,
  mesh: Mesh | Points,
  material: ShaderMaterialSpec | ShaderMaterial | MeshBasicMaterial,
  mats: Mats,
  screen: boolean,
): void {
  if (mesh.visible === false) return;
  const geo = mesh.geometry;
  if (!geo) return;
  ensureBuffers(gl, geo);

  let spec: ShaderMaterialSpec | null;
  let uniforms: Record<string, { value: unknown }>;
  let extraUniforms: Record<string, { value: unknown }> = {};
  if (material instanceof Object && (material as { vertexShader?: string }).vertexShader) {
    spec = specOf(material);
    uniforms = spec ? spec.uniforms : {};
  } else {
    // MeshBasicMaterial (lightning bolt): vertex colors + opacity
    const basic = material as MeshBasicMaterial;
    spec = {
      vertexShader: BOLT_VERTEX,
      fragmentShader: BOLT_FRAGMENT,
      uniforms: {},
      transparent: basic.transparent,
      blending: basic.blending,
      side: basic.side,
    };
    uniforms = {};
    extraUniforms = { opacity: { value: basic.opacity } };
  }
  if (!spec) return;
  const program = gl.program(spec, screen);
  gl.use(program);

  const modeBlend = blendMode({ blending: spec.blending, transparent: spec.transparent });
  gl.setBlend(modeBlend);
  gl.setCull(sideMode(spec));

  const g = gl.gl;
  // attributes
  for (const [name, attr] of Object.entries(geo.attributes)) {
    const loc = gl.attribLocation(program, name);
    if (loc < 0) continue;
    const buf = geoBuffers.get(geo)?.get(name);
    if (!buf) continue;
    g.bindBuffer(g.ARRAY_BUFFER, buf);
    g.enableVertexAttribArray(loc);
    g.vertexAttribPointer(loc, attr.itemSize, attrGLType(attr), false, 0, 0);
  }
  const idxLocCount = geo.index ? 1 : 0;
  void idxLocCount;

  // textures / samplers
  const samplers = gl.samplersOf(program);
  for (const s of samplers) {
    const u = uniforms[s.name] ?? extraUniforms[s.name];
    const tex = (u?.value as { glTexture: WebGLTexture | null } | undefined)?.glTexture ?? null;
    gl.bindTextureUnit(s.unit, tex);
  }

  uploadUniforms(gl, program, { ...uniforms, ...extraUniforms }, mats);

  const count = geo.drawRange.count === Infinity ? undefined : geo.drawRange.count;
  const start = geo.drawRange.start;
  if (mesh instanceof Points) {
    const total = geo.attributes['position'] ? geo.attributes['position']!.count : 0;
    const drawCount = count === undefined ? total : Math.min(count, Math.max(0, total - start));
    g.drawArrays(g.POINTS, start, drawCount);
  } else if (geo.index) {
    const ibuf = geoIndex.get(geo);
    if (!ibuf) return;
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, ibuf);
    const type = geoIndexType.get(geo) ?? 5123;
    const totalIdx = geo.index.count;
    const drawCount = count === undefined ? totalIdx : Math.min(count, Math.max(0, totalIdx - start));
    const bytesPer = type === 5125 ? 4 : 2;
    g.drawElements(g.TRIANGLES, drawCount, type, start * bytesPer);
  } else {
    const total = geo.attributes['position'] ? geo.attributes['position']!.count : 0;
    const drawCount = count === undefined ? total : Math.min(count, Math.max(0, total - start));
    g.drawArrays(g.TRIANGLES, start, drawCount);
  }
}
