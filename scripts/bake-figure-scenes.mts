/**
 * Bakes the scenes behind the write-up's figures: the parts that need ray
 * casting or dense sampling, which would keep a reader waiting. The page
 * works out everything else, from the flow graph on, with the same code as
 * the viewer.
 *
 *     npx tsx scripts/bake-figure-scenes.mts <folder>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodeScene } from '../figures/scene.ts';
import { findDripLandings } from '../src/flow/dripLanding.ts';
import { createTeapot } from '../src/mesh/teapot.ts';
import { defaultPatinaOptions } from '../src/patina/patinaYears.ts';
import { gatherRain } from '../src/rain/rainPrecompute.ts';
import { rainQuantityNames as r } from '../src/rain/rainQuantities.ts';
import { RayCaster } from '../src/rays/rayCaster.ts';
import { sampleSurfels } from '../src/surfels/sampling.ts';
import { meanRain, type WeatheringInputs } from '../src/weathering/weatheringInputs.ts';

const folder = process.argv[2];
if (!folder) throw new Error('usage: bake-figure-scenes.mts <folder>');
mkdirSync(folder, { recursive: true });

// The teapot is 0.2 units tall and stands for one of 25 cm, so surfels are
// 2.5 mm apart: half a rivulet, the coarsest that keeps the tracks right.
const spacing = 0.002, seed = 1;
const mesh = createTeapot();
const surfels = sampleSurfels(mesh, { spacing, seed });
const caster = new RayCaster(mesh);
const rain = gatherRain(caster, surfels, { spacing, seed });
const values = (name: string) => rain.quantities[name].data as Float32Array;
const windRain = values(r.rainFlux);
const landed = meanRain(
  { count: surfels.count, calmRain: values(r.calmRainFlux), windRain, directions: windRain.length / surfels.count } as unknown as WeatheringInputs,
  defaultPatinaOptions.windShare,
);
const text = encodeScene({
  spacing,
  positions: surfels.positions,
  normals: surfels.normals,
  areas: surfels.areas,
  landedRain: Float32Array.from(landed),
  skyVisibility: values(r.skyVisibility),
  dripLanding: findDripLandings(mesh, surfels, spacing, caster),
});
writeFileSync(join(folder, 'teapot.json'), text);
console.log(`teapot: ${surfels.count} surfels, ${(text.length / 1e6).toFixed(1)} MB`);
