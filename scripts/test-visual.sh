#!/usr/bin/env bash
# Esegue i test di regressione visiva nel container Docker ufficiale di Playwright.
#
# Perché Docker: il rendering (font, antialiasing, e in futuro WebGL via SwiftShader)
# dipende da sistema operativo e GPU. Generando e confrontando le immagini di riferimento
# sempre nello stesso container, i risultati sono identici sul Mac e in CI.
# Vedi docs/testing.md §3.
#
# Uso:
#   npm run test:visual                 # confronta con le immagini di riferimento
#   npm run test:visual:update          # rigenera le immagini di riferimento
set -euo pipefail

cd "$(dirname "$0")/.."

# La versione dell'immagine deve coincidere con quella di @playwright/test nel package.json,
# altrimenti il browser nel container non corrisponde alla libreria.
PW_VERSION="$(node -p "require('./package.json').devDependencies['@playwright/test']")"
IMAGE="mcr.microsoft.com/playwright:v${PW_VERSION}-noble"

# node_modules in un volume Docker separato: i pacchetti con binari nativi (es. il bundler
# Rolldown) sono diversi tra macOS e Linux e non devono sovrascrivere quelli del Mac.
docker run --rm --init --ipc=host \
  -v "$PWD":/work \
  -v palazzolo3d-node-modules:/work/node_modules \
  -w /work \
  -e PLAYWRIGHT_VISUAL=1 \
  -e CI="${CI:-}" \
  "$IMAGE" \
  bash -c "npm ci --no-audit --no-fund && npx astro build && npx playwright test --project=visual $*"
