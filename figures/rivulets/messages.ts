import type { Paths } from '../shared/drops.ts';
import type { FigureScene } from '../shared/scene.ts';

/** How water leaves a surfel: all of it to one neighbour, or shared between two. */
export type Water = 'rivulets' | 'averaged';

export interface WeatheredFrames {
  readonly water: Water;
  /**
   * For each frame, four bytes per surfel: the square root of its linear
   * colour, then how much bare metal still shows.
   */
  readonly frames: Uint8Array;
  /** The water's paths each time the rivulets move, `YEARS_PER_MOVE` apart. */
  readonly paths: readonly Paths[];
}

export type FromWorker =
  | { readonly kind: 'scene'; readonly scene: FigureScene }
  | ({ readonly kind: 'weathered' } & WeatheredFrames)
  | { readonly kind: 'failed'; readonly message: string };

export const YEARS = 100;
/** Frames are this many years apart; the page blends between them. */
export const YEARS_PER_FRAME = 2;
export const FRAME_COUNT = YEARS / YEARS_PER_FRAME + 1;
/** `patinaYears.ts` moves the rivulets this often. */
export const YEARS_PER_MOVE = 5;
/** The real height of the teapot, in metres. */
export const TEAPOT_METRES = 0.25;
