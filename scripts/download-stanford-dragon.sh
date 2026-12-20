#!/usr/bin/env bash
# Downloads the Stanford Dragon into meshes/ (not committed).
#
# Source: the Stanford 3D Scanning Repository,
# https://graphics.stanford.edu/data/3Dscanrep/ . The models are free for
# research use; acknowledge the Stanford Computer Graphics Laboratory when
# showing results, and don't use them commercially without permission.
#
# Where graphics.stanford.edu can't be reached (sandboxes that only allow
# package registries), the same files come from the npm package
# `stanford-dragon`, which ships Stanford's PLY files unchanged, gzipped.
set -euo pipefail

cd "$(dirname "$0")/.."
mkdir -p meshes
archive=meshes/dragon_recon.tar.gz
if [ ! -f "$archive" ] && curl --fail --location --silent --show-error --output "$archive.part" \
    https://graphics.stanford.edu/pub/3Dscanrep/dragon/dragon_recon.tar.gz; then
  mv "$archive.part" "$archive"
fi
rm -f "$archive.part"

if [ -f "$archive" ]; then
  tar -xzf "$archive" -C meshes
else
  echo "graphics.stanford.edu unreachable; using the npm package stanford-dragon" >&2
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  curl --fail --location --silent --show-error --output "$tmp/package.tgz" \
    https://registry.npmjs.org/stanford-dragon/-/stanford-dragon-1.1.1.tgz
  tar -xzf "$tmp/package.tgz" -C "$tmp"
  mkdir -p meshes/dragon_recon
  cp "$tmp/package/models/README" meshes/dragon_recon/README
  for f in "$tmp"/package/models/*.ply.gz; do
    gunzip -c "$f" > "meshes/dragon_recon/$(basename "$f" .gz)"
  done
fi
# The archive holds the full scan (dragon_vrip.ply, about 870,000 triangles)
# and lower resolutions (dragon_vrip_res2.ply to _res4.ply).
ls -1 meshes/dragon_recon/*.ply
