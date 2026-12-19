/** Names of the cache quantities that sky visibility and rain flux are stored under. */
export const rainQuantityNames = {
  /** float32, 1 per surfel: the cosine-weighted fraction of the hemisphere that is open sky. */
  skyVisibility: 'skyVisibility',
  /** float32, one per wind direction per surfel, surfel after surfel: rain per unit area per unit intensity. */
  rainFlux: 'rainFlux',
  /** float32, 1 per surfel: rain per unit area per unit intensity when it falls straight down, with no wind. */
  calmRainFlux: 'calmRainFlux',
} as const;
