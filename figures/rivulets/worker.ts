/** Runs the simulation for the rivulets figure, off the page's own thread. */
import { buildFlowGraph, prepareFlowSurface } from '../../src/flow/flowGraph.ts';
import { layerColours } from '../../src/patina/layerColour.ts';
import { bareMetal, type Layers } from '../../src/patina/corrosion.ts';
import { defaultPatinaOptions, runPatina } from '../../src/patina/patinaYears.ts';
import { buildNeighbourGraph, NEIGHBOUR_RADIUS_IN_SPACINGS } from '../../src/surfels/neighbourGraph.ts';
import type { WeatheringInputs } from '../../src/weathering/weatheringInputs.ts';
import { decodeScene } from '../scene.ts';
import { FRAME_COUNT, TEAPOT_METRES, YEARS, YEARS_PER_FRAME, type FromWorker, type Water } from './messages.ts';

const send = (message: FromWorker, transfer: Transferable[] = []) => self.postMessage(message, { transfer });

self.onmessage = async (event: MessageEvent<string>) => {
  try {
    const response = await fetch(event.data);
    if (!response.ok) throw new Error(`the teapot did not load (${response.status})`);
    const scene = decodeScene(await response.text());
    send({ kind: 'scene', scene });

    const { spacing, positions, normals, areas } = scene;
    const count = areas.length;
    const neighbourRadius = NEIGHBOUR_RADIUS_IN_SPACINGS * spacing;
    const neighbours = buildNeighbourGraph({ count, positions, normals, areas }, neighbourRadius);
    const graph = buildFlowGraph(prepareFlowSurface({
      count, positions, normals, neighbourRadius,
      neighbourOffsets: neighbours.offsets, neighbourIndices: neighbours.indices, dripLanding: scene.dripLanding,
    }));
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
  const fractions: Float32Array[] = [];
  let routedOver: unknown;
  runPatina(inputs, { ...defaultPatinaOptions, realHeightMetres: TEAPOT_METRES, years: YEARS, separateRivulets: water === 'rivulets' }, (year) => {
    if (year.graph !== routedOver) {
      routedOver = year.graph;
      fractions.push(Float32Array.from(year.graph.fractions));
    }
    if (year.year % YEARS_PER_FRAME === 0) writeFrame(frames, year.year / YEARS_PER_FRAME, year.layers);
  });
  const { fate, offsets, targets } = graph;
  send({ kind: 'weathered', water, frames, paths: { fate, offsets, targets, fractions } }, [frames.buffer]);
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
