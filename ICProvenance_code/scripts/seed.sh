#!/usr/bin/env bash
# Seeds the demo artworks from the mockups. Run from ICProvenance_code right
# after a fresh `icp deploy` (artwork IDs are assumed to start at 0).
# Needs the user1, user2, user3 and certifier identities to be imported.
set -euo pipefail

principal_of() { icp identity principal --identity "$1"; }

# Date (YYYY-MM-DD) -> nanoseconds since 1970, which is what the backend expects.
ns() { node -e 'console.log((BigInt(Date.parse(process.argv[1])) * 1000000n).toString())' "$1"; }

as_certifier() { icp canister call backend "$@" --identity certifier; }

U1=$(principal_of user1)
U2=$(principal_of user2)
U3=$(principal_of user3)

# 0: Water Lilies, two certified owners so the provenance pop-up has a history
as_certifier registerArtwork "(\"Water Lilies\", \"Claude Monet\", 1916, \"Oil on canvas\", principal \"$U2\", $(ns 1998-05-12))"
as_certifier certifyTransfer "(0, principal \"$U3\", $(ns 2012-06-24))"

# 1: The Starry Night
as_certifier registerArtwork "(\"The Starry Night\", \"Vincent van Gogh\", 1889, \"Oil on canvas\", principal \"$U2\", $(ns 2005-03-01))"

# 2: The Kiss
as_certifier registerArtwork "(\"The Kiss\", \"Gustav Klimt\", 1908, \"Oil and gold leaf on canvas\", principal \"$U3\", $(ns 2010-09-15))"

# 3 and 4: user1's collection
as_certifier registerArtwork "(\"Sunflowers\", \"Vincent van Gogh\", 1888, \"Oil on canvas\", principal \"$U1\", $(ns 2015-11-20))"
as_certifier registerArtwork "(\"The Great Wave\", \"Katsushika Hokusai\", 1831, \"Woodblock print\", principal \"$U1\", $(ns 2019-04-08))"

# Registered names, visible only to the certifier
as_certifier registerName "(principal \"$U1\", \"Alice Meier\")"
as_certifier registerName "(principal \"$U2\", \"Bruno Rossi\")"
as_certifier registerName "(principal \"$U3\", \"Chiara Bianchi\")"

echo "Seeded. Check a chain with: icp canister call backend verifyChain '(0)'"
