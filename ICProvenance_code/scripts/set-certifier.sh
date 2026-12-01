#!/usr/bin/env bash
# Writes your local "certifier" identity's principal into icp.yaml, so the
# backend is deployed with it as the certifier. Run once from ICProvenance_code.
# If the team shares the same certifier.pem, everyone gets the same principal.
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
