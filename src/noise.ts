/** Smooth noise and the ramps used with it, shared by every material. */

/** Random values at whole-number points, blended smoothly between them; -1 to 1. */
export function smoothNoise(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = fade(x - ix), fy = fade(y - iy), fz = fade(z - iz);
  let sum = 0;
  for (let c = 0; c < 8; c++) {
    const cx = c & 1, cy = (c >> 1) & 1, cz = c >> 2;
    sum += (cx ? fx : 1 - fx) * (cy ? fy : 1 - fy) * (cz ? fz : 1 - fz) * hash(ix + cx, iy + cy, iz + cz, seed);
  }
  return 2 * sum - 1;
}

const fade = (t: number) => t * t * (3 - 2 * t);

function hash(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(seed, 1103515245);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export const clamp = (x: number, low: number, high: number) => Math.max(low, Math.min(high, x));

/** 0 below `from`, 1 above `to`, and a smooth step in between. */
export function smoothstep(from: number, to: number, x: number): number {
  const t = clamp((x - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}
