import { safeGetCanisterEnv } from "@icp-sdk/core/agent/canister-env";
import { createActor } from "./bindings/auction";

// Connection to the Auction canister, built the same way as actor.js.
// Needs the auction bindings and PUBLIC_CANISTER_ID:auction (see AUCTION_HANDOFF.md).
const canisterEnv = safeGetCanisterEnv();
const canisterId = canisterEnv?.["PUBLIC_CANISTER_ID:auction"];

if (!canisterId) {
  throw new Error("Canister ID for 'auction' not found. Run 'icp deploy' first.");
}

// Calls are signed by `identity`; anonymous if none is given.
export function createAuctionActor(identity) {
  return createActor(canisterId, {
    agentOptions: {
      host: window.location.origin,
      rootKey: canisterEnv?.IC_ROOT_KEY,
      identity,
    },
  });
}
