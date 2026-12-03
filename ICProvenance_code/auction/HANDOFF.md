# Auction canister: frontend changes still needed

The backend integration (`backend/main.mo`, `backend/backend.did`) and the config (`icp.yaml`, `mops.toml`, `scripts/setup.sh`) are applied on this branch. What is left is the frontend wiring below. The modules it uses are already here: `frontend/src/auctionActor.js` and `frontend/src/verifyBidLog.js`.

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
