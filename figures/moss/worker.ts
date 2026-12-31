/** Grows the forest stone for the moss figure, off the page's own thread. */
import { LOOK_COMPONENTS, stoneLook, weatherStone } from '../../src/stone/forestStone.ts';
import { shades } from '../../src/stone/site.ts';
import type { WeatheringInputs } from '../../src/weathering/weatheringInputs.ts';
import { flowGraphOf } from '../shared/flow.ts';
import { loadScene } from '../shared/scene.ts';
import { LANTERN_METRES } from './lantern.ts';
import { FRAME_COUNT, GROUPS, YEARS_PER_FRAME, type FigureShade, type FromWorker, type ToWorker } from './messages.ts';

/** Where each value sits in `stoneLook`. */
const PLACE = { moss: 0, film: 1, landed: 2, damp: 3, orange: 4, hollow: 5, grit: 6, clean: 7, lichenAge: 8, pale: 9, warm: 10, light: 11, powder: 12 };

const send = (message: FromWorker, transfer: Transferable[] = []) => self.postMessage(message, { transfer });

let inputs: Promise<WeatheringInputs>;

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if ('scene' in data) inputs = load(data.scene);
    else grow(await inputs, data.shade);
  } catch (error) {
    send({ kind: 'failed', message: error instanceof Error ? error.message : String(error) });
  }
};

async function load(url: string): Promise<WeatheringInputs> {
  const scene = await loadScene(url);
  const { positions, normals, areas, spacing, skyVisibility } = scene;
  // The baked rain is already averaged over calm and windy weather.
  const stone = { count: areas.length, positions, normals, areas, spacing, skyVisibility, calmRain: scene.landedRain, graph: flowGraphOf(scene) };
  const { light } = weatherStone(stone, { realHeightMetres: LANTERN_METRES, years: 1, shade: shades.half, seed: 1 }).site;
  send({ kind: 'scene', positions, normals, spacing, light });
  return stone;
}

function grow(stone: WeatheringInputs, shade: FigureShade): void {
  for (let frame = 0; frame < FRAME_COUNT; frame++) {
    // The rules start after one year, which stands for the new stone too.
    const years = Math.max(1, frame * YEARS_PER_FRAME);
    const look = stoneLook(weatherStone(stone, { realHeightMetres: LANTERN_METRES, years, shade: shades[shade], seed: 1 }));
    const groups = GROUPS.map((group) => {
      const bytes = new Uint8ClampedArray(4 * stone.count);
      group.forEach(([name, low, high], c) => {
        for (let i = 0; i < stone.count; i++) bytes[4 * i + c] = (255 * (look[LOOK_COMPONENTS * i + PLACE[name]] - low)) / (high - low);
      });
      return new Uint8Array(bytes.buffer);
    });
    send({ kind: 'frame', shade, frame, groups }, groups.map((g) => g.buffer));
  }
}
