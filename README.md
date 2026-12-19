# Copper patina simulation

A prototype that tests whether rain delivery and surface water flow alone reproduce the pattern of patina on an outdoor copper statue: green where rain washes the surface, dark where it is sheltered, streaks where runoff collects.

The surface is represented by **surfels**: points sampled evenly over the mesh, each standing for the patch of surface nearest to it. Water moves between neighbouring surfels, so the simulation never depends on the mesh's triangles or on a UV layout.

The work is split in two:

- **Precompute** (Node): everything that depends only on the mesh and the surfel spacing, written once to a cache folder.
- **Page** (browser): loads a cache and displays it.

## Running it

```sh
npm install
npm run precompute -- cantilever --spacing 0.05   # synthetic test scene
npm run dev                                         # then open the printed URL
npm test
```

`npm run dev` listens on all interfaces, so a phone on the same network can open the page.

### The Happy Buddha

```sh
scripts/download-happy-buddha.sh
npm run precompute -- meshes/happy_recon/happy_vrip.ply --spacing 0.0005
```

The Buddha comes from the [Stanford 3D Scanning Repository](https://graphics.stanford.edu/data/3Dscanrep/), free for research use with acknowledgement. It isn't committed.

## Test scenes

- **Cantilever** (`src/mesh/cantilever.ts`): a slab on a post above a plinth, and a thin plane inclined at 30°. Its geometry gives known answers that the tests check: the slab's top is exposed, its underside sheltered, drips from the underside land on the plinth, and water on the incline runs straight down.
- **Happy Buddha**: a real scan with robes and overhangs, for judging results by eye.

## Surfels

`src/surfels/sampling.ts` spreads dense random candidates over the surface by area and accepts each unless an accepted surfel on the same side of the surface lies closer than the spacing. Every rejected candidate has a surfel within one spacing, so the surface is covered without gaps. A surfel's area is the share of candidates nearest to it.

Two points are on the **same side** of the surface when their normals are within 60° of each other. Every distance test uses this rule, so a surfel on top of a thin part never interacts with one on its underside.

`src/surfels/neighbourGraph.ts` links each surfel to the same-side surfels within two spacings: about six or seven neighbours on a flat surface.

## The cache

`npm run precompute -- <mesh> --spacing <s>` writes `public/cache/<mesh>-s<spacing>/` and lists every cache in `public/cache/index.json`. A cache folder holds `manifest.json` and one raw little-endian typed-array file per quantity:

| Quantity | Type | Per element |
|---|---|---|
| `meshPositions`, `meshNormals` | float32 | 3 per vertex |
| `meshIndices` | uint32 | 3 per triangle |
| `surfelPositions`, `surfelNormals` | float32 | 3 per surfel |
| `surfelAreas` | float32 | 1 per surfel |
| `neighbourOffsets` | uint32 | surfel count + 1 |
| `neighbourIndices` | uint32 | surfel *i*'s neighbours are entries `neighbourOffsets[i]` to `neighbourOffsets[i + 1]` |
| `skyVisibility` | float32 | 1 per surfel |
| `rainFlux` | float32 | 16 per surfel, one per wind direction |

`manifest.json` records the mesh, spacing, seed, neighbour radius, surfel count, and each quantity's file, type, components and length. Its `rain` section records the wind directions and ray counts behind `skyVisibility` and `rainFlux`. Any other implementation of the precompute must write the same format; `src/cache/format.ts` is its definition.

## The page

`index.html` with `src/viewer/main.ts` draws a cache's surfels as points over the mesh, coloured by normal, area, neighbour count, height, sky visibility, or rain flux for one wind direction. URL parameters: `cache` (a folder name from `index.json`) and `attribute`.

## Rays

`src/rays/rayCaster.ts` is the only module that casts rays: a bounding volume hierarchy from three-mesh-bvh, on the CPU, counting triangles from both sides. Rays from a surfel start 0.01 spacings off the surface along its normal, so they can't hit the surfel's own triangle. An Embree-based precompute would replace this module and nothing else.

On a million-triangle mesh it casts about 250,000 incoherent rays a second on one cloud CPU core.

## Sky visibility and rain

`src/rain/` gathers both from the surfels: each ray starts at a surfel, 0.01 spacings off the surface, and asks whether the way out to the sky is clear. Every surfel is evaluated directly, however small or steep. Splash isn't modelled.

**Sky visibility** is the sky view factor: the cosine-weighted fraction of the hemisphere about the surfel's normal that is open sky. Directions below the horizon look at the ground and never count. An open horizontal surface scores 1, an open vertical wall 0.5, a downward-facing surface 0. Drying speed depends on it. 64 rays per surfel.

**Rain flux** is the rain per unit area for each of 16 wind directions, per unit of rain intensity measured across the rain. Wind direction *k* blows towards azimuth *k* × 22.5°, measured in the horizontal plane from +x towards +z, and tilts the falling rain 30° from vertical towards it. A surfel with normal *n* receives max(0, −*d*·*n*) from rain falling along *d* if the ray from it along −*d* escapes, averaged over 32 directions *d* in a 10° cone that models the rain's spread.

`src/rain/windDirections.ts` makes a rain event with any wind direction from the two nearest precomputed ones, weighted by angular distance.

Direction sets are stratified (Hammersley points, shifted per surfel by a seeded random offset), so they cover each hemisphere or cone evenly without every surfel sharing the same directions. Directions that can't reach the sky (below the horizon, or rain arriving behind the surface) are never cast, which leaves about 290 rays per surfel: some six minutes for 300,000 surfels at 250,000 rays a second.
