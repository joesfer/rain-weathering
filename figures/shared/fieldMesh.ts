import { GLSL3, Mesh, ShaderMaterial, type DataTexture } from 'three';
import type { TriangleMesh } from '../../src/mesh/triangleMesh.ts';
import { geometryOf, MATT_GLSL } from './geometry.ts';
import { FIELD_GLSL, forEachSurfel, type SurfelField } from './surfelField.ts';

/** A model whose clay turns blue with a value from 0 to 1 stored on the surfels. */
export function wetClay(mesh: TriangleMesh, field: SurfelField, wetness: DataTexture): Mesh {
  return new Mesh(geometryOf(mesh), new ShaderMaterial({
    glslVersion: GLSL3, side: 2,
    uniforms: { ...field.uniforms, wetness: { value: wetness } },
    vertexShader: `
      out vec3 at, modelNormal, viewNormal;
      void main() {
        at = position;
        modelNormal = normal;
        viewNormal = normalMatrix * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      ${FIELD_GLSL}
      uniform sampler2D wetness;
      in vec3 at, modelNormal, viewNormal;
      out vec4 shown;
      ${MATT_GLSL}
      void main() {
        float side = gl_FrontFacing ? 1.0 : -1.0;
        vec3 n = side * normalize(modelNormal);
        float sum = 0.0, total = 0.0;
        ${forEachSurfel('at', 'n', 'sum += w * texelFetch(wetness, texel, 0).r; total += w;')}
        float wet = clamp(sum / max(total, 1e-9), 0.0, 1.0);
        vec3 colour = wet < 0.5
          ? mix(vec3(0.83, 0.79, 0.72), vec3(0.42, 0.66, 0.76), 2.0 * wet)
          : mix(vec3(0.42, 0.66, 0.76), vec3(0.05, 0.29, 0.52), 2.0 * wet - 1.0);
        shown = vec4(colour * matt(side * viewNormal), 1.0);
      }`,
  }));
}
