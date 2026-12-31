import { choice, element, Player, reportFailure, setStatus, stillness } from '../shared/controls.ts';
import { Stage } from '../shared/stage.ts';
import { YEARS, YEARS_PER_FRAME, type FigureShade, type FromWorker, type ToWorker } from './messages.ts';
import { StoneMesh } from './stoneMesh.ts';

/** A stone lantern in a forest over 60 years, growing as the worker works the years out. */
let shade: FigureShade = 'half';
let stone: StoneMesh | undefined;
/** Frames the worker has sent for each shade. */
const sent = new Map<FigureShade, number>();

const stage = new Stage({ halfWidth: 0.27, halfHeight: 0.45, lookAt: 0.395, rise: 0.3, shadow: 0.34 }, (seconds) => player.tick(seconds));
const player = new Player({
  end: YEARS, perSecond: 5, hold: 5, start: stillness ? YEARS : 0, playing: !stillness,
  changed(year) {
    element('at').textContent = `Year ${Math.round(year)}`;
    show(year);
  },
});

function show(year: number): void {
  const frames = sent.get(shade) ?? 0;
  setStatus(frames > 0 && year <= YEARS_PER_FRAME * (frames - 1) ? null : 'Growing moss and lichen…');
  if (!stone || frames === 0) return;
  stone.show(shade, Math.min(frames - 1, year / YEARS_PER_FRAME));
  stage.draw();
}

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const ask = (message: ToWorker) => worker.postMessage(message);
function grow(): void {
  if (!sent.has(shade)) {
    sent.set(shade, 0);
    ask({ shade });
  }
  // Playing waits for years that are not there yet.
  player.available = stillness ? YEARS : Math.max(0, YEARS_PER_FRAME * (sent.get(shade)! - 1));
}

worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
  if (data.kind === 'failed') return reportFailure(data.message);
  if (data.kind === 'scene') {
    stone = new StoneMesh(data);
    return;
  }
  stone!.addFrame(data.shade, data.frame, data.groups);
  if (sent.get(data.shade) === 0 && sent.size === 1) stage.add(stone!.mesh);
  sent.set(data.shade, data.frame + 1);
  if (data.shade !== shade) return;
  grow();
  show(player.at);
};
worker.onerror = (event) => reportFailure(event.message || 'the simulation did not start');
ask({ scene: new URL('lantern.json', document.baseURI).href });
choice<FigureShade>('shade', shade, (chosen) => { shade = chosen; grow(); show(player.at); });
grow();
