/**
 * A baked scene as JSON, with each array in base64. Hosts compress JSON on
 * the way out but not unknown binary files, so this is no larger to download.
 */
export interface FigureScene {
  readonly spacing: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly areas: Float32Array;
  /** Rain landing per unit area, as a share of the rain on open level ground. */
  readonly landedRain: Float32Array;
  readonly skyVisibility: Float32Array;
  /** Surfel that water dripping from each surfel lands on, or -1. */
  readonly dripLanding: Int32Array;
  /** Rain landing per unit area with no wind, and from each wind direction, surfel after surfel. */
  readonly calmRain?: Float32Array;
  readonly windRain?: Float32Array;
}

/** Directions and shares are kept to 1 part in 32767, which halves their size. */
const SHORT = 32767;

export function encodeScene(scene: FigureScene): string {
  const short = (values: Float32Array) => toBase64(Int16Array.from(values, (v) => Math.round(Math.max(-1, Math.min(1, v)) * SHORT)));
  return JSON.stringify({
    spacing: scene.spacing,
    positions: toBase64(scene.positions),
    normals: short(scene.normals),
    areas: toBase64(scene.areas),
    landedRain: toBase64(scene.landedRain),
    skyVisibility: short(scene.skyVisibility),
    dripLanding: toBase64(scene.dripLanding),
    ...(scene.calmRain && scene.windRain ? { calmRain: short(scene.calmRain), windRain: short(scene.windRain) } : {}),
  });
}

export function decodeScene(text: string): FigureScene {
  const json = JSON.parse(text);
  const short = (name: string) => Float32Array.from(new Int16Array(fromBase64(json[name])), (v) => v / SHORT);
  return {
    spacing: json.spacing,
    positions: new Float32Array(fromBase64(json.positions)),
    normals: short('normals'),
    areas: new Float32Array(fromBase64(json.areas)),
    landedRain: new Float32Array(fromBase64(json.landedRain)),
    skyVisibility: short('skyVisibility'),
    dripLanding: new Int32Array(fromBase64(json.dripLanding)),
    ...(json.windRain ? { calmRain: short('calmRain'), windRain: short('windRain') } : {}),
  };
}

function toBase64(array: ArrayBufferView): string {
  const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

function fromBase64(text: string): ArrayBuffer {
  const chars = atob(text);
  const bytes = new Uint8Array(chars.length);
  for (let i = 0; i < chars.length; i++) bytes[i] = chars.charCodeAt(i);
  return bytes.buffer;
}

export async function loadScene(url: string): Promise<FigureScene> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`the model did not load (${response.status})`);
  return decodeScene(await response.text());
}
