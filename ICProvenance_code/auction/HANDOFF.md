# Auction canister: changes needed in other files

The Auction canister (`auction/main.mo`) does not run until the changes below are made. They touch files owned by other team members, so they are proposed here instead of being applied directly. Each change is additive: no existing logic, block field or hash input changes, so `verifyChain.js`, `test.sh` and the seed data keep working.

## 1. `backend/main.mo` (Darren)

### 1a. Block auctioned artworks in `certifyTransfer`
Replace the TODO line with:
```motoko
        if (Map.containsKey(locks, Nat.compare, artworkId)) return #err("This artwork is up for auction; transfers are blocked until the auction ends");
```

### 1b. Comment on `recordAuctionSale`
The comment "same canister" / "unused" is no longer accurate:
```motoko
    // Record a finished auction sale. Only transferByAuction calls this.
```

### 1c. New section, placed before `whoAmI`
```motoko
    // Auction integration
    // The separate Auction canister is the only caller allowed to lock, transfer or
    // unlock an artwork. Ownership is always checked against this canister's own data,
    // not taken from the caller. No method below contains an await, so each one runs
    // atomically: no other message can run in the middle of it.

    var auctionCanister : ?Principal = null;
    let locks = Map.empty<Nat, Nat>(); // artworkId -> ID of the auction holding the lock
    let auctionSales = Map.empty<Nat, Nat>(); // auctionId -> index of the block its sale created

    func isAuctionCanister(p : Principal) : Bool { auctionCanister == ?p };

    // Link the Auction canister. Controller only, and only once (scripts/link-canisters.sh).
    public shared ({ caller }) func setAuctionCanister(p : Principal) : async Result<()> {
        if (not Principal.isController(caller)) return #err("Only a controller can set the auction canister");
        if (auctionCanister != null) return #err("The auction canister is already set");
        auctionCanister := ?p;
        #ok(())
    };

    // Reserve an artwork for one auction. Repeating the same call is harmless.
    public shared ({ caller }) func lock(artworkId : Nat, auctionId : Nat, seller : Principal) : async Result<()> {
        if (not isAuctionCanister(caller)) return #err("Only the auction canister can lock artworks");
        let ?artwork = Map.get(artworks, Nat.compare, artworkId) else return #err("Artwork " # Nat.toText(artworkId) # " not found");
        if (currentOwner(artwork) != ?seller) return #err("Only the current owner can auction this artwork");
        switch (Map.get(locks, Nat.compare, artworkId)) {
            case (?holder) if (holder != auctionId) return #err("This artwork is already up for auction");
            case null {};
        };
        Map.add(locks, Nat.compare, artworkId, auctionId);
        #ok(())
    };

    // Release the lock if this auction holds it. Idempotent: a repeated call changes nothing.
    public shared ({ caller }) func unlock(artworkId : Nat, auctionId : Nat) : async Result<()> {
        if (not isAuctionCanister(caller)) return #err("Only the auction canister can unlock artworks");
        if (Map.get(locks, Nat.compare, artworkId) == ?auctionId) Map.remove(locks, Nat.compare, artworkId);
        #ok(())
    };

    // Give the artwork to the auction's winner and release the lock.
    // Idempotent: the Auction canister retries until it gets an answer, so a repeated
    // call returns the block created the first time and appends nothing.
    public shared ({ caller }) func transferByAuction(artworkId : Nat, auctionId : Nat, winner : Principal) : async Result<Nat> {
        if (not isAuctionCanister(caller)) return #err("Only the auction canister can record auction sales");
        switch (Map.get(auctionSales, Nat.compare, auctionId)) {
            case (?index) return #ok(index);
            case null {};
        };
        if (Map.get(locks, Nat.compare, artworkId) != ?auctionId) return #err("Auction " # Nat.toText(auctionId) # " does not hold the lock on artwork " # Nat.toText(artworkId));
        switch (recordAuctionSale(artworkId, winner)) {
            case (#err e) #err(e);
            case (#ok index) {
                Map.add(auctionSales, Nat.compare, auctionId, index);
                Map.remove(locks, Nat.compare, artworkId);
                #ok(index)
            };
        }
    };

    // Can this principal bid? Only users the certifier has registered a name for, and not the certifier.
    public query func isEligibleBidder(p : Principal) : async Bool {
        Map.containsKey(names, Principal.compare, p) and not isCertifier(p)
    };

    public query func getCertifier() : async Principal { certifier };

    // ID of the auction currently holding the artwork's lock, if any
    public query func getLock(artworkId : Nat) : async ?Nat {
        Map.get(locks, Nat.compare, artworkId)
    };
```
These are new fields only, so a normal `icp deploy` upgrades the backend with its data intact (enhanced orthogonal persistence).

## 2. `backend/backend.did` (Darren)
Add these methods to the `service` block:
```candid
    setAuctionCanister : (auction : principal) -> (ResultUnit);
    lock : (artworkId : nat, auctionId : nat, seller : principal) -> (ResultUnit);
    unlock : (artworkId : nat, auctionId : nat) -> (ResultUnit);
    transferByAuction : (artworkId : nat, auctionId : nat, winner : principal) -> (Result);
    isEligibleBidder : (user : principal) -> (bool) query;
    getCertifier : () -> (principal) query;
    getLock : (artworkId : nat) -> (opt nat) query;
```

## 3. Project config (shared)

`icp.yaml`: add the canister after `backend`.
```yaml
  - name: auction
    recipe:
      type: "@dfinity/motoko@v5.0.0"
```

`mops.toml`: the recipe reads `main` and `candid` from here, keyed by the canister name in `icp.yaml`.
```toml
[canisters.auction]
main = "auction/main.mo"
candid = "auction/auction.did"
```

`scripts/setup.sh`: insert `./scripts/link-canisters.sh` after `icp deploy`.

## 4. Frontend (Raphael)

`frontend/vite.config.js`:
- Add a second bindings entry:
  ```js
  icpBindgen({ didFile: "../auction/auction.did", outDir: "./src/bindings" }),
  ```
  Check that it writes `src/bindings/auction`, which is what `auctionActor.js` imports.
- In dev mode, look up the auction ID the same way the backend ID is looked up, and append it to the cookie as `&PUBLIC_CANISTER_ID:auction=<id>`.

`frontend/index.html`: add an "Auctions" section in the existing placeholder style. Wire it to `createAuctionActor(identity)` from `src/auctionActor.js`, created in `selectUser` next to `createBackend`. Then add these handlers:
```js
import { createAuctionActor } from './src/auctionActor.js';
import { verifyBidLog } from './src/verifyBidLog.js';
// in selectUser:  auction = createAuctionActor(identity);
const num = (id) => BigInt(document.getElementById(id).value);
onClick('createAuction', () => auction.createAuction(num('aArtwork'), num('aReserve'), num('aIncrement'), num('aDuration'), num('aExtension')));
onClick('listAuctions', () => auction.listAuctions());
onClick('placeBid', () => auction.placeBid(num('bAuction'), num('bAmount')));
onClick('settle', () => auction.settle(num('bAuction')));
onClick('cancelAuction', () => auction.cancelAuction(num('bAuction')));
onClick('myBidderId', () => auction.myBidderId(num('bAuction')));
onClick('revealBidders', () => auction.revealBidders(num('bAuction')));
onClick('verifyBidLogInBrowser', async () => {
  const id = num('bAuction');
  const check = await verifyBidLog(id, await auction.getBids(id));
  return check.ok
    ? { __kind__: 'ok', ok: `${check.bids} bids verified in the browser, head ${check.head}` }
    : { __kind__: 'err', err: `Bid ${check.bidIndex}: ${check.reason}` };
});
```

## Running it

```bash
icp deploy
./scripts/link-canisters.sh   # once per fresh install
./scripts/seed.sh             # if the backend is fresh
./test.sh && ./test-auction.sh
```
