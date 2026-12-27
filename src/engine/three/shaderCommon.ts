/**
 * Vertex shader shared by the fullscreen sky quad and the cloud deck quad:
 * passes UVs and a world-space view ray to the fragment stage.
 */
export const QUAD_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldDirection;

void main() {
  vUv = uv;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldDirection = worldPos.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
