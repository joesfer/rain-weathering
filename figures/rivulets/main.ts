import { choice, element, Player, reportFailure, setStatus, stillness } from '../shared/controls.ts';
import { Drops, type Paths } from '../shared/drops.ts';
import { Stage } from '../shared/stage.ts';
import { TEAPOT_FRAMING } from '../shared/teapotFraming.ts';
import { YEARS, YEARS_PER_FRAME, YEARS_PER_MOVE, type FromWorker, type Water } from './messages.ts';
import { TeapotMesh } from './teapotMesh.ts';

/**
 * The rivulets figure: a bronze teapot in the rain, over a century, with the
 * water in separate rivulets or averaged.
 */
let water: Water = new URLSearchParams(location.search).get('water') === 'averaged' ? 'averaged' : 'rivulets';
let teapot: TeapotMesh | undefined;
let drops: Drops | undefined;
const paths = new Map<Water, readonly Paths[]>();

const stage = new Stage(TEAPOT_FRAMING, (seconds) => {
  if (!teapot?.has(water)) return false;
  const moved = player.tick(seconds);
  if (stillness) return moved;
  drops!.step(seconds);
  return true;
});

const player = new Player({
  end: YEARS, perSecond: 7, hold: 4, start: stillness ? 60 : 0, playing: !stillness,
  changed(year) {
    element('at').textContent = `Year ${Math.round(year)}`;
    show(year);
  },
});

function show(year: number): void {
  const ready = teapot?.has(water) ?? false;
  setStatus(ready ? null : 'Working out where the water runs…');
  if (!ready) return;
  teapot!.show(water, year / YEARS_PER_FRAME);
  const moves = paths.get(water)!;
  drops!.follow(moves[Math.min(moves.length - 1, Math.floor(Math.max(0, year - 1) / YEARS_PER_MOVE))]);
  stage.draw();
}

choice<Water>('water', water, (chosen) => { water = chosen; show(player.at); });
const dropsButton = element<HTMLButtonElement>('drops');
dropsButton.addEventListener('click', () => {
  if (!drops) return;
  drops.points.visible = !drops.points.visible;
  dropsButton.setAttribute('aria-pressed', String(drops.points.visible));
  stage.draw();
});

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
  if (data.kind === 'failed') return reportFailure(data.message);
  if (data.kind === 'scene') {
    teapot = new TeapotMesh(data.scene);
    drops = new Drops(data.scene, { count: 1000, size: 0.0026, speed: 0.055, gravity: 0.5 });
    return;
  }
  teapot!.addFrames(data.water, data.frames);
  paths.set(data.water, data.paths);
  if (paths.size === 1) stage.add(teapot!.mesh, drops!.points);
  show(player.at);
};
worker.onerror = (event) => reportFailure(event.message || 'the simulation did not start');
worker.postMessage(new URL('teapot.json', document.baseURI).href);
