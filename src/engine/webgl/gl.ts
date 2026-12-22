import type { Mat4, RgbColor, Vec2, Vec3 } from './math';

export type GLContext = WebGLRenderingContext | WebGL2RenderingContext;

/**
 * Shared linear-to-sRGB output helper replacing Three.js's
 * `#include <tonemapping_fragment>` (NoToneMapping) and
 * `#include <colorspace_fragment>` (Linear-sRGB -> sRGB).
 */
export const LINEAR_TO_SRGB_GLSL = /* glsl */ `
vec3 linearToSrgb(vec3 c) {
  vec3 v = max(c, vec3(0.0));
  vec3 low = v * 12.92;
  vec3 high = 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055;
  return mix(low, high, step(vec3(0.0031308), v));
}
`;

export function joinGlsl(...parts: string[]): string {
  return parts.join('\n');
}

function compileShader(gl: GLContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Failed to allocate WebGL shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(info);
  }
  return shader;
}

export class ShaderProgram {
  public readonly program: WebGLProgram;
  private readonly uniforms = new Map<string, WebGLUniformLocation | null>();
  private readonly attribs = new Map<string, number>();

  constructor(
    private readonly gl: GLContext,
    vertexSource: string,
    fragmentSource: string,
  ) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, joinGlsl('precision highp float;', vertexSource));
    const fs = compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      joinGlsl('precision highp float;', LINEAR_TO_SRGB_GLSL, fragmentSource),
    );
    const prog = gl.createProgram();
    if (!prog) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      throw new Error('Failed to allocate WebGL program');
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(prog) || 'Unknown program link error';
      gl.deleteProgram(prog);
      throw new Error(info);
    }
    this.program = prog;
  }

  public use(): void {
    this.gl.useProgram(this.program);
  }

  public attrib(name: string): number {
    let loc = this.attribs.get(name);
    if (loc === undefined) {
      loc = this.gl.getAttribLocation(this.program, name);
      this.attribs.set(name, loc);
    }
    return loc;
  }

  private uniform(name: string): WebGLUniformLocation | null {
    let loc = this.uniforms.get(name);
    if (loc === undefined) {
      loc = this.gl.getUniformLocation(this.program, name);
      this.uniforms.set(name, loc);
    }
    return loc;
  }

  public set1f(name: string, x: number): void {
    const loc = this.uniform(name);
    if (loc !== null) this.gl.uniform1f(loc, x);
  }

  public set2f(name: string, x: number, y: number): void {
    const loc = this.uniform(name);
    if (loc !== null) this.gl.uniform2f(loc, x, y);
  }

  public setVec2(name: string, v: Vec2): void {
    const loc = this.uniform(name);
    if (loc !== null) this.gl.uniform2f(loc, v.x, v.y);
  }

  public set3f(name: string, x: number, y: number, z: number): void {
    const loc = this.uniform(name);
    if (loc !== null) this.gl.uniform3f(loc, x, y, z);
  }

  public setVec3(name: string, v: Vec3): void {
    const loc = this.uniform(name);
    if (loc !== null) this.gl.uniform3f(loc, v.x, v.y, v.z);
  }

  public setColor(name: string, c: RgbColor): void {
    const loc = this.uniform(name);
    if (loc !== null) this.gl.uniform3f(loc, c[0], c[1], c[2]);
  }

  public setMat4(name: string, m: Mat4): void {
    const loc = this.uniform(name);
    if (loc !== null) this.gl.uniformMatrix4fv(loc, false, m);
  }

  public setCursor(res: Vec2, uv: Vec2, vel: Vec2, speed: number): void {
    this.setVec2('uResolution', res);
    this.setVec2('uMouseUv', uv);
    this.setVec2('uMouseVel', vel);
    this.set1f('uMouseSpeed', speed);
  }

  public dispose(): void {
    this.gl.deleteProgram(this.program);
  }
}

export function createArrayBuffer(
  gl: GLContext,
  data: Float32Array,
  usage: number = gl.STATIC_DRAW,
): WebGLBuffer {
  const buf = gl.createBuffer();
  if (!buf) throw new Error('Failed to allocate WebGL buffer');
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, data, usage);
  return buf;
}

export function createElementBuffer(
  gl: GLContext,
  data: Uint16Array,
  usage: number = gl.DYNAMIC_DRAW,
): WebGLBuffer {
  const buf = gl.createBuffer();
  if (!buf) throw new Error('Failed to allocate WebGL element buffer');
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, usage);
  return buf;
}

/**
 * Shared unit quad (`[-0.5, 0.5]` in XY, `z = 0`, UV `[0, 1]`) as a 4-vertex
 * triangle strip with interleaved `(x, y, z, u, v)` floats.
 */
export function createUnitQuadBuffer(gl: GLContext): WebGLBuffer {
  const verts = new Float32Array([
    -0.5, -0.5, 0, 0, 0,
     0.5, -0.5, 0, 1, 0,
    -0.5,  0.5, 0, 0, 1,
     0.5,  0.5, 0, 1, 1,
  ]);
  return createArrayBuffer(gl, verts, gl.STATIC_DRAW);
}

/** Draws the interleaved unit quad buffer and disables its attributes afterward. */
export function drawUnitQuad(gl: GLContext, quadBuf: WebGLBuffer, program: ShaderProgram): void {
  const posLoc = program.attrib('position');
  const uvLoc = program.attrib('uv');
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  if (posLoc >= 0) {
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 20, 0);
  }
  if (uvLoc >= 0) {
    gl.enableVertexAttribArray(uvLoc);
    gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, 20, 12);
  }
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  if (posLoc >= 0) gl.disableVertexAttribArray(posLoc);
  if (uvLoc >= 0) gl.disableVertexAttribArray(uvLoc);
}

export function setNormalBlending(gl: GLContext): void {
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
}

export function setAdditiveBlending(gl: GLContext): void {
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
}
