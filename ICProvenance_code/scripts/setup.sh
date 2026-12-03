#!/usr/bin/env bash

# Initialize ICProvenance on a fresh local network.
# Only run on a fresh backend to avoid duplicate demo artworks.

set -euo pipefail

cd "$(dirname "$0")/.."

./scripts/setup-identities.sh
./scripts/set-certifier.sh
icp network start -d
icp deploy
./scripts/link-canisters.sh
./scripts/seed.sh