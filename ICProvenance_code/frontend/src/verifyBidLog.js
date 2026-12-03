// Recomputes an auction's bid-log hashes in the browser, so a "verified"
// result doesn't just trust the Auction canister's own answer.
// Must stay in sync with bidHash and verifyBidLog in auction/main.mo.

const GENESIS = 'GENESIS';

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Same field order as the canister: auctionId|index|bidderId|amount|timestamp|previousHash
export function bidHashInput(auctionId, bid) {
  return [auctionId, bid.index, bid.bidderId, bid.amount, bid.timestamp, bid.previousHash]
    .map(String)
    .join('|');
}

// `bids` as returned by getBids (Nat/Int fields are BigInt).
// Returns { ok: true, bids, head } or { ok: false, bidIndex, reason }.
export async function verifyBidLog(auctionId, bids) {
  let previousHash = GENESIS;
  let previousAmount = -1n;
  for (let i = 0; i < bids.length; i++) {
    const bid = bids[i];
    if (BigInt(bid.index) !== BigInt(i)) return { ok: false, bidIndex: i, reason: 'wrong index' };
    if (bid.previousHash !== previousHash) return { ok: false, bidIndex: i, reason: 'broken link to previous bid' };
    if ((await sha256Hex(bidHashInput(auctionId, bid))) !== bid.hash) {
      return { ok: false, bidIndex: i, reason: 'hash does not match bid contents' };
    }
    if (BigInt(bid.amount) <= previousAmount) return { ok: false, bidIndex: i, reason: 'amount does not increase' };
    previousHash = bid.hash;
    previousAmount = BigInt(bid.amount);
  }
  return { ok: true, bids: bids.length, head: previousHash };
}
