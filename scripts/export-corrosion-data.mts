/**
 * Runs the corrosion rules at three kinds of place for a century and writes
 * the layers and their colours as JSON, for scripts/diagrams/corrosion_layers.py.
 *
 *     npx tsx scripts/export-corrosion-data.mts <out.json>
 */
import { writeFileSync } from 'node:fs';
import { bareMetal, corrodeOneYear, defaultCorrosionRates, sootSettling, washing } from '../src/patina/corrosion.ts';
import { layerColours } from '../src/patina/layerColour.ts';
import { toDisplay } from '../src/viewer/colourMapping.ts';

const out = process.argv[2];
if (!out) throw new Error('usage: export-corrosion-data.mts <out.json>');

const places = [
  { name: 'Open top', landed: 1, runoff: 0, sky: 1, up: 1 },
  { name: 'Rivulet track on a sheltered wall', landed: 0, runoff: 0.3, sky: 0.4, up: 0 },
  { name: 'Dry metal beside the track', landed: 0, runoff: 0, sky: 0.4, up: 0 },
];
const count = places.length;
const conditions = {
  washing: places.map((p) => washing(p.landed, p.runoff)),
  settling: places.map((p) => sootSettling(p.sky, p.up)),
  unevenness: places.map(() => 1),
  carriedGreen: places.map(() => 0),
};
const layers = bareMetal(count);
const series = places.map((p, i) => ({ ...p, washing: conditions.washing[i], oxide: [0], green: [0], soot: [0], colour: [] as number[][] }));
const record = () => {
  const colours = layerColours(layers);
  series.forEach((s, i) => s.colour.push([0, 1, 2].map((c) => toDisplay(colours[3 * i + c]))));
};
record();
for (let year = 1; year <= 100; year++) {
  corrodeOneYear(layers, conditions, defaultCorrosionRates);
  series.forEach((s, i) => {
    s.oxide.push(layers.oxide[i]);
    s.green.push(layers.green[i]);
    s.soot.push(layers.soot[i]);
  });
  record();
}
writeFileSync(out, JSON.stringify(series));
