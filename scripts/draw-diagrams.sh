#!/bin/sh
# Draws every diagram used by the README (and by the Obsidian method notes) as SVG.
#
#     npm run diagrams              # writes docs/diagrams/
#     sh scripts/draw-diagrams.sh <out_dir>
#
# Needs python3 with numpy and matplotlib. The surfel-graph diagrams run the real
# sampling and flow code on the cantilever scene first, so they track the code.
set -e
out="${1:-docs/diagrams}"
mkdir -p "$out"
data="$(mktemp -t diagram-data.XXXXXX).json"
corrosion="$(mktemp -t corrosion-data.XXXXXX).json"
trap 'rm -f "$data" "$corrosion"' EXIT
python3 scripts/draw-method-diagrams.py "$out"
npx tsx scripts/export-diagram-data.mts "$data"
python3 scripts/diagrams/surfel_graph.py "$data" "$out"
python3 scripts/diagrams/water_adds_up.py "$data" "$out"
python3 scripts/diagrams/hash_grid.py "$out"
python3 scripts/diagrams/mesh_sampling.py "$out"
npx tsx scripts/export-corrosion-data.mts "$corrosion"
python3 scripts/diagrams/corrosion_layers.py "$corrosion" "$out"
python3 scripts/diagrams/what_water_does.py "$out"
python3 scripts/diagrams/averaging.py "$out"
