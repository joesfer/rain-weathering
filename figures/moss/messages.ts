import type { ShadeName } from '../../src/stone/site.ts';

/** The shades the figure offers. Both get the same share of wind-driven rain, so one baked rain serves both. */
export type FigureShade = Extract<ShadeName, 'half' | 'damp'>;

export const YEARS = 60;
/** Frames are this many years apart; the page blends between them. */
export const YEARS_PER_FRAME = 2;
export const FRAME_COUNT = YEARS / YEARS_PER_FRAME + 1;

/**
 * Values per surfel as bytes: `byte = 255 (value - low) / (high - low)`, four
 * to a texture. The first three groups change with the years.
 */
export const GROUPS = [
  [['moss', 0, 16], ['film', 0, 1], ['orange', -3, 3], ['grit', 0, 3]],
  [['clean', 0, 1], ['lichenAge', -6, 60], ['pale', 0, 1], ['warm', 0, 1]],
  [['powder', 0, 1], ['landed', 0, 1.5], ['damp', 0, 1], ['hollow', -8, 8]],
] as const;

export type ToWorker = { readonly scene: string } | { readonly shade: FigureShade };
export type FromWorker =
  | { readonly kind: 'scene'; readonly positions: Float32Array; readonly normals: Float32Array; readonly spacing: number; readonly light: Float32Array }
  | { readonly kind: 'frame'; readonly shade: FigureShade; readonly frame: number; readonly groups: readonly Uint8Array[] }
  | { readonly kind: 'failed'; readonly message: string };
