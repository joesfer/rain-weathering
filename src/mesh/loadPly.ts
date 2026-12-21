import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { computeVertexNormals, type TriangleMesh } from './triangleMesh.ts';

/**
 * Parses a PLY file (ASCII or binary) into a triangle mesh. Normals are
 * computed from the faces when the file has none. Runs in Node and in the
 * browser.
 */
export function parsePly(data: ArrayBuffer): TriangleMesh {
  const geometry = new PLYLoader().parse(data);
  const positionAttribute = geometry.getAttribute('position');
  const positions = new Float32Array(positionAttribute.array);

  const index = geometry.getIndex();
  let indices: Uint32Array;
  if (index) {
    indices = new Uint32Array(index.array);
  } else {
    // An unindexed geometry lists every triangle's three vertices in order.
    indices = new Uint32Array(positions.length / 3);
    for (let i = 0; i < indices.length; i++) indices[i] = i;
  }

  const normalAttribute = geometry.getAttribute('normal');
  const normals = normalAttribute
    ? new Float32Array(normalAttribute.array)
    : computeVertexNormals(positions, indices);

  return { positions, normals, indices };
}
