import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial } from 'three';
import type { TriangleMesh } from '../../src/mesh/triangleMesh.ts';

export function geometryOf(mesh: TriangleMesh): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(mesh.normals, 3));
  geometry.setIndex(new BufferAttribute(mesh.indices, 1));
  return geometry;
}

/** Light on a matt surface, from above and to the left of the viewer. In display values. */
export const MATT_GLSL = `
  float matt(vec3 viewNormal) {
    vec3 n = normalize(viewNormal);
    return 0.62 + 0.42 * max(dot(n, normalize(vec3(-0.45, 0.7, 0.65))), 0.0) + 0.06 * n.y;
  }
`;

/** The model as plain unglazed clay, for figures about what sits on it. */
export function clay(mesh: TriangleMesh): Mesh {
  return new Mesh(geometryOf(mesh), new ShaderMaterial({
    side: 2,
    vertexShader: 'varying vec3 n; void main() { n = normalMatrix * normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 n; ${MATT_GLSL} void main() { gl_FragColor = vec4(vec3(0.80, 0.765, 0.70) * matt(gl_FrontFacing ? n : -n), 1.0); }`,
  }));
}
