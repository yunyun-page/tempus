/**
 * sRGB OETF, verbatim three.js sRGBTransferOETF (ShaderChunk colorspace_pars_fragment).
 * Screen-target programs convert linear -> sRGB here; render-target programs keep linear.
 */
const SRGB_OETF = `
vec4 sRGBTransferOETF( in vec4 value ) {
	return vec4( mix( pow( value.rgb, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ), value.rgb * 12.92, vec3( lessThanEqual( value.rgb, vec3( 0.0031308 ) ) ) ), value.a );
}
`;

const VERTEX_PREFIX = `
#define attribute in
#define varying out
#define texture2D texture
precision highp float;
precision highp int;
precision highp sampler2D;
uniform mat4 modelMatrix;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform mat4 viewMatrix;
uniform mat3 normalMatrix;
uniform vec3 cameraPosition;
uniform bool isOrthographic;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
`;

const FRAGMENT_PREFIX = `
#define varying in
layout(location = 0) out highp vec4 pc_fragColor;
#define gl_FragColor pc_fragColor
#define gl_FragDepthEXT gl_FragDepth
#define texture2D texture
#define textureCube texture
#define texture2DProj textureProj
#define texture2DLodEXT textureLod
#define texture2DProjLodEXT textureProjLod
#define textureCubeLodEXT textureLod
#define texture2DGradEXT textureGrad
#define texture2DProjGradEXT textureProjGrad
#define textureCubeGradEXT textureGrad
precision highp float;
precision highp int;
precision highp sampler2D;
uniform mat4 viewMatrix;
uniform vec3 cameraPosition;
uniform bool isOrthographic;
`;

export interface UniformValue {
  value: unknown;
}

/** Material descriptor: shader sources + uniforms; compiled per draw target. */
export interface ShaderMaterialSpec {
  vertexShader: string;
  fragmentShader: string;
  uniforms: Record<string, UniformValue>;
  transparent?: boolean;
  depthWrite?: boolean;
  depthTest?: boolean;
  blending?: number | 'none' | 'normal' | 'additive';
  side?: number | 'front' | 'double';
  dispose?: () => void;
}

export interface Texture2D {
  glTexture: WebGLTexture | null;
  width: number;
  height: number;
}

export class Gl {
  readonly gl: WebGL2RenderingContext;
  private programs = new Map<string, WebGLProgram>();
  private locs = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private samplers = new Map<WebGLProgram, Array<{ name: string; unit: number }>>();
  private samplerInit = new Set<WebGLProgram>();
  private currentBlend: string | null = null;
  private currentCull: 'front' | 'double' | null = null;
  private currentProgram: WebGLProgram | null = null;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      depth: false,
      stencil: false,
      antialias: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: 'default',
      failIfMajorPerformanceCaveat: false,
    });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.gl = gl as WebGL2RenderingContext;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.SCISSOR_TEST);
    gl.frontFace(gl.CCW);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    this.currentCull = 'front';
    this.setBlend('none');
  }

  program(spec: ShaderMaterialSpec, screen: boolean): WebGLProgram {
    const key = (screen ? 's' : 'r') + '\u0000' + spec.vertexShader + '\u0000' + spec.fragmentShader;
    let cached = this.programs.get(key);
    if (cached) return cached;
    const gl = this.gl;
    const frag = spec.fragmentShader
      .replace('#include <tonemapping_fragment>', '')
      .replace(
        '#include <colorspace_fragment>',
        screen ? 'gl_FragColor = sRGBTransferOETF( gl_FragColor );' : '',
      );
    const oetf = screen ? SRGB_OETF : 'vec4 sRGBTransferOETF( in vec4 value ) { return value; }\n';
    const fragmentSrc = '#version 300 es\n' + FRAGMENT_PREFIX + oetf + frag;
    const vertexSrc = '#version 300 es\n' + VERTEX_PREFIX + spec.vertexShader;
    const program = this.link(vertexSrc, fragmentSrc);
    this.programs.set(key, program);
    this.locs.set(program, new Map());
    const samplers: Array<{ name: string; unit: number }> = [];
    let unit = 0;
    const active = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < active; i++) {
      const info = gl.getActiveUniform(program, i);
      if (!info) continue;
      if (info.type === gl.SAMPLER_2D) samplers.push({ name: info.name, unit: unit++ });
    }
    this.samplers.set(program, samplers);
    return program;
  }

  private link(vertexSrc: string, fragmentSrc: string): WebGLProgram {
    const gl = this.gl;
    const program = gl.createProgram();
    if (!program) throw new Error('createProgram failed');
    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    if (!vs || !fs) throw new Error('createShader failed');
    gl.shaderSource(vs, vertexSrc);
    gl.shaderSource(fs, fragmentSrc);
    gl.compileShader(vs);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      const err = String(gl.getShaderInfoLog(vs) || '');
      throw new Error('vertex shader compile failed:\n' + err);
    }
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      const err = String(gl.getShaderInfoLog(fs) || '');
      throw new Error('fragment shader compile failed:\n' + err);
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.bindAttribLocation(program, 0, 'position');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = String(gl.getProgramInfoLog(program) || '');
      gl.deleteProgram(program);
      throw new Error('shader link failed:\n' + log);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return program;
  }

  use(program: WebGLProgram): void {
    if (this.currentProgram !== program) {
      this.gl.useProgram(program);
      this.currentProgram = program;
    }
    if (!this.samplerInit.has(program)) {
      this.samplerInit.add(program);
      for (const s of this.samplers.get(program) ?? []) {
        const loc = this.uniformLocation(program, s.name);
        if (loc) this.gl.uniform1i(loc, s.unit);
      }
    }
  }

  samplersOf(program: WebGLProgram): Array<{ name: string; unit: number }> {
    return this.samplers.get(program) ?? [];
  }

  uniformLocation(program: WebGLProgram, name: string): WebGLUniformLocation | null {
    const cache = this.locs.get(program);
    if (!cache) return null;
    if (!cache.has(name)) cache.set(name, this.gl.getUniformLocation(program, name));
    return cache.get(name) ?? null;
  }

  attribLocation(program: WebGLProgram, name: string): number {
    return this.gl.getAttribLocation(program, name);
  }

  setBlend(mode: 'none' | 'normal' | 'additive'): void {
    if (this.currentBlend === mode) return;
    const gl = this.gl;
    if (mode === 'none') {
      gl.disable(gl.BLEND);
    } else {
      gl.enable(gl.BLEND);
      if (mode === 'normal') {
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      } else {
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE);
      }
      gl.blendEquation(gl.FUNC_ADD);
    }
    this.currentBlend = mode;
  }

  setCull(side: 'front' | 'double'): void {
    if (this.currentCull === side) return;
    const gl = this.gl;
    if (side === 'double') gl.disable(gl.CULL_FACE);
    else gl.enable(gl.CULL_FACE);
    this.currentCull = side;
  }

  createBuffer(data: BufferSource | null, usage = 35044 /* STATIC_DRAW */): WebGLBuffer {
    const b = this.gl.createBuffer();
    if (!b) throw new Error('createBuffer failed');
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, b);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, data, usage);
    return b;
  }

  createIndexBuffer(data: BufferSource, usage = 35048): WebGLBuffer {
    const b = this.gl.createBuffer();
    if (!b) throw new Error('createBuffer failed');
    this.gl.bindBuffer(this.gl.ELEMENT_ARRAY_BUFFER, b);
    this.gl.bufferData(this.gl.ELEMENT_ARRAY_BUFFER, data, usage);
    return b;
  }

  createTexture2D(
    width: number,
    height: number,
    data: Uint8Array | null,
    internal = 6408 /* RGBA */,
    format = 6408,
    type = 5121 /* UNSIGNED_BYTE */,
  ): WebGLTexture {
    const t = this.gl.createTexture();
    if (!t) throw new Error('createTexture failed');
    this.gl.bindTexture(this.gl.TEXTURE_2D, t);
    this.gl.texImage2D(
      this.gl.TEXTURE_2D,
      0,
      internal,
      width,
      height,
      0,
      format,
      type,
      data,
    );
    return t;
  }

  bindTextureUnit(unit: number, tex: WebGLTexture | null): void {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, tex);
  }

  deleteTexture(t: WebGLTexture | null): void {
    if (t) this.gl.deleteTexture(t);
  }
}

/** Uploads every uniform in `uniforms` that the program declares. */
export function uploadUniforms(
  gl: Gl,
  program: WebGLProgram,
  uniforms: Record<string, UniformValue>,
  mats: {
    model: Float32Array;
    modelView: Float32Array;
    view: Float32Array;
    proj: Float32Array;
    cameraX: number;
    cameraY: number;
    cameraZ: number;
  } | null,
): void {
  const g = gl.gl;
  for (const [name, entry] of Object.entries(uniforms)) {
    const loc = gl.uniformLocation(program, name);
    if (!loc) continue;
    const v = entry.value;
    uploadValue(g, loc, v);
  }
  if (!mats) return;
  const uploadMat = (uName: string, arr: Float32Array) => {
    const loc = gl.uniformLocation(program, uName);
    if (loc) g.uniformMatrix4fv(loc, false, arr);
  };
  uploadMat('modelMatrix', mats.model);
  uploadMat('modelViewMatrix', mats.modelView);
  uploadMat('viewMatrix', mats.view);
  uploadMat('projectionMatrix', mats.proj);
  const camLoc = gl.uniformLocation(program, 'cameraPosition');
  if (camLoc) g.uniform3f(camLoc, mats.cameraX, mats.cameraY, mats.cameraZ);
  const orthoLoc = gl.uniformLocation(program, 'isOrthographic');
  if (orthoLoc) g.uniform1i(orthoLoc, 0);
}

function uploadValue(g: WebGL2RenderingContext, loc: WebGLUniformLocation, v: unknown): void {
  if (typeof v === 'number') {
    g.uniform1f(loc, v);
  } else if (v instanceof Float32Array) {
    // typed array: vec2/vec3/vec4/mat by length
    if (v.length === 16) g.uniformMatrix4fv(loc, false, v);
    else if (v.length === 9) g.uniformMatrix3fv(loc, false, v);
    else if (v.length === 4) g.uniform4fv(loc, v);
    else if (v.length === 3) g.uniform3fv(loc, v);
    else g.uniform2fv(loc, v);
  } else if (v && typeof v === 'object') {
    const o = v as { x?: number; y?: number; z?: number; r?: number; g?: number; b?: number; a?: number };
    if ('x' in o && 'y' in o && !('r' in o)) {
      if ('z' in o) g.uniform3f(loc, o.x ?? 0, o.y ?? 0, o.z ?? 0);
      else g.uniform2f(loc, o.x ?? 0, o.y ?? 0);
    } else if ('r' in o) {
      g.uniform3f(loc, o.r ?? 0, o.g ?? 0, o.b ?? 0);
    } else if ('glTexture' in o) {
      // sampler: unit assigned at link time via uniform1i
    } else if ('data' in o && o.data instanceof Float32Array) {
      const d = o.data as Float32Array;
      if (d.length === 16) g.uniformMatrix4fv(loc, false, d);
      else if (d.length === 4) g.uniform4fv(loc, d);
      else if (d.length === 3) g.uniform3fv(loc, d);
      else g.uniform2fv(loc, d);
    }
  } else if (typeof v === 'boolean') {
    g.uniform1i(loc, v ? 1 : 0);
  }
}
