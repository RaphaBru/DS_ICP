#!/usr/bin/env bash
# Tests the Auction canister and its integration with the provenance backend:
# access rules, bid boundaries, soft close, concurrency, settlement, idempotency,
# partial failure, privacy and upgrades.
#
# Run from ICProvenance_code after `icp deploy`, scripts/link-canisters.sh and scripts/seed.sh
# (the seed registers names for user1..user3, which makes them eligible bidders).
# Takes about 3 minutes. It registers test artworks and stops/starts the backend once,
# so reinstall before a demo.
set -euo pipefail

pass() { echo "PASS: $1"; }
fail() { echo "FAIL: $1"; echo "  got: $2"; exit 1; }

# call <identity> <canister> <method> <args>
call() { local who=$1; shift; icp canister call "$@" --identity "$who" 2>&1 || true; }

# expect <description> <regex the output must match> <command...>
expect() {
  local desc=$1 want=$2; shift 2
  local out; out=$("$@" 2>&1) || true
  if echo "$out" | grep -qE "$want"; then pass "$desc"; else fail "$desc" "$out"; fi
}

# expect_not <description> <regex the output must NOT match> <command...>
expect_not() {
  local desc=$1 bad=$2; shift 2
  local out; out=$("$@" 2>&1) || true
  if echo "$out" | grep -qE "$bad"; then fail "$desc" "$out"; else pass "$desc"; fi
}

okid() { echo "$1" | grep -oE 'ok = [0-9_]+' | grep -oE '[0-9_]+$' | tr -d '_'; }
field() { call user1 auction getAuction "($1)" | grep -oE "$2 = [0-9_]+" | grep -oE '[0-9_]+$' | tr -d '_'; }
bidder_ids() { call user1 auction getBids "($1)" | grep -oE 'bidderId = "[0-9a-f]+"'; }

# Seconds from now until auction $1 ends, plus $2 (may be negative), never below 0
secs_to_end() {
  node -e 'const s = (BigInt(process.argv[1]) - BigInt(Date.now()) * 1000000n) / 1000000000n + BigInt(process.argv[2]);
           console.log(s > 0n ? s.toString() : "0")' "$(field "$1" endTime)" "$2"
}

NOW=$(node -e 'console.log((BigInt(Date.now()) * 1000000n).toString())')
new_artwork() {
  okid "$(call certifier backend registerArtwork "(\"$2\", \"Tester\", 2000, \"test-auction.sh\", principal \"$1\", $NOW)")"
}

# An identity with no registered name, so not an eligible bidder
icp identity principal --identity outsider >/dev/null 2>&1 || icp identity new outsider >/dev/null
U1=$(icp identity principal --identity user1)
U2=$(icp identity principal --identity user2)
U3=$(icp identity principal --identity user3)
TMP=$(mktemp -d)

ART1=$(new_artwork "$U1" "Auction test A1")
ART2=$(new_artwork "$U1" "Auction test A2")
ART3=$(new_artwork "$U1" "Auction test A3")
ART4=$(new_artwork "$U1" "Auction test A4")
ART5=$(new_artwork "$U1" "Auction test A5")
ART6=$(new_artwork "$U1" "Auction test A6")
[ -n "$ART6" ] && pass "registered test artworks $ART1..$ART6" || fail "register test artworks" "$ART6"

echo "--- Access and parameters"

expect "the anonymous principal cannot create an auction" "Log in to create" \
  call anonymous auction createAuction "($ART1, 100, 10, 60, 5)"
expect "a non-owner cannot auction an artwork" "Only the current owner" \
  call user2 auction createAuction "($ART1, 100, 10, 60, 5)"
expect "an unknown artwork cannot be auctioned" "not found" \
  call user1 auction createAuction "(999999, 100, 10, 60, 5)"
expect "duration 0 is rejected" "duration must be positive" \
  call user1 auction createAuction "($ART1, 100, 10, 0, 5)"
expect "minimum increment 0 is rejected" "increment must be positive" \
  call user1 auction createAuction "($ART1, 100, 0, 60, 5)"

for who in user1 certifier; do
  expect "$who cannot call backend.lock directly" "Only the auction canister" \
    call $who backend lock "($ART1, 0, principal \"$U1\")"
  expect "$who cannot call backend.unlock directly" "Only the auction canister" \
    call $who backend unlock "($ART1, 0)"
  expect "$who cannot call backend.transferByAuction directly" "Only the auction canister" \
    call $who backend transferByAuction "($ART1, 0, principal \"$U2\")"
done

expect "the backend cannot be linked twice" "already set" \
  icp canister call backend setAuctionCanister "(principal \"$U1\")"
expect "the auction canister cannot be configured twice" "already configured" \
  icp canister call auction configure "(principal \"$U1\")"

for method in "placeBid (999999, 100)" "cancelAuction (999999)" "settle (999999)"; do
  expect "${method%% *} on an unknown auction is rejected" "not found" \
    call user2 auction ${method%% *} "${method#* }"
done

echo "--- A1: bidding rules (60 s, reserve 100, increment 10, 5 s soft close)"

A1=$(okid "$(call user1 auction createAuction "($ART1, 100, 10, 60, 5)")")
[ -n "$A1" ] && pass "owner creates auction $A1" || fail "owner creates an auction" "$A1"

expect "a second auction on the same artwork is rejected" "already up for auction" \
  call user1 auction createAuction "($ART1, 100, 10, 60, 5)"
expect "the backend shows the lock" "opt" \
  call user1 backend getLock "($ART1)"
expect "certifyTransfer is blocked while the artwork is locked" "up for auction" \
  call certifier backend certifyTransfer "($ART1, principal \"$U2\", $NOW)"

expect "the seller cannot bid" "Sellers cannot bid" call user1 auction placeBid "($A1, 500)"
expect "the certifier cannot bid" "registered by the certifier" call certifier auction placeBid "($A1, 500)"
expect "an unnamed user cannot bid" "registered by the certifier" call outsider auction placeBid "($A1, 500)"
expect "the anonymous principal cannot bid" "Log in to bid" call anonymous auction placeBid "($A1, 500)"
expect "the certifier only can reveal bidders" "Only the certifier" call user1 auction revealBidders "($A1)"

expect "reserve - 1 is rejected" "Bid at least 100" call user2 auction placeBid "($A1, 99)"
END_BEFORE=$(field "$A1" endTime)
expect "a bid exactly at the reserve is accepted" "ok }" call user2 auction placeBid "($A1, 100)"
[ "$(field "$A1" endTime)" = "$END_BEFORE" ] && pass "a bid outside the soft-close window does not extend the end" \
  || fail "a bid outside the soft-close window does not extend the end" "$(field "$A1" endTime) vs $END_BEFORE"
expect "an equal bid is rejected" "Bid at least 110" call user3 auction placeBid "($A1, 100)"
expect "a bid below highest + increment is rejected" "Bid at least 110" call user3 auction placeBid "($A1, 109)"
expect "a bid exactly at highest + increment is accepted" "ok }" call user3 auction placeBid "($A1, 110)"
expect "a bidder can outbid themselves" "ok }" call user3 auction placeBid "($A1, 120)"

IDS=$(bidder_ids "$A1")
[ "$(echo "$IDS" | sed -n 2p)" = "$(echo "$IDS" | sed -n 3p)" ] && pass "a bidder keeps the same pseudonym within an auction" \
  || fail "a bidder keeps the same pseudonym within an auction" "$IDS"
[ "$(echo "$IDS" | sed -n 1p)" != "$(echo "$IDS" | sed -n 2p)" ] && pass "different bidders get different pseudonyms" \
  || fail "different bidders get different pseudonyms" "$IDS"
MINE=$(call user3 auction myBidderId "($A1)" | grep -oE '"[0-9a-f]+"')
expect "myBidderId matches the leader's pseudonym" "leaderId = opt $MINE" call user1 auction getAuction "($A1)"

for p in "$U2" "$U3"; do
  expect_not "getAuction does not expose a bidder principal" "$p" call user1 auction getAuction "($A1)"
  expect_not "getBids does not expose a bidder principal" "$p" call user1 auction getBids "($A1)"
  expect_not "listAuctions does not expose a bidder principal" "$p" call user1 auction listAuctions '()'
done
expect "the certifier can reveal bidders" "$U3" call certifier auction revealBidders "($A1)"

expect "cancelling an auction with bids is rejected" "with bids cannot be cancelled" call user1 auction cancelAuction "($A1)"
expect "a non-seller cannot cancel" "Only the seller" call user2 auction cancelAuction "($A1)"
expect "settle before the end changes nothing" "still running" call user2 auction settle "($A1)"

echo "--- A2/A3: concurrency (running while A1 continues)"

A2=$(okid "$(call user1 auction createAuction "($ART2, 50, 10, 120, 5)")")
call user2 auction placeBid "($A2, 50)" > "$TMP/b1" &
call user3 auction placeBid "($A2, 50)" > "$TMP/b2" &
wait
WINS=$(cat "$TMP/b1" "$TMP/b2" | grep -c "ok }" || true)
[ "$WINS" = 1 ] && pass "two parallel equal bids: exactly one wins" || fail "two parallel equal bids: exactly one wins" "$(cat "$TMP/b1" "$TMP/b2")"
expect "the bid log has exactly one bid" "bidCount = 1 " call user1 auction getAuction "($A2)"

call user1 auction createAuction "($ART3, 10, 1, 60, 0)" > "$TMP/c1" &
call user1 auction createAuction "($ART3, 10, 1, 60, 0)" > "$TMP/c2" &
wait
CREATED=$(cat "$TMP/c1" "$TMP/c2" | grep -c "ok = " || true)
[ "$CREATED" = 1 ] && pass "two parallel createAuction on one artwork: exactly one succeeds" \
  || fail "two parallel createAuction on one artwork: exactly one succeeds" "$(cat "$TMP/c1" "$TMP/c2")"
A3=$(okid "$(cat "$TMP/c1" "$TMP/c2")")
expect "cancel without bids succeeds" "ok }" call user1 auction cancelAuction "($A3)"
expect "cancel releases the backend lock" "null" call user1 backend getLock "($ART3)"
expect "a cancelled auction is shown as cancelled" "cancelled" call user1 auction getAuction "($A3)"
expect "a cancelled auction cannot be cancelled again" "Only an active auction" call user1 auction cancelAuction "($A3)"
A3B=$(okid "$(call user1 auction createAuction "($ART3, 10, 1, 60, 0)")")
[ -n "$A3B" ] && pass "the artwork can be auctioned again after a cancel" || fail "re-auction after cancel" "$A3B"
call user1 auction cancelAuction "($A3B)" >/dev/null

A2_ID=$(call user2 auction myBidderId "($A2)" | grep -oE '"[0-9a-f]+"')
A1_ID=$(call user2 auction myBidderId "($A1)" | grep -oE '"[0-9a-f]+"')
[ "$A1_ID" != "$A2_ID" ] && pass "one bidder has different pseudonyms in different auctions" \
  || fail "one bidder has different pseudonyms in different auctions" "$A1_ID / $A2_ID"

echo "--- A1: soft close and settlement"

sleep "$(secs_to_end "$A1" -3)"
END_BEFORE=$(field "$A1" endTime)
expect "a bid inside the soft-close window is accepted" "ok }" call user2 auction placeBid "($A1, 130)"
END_AFTER=$(field "$A1" endTime)
[ "$END_AFTER" -gt "$END_BEFORE" ] && pass "a late bid extends the end" || fail "a late bid extends the end" "$END_AFTER vs $END_BEFORE"
sleep "$(secs_to_end "$A1" -2)"
expect "a second late bid is accepted" "ok }" call user3 auction placeBid "($A1, 140)"
[ "$(field "$A1" endTime)" -gt "$END_AFTER" ] && pass "several late bids keep extending the end" \
  || fail "several late bids keep extending the end" "$(field "$A1" endTime) vs $END_AFTER"

sleep "$(secs_to_end "$A1" 4)"
expect "the timer settles the auction" "settled" call user1 auction getAuction "($A1)"
expect "a bid after the close is rejected" "has closed" call user2 auction placeBid "($A1, 1000)"
expect "the winner owns the artwork" "Auction test A1" call user3 backend getMyCollection '()'
expect_not "the seller no longer owns it" "Auction test A1" call user1 backend getMyCollection '()'
expect "the sale block is recorded by the platform (auction sales only)" "certifier = variant \{ platform \}" call user1 backend getArtwork "($ART1)"
expect "the lock is released" "null" call user1 backend getLock "($ART1)"
expect "the provenance chain verifies (2 blocks)" "ok = 2[^0-9_]" call user1 backend verifyChain "($ART1)"
expect "the bid log verifies (5 bids)" "ok = 5[^0-9_]" call user1 auction verifyBidLog "($A1)"
expect "settle after settlement is a no-op" "settled" call user2 auction settle "($A1)"
expect "settle twice still leaves exactly 2 blocks (idempotent)" "ok = 2[^0-9_]" call user1 backend verifyChain "($ART1)"
expect "the old seller cannot auction the artwork any more" "Only the current owner" \
  call user1 auction createAuction "($ART1, 100, 10, 60, 5)"
A1B=$(okid "$(call user3 auction createAuction "($ART1, 100, 10, 60, 5)")")
[ -n "$A1B" ] && pass "the new owner can auction it right away" || fail "the new owner can auction it right away" "$A1B"
call user3 auction cancelAuction "($A1B)" >/dev/null

echo "--- A4: an auction without bids"

A4=$(okid "$(call user1 auction createAuction "($ART4, 100, 10, 5, 0)")")
sleep "$(secs_to_end "$A4" 4)"
expect "an auction without bids ends unsold" "unsold" call user1 auction getAuction "($A4)"
expect "the lock is released after an unsold auction" "null" call user1 backend getLock "($ART4)"
expect "the certifier can transfer the artwork again" "ok = 1[^0-9_]" \
  call certifier backend certifyTransfer "($ART4, principal \"$U2\", $NOW)"

echo "--- A5: partial failure (backend stopped during settlement)"

A5=$(okid "$(call user1 auction createAuction "($ART5, 100, 10, 10, 0)")")
call user2 auction placeBid "($A5, 100)" >/dev/null
icp canister stop backend >/dev/null
sleep "$(secs_to_end "$A5" 3)"
expect "with the backend down the auction stays settling" "settling" call user1 auction getAuction "($A5)"
expect "settle by hand also stays settling" "settling" call user1 auction settle "($A5)"
expect "a bid during settlement is rejected" "has closed|unreachable" call user3 auction placeBid "($A5, 500)"
icp canister start backend >/dev/null
sleep 8
expect "the retry timer settles once the backend is back" "settled" call user1 auction getAuction "($A5)"
expect "exactly one sale block was written despite the retries" "ok = 2[^0-9_]" call user1 backend verifyChain "($ART5)"

echo "--- A6: upgrade while an auction is open"

A6=$(okid "$(call user1 auction createAuction "($ART6, 100, 10, 30, 0)")")
call user2 auction placeBid "($A6, 100)" >/dev/null
icp deploy auction >/dev/null
expect "the auction survives the upgrade" "bidCount = 1 " call user1 auction getAuction "($A6)"
sleep "$(secs_to_end "$A6" 5)"
expect "the timer set again by postupgrade settles it" "settled" call user1 auction getAuction "($A6)"
expect "the bid log still verifies" "ok = 1[^0-9_]" call user1 auction verifyBidLog "($A6)"

echo "All auction tests passed."
