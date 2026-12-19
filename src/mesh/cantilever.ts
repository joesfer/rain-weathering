import type { TriangleMesh } from './triangleMesh.ts';

/**
 * The synthetic test scene: a slab on a post above a plinth, and a thin plane
 * inclined at 30 degrees beside them. Its geometry makes the expected results
 * known: the slab's top is fully exposed, its underside is sheltered, water
 * dripping off the underside lands on the plinth's top, and water on the
 * inclined plane runs straight down the slope.
 *
 * Every box face gets its own vertices, so normals stay flat. Units are
 * arbitrary; y is up.
 */
export const cantileverDimensions = {
  plinth: { center: [0, 0.25, 0], size: [2, 0.5, 2] },
  post: { center: [0, 1.0, 0], size: [0.2, 1.0, 0.2] },
  slab: { center: [0, 1.55, 0], size: [1.5, 0.1, 1.5] },
  incline: { center: [3, 0.75, 0], size: [2, 0.05, 1], angleDegrees: 30 },
} as const;

type Vec3 = readonly [number, number, number];

/** The six faces of a box: the axis each faces along, and the direction. */
const boxFaces = [
  { name: 'right', axis: 0, sign: 1 },
  { name: 'left', axis: 0, sign: -1 },
  { name: 'top', axis: 1, sign: 1 },
  { name: 'bottom', axis: 1, sign: -1 },
  { name: 'front', axis: 2, sign: 1 },
  { name: 'back', axis: 2, sign: -1 },
] as const;

type FaceName = (typeof boxFaces)[number]['name'];

class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly indices: number[] = [];

  /**
   * Adds an axis-aligned box rotated by `angleZ` radians about the z axis
   * through its centre, leaving out the faces named in `skip`.
   */
  addBox(center: Vec3, size: Vec3, angleZ = 0, skip: readonly FaceName[] = []): void {
    const cos = Math.cos(angleZ);
    const sin = Math.sin(angleZ);
    const rotate = (v: Vec3): Vec3 => [cos * v[0] - sin * v[1], sin * v[0] + cos * v[1], v[2]];
    const half: Vec3 = [size[0] / 2, size[1] / 2, size[2] / 2];

    for (const face of boxFaces) {
      if (skip.includes(face.name)) continue;
      const u = (face.axis + 1) % 3;
      const v = (face.axis + 2) % 3;
      const localNormal: [number, number, number] = [0, 0, 0];
      localNormal[face.axis] = face.sign;
      const normal = rotate(localNormal);

      // Corners in counter-clockwise order seen from outside the box.
      const signs: Array<[number, number]> = face.sign > 0
        ? [[-1, -1], [1, -1], [1, 1], [-1, 1]]
        : [[-1, -1], [-1, 1], [1, 1], [1, -1]];
      const base = this.positions.length / 3;
      for (const [su, sv] of signs) {
        const local: [number, number, number] = [0, 0, 0];
        local[face.axis] = face.sign * half[face.axis];
        local[u] = su * half[u];
        local[v] = sv * half[v];
        const p = rotate(local);
        this.positions.push(p[0] + center[0], p[1] + center[1], p[2] + center[2]);
        this.normals.push(normal[0], normal[1], normal[2]);
      }
      this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  build(): TriangleMesh {
    return {
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      indices: new Uint32Array(this.indices),
    };
  }
}

export function createCantilever(): TriangleMesh {
  const { plinth, post, slab, incline } = cantileverDimensions;
  const builder = new MeshBuilder();
  builder.addBox(plinth.center, plinth.size);
  // The post's caps would sit inside the plinth and the slab.
  builder.addBox(post.center, post.size, 0, ['top', 'bottom']);
  builder.addBox(slab.center, slab.size);
  // Rotating by -30 degrees about z tilts the plane so it descends towards +x.
  builder.addBox(incline.center, incline.size, (-incline.angleDegrees * Math.PI) / 180);
  return builder.build();
}
