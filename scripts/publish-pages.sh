#!/usr/bin/env bash
# Builds web/ for GitHub Pages (base path /parallax-reactive) and pushes the
# static export to the gh-pages branch. Same build as ci/github-workflows/pages.yml.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/web"
NEXT_PUBLIC_BASE_PATH=/parallax-reactive NEXT_PUBLIC_SITE_URL=https://akinbola247.github.io/parallax-reactive npx next build
touch out/.nojekyll
TMP="$(mktemp -d)"
cp -R out/. "$TMP/"
cd "$TMP"
git init -q -b gh-pages
git add -A
git -c user.name="$(git -C "$ROOT" config user.name)" -c user.email="$(git -C "$ROOT" config user.email)" \
  commit -q -m "Publish site from $(git -C "$ROOT" rev-parse --short HEAD)"
git push -q -f "$(git -C "$ROOT" remote get-url origin)" gh-pages:gh-pages
echo "published $(git -C "$ROOT" rev-parse --short HEAD) to gh-pages"
