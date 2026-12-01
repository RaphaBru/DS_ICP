Initial files and structure from the ICP Ninja tutorial
https://icp.ninja/editor?t=t0vL

## Running the ledger locally

Run everything from this folder (`ICProvenance_code`).

1. Create the demo identities once, or import the team's `.pem` files so everyone
   has the same principals:
   ```
   icp identity new certifier
   icp identity new user1
   icp identity new user2
   icp identity new user3
   ```
2. Deploy with your certifier as the backend's certifier:
   ```
   ./scripts/set-certifier.sh
   icp network start -d
   icp deploy
   ```
   If the deploy is refused because the stored data changed shape (for example after
   changing a type in `backend/main.mo`), wipe it and start fresh with
   `icp deploy --mode reinstall`, then seed again.
3. Add the demo artworks and check everything works:
   ```
   ./scripts/seed.sh
   ./test.sh
   ```
   `test.sh` adds one test artwork, so reinstall before a demo.

## How the ledger works

- Each artwork has a chain of ownership blocks. Every block stores the SHA-256 hash
  of the block before it, so changing history breaks the chain.
- Hash input (fields joined with `|`, in this order):
  `artworkId|index|owner|ownershipDate|timestamp|transferType|certifier|previousHash`.
  `frontend/src/verifyChain.js` builds the same string to check chains in the browser.
- `timestamp` is when a block was added; `ownershipDate` is when the owner actually
  acquired the artwork (a certifier can enter past dates). Both are nanoseconds since 1970.
- Only the certifier can call `registerArtwork` and `certifyTransfer`. Auction sales
  are recorded by `recordAuctionSale` inside the backend.
- Registered names are kept outside the blocks, because the chain is visible to everyone.
  Only the certifier can add them (`registerName`) and see them (`getArtworkWithNames`).
