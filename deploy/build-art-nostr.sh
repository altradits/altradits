#!/bin/sh
# Bundle the Nostr pieces art buyer questions need into art/vendor/nostr.js.
# Same pinned nostr-tools as the server (package.json). Rebuild after any
# version bump, then commit the bundle: art pages load no outside scripts.
set -eu
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
ROOT=$(CDPATH= cd -- "$HERE/.." && pwd)
VER=$(node -p "require('$ROOT/package.json').dependencies['nostr-tools']")
ESBUILD="$ROOT/yebente/node_modules/.bin/esbuild"
[ -x "$ESBUILD" ] || { echo "build-art-nostr: run npm ci in yebente/ first" >&2; exit 1; }
"$ESBUILD" "$ROOT/art/vendor/entry.js" --bundle --minify --format=iife --global-name=NostrArt \
  --banner:js="// nostr-tools $VER, bundled for art buyer questions" \
  --outfile="$ROOT/art/vendor/nostr.js" --log-level=warning
echo "art/vendor/nostr.js from nostr-tools $VER"
