import { html, lot, shortPrincipal, chf, countdown } from './ui.js';
import { session, demoUser } from './session.js';
import { icons } from './icons.js';

// --- Artwork images (public/artworks.json, matched by title and artist) ----

const catalog = new Map(); // "title|artist" -> image metadata

/**
 * Loads public/artworks.json (images and credits). Call once at startup;
 * artworks without an entry get a typographic placeholder.
 */
export async function loadCatalog() {
  try {
    const response = await fetch('/artworks.json');
    if (!response.ok) return;
    for (const m of await response.json()) catalog.set(`${m.title}|${m.artist}`, m);
  } catch {
    /* no images: placeholders everywhere */
  }
}

const metaFor = (art) => catalog.get(`${art.title}|${art.artist}`);

function initials(title) {
  return (
    title
      .split(/\s+/)
      .filter((w) => /^[A-Z]/.test(w))
      .slice(0, 2)
      .map((w) => w[0])
      .join('') || title[0]
  );
}

/**
 * The <img> for an artwork, or a placeholder with its initials.
 * @param {{ title: string, artist: string }} art
 * @param {{ eager?: boolean }} [options]  eager: load at once (the main image of a page)
 * @returns {Raw}
 */
export function artImage(art, { eager = false } = {}) {
  const meta = metaFor(art);
  const placeholder = html`<div class="placeholder" aria-hidden="true"><span>${initials(art.title)}</span></div>`;
  if (!meta?.imageUrl) return placeholder;
  // The detail image is the largest element on its page: fetch it first.
  return html`<img src="${meta.imageUrl}" alt="${art.title} by ${art.artist}" decoding="async"
    ${eager ? html`fetchpriority="high"` : html`loading="lazy"`}
    referrerpolicy="no-referrer" data-fallback="${initials(art.title)}">`;
}

/**
 * The photo credit line for an artwork's image, if the catalogue has one.
 * @returns {Raw | string}
 */
export function imageCredit(art) {
  const meta = metaFor(art);
  return meta?.imageSource
    ? html`<a class="credit" href="${meta.imageSource}" target="_blank" rel="noopener">Image: Wikimedia Commons</a>`
    : '';
}

// Broken images fall back to the typographic placeholder.
document.addEventListener(
  'error',
  (event) => {
    const img = event.target;
    if (img.tagName !== 'IMG' || img.dataset.fallback === undefined) return;
    const box = document.createElement('div');
    box.className = 'placeholder';
    box.innerHTML = `<span></span>`;
    box.firstChild.textContent = img.dataset.fallback;
    img.replaceWith(box);
  },
  true,
);

// --- People ----------------------------------------------------------------


/**
 * Displays a principal with a copy button.
 * Collectors' demo labels and registered names are only visible
 * to the certifier. Users can recognize their own principal as "You".
 * The certifier's role is publicly visible.
 * @param {import('@icp-sdk/core/principal').Principal | string} principal
 * @param {{ name?: string }} [options]
 * @returns {Raw}
 */
export function who(principal, { name } = {}) {
  if (!principal) return html`<span class="who">nobody</span>`;
  const text = String(principal);
  const demo = demoUser(text);
  const isMe = text === session.principal;
  const showLabel = demo && (session.isCertifier || demo.key === 'certifier');

  return html`<span class="who" title="${text}">
    ${isMe ? html`<span class="who-me">You</span>` : showLabel && html`<span class="who-demo">${demo.label}</span>`}
    ${session.isCertifier && name && html`<span class="who-name">${name}</span>`}
    <code class="who-id">${shortPrincipal(text)}</code><button
      class="copy" type="button" data-copy="${text}" aria-label="Copy principal">${icons.copy}</button>
  </span>`;
}


/**
 * The owner in the artwork's latest provenance block.
 * @returns {import('@icp-sdk/core/principal').Principal | undefined}
 */
export const currentOwner = (art) => art.history[art.history.length - 1]?.owner;

// --- Auctions --------------------------------------------------------------

/**
 * True while an auction is still running or waiting to be settled.
 */
export const isLive = (a) => a.state === 'active' || a.state === 'settling';

export const STATE_LABEL = {
  active: 'Live',
  settling: 'Settling',
  settled: 'Sold',
  unsold: 'Unsold',
  cancelled: 'Withdrawn',
};

/**
 * The coloured status label of an auction ("Live", "Sold", ...).
 * @returns {Raw}
 */
export function statePill(a) {
  const ended = a.state === 'active' && countdown(a.endTime) === null;
  const label = ended ? 'Closing' : STATE_LABEL[a.state];
  const dot = a.state === 'active' && !ended ? html`<i class="dot"></i>` : '';
  return html`<span class="pill state-${ended ? 'settling' : a.state}">${dot}${label}</span>`;
}

/**
 * Indexes the live auctions by artwork.
 * @param {Array<{ artworkId: bigint }>} auctions
 * @returns {Map<string, object>}  artwork id (as a string) -> its live auction
 */
export function liveByArtwork(auctions) {
  const map = new Map();
  for (const a of auctions) if (isLive(a)) map.set(String(a.artworkId), a);
  return map;
}

/**
 * "Current bid" / "Sold for" with the highest bid, or the reserve before any bid.
 * @returns {Raw}
 */
export function priceLine(a) {
  if (a.highestBid !== undefined) {
    const label = a.state === 'settled' ? 'Sold for' : 'Current bid';
    return html`<span class="price-label">${label}</span><span class="price">${chf(a.highestBid)}</span>`;
  }
  return html`<span class="price-label">Reserve</span><span class="price">${chf(a.reserve)}</span>`;
}

// --- Cards -----------------------------------------------------------------

/**
 * A card for the collection grids, linking to the artwork page.
 * @param {object} art  an Artwork from the backend
 * @param {object} [liveAuction]  shows an "At auction" badge when given
 * @returns {Raw}
 */
export function artCard(art, liveAuction) {
  const owner = currentOwner(art);
  const owners = `${art.history.length} ${art.history.length === 1 ? 'owner' : 'owners'}`;
  const isMine = owner && String(owner) === session.principal;
  return html`<a class="card" href="#/artwork/${art.id}"
    data-search="${`${art.title} ${art.artist}`.toLowerCase()}" data-live="${liveAuction ? 'yes' : 'no'}">
    <figure class="frame">
      ${artImage(art)}
      ${liveAuction && html`<span class="pill on-image state-active"><i class="dot"></i>At auction</span>`}
    </figure>
    <div class="card-body">
      <span class="lot">${lot(art.id)}</span>
      <h3>${art.title}</h3>
      <p class="byline">${art.artist}, ${art.year}</p>
      <p class="card-meta">${owners} on record${isMine ? html` · <strong>yours</strong>` : ''}</p>
    </div>
  </a>`;
}

/**
 * A card for the auctions list, linking to the auction page.
 * @param {object} a  an Auction from the auction canister
 * @param {object} [art]  its artwork, for title and image
 * @returns {Raw}
 */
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
        ${
          a.state === 'active' &&
          html` · <span data-countdown="${a.endTime}">${left ? `ends in ${left}` : 'closing'}</span>`
        }
      </p>
    </div>
  </a>`;
}

/**
 * Shows the result of a chain or bid-log check in `status`, and marks each
 * row of `rows` (elements with data-index) as verified or broken.
 * @param {HTMLElement} status
 * @param {Iterable<HTMLElement>} rows
 * @param {boolean} ok
 * @param {string} message
 * @param {number} [failedIndex]  the first broken row; later rows are left unmarked
 */
export function showVerdict(status, rows, ok, message, failedIndex) {
  status.hidden = false;
  status.className = `verify-status ${ok ? 'is-ok' : 'is-bad'}`;
  status.innerHTML = String(html`${ok ? icons.check : icons.cross}<span>${message}</span>`);
  for (const row of rows) {
    const i = Number(row.dataset.index);
    row.classList.toggle('is-verified', ok || (failedIndex !== undefined && i < failedIndex));
    row.classList.toggle('is-broken', !ok && i === failedIndex);
  }
}

/**
 * The block or bid number named in a canister error such as "Block 3: ...".
 * @param {string} message
 * @param {string} word  "Block" or "Bid"
 * @returns {number | undefined}
 */
export const failedIndexIn = (message, word) => {
  const n = Number(message.match(new RegExp(`${word} (\\d+)`))?.[1]);
  return Number.isNaN(n) ? undefined : n;
};

/**
 * A centred message for an empty list or a page the user cannot use.
 * @param {string} title
 * @param {string} body
 * @param {Raw | string} [action]  an optional button or link
 * @returns {Raw}
 */
export function emptyState(title, body, action = '') {
  return html`<div class="empty"><h3>${title}</h3><p>${body}</p>${action}</div>`;
}
