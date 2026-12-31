/** Value noise on a lattice, shared by the stone's fine detail and the skies. */
export const NOISE_WGSL = /* wgsl */ `
// A pseudo-random value for each lattice point (pcg3d; Jarzynski & Olano 2020).
fn hash(cell: vec3i) -> f32 {
  var v = bitcast<vec3u>(cell) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z;
  return f32(v.x >> 8u) / 16777215.0;
}

// Smooth noise from -1 to 1, with bumps about one unit wide.
fn noise(p: vec3f) -> f32 {
  let cell = vec3i(floor(p));
  var t = fract(p);
  t = t * t * (3.0 - 2.0 * t);
  let x00 = mix(hash(cell), hash(cell + vec3i(1, 0, 0)), t.x);
  let x10 = mix(hash(cell + vec3i(0, 1, 0)), hash(cell + vec3i(1, 1, 0)), t.x);
  let x01 = mix(hash(cell + vec3i(0, 0, 1)), hash(cell + vec3i(1, 0, 1)), t.x);
  let x11 = mix(hash(cell + vec3i(0, 1, 1)), hash(cell + vec3i(1, 1, 1)), t.x);
  return 2.0 * mix(mix(x00, x10, t.y), mix(x01, x11, t.y), t.z) - 1.0;
}
`;
