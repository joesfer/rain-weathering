import { describe, expect, it } from 'vitest';
import { bareMetal, type Layers } from './corrosion.ts';
import { layerColours, layerPaints, metalColour } from './layerColour.ts';

function colourOf(thicknesses: Partial<Record<keyof Layers, number>>): number[] {
  const layers = bareMetal(1);
  for (const [name, thickness] of Object.entries(thicknesses)) layers[name as keyof Layers][0] = thickness;
  return Array.from(layerColours(layers));
}

describe('layer colours', () => {
  it('shows bare metal where there are no layers', () => {
    colourOf({}).forEach((v, c) => expect(v).toBeCloseTo(metalColour[c], 6));
  });

  it('shows only the outermost layer once it is thick enough', () => {
    for (const name of ['oxide', 'green', 'carriedGreen', 'soot'] as const) {
      colourOf({ oxide: 5, [name]: 1e4 }).forEach((v, c) => expect(v).toBeCloseTo(layerPaints[name].colour[c], 4));
    }
  });

  it('gives the same colour for a layer added in one go or as two layers of the same paint', () => {
    // Kubelka and Munk's layers compose: 10 µm is 4 µm over 6 µm. Checked
    // with the closed form for one layer over the metal.
    const { colour, scattering } = layerPaints.green;
    const over = (thickness: number, below: number, c: number) => {
      const a = 0.5 * (colour[c] + 1 / colour[c]), b = Math.sqrt(a * a - 1);
      const coth = 1 / Math.tanh(b * scattering * thickness);
      return (1 - below * (a - b * coth)) / (a - below + b * coth);
    };
    const once = colourOf({ green: 10 });
    for (let c = 0; c < 3; c++) {
      expect(once[c]).toBeCloseTo(over(10, metalColour[c], c), 6);
      expect(once[c]).toBeCloseTo(over(4, over(6, metalColour[c], c), c), 6);
    }
  });

  it('darkens steadily with oxide, then turns green', () => {
    const brightness = (c: number[]) => c[0] + c[1] + c[2];
    let last = brightness(colourOf({}));
    for (const oxide of [1, 3, 6, 12]) {
      const now = brightness(colourOf({ oxide }));
      expect(now).toBeLessThan(last);
      last = now;
    }
    const greenness = (c: number[]) => c[1] / c[0];
    expect(greenness(colourOf({ oxide: 8, green: 10 }))).toBeGreaterThan(greenness(colourOf({ oxide: 8 })));
  });
});
