import { createActor } from './bindings/auction';
import { canisterEnv, createAgent } from './actor.js';

// Connection to the Auction canister, built the same way as actor.js.
// Needs the auction bindings and PUBLIC_CANISTER_ID:auction (see vite.config.js).
const canisterId = canisterEnv?.['PUBLIC_CANISTER_ID:auction'];

if (!canisterId) {
  throw new Error("Canister ID for 'auction' not found. Run 'icp deploy' first.");
}

// Pass the same agent as createBackend(agent) so both share one identity and one key fetch.
export function createAuctionActor(agent = createAgent()) {
  return createActor(canisterId, { agent });
}
