import { html, lot, shortPrincipal, chf, countdown } from './ui.js';
import { session, demoUser } from './session.js';
import { icons } from './icons.js';

// --- Artwork images (public/artworks.json, matched by title and artist) ----

let catalog = [];

export async function loadCatalog() {
  try {
    const response = await fetch('/artworks.json');
    catalog = response.ok ? await response.json() : [];
  } catch {
    catalog = [];
  }
}

const metaFor = (art) => catalog.find((m) => m.title === art.title && m.artist === art.artist);

function initials(title) {
  return title.split(/\s+/).filter((w) => /^[A-Z]/.test(w)).slice(0, 2).map((w) => w[0]).join('') || title[0];
}

export function artImage(art, { eager = false } = {}) {
  const meta = metaFor(art);
  const placeholder = html`<div class="placeholder" aria-hidden="true"><span>${initials(art.title)}</span></div>`;
  if (!meta?.imageUrl) return placeholder;
  return html`<img src="${meta.imageUrl}" alt="${art.title} by ${art.artist}" loading="${eager ? 'eager' : 'lazy'}"
    referrerpolicy="no-referrer" data-fallback="${initials(art.title)}">`;
}

export function imageCredit(art) {
  const meta = metaFor(art);
  return meta?.imageSource
    ? html`<a class="credit" href="${meta.imageSource}" target="_blank" rel="noopener">Image: Wikimedia Commons</a>`
    : '';
}

// Broken images fall back to the typographic placeholder.
document.addEventListener('error', (event) => {
  const img = event.target;
  if (img.tagName !== 'IMG' || img.dataset.fallback === undefined) return;
  const box = document.createElement('div');
  box.className = 'placeholder';
  box.innerHTML = `<span></span>`;
  box.firstChild.textContent = img.dataset.fallback;
  img.replaceWith(box);
}, true);

// --- People ----------------------------------------------------------------

// A principal as the current user should see it: "You", the local demo label
// for the demo identities, and always the (shortened) principal itself.
export function who(principal, { name } = {}) {
  if (!principal) return html`<span class="who">nobody</span>`;
  const text = String(principal);
  const demo = demoUser(text);
  const isMe = text === session.principal;
  return html`<span class="who" title="${text}">
    ${isMe ? html`<span class="who-me">You</span>` : demo && html`<span class="who-demo">${demo.label}</span>`}
    ${name && html`<span class="who-name">${name}</span>`}
    <code class="who-id">${shortPrincipal(text)}</code><button class="copy" type="button" data-copy="${text}" aria-label="Copy principal">${icons.copy}</button>
  </span>`;
}

export const currentOwner = (art) => art.history[art.history.length - 1]?.owner;

// --- Auctions --------------------------------------------------------------

export const isLive = (a) => a.state === 'active' || a.state === 'settling';

export const STATE_LABEL = {
  active: 'Live',
  settling: 'Settling',
  settled: 'Sold',
  unsold: 'Unsold',
  cancelled: 'Withdrawn',
};

export function statePill(a) {
  const ended = a.state === 'active' && countdown(a.endTime) === null;
  const label = ended ? 'Closing' : STATE_LABEL[a.state];
  return html`<span class="pill state-${ended ? 'settling' : a.state}">${a.state === 'active' && !ended ? html`<i class="dot"></i>` : ''}${label}</span>`;
}

// artworkId (string) -> live auction
export function liveByArtwork(auctions) {
  const map = new Map();
  for (const a of auctions) if (isLive(a)) map.set(String(a.artworkId), a);
  return map;
}

export function priceLine(a) {
  if (a.highestBid !== undefined) return html`<span class="price-label">${a.state === 'settled' ? 'Sold for' : 'Current bid'}</span><span class="price">${chf(a.highestBid)}</span>`;
  return html`<span class="price-label">Reserve</span><span class="price">${chf(a.reserve)}</span>`;
}

// --- Cards -----------------------------------------------------------------

export function artCard(art, liveAuction) {
  const owner = currentOwner(art);
  return html`<a class="card" href="#/artwork/${art.id}" data-search="${`${art.title} ${art.artist}`.toLowerCase()}" data-live="${liveAuction ? 'yes' : 'no'}">
    <figure class="frame">
      ${artImage(art)}
      ${liveAuction && html`<span class="pill on-image state-active"><i class="dot"></i>At auction</span>`}
    </figure>
    <div class="card-body">
      <span class="lot">${lot(art.id)}</span>
      <h3>${art.title}</h3>
      <p class="byline">${art.artist}, ${art.year}</p>
      <p class="card-meta">${art.history.length} ${art.history.length === 1 ? 'owner' : 'owners'} on record${owner && String(owner) === session.principal ? html` · <strong>yours</strong>` : ''}</p>
    </div>
  </a>`;
}

export function auctionCard(a, art) {
  const left = countdown(a.endTime);
  return html`<a class="card auction-card" href="#/auction/${a.id}">
    <figure class="frame">${art ? artImage(art) : ''}${statePill(a)}</figure>
    <div class="card-body">
      <span class="lot">Auction ${a.id} · ${art ? lot(art.id) : ''}</span>
      <h3>${art?.title ?? 'Unknown artwork'}</h3>
      <p class="byline">${art ? `${art.artist}, ${art.year}` : ''}</p>
      <div class="card-price">${priceLine(a)}</div>
      <p class="card-meta">
        ${a.bidCount} ${a.bidCount === 1n ? 'bid' : 'bids'}
        ${a.state === 'active' && html` · <span data-countdown="${a.endTime}">${left ? `ends in ${left}` : 'closing'}</span>`}
      </p>
    </div>
  </a>`;
}

export function emptyState(title, body, action = '') {
  return html`<div class="empty"><h3>${title}</h3><p>${body}</p>${action}</div>`;
}
