import type { Cache } from '../cache/readCache.ts';
import type { FlowGraph } from '../flow/flowGraph.ts';
import type { FlowView } from '../flow/flowView.ts';
import type { RoutedWater } from '../flow/routing.ts';
import type { StoneSurface } from './stonePass.ts';
import type { SurfelAttribute } from './surfelAttributes.ts';

/** A weathered material, as the page shows it. */
export interface MaterialView {
  /** The quantities it adds to the picker. */
  readonly attributes: ReadonlyMap<string, SurfelAttribute>;
  /** The one of `attributes` shown first. */
  readonly initialAttribute: string;
  /** Weathers the material again over the flow view's current graph, after a routing or drip change. */
  update(): void;
  /** The material's own water, for the flow lines; without it they show the flow view's. */
  water?(): { readonly graph: FlowGraph; readonly routed: RoutedWater };
  /** For a material the Field pass can't draw: its surface, drawn while `attribute` is shown as a field. */
  readonly surface?: { readonly attribute: string; current(): StoneSurface };
}

/** A URL parameter of a material that takes one of a few values. */
export interface MaterialChoice {
  readonly param: string;
  readonly label: string;
  readonly choices: ReadonlyArray<{ readonly value: string; readonly label: string }>;
  readonly initial: string;
}

/** A material the page offers, whether or not it is loaded. */
export interface Material {
  /** The URL parameter that asks for it, holding the years it weathers. */
  readonly param: string;
  readonly label: string;
  /** The years it starts with when picked from the menu. */
  readonly initialYears: number;
  /** What else the menu offers to change. */
  readonly choices: readonly MaterialChoice[];
  /**
   * Weathers the material as the URL parameters ask, or returns null if they
   * don't ask for it. Each material documents its own parameters.
   */
  load(cache: Cache, flow: FlowView, params: URLSearchParams): Promise<MaterialView | null>;
}
