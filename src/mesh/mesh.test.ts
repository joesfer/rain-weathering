import { describe, expect, it } from 'vitest';
import { cantileverDimensions, createCantilever } from './cantilever.ts';
import { parsePly } from './loadPly.ts';
import { surfaceArea, triangleCount } from './triangleMesh.ts';

describe('cantilever', () => {
  it('has the analytic surface area of its boxes', () => {
    const boxArea = (s: readonly number[]) => 2 * (s[0] * s[1] + s[1] * s[2] + s[0] * s[2]);
    const { plinth, post, slab, incline } = cantileverDimensions;
    const postSides = 2 * (post.size[0] + post.size[2]) * post.size[1];
    const expected = boxArea(plinth.size) + postSides + boxArea(slab.size) + boxArea(incline.size);
    expect(surfaceArea(createCantilever())).toBeCloseTo(expected, 5);
  });

  it('has outward-facing normals that match its triangles winding', () => {
    const mesh = createCantilever();
    const { positions: p, normals: n, indices } = mesh;
    for (let t = 0; t < triangleCount(mesh); t++) {
      const [a, b, c] = [indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]].map((i) => 3 * i);
      const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
      const v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
      const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      expect(cross[0] * n[a] + cross[1] * n[a + 1] + cross[2] * n[a + 2]).toBeGreaterThan(0);
    }
  });

  it('tilts the incline so its top faces up and towards +x', () => {
    const mesh = createCantilever();
    const { incline } = cantileverDimensions;
    const angle = (incline.angleDegrees * Math.PI) / 180;
    let found = false;
    for (let v = 0; v < mesh.normals.length; v += 3) {
      if (Math.abs(mesh.normals[v] - Math.sin(angle)) < 1e-6 && Math.abs(mesh.normals[v + 1] - Math.cos(angle)) < 1e-6) {
        found = true;
      }
    }
    expect(found).toBe(true);
  });
});

describe('parsePly', () => {
  it('reads an ASCII PLY and computes normals when the file has none', () => {
    const text = [
      'ply',
      'format ascii 1.0',
      'element vertex 3',
      'property float x',
      'property float y',
      'property float z',
      'element face 1',
      'property list uchar int vertex_indices',
      'end_header',
      '0 0 0',
      '1 0 0',
      '0 0 -1',
      '3 0 1 2',
    ].join('\n');
    const mesh = parsePly(new TextEncoder().encode(text).buffer as ArrayBuffer);
    expect(triangleCount(mesh)).toBe(1);
    expect(surfaceArea(mesh)).toBeCloseTo(0.5, 6);
    // Counter-clockwise from above, so the normal points up.
    expect(mesh.normals[1]).toBeCloseTo(1, 6);
  });
});
