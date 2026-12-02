#!/usr/bin/env bash

# Configures the backend's certifier by writing the principal of the local
# "certifier" identity into icp.yaml.
# Run after setup-identities.sh and before deploying the canisters.
# Each team member uses their own local certifier identity.

set -euo pipefail
cd "$(dirname "$0")/.."

P=$(icp identity principal --identity certifier)
node -e '
  const fs = require("fs");
  const p = process.argv[1];
  const yaml = fs.readFileSync("icp.yaml", "utf8");
  fs.writeFileSync("icp.yaml", yaml.replace(/init_args: ".*"/, `init_args: "(principal \\"${p}\\")"`));
' "$P"

echo "icp.yaml now deploys the backend with certifier $P"
