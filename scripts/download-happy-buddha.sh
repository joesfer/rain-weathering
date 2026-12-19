#!/usr/bin/env bash
# Downloads the Stanford Happy Buddha into meshes/ (not committed).
#
# Source: the Stanford 3D Scanning Repository,
# https://graphics.stanford.edu/data/3Dscanrep/ . The models are free for
# research use; acknowledge the Stanford Computer Graphics Laboratory when
# showing results, and don't use them commercially without permission.
set -euo pipefail

cd "$(dirname "$0")/.."
mkdir -p meshes
archive=meshes/happy_recon.tar.gz
if [ ! -f "$archive" ]; then
  curl --fail --location --output "$archive" \
    https://graphics.stanford.edu/pub/3Dscanrep/happy/happy_recon.tar.gz
fi
tar -xzf "$archive" -C meshes
# The archive holds the full scan (happy_vrip.ply, about a million triangles)
# and lower resolutions (happy_vrip_res2.ply to _res4.ply).
ls -1 meshes/happy_recon/*.ply
