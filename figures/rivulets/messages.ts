import type { FigureScene } from '../scene.ts';

/** How water leaves a surfel: all of it to one neighbour, or shared between two. */
export type Water = 'rivulets' | 'averaged';

/** Where water goes from each surfel, in the flow graph's layout. */
export interface Paths {
  readonly fate: Uint8Array;
  readonly offsets: Uint32Array;
  readonly targets: Uint32Array;
  /** One set of shares for each time the rivulets move, `yearsPerMove` apart. */
  readonly fractions: readonly Float32Array[];
}

export interface WeatheredFrames {
  readonly water: Water;
  /**
   * For each frame, four bytes per surfel: the square root of its linear
   * colour, then how much bare metal still shows.
   */
  readonly frames: Uint8Array;
  readonly paths: Paths;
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
