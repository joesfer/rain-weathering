import { evaluateField, type FieldQuery } from './fieldKernel.ts';

export interface VertexField {
  /** `components` values per vertex. */
  readonly values: Float32Array;
  /** Total kernel weight per vertex; zero marks a vertex with no surfel in reach. */
  readonly weights: Float32Array;
}

/**
 * Evaluates the field at every mesh vertex on the CPU, with the vertex's own
 * normal: the same sum the Field pass makes per pixel, for cross-checking it.
 */
export function transferToVertices(query: FieldQuery, vertexPositions: Float32Array, vertexNormals: Float32Array): VertexField {
  const count = vertexPositions.length / 3;
  const values = new Float32Array(count * query.components);
  const weights = new Float32Array(count);
  for (let v = 0; v < count; v++) {
    weights[v] = evaluateField(
      query,
      vertexPositions[3 * v], vertexPositions[3 * v + 1], vertexPositions[3 * v + 2],
      vertexNormals[3 * v], vertexNormals[3 * v + 1], vertexNormals[3 * v + 2],
      values, query.components * v,
    );
  }
  return { values, weights };
}
