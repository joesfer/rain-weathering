import { bareMetal, corrodeOneYear, defaultCorrosionRates, sootSettling, washing, type Layers } from '../../src/patina/corrosion.ts';
import { layerColours, layerPaints, metalColour } from '../../src/patina/layerColour.ts';
import { toDisplay } from '../../src/viewer/colourMapping.ts';
import { element, Player, setStatus, stillness } from '../shared/controls.ts';

/**
 * The corrosion rules at three places that differ in the water and sky they
 * get, with the layers drawn to scale and the colour they give together.
 */
const YEARS = 100;
const PLACES = [
  { name: 'Open top', note: 'Rain lands here', landed: 1, runoff: 0, sky: 1, up: 1 },
  { name: 'Under a rivulet', note: 'Sheltered, water runs past', landed: 0, runoff: 0.3, sky: 0.4, up: 0 },
  { name: 'Sheltered', note: 'No water reaches it', landed: 0, runoff: 0, sky: 0.4, up: 0 },
];
/** From the outside in, as drawn. */
const SHOWN: ReadonlyArray<readonly [Exclude<keyof Layers, 'carriedGreen'>, string]> = [['soot', 'Soot'], ['green', 'Green patina'], ['oxide', 'Oxide']];
/** Micrometres from the bottom of a column to its top. */
const TALLEST = 23;

const conditions = {
  washing: PLACES.map((p) => washing(p.landed, p.runoff)),
  settling: PLACES.map((p) => sootSettling(p.sky, p.up)),
  unevenness: PLACES.map(() => 1),
  // Water that carries copper is left out, to keep to what washing does.
  carriedGreen: PLACES.map(() => 0),
};

const css = (linear: ArrayLike<number>, at = 0) => `rgb(${[0, 1, 2].map((c) => Math.round(255 * toDisplay(linear[at + c]))).join(' ')})`;

const columns = PLACES.map((place) => {
  const column = document.createElement('section');
  const swatch = document.createElement('div');
  swatch.className = 'swatch';
  const heading = document.createElement('h2');
  heading.textContent = place.name;
  const note = document.createElement('p');
  note.textContent = place.note;
  const stack = document.createElement('div');
  stack.className = 'stack';
  const layers = SHOWN.map(([key, label]) => {
    const layer = document.createElement('div');
    layer.className = 'layer';
    layer.style.background = css(layerPaints[key].colour);
    layer.style.color = key === 'green' ? '#26241f' : '#f4f2ee';
    const text = document.createElement('span');
    layer.append(text);
    stack.append(layer);
    return { key, label, layer, text };
  });
  const metal = document.createElement('div');
  metal.className = 'metal';
  metal.style.background = css(metalColour);
  metal.textContent = 'Bronze';
  column.append(swatch, heading, note, stack, metal);
  element('places').append(column);
  return { swatch, layers, stack };
});

const soot = element<HTMLInputElement>('soot');
const run = (years: number): Layers => {
  const layers = bareMetal(PLACES.length);
  for (let year = 1; year <= years; year++) corrodeOneYear(layers, conditions, { ...defaultCorrosionRates, soot: Number(soot.value) });
  return layers;
};

function show(at: number): void {
  // Thickness is worked out for whole years and blended between them.
  const year = Math.floor(at), t = at - year;
  const before = run(year), after = run(Math.min(YEARS, year + 1));
  const now = Object.fromEntries(Object.keys(before).map((key) => {
    const [a, b] = [before[key as keyof Layers], after[key as keyof Layers]];
    return [key, a.map((v, i) => v + t * (b[i] - v))];
  })) as unknown as Layers;
  const colours = layerColours(now);
  columns.forEach(({ swatch, layers, stack }, i) => {
    swatch.style.background = css(colours, 3 * i);
    const height = stack.clientHeight;
    for (const { key, label, layer, text } of layers) {
      const pixels = (now[key][i] / TALLEST) * height;
      layer.style.height = `${pixels}px`;
      text.textContent = pixels > 18 ? `${label} ${now[key][i].toFixed(1)} µm` : '';
    }
  });
  element('at').textContent = `Year ${Math.round(at)}`;
}

const player = new Player({ end: YEARS, perSecond: 9, start: stillness ? 60 : 0, playing: !stillness, hold: 3, changed: show });
soot.addEventListener('input', () => show(player.at));
new ResizeObserver(() => show(player.at)).observe(element('places'));

let frame = 0, last: number | undefined;
const step = (now: number) => {
  player.tick(Math.min(0.05, (now - (last ?? now)) / 1000));
  last = now;
  frame = requestAnimationFrame(step);
};
new IntersectionObserver(([entry]) => {
  cancelAnimationFrame(frame);
  last = undefined;
  if (entry.isIntersecting) frame = requestAnimationFrame(step);
}).observe(element('places'));
setStatus(null);
