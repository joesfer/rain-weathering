import type { Cache } from '../cache/readCache.ts';
import { colourScalars } from '../viewer/colourRamp.ts';
import type { SurfelAttribute } from '../viewer/surfelAttributes.ts';
import { rainQuantityNames as r } from './rainQuantities.ts';

/**
 * The page's attributes for sky visibility and for rain flux in each
 * precomputed wind direction, or none if the cache has no rain.
 */
export async function loadRainAttributes(cache: Cache): Promise<Array<[string, SurfelAttribute]>> {
  const rain = cache.manifest.rain;
  if (!rain || !cache.has(r.skyVisibility) || !cache.has(r.rainFlux)) return [];
  const [visibility, flux] = await Promise.all([
    cache.load(r.skyVisibility, 'float32'),
    cache.load(r.rainFlux, 'float32'),
  ]);
  const count = cache.manifest.surfelCount;
  const directions = rain.windAzimuthsDegrees.length;

  const attributes: Array<[string, SurfelAttribute]> = [
    ['skyVisibility', { label: 'Sky visibility', colours: () => colourScalars(visibility) }],
  ];
  if (cache.has(r.calmRainFlux)) {
    const calm = await cache.load(r.calmRainFlux, 'float32');
    attributes.push(['calmRainFlux', { label: 'Rain, no wind', colours: () => colourScalars(calm) }]);
  }
  rain.windAzimuthsDegrees.forEach((azimuth, k) => {
    attributes.push([`rainFlux${k}`, {
      label: `Rain, wind towards ${azimuth}°`,
      colours: () => {
        const values = new Float32Array(count);
        for (let i = 0; i < count; i++) values[i] = flux[directions * i + k];
        return colourScalars(values);
      },
    }]);
  });
  return attributes;
}
