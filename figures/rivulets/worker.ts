/** Runs the simulation for the rivulets figure, off the page's own thread. */
import { layerColours } from '../../src/patina/layerColour.ts';
import { bareMetal, type Layers } from '../../src/patina/corrosion.ts';
import { defaultPatinaOptions, runPatina } from '../../src/patina/patinaYears.ts';
import type { WeatheringInputs } from '../../src/weathering/weatheringInputs.ts';
import type { Paths } from '../shared/drops.ts';
import { flowGraphOf } from '../shared/flow.ts';
import { loadScene } from '../shared/scene.ts';
import { FRAME_COUNT, TEAPOT_METRES, YEARS, YEARS_PER_FRAME, type FromWorker, type Water } from './messages.ts';

const send = (message: FromWorker, transfer: Transferable[] = []) => self.postMessage(message, { transfer });

self.onmessage = async (event: MessageEvent<string>) => {
  try {
    const scene = await loadScene(event.data);
    send({ kind: 'scene', scene });

    const { spacing, positions, normals, areas } = scene;
    const count = areas.length;
    const graph = flowGraphOf(scene);
    // The baked rain is already averaged over calm and windy weather.
    const inputs: WeatheringInputs = { count, positions, normals, areas, spacing, graph, skyVisibility: scene.skyVisibility, calmRain: scene.landedRain };
    weather(inputs, 'rivulets');
    weather(inputs, 'averaged');
  } catch (error) {
    send({ kind: 'failed', message: error instanceof Error ? error.message : String(error) });
  }
};

function weather(inputs: WeatheringInputs, water: Water): void {
  const { count, graph } = inputs;
  const frames = new Uint8Array(4 * count * FRAME_COUNT);
  writeFrame(frames, 0, bareMetal(count));
  const { fate, offsets, targets } = graph;
  const paths: Paths[] = [];
  let routedOver: unknown;
  runPatina(inputs, { ...defaultPatinaOptions, realHeightMetres: TEAPOT_METRES, years: YEARS, separateRivulets: water === 'rivulets' }, (year) => {
    if (year.graph !== routedOver) {
      routedOver = year.graph;
      paths.push({ fate, offsets, targets, fractions: Float32Array.from(year.graph.fractions) });
    }
    if (year.year % YEARS_PER_FRAME === 0) writeFrame(frames, year.year / YEARS_PER_FRAME, year.layers);
  });
  send({ kind: 'weathered', water, frames, paths }, [frames.buffer]);
}

/** Total thickness of the layers, in µm, that leaves about a third of the metal's shine. */
const DULLING_THICKNESS = 1.5;

function writeFrame(frames: Uint8Array, frame: number, layers: Layers): void {
  const colours = layerColours(layers);
  const count = layers.oxide.length;
  const start = 4 * count * frame;
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 3; c++) frames[start + 4 * i + c] = Math.round(255 * Math.sqrt(Math.min(1, colours[3 * i + c])));
    const thickness = layers.oxide[i] + layers.green[i] + layers.carriedGreen[i] + layers.soot[i];
    frames[start + 4 * i + 3] = Math.round(255 * Math.exp(-thickness / DULLING_THICKNESS));
  }
}
