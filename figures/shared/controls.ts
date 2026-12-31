/** Whether the reader has asked for less motion. Figures then start at a still, telling moment. */
export const stillness = matchMedia('(prefers-reduced-motion: reduce)').matches;

export const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** The message over the picture while it loads, or when it can't run. */
export function setStatus(text: string | null): void {
  const status = element('status');
  status.hidden = text === null;
  if (text !== null) status.textContent = text;
}

export const reportFailure = (error: unknown) =>
  setStatus(`This figure could not run: ${error instanceof Error ? error.message : String(error)}.`);

/** A row of buttons of which one is pressed. Their values are in `data-choice`. */
export function choice<T extends string>(id: string, initial: T, chosen: (value: T) => void): void {
  const buttons = [...element(id).querySelectorAll('button')];
  const show = (value: string) => { for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.choice === value)); };
  for (const b of buttons) b.addEventListener('click', () => { show(b.dataset.choice!); chosen(b.dataset.choice as T); });
  show(initial);
}

export interface PlayerOptions {
  readonly end: number;
  readonly perSecond: number;
  readonly start: number;
  readonly playing: boolean;
  /** Seconds the end stays before it starts again; left out, it stops there. */
  readonly hold?: number;
  readonly changed: (at: number) => void;
}

/** The Play button and slider: a position that moves by itself until the reader takes it. */
export class Player {
  at: number;
  /** How far there is something to show. */
  available: number;
  private playing: boolean;
  private held = 0;
  private readonly button = element<HTMLButtonElement>('play');
  private readonly slider = element<HTMLInputElement>('slider');

  constructor(private readonly options: PlayerOptions) {
    this.at = options.start;
    this.available = options.end;
    this.playing = options.playing;
    this.slider.max = String(options.end);
    this.button.addEventListener('click', () => {
      this.playing = !this.playing;
      if (this.playing && this.at >= options.end) this.at = 0;
      this.held = 0;
      this.show();
    });
    this.slider.addEventListener('input', () => {
      this.playing = false;
      this.at = Math.min(this.available, Number(this.slider.value));
      this.show();
    });
    this.show();
  }

  /** Moves on; returns whether the position changed. */
  tick(seconds: number): boolean {
    const { end, perSecond, hold } = this.options;
    if (!this.playing) return false;
    if (this.at < end) {
      const next = Math.min(this.available, this.at + perSecond * seconds);
      if (next === this.at) return false;
      this.at = next;
    } else if (hold === undefined) this.playing = false;
    else if ((this.held += seconds) > hold) this.at = this.held = 0;
    else return false;
    this.show();
    return true;
  }

  restart(): void {
    this.at = this.held = 0;
    this.playing = true;
    this.show();
  }

  private show(): void {
    this.slider.value = String(this.at);
    this.button.textContent = this.playing ? 'Pause' : 'Play';
    this.options.changed(this.at);
  }
}
