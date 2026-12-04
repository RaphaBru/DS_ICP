# Auction API

Reference for anyone (human or agent) building on the Auction canister: the frontend, and the backend's side of the integration.
Source of truth: `auction/auction.did` (Candid) and `auction/main.mo`.

## Setup

```bash
icp network start -d
icp deploy
./scripts/link-canisters.sh   # once per fresh install; setup.sh already runs it
./scripts/seed.sh             # demo artworks + names (names make users eligible bidders)
./test-auction.sh             # optional, ~3 min
```

The frontend uses this API in `frontend/src/views/auction.js` and `auctions.js`.

## Rules in one paragraph

English ascending auction with a reserve and a soft close. Only the artwork's current owner can start one, and an artwork can be in at most one open auction. A bid is valid if the auction is `active`, the canister clock is before `endTime`, the caller is not the seller, and `amount >= reserve` (first bid) or `amount >= highestBid + minIncrement`. A bid placed less than `extension` before `endTime` moves `endTime` to `now + extension`. Only users the certifier has registered a name for may bid (not the certifier, not the anonymous principal). Amounts are whole CHF; no money moves. When time is up, a timer settles the auction: the winner becomes the owner in the provenance chain.

## Units and types

| Thing | Unit / shape |
|---|---|
| Amounts (`reserve`, `minIncrement`, `amount`, `highestBid`) | whole CHF, `nat` |
| Times (`startTime`, `endTime`, `timestamp`) | nanoseconds since 1970, `int` |
| `extension` in `AuctionView` | nanoseconds |
| `durationSec`, `extensionSec` in `createAuction` | seconds |
| Bidder identity in public data | `bidderId` / `leaderId`: 64-char hex pseudonym, unique per bidder per auction |

```candid
type State = variant { active; settling; settled; unsold; cancelled };

type AuctionView = record {
  id : nat; artworkId : nat; seller : principal;
  reserve : nat; minIncrement : nat; extension : int;
  startTime : int; endTime : int;
  highestBid : opt nat; leaderId : opt text; bidCount : nat;
  bidLogHead : text;          // hash of the last bid, "GENESIS" if none
  state : State;
  blockIndex : opt nat;       // provenance block created by the sale, once settled
};

type Bid = record { index : nat; bidderId : text; amount : nat; timestamp : int; previousHash : text; hash : text };
```

### States

| State | Meaning | Next |
|---|---|---|
| `active` | Accepting bids until `endTime` | `settling`, `unsold`, `cancelled` |
| `settling` | Time is up, transferring ownership; retried every 5 s if the backend is unreachable | `settled` |
| `settled` | Winner owns the artwork; `blockIndex` is set | final |
| `unsold` | Ended with no bids; artwork unlocked | final |
| `cancelled` | Seller cancelled before any bid; artwork unlocked | final |

## Methods

Update calls take about 1–2 s, queries about 0.2 s. All errors are `#err(text)` with a human-readable message you can show as is.

| Method | Kind | Caller | Returns | Errors (text contains) |
|---|---|---|---|---|
| `createAuction(artworkId, reserve, minIncrement, durationSec, extensionSec)` | update | current owner of the artwork | `#ok(auctionId)` | `Log in to create`, `duration must be positive`, `increment must be positive`, `already up for auction`, `Only the current owner`, `not found` |
| `placeBid(auctionId, amount)` | update | registered user, not seller | `#ok` | `Log in to bid`, `not found`, `registered by the certifier`, `has closed`, `Sellers cannot bid`, `Bid at least N CHF`, `unreachable` (retry) |
| `cancelAuction(auctionId)` | update | seller, no bids yet | `#ok` | `not found`, `Only the seller`, `Only an active auction`, `with bids cannot be cancelled` |
| `settle(auctionId)` | update | anyone | `#ok(state)` after trying to settle | `not found`, `still running` |
| `getAuction(auctionId)` | query | anyone | `opt AuctionView` | |
| `listAuctions()` | query | anyone | `vec AuctionView`, all states | |
| `getBids(auctionId)` | query | anyone | `vec Bid`, oldest first | |
| `myBidderId(auctionId)` | query | logged-in user | `opt text`: the caller's own pseudonym | |
| `verifyBidLog(auctionId)` | query | anyone | `#ok(number of bids)` | `not found`, `Bid N: …` (which bid is broken) |
| `revealBidders(auctionId)` | query | certifier | `#ok(vec (pseudonym, principal))` | `Only the certifier` |
| `configure(backendId)` | update | controller, once | `#ok` | used only by `link-canisters.sh` |

Notes:
- You never need to call `settle`: the canister settles on its own when time is up. It is there for a "Settle now" button or to push a stuck auction.
- There is no push or subscription. Poll `getAuction` (every 2 s is fine) while a page shows a running auction.
- Show the countdown from `endTime`, but treat the canister as the judge: a bid can still be rejected with `has closed`, and `endTime` can move later.
- Show "You are leading" by comparing `myBidderId(id)` with `leaderId`.
- `listAuctions` returns finished auctions too; filter by `state`.

## Frontend (JavaScript)

Connection: `frontend/src/auctionActor.js`.

```js
import { createAgent, createBackend } from './src/actor.js';
import { createAuctionActor } from './src/auctionActor.js';
const agent = createAgent(identity);            // one agent per user, shared by both canisters
const backend = createBackend(agent);
const auction = createAuctionActor(agent);
```

How the generated bindings map Candid to JS:
- `nat` / `int` → `BigInt`: pass `BigInt(x)`, and convert times with `Number(endTime / 1_000_000n)` to get ms for `new Date(...)`.
- Results → `{ __kind__: 'ok', ok }` or `{ __kind__: 'err', err }`. `placeBid` and `cancelAuction` return `ok: null`.
- `opt T` as a return value → `T | null` (`getAuction`, `myBidderId`). `opt` fields inside `AuctionView` → the field is missing (`undefined`) when empty (`highestBid`, `leaderId`, `blockIndex`).
- `State` → a string: `'active' | 'settling' | 'settled' | 'unsold' | 'cancelled'`.
- `principal` → `Principal` object (`seller.toText()`).

```js
// Start an auction: artwork 0, reserve 100 CHF, +10 CHF steps, 5 minutes, 30 s soft close
const r = await auction.createAuction(0n, 100n, 10n, 300n, 30n);
if (r.__kind__ === 'err') showError(r.err); else auctionId = r.ok;

// Bid
const b = await auction.placeBid(auctionId, 110n);
if (b.__kind__ === 'err') showError(b.err);   // e.g. "Bid at least 120 CHF"

// Render
const a = await auction.getAuction(auctionId);           // null if unknown
const minNext = a.highestBid === undefined ? a.reserve : a.highestBid + a.minIncrement;
const endsAt = new Date(Number(a.endTime / 1_000_000n));
const leading = (await auction.myBidderId(auctionId)) === a.leaderId;

// Verify the bid log in the browser (does not trust the canister)
import { verifyBidLog } from './src/verifyBidLog.js';
const check = await verifyBidLog(auctionId, await auction.getBids(auctionId));
// { ok: true, bids, head } or { ok: false, bidIndex, reason }
```

After a sale, the backend's `getArtwork(artworkId)` shows a new block with `transferType = auction` and `certifier = platform`; `AuctionView.blockIndex` is its index. While an artwork is in an open auction, the backend's `getLock(artworkId)` returns the auction ID.

## Backend side (provenance canister)

The auction canister calls these backend methods. Each is guarded so only the auction canister's principal is accepted, and each runs without an `await`, so it is atomic.

| Method | Contract the auction canister relies on |
|---|---|
| `lock(artworkId, auctionId, seller)` | Succeeds only if `seller` is the current owner and the artwork has no other lock. Repeating it for the same auction is harmless. |
| `unlock(artworkId, auctionId)` | Idempotent: releases the lock only if this auction holds it; otherwise changes nothing and still returns `#ok`. |
| `transferByAuction(artworkId, auctionId, winner)` | Idempotent: the first call appends one `#auction` / `#platform` block and releases the lock; every repeat returns the same block index and appends nothing. |
| `isEligibleBidder(principal)` | `true` if the certifier registered a name for it and it is not the certifier. |
| `getCertifier()` | The certifier principal (used once by `configure`). |

Also: `certifyTransfer` refuses an artwork while it is locked, `setAuctionCanister` links the auction canister (controller, once), and `getLock(artworkId)` shows which auction holds a lock.

If you change the backend, keep these invariants, or settlement breaks:
- Do not add an `await` inside `lock`, `unlock` or `transferByAuction`.
- Keep `transferByAuction` idempotent per `auctionId` (the `auctionSales` map). The auction canister retries it.
- Keep the locks and `auctionSales` maps across upgrades (they are ordinary persistent fields).
- Changing the block hash format also requires updating `frontend/src/verifyChain.js`; the auction side does not depend on it.

## Testing by hand

```bash
icp canister call auction createAuction '(0, 100, 10, 120, 30)' --identity user1
icp canister call auction placeBid '(0, 100)' --identity user2
icp canister call auction getAuction '(0)'
icp canister call backend getLock '(0)'
# after the end:
icp canister call backend getArtwork '(0)'
icp canister call backend verifyChain '(0)'
```

Candid UI (link printed by `icp deploy`) works for queries; it calls as the anonymous user, so creating auctions and bidding there fail with "Log in…".
