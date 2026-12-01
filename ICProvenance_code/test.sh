#!/usr/bin/env bash
# Checks the ledger's access rules and chain verification.
# Run from ICProvenance_code after `icp deploy`. Needs the certifier, user1 and
# user2 identities. It adds one test artwork, so reinstall before a demo.
set -euo pipefail

pass() { echo "PASS: $1"; }
fail() { echo "FAIL: $1"; echo "  got: $2"; exit 1; }

# expect <description> <text the output must contain> <command...>
expect() {
  local desc=$1 want=$2
  shift 2
  local out
  out=$("$@" 2>&1) || true
  if echo "$out" | grep -q "$want"; then pass "$desc"; else fail "$desc" "$out"; fi
}

U1=$(icp identity principal --identity user1)
U2=$(icp identity principal --identity user2)
NOW=$(node -e 'console.log((BigInt(Date.now()) * 1000000n).toString())')

expect "certifier is recognised" "isCertifier = true" \
  icp canister call backend whoAmI '()' --identity certifier

expect "a regular user cannot register artworks" "Only the certifier can register" \
  icp canister call backend registerArtwork "(\"Test\", \"Tester\", 2000, \"\", principal \"$U1\", $NOW)" --identity user1

expect "the anonymous principal cannot own an artwork" "anonymous principal" \
  icp canister call backend registerArtwork "(\"Test\", \"Tester\", 2000, \"\", principal \"2vxsx-fae\", $NOW)" --identity certifier

out=$(icp canister call backend registerArtwork "(\"Test artwork\", \"Tester\", 2000, \"test.sh\", principal \"$U1\", $NOW)" --identity certifier)
ID=$(echo "$out" | grep -o 'ok = [0-9_]*' | grep -o '[0-9_]*$' | tr -d '_')
[ -n "$ID" ] && pass "certifier registers artwork $ID" || fail "certifier registers an artwork" "$out"

expect "a regular user cannot certify transfers" "Only the certifier can certify" \
  icp canister call backend certifyTransfer "($ID, principal \"$U2\", $NOW)" --identity user1

expect "certifier certifies a transfer to user2" "ok = 1" \
  icp canister call backend certifyTransfer "($ID, principal \"$U2\", $NOW)" --identity certifier

expect "chain verifies with 2 blocks" "ok = 2" \
  icp canister call backend verifyChain "($ID)"

expect "artwork shows up in user2's collection" "Test artwork" \
  icp canister call backend getMyCollection '()' --identity user2

# Registered names (a made-up collector, so the demo users' names stay untouched)
COLLECTOR="rrkah-fqaaa-aaaaa-aaaaq-cai"

expect "a regular user cannot register names" "Only the certifier can register names" \
  icp canister call backend registerName "(principal \"$COLLECTOR\", \"Test Collector\")" --identity user1

expect "certifier registers a name" "{ ok" \
  icp canister call backend registerName "(principal \"$COLLECTOR\", \"Test Collector\")" --identity certifier

expect "certifier certifies a transfer to the collector" "ok = 2" \
  icp canister call backend certifyTransfer "($ID, principal \"$COLLECTOR\", $NOW)" --identity certifier

expect "certifier sees the owner's registered name" "Test Collector" \
  icp canister call backend getArtworkWithNames "($ID)" --identity certifier

expect "a regular user cannot see registered names" "Only the certifier can see registered names" \
  icp canister call backend getArtworkWithNames "($ID)" --identity user1

expect "chain still verifies with 3 blocks" "ok = 3" \
  icp canister call backend verifyChain "($ID)"

echo "All tests passed."
