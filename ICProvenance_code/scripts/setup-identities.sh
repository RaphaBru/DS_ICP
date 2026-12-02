#!/usr/bin/env bash

# Creates the four local demo identities for ICProvenance:
# one certifier and three regular users.
# Existing identities are preserved, so this script can be run repeatedly.
# Exports private keys for the local demo frontend.
# Run before set-certifier.sh and before deploying the canisters.

set -euo pipefail

# Navigate to the project root
cd "$(dirname "$0")/.."

# Create the frontend identities folder
mkdir -p frontend/public/identities

# Create demo identities if they do not already exist
for identity in certifier user1 user2 user3; do
    if icp identity principal --identity "$identity" >/dev/null 2>&1; then
        echo "Identity $identity already exists."
    else
        icp identity new "$identity"
    fi

    # Export the private key in the PEM format required by the frontend
    icp identity export "$identity" | openssl ec \
        -out "frontend/public/identities/$identity.pem"
done