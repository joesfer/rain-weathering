import { describe, expect, it } from 'vitest';
import { blendRainFlux, blendWindDirections, rainDirection } from './windDirections.ts';

describe('wind directions', () => {
  it('tilts rain from the downward vertical towards the azimuth', () => {
    const [x, y, z] = rainDirection(90, 30);
    expect(x).toBeCloseTo(0, 10);
    expect(y).toBeCloseTo(-Math.cos(Math.PI / 6), 10);
    expect(z).toBeCloseTo(0.5, 10);
  });

  it('gives a precomputed azimuth all the weight', () => {
    expect(blendWindDirections(45, 16)).toEqual({ lower: 2, upper: 3, lowerWeight: 1, upperWeight: 0 });
  });

  it('weights the two nearest directions by angular distance', () => {
    const blend = blendWindDirections(22.5 * 4 + 5.625, 16);
    expect(blend.lower).toBe(4);
    expect(blend.upper).toBe(5);
    expect(blend.lowerWeight).toBeCloseTo(0.75, 10);
    expect(blend.upperWeight).toBeCloseTo(0.25, 10);
  });

  it('wraps past 360 degrees and below 0', () => {
    const past = blendWindDirections(350, 16);
    expect([past.lower, past.upper]).toEqual([15, 0]);
    expect(past.upperWeight).toBeCloseTo((350 - 337.5) / 22.5, 10);
    const below = blendWindDirections(-10, 16);
    expect([below.lower, below.upper]).toEqual([15, 0]);
    expect(below.upperWeight).toBeCloseTo(past.upperWeight, 10);
    const around = blendWindDirections(370, 4);
    expect([around.lower, around.upper]).toEqual([0, 1]);
    expect(around.upperWeight).toBeCloseTo(10 / 90, 10);
  });

  it('blends each surfel\'s flux from the two nearest directions', () => {
    // Two surfels, four directions.
    const flux = new Float32Array([1, 2, 3, 4, 10, 20, 30, 40]);
    expect([...blendRainFlux(flux, 4, 135)]).toEqual([2.5, 25]);
    expect([...blendRainFlux(flux, 4, 315)]).toEqual([2.5, 25]);
  });
});
