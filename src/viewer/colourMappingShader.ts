import { MAX_CATEGORIES, VIRIDIS_STOPS, type ColourMapping } from './colourMapping.ts';

/**
 * The colour mappings of `colourMapping.ts` in WGSL, so every pass colours
 * values after interpolating them, exactly as the CPU does.
 */
const stops = VIRIDIS_STOPS.map(([r, g, b]) => `vec3f(${r}, ${g}, ${b})`).join(',\n  ');

export const COLOUR_MAPPING_WGSL = /* wgsl */ `
struct Mapping {
  // 0 linear, 1 log, 2 direction, 3 categorical, 4 colour.
  kind: u32,
  categoryCount: u32,
  // The ramp's start and end; for log, in powers of ten.
  low: f32,
  high: f32,
  categories: array<vec4f, ${MAX_CATEGORIES}>,
}

const VIRIDIS = array<vec3f, ${VIRIDIS_STOPS.length}>(
  ${stops}
);

// Shown where no surfel on the same side lies within the kernel radius.
const HOLE_COLOUR = vec3f(1.0, 0.0, 0.85);

fn viridis(t: f32) -> vec3f {
  let x = clamp(t, 0.0, 1.0) * ${VIRIDIS_STOPS.length - 1}.0;
  let i = min(u32(x), ${VIRIDIS_STOPS.length - 2}u);
  return mix(VIRIDIS[i], VIRIDIS[i + 1u], x - f32(i));
}

fn toDisplay(linear: vec3f) -> vec3f {
  let x = clamp(linear, vec3f(0.0), vec3f(1.0));
  return select(1.055 * pow(x, vec3f(1.0 / 2.4)) - 0.055, 12.92 * x, x <= vec3f(0.0031308));
}

fn mapColour(m: Mapping, v: vec3f) -> vec3f {
  switch m.kind {
    case 0u: { return viridis((v.x - m.low) / (m.high - m.low)); }
    case 1u: {
      if (v.x <= 0.0) { return viridis(0.0); }
      return viridis((log2(v.x) * 0.30103 - m.low) / (m.high - m.low));
    }
    case 2u: {
      return 0.5 * v / max(length(v), 1e-20) + 0.5;
    }
    case 4u: { return toDisplay(v); }
    default: {
      let k = u32(clamp(round(v.x), 0.0, f32(m.categoryCount - 1u)));
      return m.categories[k].rgb;
    }
  }
}
`;

export const MAPPING_BYTES = 16 + 16 * MAX_CATEGORIES;

/** The `Mapping` uniform for `mapping`. */
export function mappingUniforms(mapping: ColourMapping): ArrayBuffer {
  const bytes = new ArrayBuffer(MAPPING_BYTES);
  const u = new Uint32Array(bytes);
  const f = new Float32Array(bytes);
  switch (mapping.kind) {
    case 'linear':
      u[0] = 0;
      f[2] = mapping.low;
      f[3] = mapping.high;
      break;
    case 'log':
      u[0] = 1;
      f[2] = mapping.top - mapping.decades;
      f[3] = mapping.top;
      break;
    case 'direction':
      u[0] = 2;
      break;
    case 'colour':
      u[0] = 4;
      break;
    case 'categorical':
      u[0] = 3;
      u[1] = Math.min(mapping.categories.length, MAX_CATEGORIES);
      mapping.categories.slice(0, MAX_CATEGORIES).forEach((c, k) => f.set([...c.colour, 1], 4 + 4 * k));
  }
  return bytes;
}
