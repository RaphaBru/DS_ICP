// The page for one artwork (#/artwork/<id>): its details, its provenance chain
// with verification, and what the visitor can do with it (sell, bid, certify).
//
// How it is organised:
//   artworkView()       loads the data, draws the page and attaches the handlers
//   ...Html()           pure functions that turn the data into HTML
//   wire...()           the verify buttons and the "start auction" form

import {
  html,
  render,
  unwrap,
  run,
  toast,
  lot,
  fmtDate,
  fmtDateTime,
  shortHash,
  chf,
  countdown,
} from '../ui.js';
import { session } from '../session.js';
import {
  artImage,
  imageCredit,
  who,
  currentOwner,
  isLive,
  statePill,
  priceLine,
  emptyState,
  showVerdict,
  failedIndexIn,
} from '../components.js';
import { verifyChain } from '../verifyChain.js';
import { icons } from '../icons.js';

// Choices in the "Sell at auction" form: [seconds, label]
const DURATIONS = [
  [120, '2 minutes'],
  [300, '5 minutes'],
  [900, '15 minutes'],
  [3600, '1 hour'],
  [86400, '1 day'],
  [604800, '7 days'],
];
const DEFAULT_DURATION = 300;

const SOFT_CLOSE_WINDOWS = [
  [0, 'No soft close'],
  [30, '30 seconds'],
  [60, '1 minute'],
  [300, '5 minutes'],
];
const DEFAULT_SOFT_CLOSE = 30;

/** Renders artwork `idParam` into `el`. */
export async function artworkView(el, idParam) {
  const id = BigInt(idParam);
  const { art, names, auctions } = await loadArtwork(id);

  if (!art) {
    render(
      el,
      emptyState(
        `${lot(id)} does not exist`,
        'No artwork with this ID is registered on the ledger.',
        html`<a class="btn" href="#/">Back to the collection</a>`,
      ),
    );
    return;
  }

  // This artwork's auctions, newest first
  const itsAuctions = auctions.filter((a) => a.artworkId === id).sort((a, b) => Number(b.id - a.id));
  const liveAuction = itsAuctions.find(isLive);
  // Which auction created which block, so auction-sale blocks can link to their auction
  const auctionByBlock = new Map(
    itsAuctions.filter((a) => a.blockIndex !== undefined).map((a) => [String(a.blockIndex), a]),
  );

  render(
    el,
    html`
    <a class="back" href="#/">${icons.back} Collection</a>
    ${detailsHtml(art, names, liveAuction)}
    ${provenanceHtml(art, names, auctionByBlock)}
  `,
  );

  wireVerification(el, id);
  wireAuctionForm(el, id);
}

/**
 * Fetches the artwork and all auctions. The certifier's call (getArtworkWithNames)
 * also returns the artwork, so the certifier needs one call instead of two.
 */
async function loadArtwork(id) {
  if (session.isCertifier) {
    const [result, auctions] = await Promise.all([
      session.backend.getArtworkWithNames(id),
      session.auction.listAuctions(),
    ]);
    const found = result.__kind__ === 'ok' ? result.ok : null;
    return { art: found?.artwork, names: found?.ownerNames ?? null, auctions };
  }
  const [art, auctions] = await Promise.all([session.backend.getArtwork(id), session.auction.listAuctions()]);
  return { art, names: null, auctions };
}

// --- HTML -------------------------------------------------------------------

/** Image, title, facts and the action box. `names` is null unless the viewer is the certifier. */
function detailsHtml(art, names, liveAuction) {
  const owner = currentOwner(art);
  const ownerName = names?.[names.length - 1];
  const latest = art.history[art.history.length - 1];

  return html`
    <article class="detail">
      <div class="detail-media">
        <figure class="frame frame-large">${artImage(art, { eager: true })}</figure>
        ${imageCredit(art)}
      </div>

      <div class="detail-info">
        <span class="lot">${lot(art.id)}</span>
        <h1>${art.title}</h1>
        <p class="byline large">${art.artist}, ${art.year}</p>
        ${art.description && html`<p class="medium">${art.description}</p>`}

        <dl class="facts">
          <div><dt>Current owner</dt><dd>${who(owner, { name: ownerName })}</dd></div>
          <div><dt>Owner since</dt><dd>${latest ? fmtDate(latest.ownershipDate) : '—'}</dd></div>
          <div><dt>Ownership blocks</dt><dd>${art.history.length}</dd></div>
          <div>
            <dt>Latest block</dt>
            <dd><code title="${latest?.hash ?? ''}">${latest ? shortHash(latest.hash) : '—'}</code></dd>
          </div>
        </dl>

        <div class="action-box" id="actions">${actionBoxHtml(art, liveAuction)}</div>
      </div>
    </article>`;
}

/** What the visitor can do here, depending on who they are and whether it is at auction. */
function actionBoxHtml(art, liveAuction) {
  const isOwner = String(currentOwner(art)) === session.principal;

  if (liveAuction) return liveAuctionHtml(liveAuction, isOwner);
  if (isOwner) return sellFormHtml();

  if (session.isCertifier) {
    return html`
      <h3>Certifier actions</h3>
      <p class="muted small">Record a sale or gift that happened outside the platform.</p>
      <a class="btn" href="#/certifier?artwork=${art.id}">${icons.stamp} Certify a transfer</a>`;
  }
  if (!session.principal) {
    return html`
      <p class="muted small">
        You are browsing as a guest. Switch to a collector to buy and sell, or verify the provenance below.
      </p>`;
  }
  return html`
    <p class="muted small">
      Not for sale at the moment. When the owner puts it up for auction, it appears under
      <a href="#/auctions">Auctions</a>.
    </p>`;
}

function liveAuctionHtml(auction, isOwner) {
  const timeLeft = countdown(auction.endTime);
  return html`
    <div class="action-head">
      ${statePill(auction)}
      <span class="muted">Auction ${auction.id}${timeLeft ? ` · ends in ${timeLeft}` : ''}</span>
    </div>
    <div class="action-price">${priceLine(auction)}</div>
    <a class="btn btn-primary" href="#/auction/${auction.id}">
      ${icons.gavel} ${isOwner ? 'Follow your auction' : 'Go to the auction'}
    </a>`;
}

function sellFormHtml() {
  const options = (choices, selected) =>
    choices.map(
      ([value, label]) =>
        html`<option value="${value}" ${value === selected && html`selected`}>${label}</option>`,
    );

  return html`
    <h3>Sell at auction</h3>
    <p class="muted small">
      English auction with a reserve. Only collectors registered by the certifier can bid,
      and the winner becomes the next owner on the chain.
    </p>
    <form id="auctionForm" class="form-grid">
      <label>Reserve (CHF)<input name="reserve" type="number" min="0" step="1" value="1000" required></label>
      <label>Minimum raise (CHF)<input name="increment" type="number" min="1" step="1" value="100" required></label>
      <label>Duration<select name="duration">${options(DURATIONS, DEFAULT_DURATION)}</select></label>
      <label>Soft close<select name="extension">${options(SOFT_CLOSE_WINDOWS, DEFAULT_SOFT_CLOSE)}</select></label>
      <p class="hint span-2">
        With a soft close, a bid in the final moments extends the auction, so nobody can win by sniping.
      </p>
      <button class="btn btn-primary span-2" type="submit">${icons.gavel} Start auction</button>
    </form>`;
}

/** The verify buttons and the timeline of ownership blocks. */
function provenanceHtml(art, names, auctionByBlock) {
  return html`
    <section class="provenance">
      <div class="section-head">
        <div>
          <p class="eyebrow">Chain of ownership</p>
          <h2>Provenance</h2>
        </div>
        <div class="button-row">
          <button class="btn" type="button" id="verifyBrowser">${icons.shield} Verify in my browser</button>
          <button class="btn btn-ghost" type="button" id="verifyCanister">Ask the canister</button>
        </div>
      </div>
      <div class="verify-status" id="verifyStatus" role="status" hidden></div>

      ${
        names &&
        html`
        <p class="note">
          ${icons.stamp} As the certifier you also see registered names. Everyone else sees only principals.
        </p>`
      }

      <ol class="timeline">
        ${art.history.map((block, i) => blockHtml(block, i, names?.[i], auctionByBlock.get(String(block.index))))}
      </ol>

      <details class="explainer">
        <summary>How the chain is checked</summary>
        <p>
          Each block stores the SHA-256 hash of
          <code>artworkId|index|owner|ownershipDate|timestamp|transferType|certifier|previousHash</code>.
          Block 0 points to <code>GENESIS</code>, and every later block points to the hash of the block
          before it. <b>Verify in my browser</b> downloads the blocks and recomputes every hash on this
          computer, so the result does not depend on trusting the canister's own answer.
          <b>Ask the canister</b> runs the same check on the backend.
        </p>
      </details>
    </section>`;
}

/**
 * One ownership block in the timeline.
 * @param ownerName the registered name (certifier only), or undefined
 * @param auction the auction that created this block, if it was an auction sale
 */
function blockHtml(block, index, ownerName, auction) {
  const isSale = block.transferType === 'auction';
  let kind = 'Certified transfer';
  if (isSale) kind = 'Auction sale';
  else if (index === 0) kind = 'Registration';

  const signedBy =
    block.certifier.__kind__ === 'human'
      ? who(block.certifier.human)
      : html`<span class="who"
          ><span class="who-demo">Platform</span><span class="muted small">auction settlement</span></span
        >`;

  return html`
    <li class="block" data-index="${index}">
      <div class="node" aria-hidden="true"><span>${index}</span></div>
      <div class="block-card">
        <div class="block-top">
          <span class="pill ${isSale ? 'type-auction' : 'type-cert'}">${kind}</span>
          <span class="block-seal" aria-hidden="true">${icons.check}</span>
          <span class="block-broken" aria-hidden="true">${icons.cross} Broken</span>
        </div>
        <div class="block-owner">${who(block.owner, { name: ownerName })}</div>
        <dl class="kv">
          <div><dt>Acquired</dt><dd>${fmtDate(block.ownershipDate)}</dd></div>
          <div><dt>Recorded</dt><dd>${fmtDateTime(block.timestamp)}</dd></div>
          <div><dt>${isSale ? 'Settled by' : 'Certified by'}</dt><dd>${signedBy}</dd></div>
          ${
            auction &&
            html`
            <div>
              <dt>Auction</dt>
              <dd>
                <a href="#/auction/${auction.id}">Auction ${auction.id}</a>
                ${auction.highestBid !== undefined && ` · ${chf(auction.highestBid)}`}
              </dd>
            </div>`
          }
        </dl>
        <div class="hashes">
          <div>
            <span>Hash</span>
            <code title="${block.hash}">${shortHash(block.hash)}</code>
            <button class="copy" type="button" data-copy="${block.hash}" aria-label="Copy hash">${icons.copy}</button>
          </div>
          <div>
            <span>Previous</span>
            <code title="${block.previousHash}">${shortHash(block.previousHash)}</code>
          </div>
        </div>
      </div>
    </li>`;
}

// --- Handlers ---------------------------------------------------------------

function wireVerification(el, id) {
  const status = el.querySelector('#verifyStatus');
  const verdict = (ok, message, failedIndex) =>
    showVerdict(status, el.querySelectorAll('.block'), ok, message, failedIndex);

  // Re-download and recompute every hash here, so the result does not rely on the canister
  el.querySelector('#verifyBrowser').onclick = (event) =>
    run(event.currentTarget, 'Checking…', async () => {
      const check = await verifyChain(await session.backend.getArtwork(id));
      if (check.ok) {
        verdict(true, `All ${check.blocks} blocks recomputed in your browser. Every hash and link matches.`);
      } else {
        verdict(false, `Block ${check.blockIndex}: ${check.reason}.`, check.blockIndex);
      }
    });

  el.querySelector('#verifyCanister').onclick = (event) =>
    run(event.currentTarget, 'Asking…', async () => {
      const result = await session.backend.verifyChain(id);
      if (result.__kind__ === 'ok') {
        verdict(true, `The canister checked ${result.ok} blocks and reports the chain intact.`);
      } else {
        verdict(false, `The canister reports: ${result.err}`, failedIndexIn(result.err, 'Block'));
      }
    });
}

/** The owner's "Sell at auction" form, if it is on the page. */
function wireAuctionForm(el, id) {
  const form = el.querySelector('#auctionForm');
  if (!form) return;

  form.onsubmit = (event) => {
    event.preventDefault();
    const field = (name) => BigInt(new FormData(form).get(name));
    run(form.querySelector('[type=submit]'), 'Opening auction…', async () => {
      const auctionId = unwrap(
        await session.auction.createAuction(
          id,
          field('reserve'),
          field('increment'),
          field('duration'), // seconds
          field('extension'), // seconds
        ),
      );
      toast(`Auction ${auctionId} is live`, 'success');
      location.hash = `#/auction/${auctionId}`;
    });
  };
}
