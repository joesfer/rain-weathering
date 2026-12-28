import type { Layers } from './corrosion.ts';

/**
 * The colour of a stack of corrosion layers over the metal.
 *
 * Each layer is a translucent coating described by the colour it has when
 * thick enough to hide what is below, and by how fast it gets there. Kubelka
 * and Munk (1931) give its reflectance and transmittance at any thickness,
 * and the layers are stacked from the metal outwards, as Dorsey and Hanrahan
 * (1996) did for patinas. So a thin green layer over oxide looks brownish,
 * and turns pale green as it thickens.
 *
 * The colours and opacities are picked by eye against the Osaka photo, not
 * measured. All colours are linear RGB.
 */

export interface LayerPaint {
  /** Colour of the layer when it is opaque; every channel between 0 and 1, exclusive. */
  readonly colour: readonly [number, number, number];
  /** Scattering per µm: higher hides what is below sooner. */
  readonly scattering: number;
}

export const metalColour = [0.54, 0.353, 0.225] as const;

export const layerPaints: Readonly<Record<keyof Layers, LayerPaint>> = {
  oxide: { colour: [0.06, 0.043, 0.022], scattering: 0.1 },
  green: { colour: [0.47, 0.47, 0.2], scattering: 0.14 },
  carriedGreen: { colour: [0.48, 0.56, 0.4], scattering: 0.25 },
  soot: { colour: [0.034, 0.037, 0.036], scattering: 0.12 },
};

/** From the metal outwards. */
const ORDER = ['oxide', 'green', 'carriedGreen', 'soot'] as const;

/** Beyond this optical depth a layer is opaque, and `sinh` would overflow. */
const OPAQUE = 30;

/** The linear RGB colour of every surfel, three values each. */
export function layerColours(layers: Layers): Float32Array {
  const count = layers.oxide.length;
  const out = new Float32Array(3 * count);
  for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) out[3 * i + c] = metalColour[c];
  for (const name of ORDER) {
    const { colour, scattering } = layerPaints[name];
    const thickness = layers[name];
    for (let c = 0; c < 3; c++) {
      const a = 0.5 * (colour[c] + 1 / colour[c]);
      const b = Math.sqrt(a * a - 1);
      for (let i = 0; i < count; i++) {
        const depth = Math.min(b * scattering * thickness[i], OPAQUE);
        const sinh = Math.sinh(depth), cosh = Math.cosh(depth);
        const reflected = sinh / (a * sinh + b * cosh);
        const passed = b / (a * sinh + b * cosh);
        // Light bounces back and forth between this layer and what is below it.
        const below = out[3 * i + c];
        out[3 * i + c] = reflected + (passed * passed * below) / (1 - reflected * below);
      }
    }
  }
  return out;
}
