#!/usr/bin/env bash

# Links the provenance backend and the auction canister to each other.
# Run once after the first `icp deploy` (or after `icp deploy --mode reinstall`),
# with a controller identity (the default identity that deployed the canisters).
# Both calls succeed only once; a second run reports "already set", which is harmless.

set -euo pipefail
cd "$(dirname "$0")/.."

BACKEND=$(icp canister status backend -i)
AUCTION=$(icp canister status auction -i)

icp canister call backend setAuctionCanister "(principal \"$AUCTION\")"
icp canister call auction configure "(principal \"$BACKEND\")"

echo "Linked: backend $BACKEND <-> auction $AUCTION"
