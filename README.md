# Weathering simulation: metal patina and forest stone

Ages a 3D model outdoors, year by year, from where rain lands on it and where the water runs. Two materials weather from the same rain, sky and water:

- **Metal patina**: bronze or copper that turns green where rain washes it, stays dark where it is sheltered, and gets pale tracks where water runs down. See [Metal patina](#metal-patina).
- **Forest stone**: stone in a damp forest that grows moss and lichen and loses its clean surface. See [Forest stone](#forest-stone).

![What water does to a surface](docs/diagrams/What%20water%20does.svg)

The project began as a test of one idea: that rain and running water alone explain the pattern of patina on a copper statue. They explain where the green and dark zones fall. To look like the bronze statue in Osaka it was compared with, the metal also needed water that runs in separate rivulets, soot, and metal that corrodes unevenly.

The surface is represented by **surfels**: points sampled evenly over the mesh, each standing for the patch of surface nearest to it. Water moves between neighbouring surfels, so the simulation never depends on the mesh's triangles or on a UV layout.

The work is split in two:

- **Precompute** (Node): everything that depends only on the mesh and the surfel spacing, written once to a cache folder.
- **Page** (browser): loads a cache, routes the water, weathers the chosen material and displays it.

## Running it

```sh
npm install
npm run precompute -- cantilever --spacing 0.05   # synthetic test scene
# optional: --seed <n> --visibility-rays <n> --rain-rays <n>
npm run dev                                         # then open the printed URL
npm test
```

`npm run dev` listens on all interfaces, so a phone on the same network can open the page. WebGPU only runs on secure pages, so serve it to a phone over HTTPS with Tailscale:

```sh
tailscale serve --bg 5173    # then open https://<machine>.<tailnet>.ts.net on the phone
tailscale serve reset        # stop serving
```

### The Happy Buddha

```sh
scripts/download-happy-buddha.sh
npm run precompute -- meshes/happy_recon/happy_vrip.ply --spacing 0.0005    # maps and forest stone
npm run precompute -- meshes/happy_recon/happy_vrip.ply --spacing 0.00025   # metal patina
```

The metal needs the finer cache: at the default height of 1.8 m, spacing 0.0005 puts surfels 4.5 mm apart, too coarse for rivulets 5 mm wide, so the tracks look speckled. Spacing 0.00025 puts them 2.25 mm apart: 548,000 surfels, which took 12 minutes to precompute on one cloud CPU core.

The Buddha comes from the [Stanford 3D Scanning Repository](https://graphics.stanford.edu/data/3Dscanrep/), free for research use with acknowledgement. It isn't committed.

### The Stanford dragon and the Utah teapot

```sh
scripts/download-stanford-dragon.sh
npm run precompute -- meshes/dragon_recon/dragon_vrip.ply --spacing 0.001
npm run precompute -- teapot --spacing 0.002
```

The dragon comes from the same repository and on the same terms. Where graphics.stanford.edu can't be reached, the script takes Stanford's files from the npm package `stanford-dragon`, which ships them unchanged. The teapot is built in code (`src/mesh/teapot.ts`), so it needs no download. Both are about 0.2 units across, like the Buddha, but the teapot is bulkier: at spacing 0.001 the dragon has 45,000 surfels and the teapot 133,000.

### Capturing frames without a GPU

Chrome renders WebGPU on the CPU through SwiftShader, so the viewer runs on a machine with no GPU:

```sh
npm run dev -- --port 4181 &
node scripts/capture-viewer-frame.mjs "http://127.0.0.1:4181/?cache=cantilever-s0.05&mode=field" frame.png
```

Headless Chrome can't put a WebGPU canvas into a screenshot, so the script presses the page's Save PNG and collects the download. It prints the page's status line and any console errors.

### Diagrams

`npm run diagrams` redraws every diagram in this README into `docs/diagrams/` as SVG. It needs python3 with numpy and matplotlib. The surfel-graph, flow-graph and water-adds-up diagrams run the real sampling and flow code on the cantilever first (`scripts/export-diagram-data.mts`), and the corrosion diagram runs the real corrosion rules (`scripts/export-corrosion-data.mts`), so regenerating them after a code change shows what the code now does. The scripts are `scripts/draw-method-diagrams.py` (hand-drawn geometry) and `scripts/diagrams/` (what water does, surfel graph, water adding up, averaging, hash grid, mesh sampling, corrosion layers). The Obsidian notes embed the same files, renamed with a "Copper Patina — " prefix, or "Weathering by Water — " for the three made for the write-up (what water does, water adds up, averaging hides the tracks).

### Figures for the write-up

`figures/` holds small live figures to embed in a web page, each an HTML page of its own. They run the simulation code from `src/`, in a worker where it takes long, and draw with WebGL 2, so they work in browsers without WebGPU.

```sh
npm run figures:dev      # then open the address it prints
npm run figures:build    # writes dist/figures/
```

- **Surfels** (`sampling.html`): dart throwing on the teapot, point by point, then the area each surfel stands for. The other setting shows as many purely random points.
- **Rain** (`rain.html`): the rain each surfel gathers as the wind turns, with some of the rays: blue where the way to the sky is clear, red up to what blocks it.
- **Flow** (`flow.html`): the sweep that adds water up, stopped anywhere by the slider. Links are as wide as the square root of their water.
- **Dips** (`dips.html`): a slab with two hollows that fill and spill, or that keep their water. The rising water is only for show: the simulation treats dips as full from the start.
- **Rivulets** (`rivulets.html`): a bronze teapot 25 cm tall over 100 years, with the water in separate rivulets or averaged. Drops follow the paths of the flow graph. The simulation itself has no moving water, so their speed means nothing. Add `?water=averaged` to start with averaged water.
- **Layers** (`layers.html`): oxide, green patina and soot over a century at three places that differ in water, drawn to scale. Copper carried in by water is left out.
- **Moss and lichen** (`moss.html`): a stone lantern 80 cm tall over 60 years, in half shade or damp.

The moving figures use the teapot and shapes made in code, because the terms of the Stanford scans rule out animating the Buddha. `figures/moss/stoneMesh.ts` and `figures/shared/surfelField.ts` repeat in GLSL what `src/viewer/stonePass.ts` and the viewer's surfel kernel do in WGSL, so a change to one needs the same change in the other.

Ray casting and sampling are too slow for a reader to wait for, so `scripts/bake-figure-scenes.mts` does those beforehand; the flow graph, the rivulets, the corrosion and the moss are worked out in the page. A push to `main` publishes the figures with GitHub Pages (`.github/workflows/figures.yml`), once Pages is set to build from GitHub Actions in the repository's settings.

## Test scenes

- **Cantilever** (`src/mesh/cantilever.ts`): a slab on a post above a plinth, and a thin plane inclined at 30°. Its geometry gives known answers that the tests check: the slab's top is exposed, its underside sheltered, drips from the underside land on the plinth, and water on the incline runs straight down.
- **Happy Buddha**: a real scan with robes and overhangs, for judging results by eye.
- **Stanford dragon**: a second scan, with scales, horns and a coiled body; thin parts and deep folds the Buddha lacks.
- **Utah teapot**: smooth Bezier patches with no scan noise, so any pattern on it comes from the method, not from dimples in a scan. The spout and handle pass through the body without being joined to it, as in the original.

## Surfels

`src/surfels/sampling.ts` reads one seeded stream of random candidate points twice, and never stores it. The stream holds 16 candidates per square spacing.

**Candidates.** Each candidate costs three uniform random numbers. The first picks a triangle with probability proportional to its area, by binary search in a table of running area sums (inverting the discrete CDF of areas). The other two pick a point uniformly inside that triangle with square-root-warped barycentric coordinates, and the normal is interpolated with the same weights. The running sums are float64: on the Buddha, float32 sums would leave 7% of the triangles with no chance of being picked. The candidates are uniform, which means constant density, not even spacing: like any independent random points they clump by chance.

![Choosing a triangle by inverting the CDF of areas](docs/diagrams/Mesh%20sampling%20%E2%80%94%20Triangle%20by%20area%20CDF.svg)

![The square-root warp: inverting the CDF of area from one vertex](docs/diagrams/Mesh%20sampling%20%E2%80%94%20Square-root%20warp.svg)

**Pass 1: dart throwing.** Each candidate is accepted unless an accepted surfel on the same side of the surface lies closer than the spacing. Every rejected candidate has a surfel within one spacing, so the surface is covered without gaps. Evenness comes from this pass, not from the candidates.

**Pass 2: areas.** The stream is replayed from the same seed and each candidate goes to its nearest same-side surfel. A surfel's area is its share of candidates times the mesh's area: a Monte Carlo estimate of its Voronoi cell on the surface.

![Surfel sampling](docs/diagrams/Surfel%20sampling.svg)

Two points are on the **same side** of the surface when their normals are within 60° of each other. Every distance test uses this rule, so a surfel on top of a thin part never interacts with one on its underside.

`src/surfels/neighbourGraph.ts` links each surfel to the same-side surfels within two spacings: about six or seven neighbours on a flat surface. A sparse hash grid (`src/surfels/spatialGrid.ts`) finds them in time linear in the number of surfels. Space is divided into cubes two spacings wide. A surfel goes in the cube with integer coordinates ⌊x/h⌋ per axis, for cube width h, and the three coordinates, offset to be non-negative, are packed as the digits of one exact integer key. Only cubes that hold a surfel are stored, in a `Map`: the surfels lie on a 2D shell inside a 3D box, so a dense grid would be mostly empty. Every surfel within two spacings of a point lies in its cube or one of the 26 around it, so a query scans that 3×3×3 block and tests distance and normals.

![Packing a cell into one key](docs/diagrams/Sparse%20hash%20grid%20%E2%80%94%20Cell%20to%20key.svg)

![Neighbour grid lookup](docs/diagrams/Neighbour%20grid%20lookup.svg)

![Neighbour edges and the same-side rule](docs/diagrams/Neighbour%20edges%20and%20the%20same-side%20rule.svg)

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
| `calmRainFlux` | float32 | 1 per surfel: rain falling straight down, with no wind |
| `dripLanding` | int32 | 1 per surfel: the surfel a drop falling straight down from it lands on; −1 where it leaves the mesh or the surfel faces up |

`manifest.json` records the mesh, spacing, seed, neighbour radius, surfel count, and each quantity's file, type, components and length. Its `rain` section records the wind directions and ray counts behind `skyVisibility` and `rainFlux`. Any other implementation of the precompute must write the same format; `src/cache/format.ts` is its definition.

## Flow

Water runs over the surfels along a **flow graph**. Patina never changes the shape, so the graph is built once per mesh and every rain event reuses it. It depends on the page's routing mode and drip threshold, so the page builds it from the cache (`src/flow/flowGraph.ts`); routing a rain event is `src/flow/routing.ts`.

The page starts from two sets of undirected links: the cached neighbour graph, and **crease links** found with the same two-spacing search but without the same-side rule (the two faces of a thin part are never linked). The flow graph keeps, for each surfel, only links to strictly lower surfels, and turns them into directed edges, each carrying a share of the surfel's water. The routing mode sets the shares: the diagram below compares two of the modes on the same surfels, **by slope** and **downhill**, both defined further down.

![Flow links across creases and thin parts](docs/diagrams/Flow%20links%20across%20creases%20and%20thin%20parts.svg)

![Directed flow graph](docs/diagrams/Directed%20flow%20graph.svg)

Water adds up on its way down: each surfel passes on its own rain plus whatever reached it from above. The surfels and links below come from the cantilever's incline, with the same rain on every surfel.

![Water adding up on a slope](docs/diagrams/Water%20adds%20up.svg)

Each surfel does one of three things with the water reaching it:

- **Drips**, when its normal points further below the horizontal than the drip threshold (45° by default): all its water falls onto its landing surfel, or off the mesh. The precompute finds the landing surfel for every surfel facing sideways or down (`src/flow/dripLanding.ts`): a ray cast straight down hits a triangle, and the drop lands on the nearest lower surfel on the side of that triangle facing the drop, searching two spacings around the hit. If none lies there, the drop has hit the inside of a closed solid and its water leaves the mesh.
- **Flows** to its neighbours with a strictly lower water surface on its own side of the surface (the water surface is the surfel's height except in a filled depression, below). Only those can take water, which keeps the graph free of cycles. The default, **downhill** routing, takes the surfel's downhill direction from its normal, the steepest descent in its tangent plane, and splits the water between the two of those neighbours either side of it, each in proportion to how close it lies to that direction in angle. This is D∞ (Tarboton 1997) with the surfel's neighbours in place of a grid's eight; Seibert and McGlynn (2007) adapt it to triangle facets. The other modes split by the slope to each neighbour, tan β_i: the drop over the horizontal distance, from positions as in terrain models. **By slope** routing is MFD-md (Qin et al. 2007): neighbour *i* gets a share proportional to (tan β_i)^p, with p = 1.1 + 8.9 · min(e, 1), where e is the steepest of the tan β_i. Water spreads as a sheet where the surface is gentle (p near 1.1, Freeman 1991) and gathers into threads where it is steep (p reaching 10 at 45°). **Multiple-direction** routing fixes p at 1.1, so water always spreads; **single-direction** routing sends it all to the steepest neighbour, so it always runs in threads. Qin's contour-length factor is left out: it comes from the eight directions of a grid, and surfel neighbourhoods have no fixed directions.
  - Why downhill is the default: on steep ground by-slope routing sends nearly all water to one neighbour, and paths over randomly placed surfels merge into threads with dry stripes between them. The stripes sit wherever the sampling put them: on a unit sphere under uniform rain, where the exact flow is even round every circle of latitude, the flow through sectors 4.3 spacings wide at 80° from the top varies by 38% (coefficient of variation) with by-slope routing, 59% with single-direction, 15% with multiple-direction and 13% with downhill, against 9% from the sampling of the rain alone, and the stripes of two sampling seeds don't correlate. Water from one point spreads 3.7 spacings by slope, 7.1 with multiple directions and 4.8 downhill by the time it has run 48 spacings, and drifts off its meridian by 0.8, 0.6 and 0.2 spacings (medians).
- **Crosses a crease**, when nothing on its own side is downhill, or when everything lower on its own side lies more than 60° off its downhill direction (`EDGE_CROSSING_MIN_ANGLE_DEGREES`): it flows, by slope, to lower surfels within two spacings on another side of the surface. Water wraps round a sharp convex edge, or runs from a wall onto the floor, where it meets the edge, instead of stopping. The 60° test matters at the foot of a wall: there the only lower surfels left on the wall lie beside the surfel along the edge, a few millimetres lower by sampling chance, and without the test water ran sideways along the edge into a few strips (on the cantilever plinth's front face, the water leaving through 0.1-wide strips of its bottom edge had a coefficient of variation of 1.44, and some strips got none; with it, 0.50). Water running alongside an edge always has a lower neighbour straight ahead, so it never leaks over the edge. The two faces of a thin part, normals more than 120° apart and each behind the other's surface, are never linked: water reaches the far face only round the edge.

![Downhill routing and rivulets](docs/diagrams/Downhill%20routing%20and%20rivulets.svg)

![Flow partition by slope](docs/diagrams/Flow%20partition%20by%20slope.svg)

![Drip landing](docs/diagrams/Drip%20landing.svg)

A surfel with nowhere lower to go at all is a **low point**. Facing sideways or down, nothing holds the water, so it **drips** from there, as water clinging round an edge falls from the edge's lowest point. Facing up, it lies at the bottom of a depression.

Water also **drips from a free edge**: the lip of a knife edge, a fin or a thin shell, where the surface ends across the water's path. A surfel counts as being at one when the opposite face of a thin part lies within two spacings, it slopes at least 5°, nothing across the edge is lower, and every lower surfel on its own side lies more than 60° off its downhill direction and is itself at the edge. Without this, the surfels along a lip, lower than each other only by sampling chance, carried its water sideways to wherever the edge ended: on a 40° wedge with end caps, all of it left from the two ends. The 5° minimum keeps a nearly level pond bottom beside a thin part from dripping, since its downhill direction comes from noise. Requiring the lower neighbours to be at the edge too keeps a gap in the sampling, where no neighbour happens to lie ahead, from making a surfel in the middle of a thin plate drip.

![Crease crossing and low points](docs/diagrams/Crease%20crossing%20and%20low%20points.svg)

**Depressions fill and spill** (priority-flood, Barnes et al. 2014). Water leaves the mesh only where it drips off, so the page floods back from those surfels, up through flow neighbours and drip landings, lowest water surface first. Each surfel gets the level its depression spills at, `fill`: its own height on open ground, higher inside a dip. Routing follows the drop in `fill` rather than in height, so water that reaches a dip passes on at the spill point instead of stopping, as in steady rain. Where `fill` is level, inside a full dip or on a level face, there is no slope to follow, so the water moves as a thin film. Its steady thickness $h$ under rain $R$ obeys $\nabla\cdot(h^3\nabla h)=-R$ (lubrication theory), a Poisson equation for $h^4$, zero where the level region drains away. The page solves it on the graph (conjugate gradients, about 2 ms on the Buddha) and sends each surfel's water down the potential: a sheet that spreads towards every way out and curves into corners, instead of single paths that merge into tendrils and leave dry divides along a square's diagonals. A full dip is a **pond**: one body of water, so every surfel in it reports the water passing through the whole pond, and the flow-lines view draws the edges inside it faintest. Only a part of the mesh from which no drip can be reached still pools. On the Buddha, the 74 dimples that used to hold 70% of uniform rain become ponds at most 0.4 spacings deep, and all the rain drips off the statue.

The **sweep order** is a topological order of the edges: the water surface never rises along an edge, and each edge leads to a lower water surface, or down the film's potential at the same one, so the graph has no cycles and one sweep routes a rain event, conserving water: the rain in equals the water pooled plus the water dripping off the mesh.

## Metal patina

With `patina=<years>` in the URL, the page ages the metal year by year from bare bronze and shows its colour (`src/patina/`). The quantity picker also gets the thickness of each layer.

- **Water runs in rivulets** (`rivulets.ts`). Each surfel sends all its water one way, so tracks form with dry metal between them. The tracks drift slowly over the years.
- **Four layers grow on each surfel**, in micrometres (`corrosion.ts`): brown oxide, which slows down as it thickens; green patina, which grows steadily where rain washes the metal; green left by water carrying copper from further up; and soot, which settles everywhere and is washed off.
- **Water carries copper** (`carry.ts`). Washed metal gives copper to the water, which leaves it where drops hang, water stands or a film dries.
- **The metal is uneven**: smooth noise makes some patches corrode faster than others.
- **Colour comes from the stack** (`layerColour.ts`): each layer is a translucent coating over the metal (Kubelka and Munk 1931, as used by Dorsey and Hanrahan 1996).

Rivulets matter because the effect of running water saturates, so the effect of the average water isn't the average of the effects. Averaged water would turn all of the metal the same middling green:

![Averaging hides the tracks](docs/diagrams/Averaging%20hides%20the%20tracks.svg)

![Corrosion layers over a century](docs/diagrams/Corrosion%20layers%20over%20a%20century.svg)

Oxide and green rates are set from measured century-old roofs. The soot rate, the patch size, how fast tracks drift and the layer colours are set by eye against one photo.

| Parameter | Meaning | Default |
|---|---|---|
| `height` | real height of the model, in metres | 1.8 |
| `width` | rivulet width, in metres | 0.005 |
| `wander` | largest angle a bump turns a rivulet, in degrees | 25 |
| `shift` | years for the tracks to become entirely different | 120 |
| `soot` | soot settling per year under an open sky, in µm | 0.12 |
| `uneven` | strength of the uneven metal; 0 turns it off | 0.85 |
| `seed` | picks different tracks | 1 |

Tracks need surfels at most half a rivulet width apart. At a height of 1.8 m, of the spacings suggested in [Running it](#running-it) only the Buddha at 0.00025 is fine enough; tracks on the others look speckled.

## Forest stone

With `stone=<years>` in the URL, the page shows the model as stone left standing in a damp forest, with moss, lichen and weathered stone between them (`src/stone/`). The reference is the stone figures at Otagi Nenbutsu-ji in Kyoto, carved from 1981 over about ten years.

- **Dampness drives everything** (`site.ts`): the share of the time each surfel is wet, from the water it keeps after a shower and how fast it dries, plus humid air and water rising from the ground. Stone soaks water sideways, so this uses the flow graph's average water, not the rivulets.
- **Lichen spreads as discs** (`lichen.ts`), each from a random start at its own speed, and the first to arrive keeps the ground. It is solved once, as a shortest path in years (Dijkstra 1959).
- **Moss grows as cushions or mats** (`moss.ts`) where stone is lit and faces up, as mats up to 4 mm thick or cushions up to 14 mm. Where the stone dries between showers it stays in joints and hollows, as round cushions that widen by about 1 mm a year. Where the stone stays damp it creeps up to 9 mm a year, grows together, and hangs down from the head and shoulders with a ragged edge. Clumps come loose and leave clean stone.
- **The stone weathers** (`forestStone.ts`): it loses grains, and a film of algae and dirt turns it grey-brown, green where it stays wettest and orange in shade beside moss. A pale powdery lichen spreads where little rain lands.
- **Moss raises the surface** (`viewer/stonePass.ts`). The mesh is drawn with its vertices pushed out by the moss. Noise finer than the surfels breaks up the edges and tilts the normals.

Lichen speeds follow measured crusts. The amounts, the dampness limits, the wearing of the stone and the colours are set by eye against photos of the figures. The stone's grain, 1 to 2 mm, is matched to a close-up of a figure with a coin on its shoulder, with the model set to 80 cm (`&height=0.8`). The size and number of the cushions follow photos of a brick garden wall in England, about 20 years old.

| Parameter | Meaning | Default |
|---|---|---|
| `shade` | `half` for half shade, `damp` for damp shade: slower drying, more moss; or `open` for an exposed garden wall in England: more frequent, wind-driven rain, and only the mosses that grow as cushions | `half` |
| `height` | real height of the model, in metres | 1.8 |
| `seed` | picks different colonies | 1 |

The other display modes show the thickness of the moss in place of the stone. Texture is looked up on the bare mesh, so it stretches down the sides of thick moss.

## The page

`index.html` with `src/viewer/main.ts` shows any per-surfel quantity as a continuous field over the original mesh, at screen resolution, drawn with WebGPU (raw WGSL; three.js supplies only the camera maths and orbit controls). The simulation's resolution is the surfel spacing; the display adds no second limit from the mesh's tessellation.

### Display modes

- **Field** (default): the quantity as a continuous field over the mesh, described below.
- **Surfels**: the surfels themselves over the mesh in grey, each a flat disc facing along its normal with the surfel's area (radius √(area/π)), coloured by value. Discs are instanced quads cut to a hard-edged circle in the fragment shader, so the sampling pattern shows (`surfelDiscs.ts`).
- **Debug**, one view at a time:
  - **Points**: each surfel as a dot of fixed size on screen.
  - **Vertex transfer**: the Field kernel evaluated at the mesh's vertices on the CPU, coloured there and drawn as vertex colours (`debugViews.ts`). It shares no code with the GPU pass beyond the kernel's definition, so it cross-checks it; where the mesh is finer than the surfels the two should look the same.
  - **Flow lines**: every edge of the current flow graph as a segment from a surfel to its downstream neighbour, with opacity on a log scale (four decades) of the water it carries; drip edges in orange.
  - **Holes**: the Field greyed out, with pixels that no surfel reaches in magenta.

WebGPU needs a secure context: localhost, or HTTPS through `tailscale serve` from a phone. On iPhone it needs iOS 26 with WebGPU on in Safari. The page says so if `navigator.gpu` is missing, and names the limit if a buffer would exceed the GPU's `maxStorageBufferBindingSize` or `maxBufferSize`; open a coarser cache then.

### Quantities

Each attribute (`src/viewer/surfelAttributes.ts`, `src/rain/rainAttributes.ts`, `src/flow/flowView.ts`) gives its per-surfel values and a colour mapping (`src/viewer/colourMapping.ts`): viridis over the value range for scalars, log-viridis over six decades for accumulated flow, x, y, z as red, green, blue for normals, and fixed colours for the drip-point categories. Values are interpolated first and mapped to colour afterwards, on the GPU by the same mapping in WGSL (`colourMappingShader.ts`).

A **material** (metal patina, forest stone) is a function from the same inputs (`src/weathering/weatheringInputs.ts`: surfels, flow graph, sky visibility, rain) to values per surfel. The page knows it only as a `MaterialView` (`src/viewer/materialView.ts`): the quantities it adds to the picker, how to weather it again after a flow change, and, where it needs them, its own water for the flow lines and its own surface pass. To add one, export a `Material` (its URL parameter, menu entries and loader) and list it in `MATERIALS` in `src/viewer/main.ts`.

### The field

At a surface point x with normal n the field is

f(x) = Σ w(|x − sᵢ|) aᵢ / Σ w(|x − sᵢ|)

over the surfels sᵢ within the kernel radius R that are on the same side of the surface as n (the same rule as the neighbour graph), with the Wendland kernel w(r) = (1 − r/R)⁴ (4r/R + 1). R defaults to two spacings. A normalised kernel sum reproduces a constant field exactly and a linear one to within a fraction of a spacing of position. Categorical quantities (drip points) can't be blended, so they take the nearest same-side surfel's value instead: each surfel's patch of surface shows its category.

`src/viewer/fieldKernel.ts` evaluates it on the CPU, as the reference. `src/viewer/surfelKernelShader.ts` holds the same sum in WGSL, once for every pass that needs it.

**Lookup grid** (`lookupGrid.ts`): a dense grid over the surfels' bounding box, with cells R wide, so every surfel within R of a point lies in its cell or one of the 26 around it. The surfels are counting-sorted by cell, with one offset per cell (cell c holds sorted surfels `cellStart[c]` to `cellStart[c + 1]`), and positions, normals and values are reordered to match. It is built on load and again only when R changes; changing the quantity uploads only the values. The page refuses a grid whose offsets would exceed 100 MB.

![Field lookup](docs/diagrams/Field%20lookup.svg)

**Rendering** takes two passes:

1. `gbufferPass.ts` draws the mesh into a G-buffer: reversed float depth, and the interpolated vertex normal in 10 bits a component.
2. `fieldPass.ts` runs once per pixel over the screen: it rebuilds the pixel's world position from its depth and the inverse view-projection, finds its grid cell, and sums the surfels in the 27 cells around it (three rows of three cells per plane, each row one contiguous range). The value is mapped to colour and shaded with Lambert plus ambient from a light that follows the camera. A pixel with no surfel in reach shows magenta: a hole in the sampling.

Evaluating the field in the mesh's own fragment shader would repeat the lookup for every hidden layer; the separate pass does it once per visible pixel. The page redraws only when the camera moves, the window resizes, or a value or parameter changes, and skips the G-buffer pass when only values changed. Surfels and points write their depth into the G-buffer's, so in those modes every redraw renders it afresh. The surfel buffers in grid order (`surfelBuffers.ts`) are shared by the Field pass and the discs.

### Controls

One bar along the bottom holds the Field / Surfels / Debug toggle, the quantity picker and a **More** button that opens the panel: the material with its years and settings (only the chosen material runs, and the last picture stays up until the new one is ready), the debug view (choosing one switches to Debug), kernel radius (one to four spacings), the Flow controls (routing mode and drip threshold, which rebuild the flow graph and reroute the rain), fixed views (front, side, three-quarter from above), the cache, and **Save PNG**, which saves the frame with a caption naming the quantity, its colour range and the parameters. The panel also shows the last redraw's time. Drag to orbit, pinch or scroll to zoom, and two-finger drag or right-drag to pan.

URL parameters: `cache` (a folder name from `index.json`), `attribute` (the quantity), `mode` (`field`, `surfels` or `debug`), `debug` (`points`, `vertexTransfer`, `flowLines` or `holes`), `radius` (the kernel radius in spacings), `view` (`front`, `side` or `threeQuarter`), `routing` (`downhill`, `adaptive`, `multiple` or `single`) and `sky` (`overcast` or `forest`, a backdrop of grey cloud or misty trees that doesn't light the model). `patina=60` adds 60 years of patina, with its own settings (see [Metal patina](#metal-patina)). `stone=40` shows 40 years as stone in a forest (see [Forest stone](#forest-stone)).

## Rays

`src/rays/rayCaster.ts` is the only module that casts rays: a bounding volume hierarchy from three-mesh-bvh, on the CPU, counting triangles from both sides. Rays from a surfel start 0.01 spacings off the surface along its normal, so they can't hit the surfel's own triangle. An Embree-based precompute would replace this module and nothing else.

On a million-triangle mesh it casts about 250,000 incoherent rays a second on one cloud CPU core.

## Sky visibility and rain

`src/rain/` gathers both from the surfels: each ray starts at a surfel, 0.01 spacings off the surface, and asks whether the way out to the sky is clear. Every surfel is evaluated directly, however small or steep. Splash isn't modelled.

**Sky visibility** is the sky view factor: the cosine-weighted fraction of the hemisphere about the surfel's normal that is open sky. Directions below the horizon look at the ground and never count. An open horizontal surface scores 1, an open vertical wall 0.5, a downward-facing surface 0. Drying speed depends on it. 16 rays per surfel by default, set with `--visibility-rays`.

![Sky visibility rays](docs/diagrams/Sky%20visibility%20rays.svg)

**Rain flux** is the rain per unit area for each of 16 wind directions, per unit of rain intensity measured across the rain. Wind direction *k* blows towards azimuth *k* × 22.5°, measured in the horizontal plane from +x towards +z, and tilts the falling rain 30° from vertical towards it. A surfel with normal *n* receives max(0, −*d*·*n*) from rain falling along *d* if the ray from it along −*d* escapes, averaged over 32 directions *d* in a 10° cone that models the rain's spread. **Calm rain** is the same quantity for rain falling straight down with no wind, gathered separately because no blend of tilted directions reproduces it: a deep vertical recess stays dry under every tilt.

![Rain gathering rays](docs/diagrams/Rain%20gathering%20rays.svg)

`src/rain/windDirections.ts` makes a rain event with any wind direction from the two nearest precomputed ones, weighted by angular distance.

Direction sets are stratified (Hammersley points, shifted per surfel by a seeded random offset), so they cover each hemisphere or cone evenly without every surfel sharing the same directions. Rain uses 32 rays per surfel per wind direction by default, set with `--rain-rays`. Both counts are recorded in the manifest's `rain` section. Directions that can't reach the sky (below the horizon, or rain arriving behind the surface) are never cast, which leaves about 260 rays per surfel with the defaults: some five minutes for 300,000 surfels at 250,000 rays a second.

## Licence

The code is under the [MIT licence](LICENSE). The Stanford models are not part of the repository and keep [their own terms](https://graphics.stanford.edu/data/3Dscanrep/).
