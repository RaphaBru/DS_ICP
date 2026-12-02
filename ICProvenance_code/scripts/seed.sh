#!/usr/bin/env bash

# Populates the backend with 20 demo artworks, fictional ownership histories
# and registered names for the three regular users.
# Uses the local identities prepared by setup-identities.sh.
# Run from ICProvenance_code after starting the network and deploying
# the canisters with the configured certifier.
# Only run on a fresh backend, as artwork IDs are assumed to start at 0.

set -euo pipefail

principal_of() { icp identity principal --identity "$1"; }

# Date (YYYY-MM-DD) -> nanoseconds since 1970, which is what the backend expects.
ns() { node -e 'console.log((BigInt(Date.parse(process.argv[1])) * 1000000n).toString())' "$1"; }

as_certifier() { icp canister call backend "$@" --identity certifier; }

U1=$(principal_of user1)
U2=$(principal_of user2)
U3=$(principal_of user3)

# User 1 - Alice Meier (IDs 0-6)

as_certifier registerArtwork "(\"Sunflowers\", \"Vincent van Gogh\", 1888, \"Oil on canvas\", principal \"$U1\", $(ns 2015-11-20))"
as_certifier registerArtwork "(\"The Great Wave\", \"Katsushika Hokusai\", 1831, \"Woodblock print\", principal \"$U1\", $(ns 2019-04-08))"
as_certifier registerArtwork "(\"Mona Lisa\", \"Leonardo da Vinci\", 1503, \"Oil on poplar panel\", principal \"$U1\", $(ns 2001-03-15))"
as_certifier registerArtwork "(\"Impression, Sunrise\", \"Claude Monet\", 1872, \"Oil on canvas\", principal \"$U1\", $(ns 2007-04-18))"
as_certifier registerArtwork "(\"The Birth of Venus\", \"Sandro Botticelli\", 1485, \"Tempera on canvas\", principal \"$U1\", $(ns 2012-05-21))"
as_certifier registerArtwork "(\"The Last Supper\", \"Leonardo da Vinci\", 1498, \"Mural painting\", principal \"$U1\", $(ns 2015-03-22))"
as_certifier registerArtwork "(\"The Swing\", \"Jean-Honore Fragonard\", 1767, \"Oil on canvas\", principal \"$U1\", $(ns 2018-04-25))"


# User 2 - Bruno Rossi (IDs 7-12)

as_certifier registerArtwork "(\"The Starry Night\", \"Vincent van Gogh\", 1889, \"Oil on canvas\", principal \"$U2\", $(ns 2005-03-01))"
as_certifier registerArtwork "(\"Guernica\", \"Pablo Picasso\", 1937, \"Oil on canvas\", principal \"$U2\", $(ns 2003-06-12))"
as_certifier registerArtwork "(\"Girl with a Pearl Earring\", \"Johannes Vermeer\", 1665, \"Oil on canvas\", principal \"$U2\", $(ns 2009-07-10))"
as_certifier registerArtwork "(\"The Night Watch\", \"Rembrandt\", 1642, \"Oil on canvas\", principal \"$U2\", $(ns 2013-08-09))"
as_certifier registerArtwork "(\"Les Demoiselles d'Avignon\", \"Pablo Picasso\", 1907, \"Oil on canvas\", principal \"$U2\", $(ns 2016-06-17))"
as_certifier registerArtwork "(\"The Garden of Earthly Delights\", \"Hieronymus Bosch\", 1500, \"Oil on oak panels\", principal \"$U2\", $(ns 2019-07-08))"


# User 3 - Chiara Bianchi (IDs 13-19)

# Water Lilies: originally owned by user2, transferred to user3
as_certifier registerArtwork "(\"Water Lilies\", \"Claude Monet\", 1916, \"Oil on canvas\", principal \"$U2\", $(ns 1998-05-12))"
as_certifier certifyTransfer "(13, principal \"$U3\", $(ns 2012-06-24))"

as_certifier registerArtwork "(\"The Kiss\", \"Gustav Klimt\", 1908, \"Oil and gold leaf on canvas\", principal \"$U3\", $(ns 2010-09-15))"
as_certifier registerArtwork "(\"The Persistence of Memory\", \"Salvador Dali\", 1931, \"Oil on canvas\", principal \"$U3\", $(ns 2005-09-20))"
as_certifier registerArtwork "(\"The Scream\", \"Edvard Munch\", 1893, \"Tempera and crayon on cardboard\", principal \"$U3\", $(ns 2011-02-14))"
as_certifier registerArtwork "(\"American Gothic\", \"Grant Wood\", 1930, \"Oil on beaverboard\", principal \"$U3\", $(ns 2014-11-16))"
as_certifier registerArtwork "(\"The Son of Man\", \"Rene Magritte\", 1964, \"Oil on canvas\", principal \"$U3\", $(ns 2017-09-12))"
as_certifier registerArtwork "(\"Wanderer above the Sea of Fog\", \"Caspar David Friedrich\", 1818, \"Oil on canvas\", principal \"$U3\", $(ns 2020-10-19))"

# Registered names, visible only to the certifier
as_certifier registerName "(principal \"$U1\", \"Alice Meier\")"
as_certifier registerName "(principal \"$U2\", \"Bruno Rossi\")"
as_certifier registerName "(principal \"$U3\", \"Chiara Bianchi\")"

echo "Seeded. Successfully registered 20 artworks. Check a chain with: icp canister call backend verifyChain '(0)'"
