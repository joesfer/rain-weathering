import { computeVertexNormals, type TriangleMesh } from '../../src/mesh/triangleMesh.ts';

/** A stone slab sloping towards +z, with two round hollows, the second in the path of the first one's overflow. */
export const SLAB = { width: 0.36, length: 0.3, slope: 0.16 } as const;

const HOLLOWS = [
  { x: -0.045, z: -0.05, radius: 0.052, depth: 0.024 },
  { x: 0.035, z: 0.062, radius: 0.04, depth: 0.019 },
];

function heightAt(x: number, z: number): number {
  let y = 0.062 - SLAB.slope * z + 0.35 * x * x;
  for (const h of HOLLOWS) {
    const q = Math.hypot(x - h.x, z - h.z) / h.radius;
    if (q < 1.6) y -= h.depth * Math.exp(-2.2 * q * q * q);
  }
  return y;
}

/** Radius of the rounded edge between the top and the sides. */
const EDGE = 0.012;
const CELL = 0.0025;
/** Length of the outline over the edge and down a side, in steps of the grid. */
const ARC = (EDGE * Math.PI) / 2;
const SIDE = 0.06;

/**
 * The top and sides as one sheet, bent down over a rounded edge. The edge
 * must be round: over a sharp one, the simulation lets water fall off
 * instead of running down the side, and a dip could not spill towards it.
 */
export function createSlab(): { mesh: TriangleMesh; heightAt: typeof heightAt } {
  const halfX = SLAB.width / 2 - EDGE, halfZ = SLAB.length / 2 - EDGE, over = ARC + SIDE;
  const nx = Math.round((2 * (halfX + over)) / CELL), nz = Math.round((2 * (halfZ + over)) / CELL);
  const positions: number[] = [], indices: number[] = [], beyond: number[] = [];
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const u = (halfX + over) * ((2 * i) / nx - 1), v = (halfZ + over) * ((2 * j) / nz - 1);
      const x = Math.max(-halfX, Math.min(halfX, u)), z = Math.max(-halfZ, Math.min(halfZ, v));
      const past = Math.hypot(u - x, v - z), along = Math.min(past, over);
      const angle = Math.min(along / EDGE, Math.PI / 2);
      const out = past > 0 ? (EDGE * Math.sin(angle)) / past : 0;
      const px = x + out * (u - x), pz = z + out * (v - z);
      const rim = heightAt(px, pz) - EDGE * (1 - Math.cos(angle));
      positions.push(px, rim * (1 - Math.max(0, along - ARC) / SIDE), pz);
      beyond.push(past);
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + nx + 1;
      for (const triangle of [[a, b, a + 1], [a + 1, b, b + 1]]) {
        // Past the foot of a corner there is nothing left of the sheet.
        if (triangle.some((k) => beyond[k] < over)) indices.push(...triangle);
      }
    }
  }
  const at = new Float32Array(positions), triangles = new Uint32Array(indices);
  return { mesh: { positions: at, indices: triangles, normals: computeVertexNormals(at, triangles) }, heightAt };
}
