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
import { createLantern, LANTERN_SPACING } from '../figures/moss/lantern.ts';
import { encodeScene } from '../figures/shared/scene.ts';
import { findDripLandings } from '../src/flow/dripLanding.ts';
import { createTeapot } from '../src/mesh/teapot.ts';
import { defaultPatinaOptions } from '../src/patina/patinaYears.ts';
import { gatherRain } from '../src/rain/rainPrecompute.ts';
import { rainQuantityNames as r } from '../src/rain/rainQuantities.ts';
import { RayCaster } from '../src/rays/rayCaster.ts';
import { shades } from '../src/stone/site.ts';
import type { TriangleMesh } from '../src/mesh/triangleMesh.ts';
import { sampleSurfels } from '../src/surfels/sampling.ts';
import { meanRain, type WeatheringInputs } from '../src/weathering/weatheringInputs.ts';

const folder = process.argv[2];
if (!folder) throw new Error('usage: bake-figure-scenes.mts <folder>');
mkdirSync(folder, { recursive: true });

/** `keepWinds` also keeps the rain from every wind direction; otherwise `windShare` mixes it with calm rain. */
function bake(name: string, mesh: TriangleMesh, spacing: number, windShare: number, keepWinds = false): void {
  const surfels = sampleSurfels(mesh, { spacing, seed: 1 });
  const caster = new RayCaster(mesh);
  const rain = gatherRain(caster, surfels, { spacing, seed: 1 });
  const values = (quantity: string) => rain.quantities[quantity].data as Float32Array;
  const calmRain = values(r.calmRainFlux), windRain = values(r.rainFlux);
  const landed = meanRain({ count: surfels.count, calmRain, windRain, directions: windRain.length / surfels.count } as WeatheringInputs, windShare);
  const text = encodeScene({
    spacing,
    positions: surfels.positions,
    normals: surfels.normals,
    areas: surfels.areas,
    landedRain: Float32Array.from(landed),
    skyVisibility: values(r.skyVisibility),
    dripLanding: findDripLandings(mesh, surfels, spacing, caster),
    ...(keepWinds ? { calmRain, windRain } : {}),
  });
  writeFileSync(join(folder, `${name}.json`), text);
  console.log(`${name}: ${surfels.count} surfels, ${(text.length / 1e6).toFixed(1)} MB`);
}

const teapot = createTeapot();
// The teapot is 0.2 units tall and stands for one of 25 cm, so surfels are
// 2.5 mm apart: half a rivulet, the coarsest that keeps the tracks right.
bake('teapot', teapot, 0.002, defaultPatinaOptions.windShare);
// Fewer surfels where the figure shows each wind, or draws every surfel.
bake('teapot-winds', teapot, 0.004, 0, true);
bake('teapot-coarse', teapot, 0.008, 0);
bake('lantern', createLantern(), LANTERN_SPACING, shades.half.windShare);
