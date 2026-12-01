// Recomputes ICProvenance block hashes in the browser, so a "verified"
// result doesn't just trust the backend's own answer.
// Must stay in sync with calculateHash in backend/main.mo.
//
// Works with artworks as returned by the generated bindings (src/bindings):
// Nat/Int fields are BigInt, principals are Principal objects, transferType is
// a string, and certifier looks like { __kind__: "human", human: Principal }.

const GENESIS = 'GENESIS';

function transferTypeText(t) {
  return typeof t === 'string' ? t : ('certification' in t ? 'certification' : 'auction');
}

function certifierText(c) {
  const kind = c.__kind__ ?? Object.keys(c)[0];
  return kind === 'human' ? c.human.toText() : 'platform';
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Same field order as the backend:
// artworkId|index|owner|ownershipDate|timestamp|transferType|certifier|previousHash
export function hashInput(artworkId, block) {
  return [
    String(artworkId),
    String(block.index),
    block.owner.toText(),
    String(block.ownershipDate),
    String(block.timestamp),
    transferTypeText(block.transferType),
    certifierText(block.certifier),
    block.previousHash,
  ].join('|');
}

export async function computeBlockHash(artworkId, block) {
  return sha256Hex(hashInput(artworkId, block));
}

// Returns { ok: true, blocks } or { ok: false, blockIndex, reason }.
export async function verifyChain(artwork) {
  let expectedPrev = GENESIS;
  for (let i = 0; i < artwork.history.length; i++) {
    const block = artwork.history[i];
    if (BigInt(block.index) !== BigInt(i)) return { ok: false, blockIndex: i, reason: 'wrong index' };
    if (block.previousHash !== expectedPrev) return { ok: false, blockIndex: i, reason: 'broken link to previous block' };
    if ((await computeBlockHash(artwork.id, block)) !== block.hash) {
      return { ok: false, blockIndex: i, reason: 'hash does not match block contents' };
    }
    expectedPrev = block.hash;
  }
  return { ok: true, blocks: artwork.history.length };
}
