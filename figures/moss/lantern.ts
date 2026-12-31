import { LatheGeometry, Vector2 } from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { TriangleMesh } from '../../src/mesh/triangleMesh.ts';

/** The lantern is as tall as the stone figures in the write-up's photos. Units are metres. */
export const LANTERN_METRES = 0.8;
export const LANTERN_SPACING = 0.0055;

/** Corners of the outline from the top down: radius, height and how far to round them, in units of the height. */
const OUTLINE: ReadonlyArray<readonly [number, number, number]> = [
  [0, 1, 0], [0.045, 0.985, 0.03], [0.06, 0.93, 0.03], [0.035, 0.88, 0.02], [0.13, 0.80, 0.06],
  [0.29, 0.685, 0.03], [0.285, 0.645, 0.02], [0.12, 0.655, 0.02],
  [0.115, 0.50, 0.02], [0.20, 0.485, 0.02], [0.195, 0.435, 0.03], [0.085, 0.385, 0.05],
  [0.08, 0.17, 0.05], [0.19, 0.115, 0.03], [0.215, 0.06, 0.02], [0.265, 0.05, 0.015], [0.275, 0, 0],
];

/** A round stone garden lantern: a wide roof, a sheltered body under it, a post and a foot. */
export function createLantern(): TriangleMesh {
  const outline = roundedOutline().map(([r, y]) => new Vector2(r * LANTERN_METRES, y * LANTERN_METRES));
  const lathe = new LatheGeometry(outline.reverse(), 160);
  // One vertex at the top and along the seam, so that normals agree there.
  lathe.deleteAttribute('uv');
  const g = mergeVertices(lathe, 1e-6);
  return {
    positions: new Float32Array(g.getAttribute('position').array),
    normals: new Float32Array(g.getAttribute('normal').array),
    indices: new Uint32Array(g.index!.array),
  };
}

/** The outline with each corner cut by a curve, in steps short enough for moss to raise. */
function roundedOutline(): [number, number][] {
  const points: [number, number][] = [];
  const add = (r: number, y: number) => {
    const last = points[points.length - 1];
    if (!last) return void points.push([r, y]);
    const steps = Math.max(1, Math.ceil(Math.hypot(r - last[0], y - last[1]) / 0.006));
    for (let s = 1; s <= steps; s++) points.push([last[0] + ((r - last[0]) * s) / steps, last[1] + ((y - last[1]) * s) / steps]);
  };
  OUTLINE.forEach(([r, y, rounding], i) => {
    const before = OUTLINE[i - 1], after = OUTLINE[i + 1];
    if (!before || !after) return add(r, y);
    const towards = (to: readonly [number, number, number]) => {
      const length = Math.hypot(to[0] - r, to[1] - y);
      const t = Math.min(rounding, 0.45 * length) / length;
      return [r + t * (to[0] - r), y + t * (to[1] - y)] as const;
    };
    const from = towards(before), to = towards(after);
    for (let s = 0; s <= 6; s++) {
      const t = s / 6, u = 1 - t;
      add(u * u * from[0] + 2 * u * t * r + t * t * to[0], u * u * from[1] + 2 * u * t * y + t * t * to[1]);
    }
  });
  return points;
}
