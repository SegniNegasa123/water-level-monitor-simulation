#!/usr/bin/env bash
# Publish web/index.html to the gh-pages branch (served by GitHub Pages).
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp web/index.html "$tmp/index.html"
touch "$tmp/.nojekyll"
src=$(git rev-parse --short HEAD)
cd "$tmp"
git init -q -b gh-pages
git add index.html .nojekyll
git -c user.name="$(git -C "$OLDPWD" config user.name)" -c user.email="$(git -C "$OLDPWD" config user.email)" \
  commit -q -m "Publish simulator from $src"
git push -f "$(git -C "$OLDPWD" remote get-url origin)" gh-pages
