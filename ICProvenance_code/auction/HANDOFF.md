# Auction canister: frontend status

The frontend wiring described here earlier is done:

- `frontend/vite.config.js` generates bindings for both `backend.did` and `auction.did`,
  and in dev mode puts both canister IDs into the `ic_env` cookie.
- The frontend (`frontend/src/views/auction.js`, `auctions.js`) covers creating, bidding,
  withdrawing, settling, the live countdown, the bid log with in-browser verification
  (`verifyBidLog.js`) and, for the certifier, revealing bidders.

## Running it

```bash
icp deploy
./scripts/link-canisters.sh   # once per fresh install
./scripts/seed.sh             # if the backend is fresh
./test.sh && ./test-auction.sh
```
