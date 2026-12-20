import { TeapotGeometry } from 'three/addons/geometries/TeapotGeometry.js';
import type { TriangleMesh } from './triangleMesh.ts';

/** Height of the teapot in mesh units, about that of the Stanford scans, so the same spacings suit it. */
export const TEAPOT_HEIGHT = 0.2;

/**
 * The Utah teapot (Newell, 1975), tessellated from its Bezier patches by
 * three.js's TeapotGeometry, with the bottom and lid closed. Sits on y = 0,
 * centred on the y axis, y up.
 *
 * It is smooth, so its shading and flow have no scan noise: a check that
 * patterns on the scans come from their shape and not from their dimples.
 * Each patch has its own vertices, so the surface has seams where patches
 * meet; the normals there agree because they come from the patches'
 * derivatives. The spout and handle pass through the body without being
 * joined to it, as in the original.
 *
 * `segments` is the number of edges along each side of a patch.
 */
export function createTeapot(segments = 32): TriangleMesh {
  // Size 1 gives a teapot 2 units tall, centred on the origin.
  const geometry = new TeapotGeometry(1, segments, true, true, true, true, true);
  const scale = TEAPOT_HEIGHT / 2;
  const source = geometry.getAttribute('position').array as Float32Array;
  const positions = new Float32Array(source.length);
  for (let i = 0; i < source.length; i += 3) {
    positions[i] = source[i] * scale;
    positions[i + 1] = (source[i + 1] + 1) * scale;
    positions[i + 2] = source[i + 2] * scale;
  }
  return {
    positions,
    normals: new Float32Array(geometry.getAttribute('normal').array),
    indices: new Uint32Array(geometry.getIndex()!.array),
  };
}
