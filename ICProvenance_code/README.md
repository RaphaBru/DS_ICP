Initial files and structure from the ICP Ninja tutorial:
[https://icp.ninja/editor?t=t0vL](https://icp.ninja/editor?t=t0vL)


## First-time installation

Before running ICProvenance for the first time, follow the installation
instructions in [ICP Project Notes.docx](ICP%20Project%20Notes.docx),
located in the root folder of this repository.

Once all required tools are installed, proceed with the local setup below.

## Running the ledger locally

Run everything from the project folder (`ICProvenance_code`).

### Quick setup (recommended)

To initialize the application for the first time, run:

```bash
./scripts/setup.sh
```

This script prepares the four demo identities, configures the certifier,
starts the local network, deploys the canisters and populates the backend
with demo data.

Only run this script on a fresh backend to avoid duplicate artworks.

### Manual setup

Alternatively, the individual setup steps can be executed separately:

1. Prepare the four local demo identities (one certifier and three regular users):
   ```bash
   ./scripts/setup-identities.sh
   ```
   Existing identities are preserved. Each team member uses their own local
   identities, so no private keys need to be shared.

   The script also generates four PEM files for the frontend's user selection
   page. These files are excluded from Git and intended for local demonstrations
   only.

2. Configure the backend's certifier, start the local network and deploy
   the canisters:
   ```bash
   ./scripts/set-certifier.sh
   icp network start -d
   icp deploy
   ```

3. Populate the backend with 20 demo artworks, fictional ownership histories
   and registered names for the three regular users:
   ```bash
   ./scripts/seed.sh
   ```
   Only run this script on a freshly initialized backend to avoid duplicate
   artworks and incorrect artwork IDs.

4. Optionally, run the backend tests:
   ```bash
   ./test.sh
   ```

### Restarting and stopping the local network

To restart an existing local network:

```bash
icp network start -d
```

To deploy updated code:

```bash
icp deploy
```

To stop the local network:

```bash
icp network stop
```

There is no need to run the full setup again if the existing deployment
and demo data are preserved.

## Frontend

Open http://frontend.local.localhost:8000/ after deploying (Chrome or Firefox; Safari
sometimes fails on `.localhost` subdomains). The frontend is plain JavaScript modules
built with Vite, with no framework:

| Page | Route | What it does |
|---|---|---|
| Collection | `#/` | All artworks, with search and an "at auction" filter |
| Artwork | `#/artwork/<id>` | Details, the provenance timeline, chain verification in the browser or on the canister, and an auction form for the owner |
| My works | `#/collection` | The signed-in user's artworks and their auctions |
| Auctions | `#/auctions` | Live and ended auctions, refreshed every few seconds |
| Auction | `#/auction/<id>` | Live price and countdown, bidding, withdraw and settle, the hash-chained bid log with verification, and bidder reveal for the certifier |
| Certifier desk | `#/certifier` | Register artworks, certify transfers, register names (certifier only) |

Code layout (`frontend/src`): `main.js` (router and top bar), `session.js` (demo identities and
canister connections, one shared agent per user), `identity.js` (a small secp256k1 identity for the
demo PEM files), `components.js` (cards, owner display, images), `ui.js` (templating and
formatting), `views/*.js` (one file per page), `styles.css`. Artwork images come from
`public/artworks.json`, matched by title and artist.

Performance notes: libraries are built into a separate `vendor` file, and `public/_headers` lets
browsers cache everything under `/assets` for a year (file names change with their content).
Polling pauses while the tab is hidden, and the auction page fetches the bid log only when the
bid count changes.

For hot reload while working on the frontend, run `npm run dev` in `frontend/` (needs the canisters deployed).

### Working on the frontend

Before committing, run `npm run format` in `frontend/` (Prettier; `npm run format:check` only
reports). Lines are wrapped at 110 characters. Prettier leaves the HTML inside ``html`...` ``
templates alone, so wrap long template lines by hand, preferably between attributes.

How a page is built. Every view in `views/` exports one function `(el, ...params)` that:

1. fetches what it needs through `session.backend` and `session.auction`,
2. writes the page with ``render(el, html`...`)``; `html` escapes every value, so pass user
   text straight in and use nested ``html`...` `` (or `raw()`) only for markup you wrote,
3. attaches event handlers, wrapping canister calls in `run(button, 'Saving…', fn)`, which
   disables the button and shows errors as toasts,
4. returns a cleanup function if it starts timers (use `every()` for polling: it pauses while
   the tab is hidden).

The larger pages (`artwork.js`, `auction.js`) follow the same order inside the file: the view
function, a `loadArtwork`/`refresh` function, (in `auction.js`) a `situation()` that turns the
state into named flags (`canBid`, `isSeller`, ...), small `…Html()` functions that each return one part of the page,
and `wire…()` functions that attach the handlers.

To add a page:

1. Create `src/views/mypage.js` exporting `async function myPageView(el, idParam)`.
2. Add a route to `ROUTES` in `src/main.js`, for example
   `[/^\/mypage\/(\d+)$/, myPageView, 'gallery']`. Each regex group is passed to the view as a
   parameter, and the last item is the top-bar section to highlight.
3. If it needs its own top-bar link, add it to the `links` list in `main.js`.
4. Reuse `components.js` (cards, `who()`, `emptyState()`) and the classes in `styles.css`
   (`page-head`, `panel`, `grid`, `btn`, `pill`) so it matches the other pages.

## User selection

The frontend provides a landing page with four selectable demo identities:
`user1`, `user2`, `user3` and `certifier`.

This is a simplified user selection mechanism for local demonstrations,
not a secure authentication system. The backend still enforces permissions
based on the caller's principal.

The demo private keys are accessible through the frontend. Do not deploy
this version publicly or use it with real identities.

## Resetting the demo data

If the stored data structure changes or a clean demo environment is needed,
reinstall the canisters and seed the backend again:

```bash
icp deploy --mode reinstall
./scripts/seed.sh
```

Reinstalling deletes the existing canister data.

Note that `test.sh` adds a test artwork, so reset the demo data before
the presentation if the tests have been executed.

## How the ledger works

- Each artwork has a chain of ownership blocks. Every block stores the SHA-256
  hash of the block before it, allowing changes to the chain to be detected.
- Hash input (fields joined with `|`, in this order):
  `artworkId|index|owner|ownershipDate|timestamp|transferType|certifier|previousHash`.
  `frontend/src/verifyChain.js` builds the same string to check chains in the browser.
- `timestamp` is when a block was added; `ownershipDate` is when the owner actually
  acquired the artwork (a certifier can enter past dates). Both are nanoseconds
  since 1970.
- Only the certifier can call `registerArtwork` and `certifyTransfer`. Auction sales
  are recorded by `recordAuctionSale` inside the backend.
- Registered names are kept outside the blocks, because the chain is visible to
  everyone. Only the certifier can add them (`registerName`) and see them
  (`getArtworkWithNames`).
