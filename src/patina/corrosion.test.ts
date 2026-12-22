import { describe, expect, it } from 'vitest';
import { bareMetal, corrodeOneYear, defaultCorrosionRates, washing, type Layers } from './corrosion.ts';

/** Runs surfels with the given washing for `years` on even metal, with soot settling at half the full rate. */
function corrode(washed: number[], years: number, onYear?: (layers: Layers) => void): Layers {
  const layers = bareMetal(washed.length);
  const conditions = {
    washing: washed, settling: washed.map(() => 0.5), unevenness: washed.map(() => 1), carriedGreen: washed.map(() => 0),
  };
  for (let y = 0; y < years; y++) {
    corrodeOneYear(layers, conditions, defaultCorrosionRates);
    onYear?.(layers);
  }
  return layers;
}

describe('corrosion', () => {
  it('grows oxide with the square root of time where nothing washes it', () => {
    const at25 = corrode([0], 25).oxide[0], at100 = corrode([0], 100).oxide[0];
    expect(at100 / at25).toBeGreaterThan(1.8);
    expect(at100 / at25).toBeLessThan(2.1);
  });

  it('reaches the thicknesses measured on century-old roofs', () => {
    // Chang et al. 2017: 1 to 10 µm of oxide under 9 to 17 µm of green.
    const { oxide, green } = corrode([washing(0.5, 0)], 100);
    expect(oxide[0]).toBeGreaterThan(1);
    expect(oxide[0]).toBeLessThan(10);
    expect(green[0]).toBeGreaterThan(8);
    expect(green[0]).toBeLessThan(17);
  });

  it('never loses oxide or green, and slows the oxide but not the green', () => {
    const oxide: number[] = [0], green: number[] = [0];
    corrode([1], 50, (l) => { oxide.push(l.oxide[0]); green.push(l.green[0]); });
    const gain = (a: number[], y: number) => a[y] - a[y - 1];
    for (let y = 2; y <= 50; y++) {
      expect(gain(oxide, y)).toBeGreaterThan(0);
      expect(gain(oxide, y)).toBeLessThan(gain(oxide, y - 1));
      expect(gain(green, y)).toBeCloseTo(gain(green, 1), 4);
    }
  });

  it('washes soot off, and lets it build up where water does not reach', () => {
    const { soot } = corrode([washing(0, 0), washing(0, 0.1)], 60);
    expect(soot[0]).toBeGreaterThan(1);
    expect(soot[1]).toBeLessThan(0.1);
  });
});
