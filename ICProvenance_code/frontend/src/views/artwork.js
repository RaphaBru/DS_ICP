import { html, render, unwrap, run, toast, lot, fmtDate, fmtDateTime, shortHash, chf, countdown } from '../ui.js';
import { session } from '../session.js';
import { artImage, imageCredit, who, currentOwner, isLive, statePill, priceLine, emptyState } from '../components.js';
import { verifyChain } from '../verifyChain.js';
import { icons } from '../icons.js';

const DURATIONS = [
  [120, '2 minutes'],
  [300, '5 minutes'],
  [900, '15 minutes'],
  [3600, '1 hour'],
  [86400, '1 day'],
  [604800, '7 days'],
];

const EXTENSIONS = [
  [0, 'No soft close'],
  [30, '30 seconds'],
  [60, '1 minute'],
  [300, '5 minutes'],
];

// One artwork: its details, its provenance chain and what the visitor can do with it.
export async function artworkView(el, idParam) {
  const id = BigInt(idParam);
  const [art, auctions, named] = await Promise.all([
    session.backend.getArtwork(id),
    session.auction.listAuctions(),
    session.isCertifier ? session.backend.getArtworkWithNames(id) : null,
  ]);

  if (!art) {
    render(el, emptyState(`${lot(id)} does not exist`, 'No artwork with this ID is registered on the ledger.',
      html`<a class="btn" href="#/">Back to the collection</a>`));
    return;
  }

  const names = named?.__kind__ === 'ok' ? named.ok.ownerNames : null;
  const mine = auctions.filter((a) => a.artworkId === id).sort((a, b) => Number(b.id - a.id));
  const live = mine.find(isLive);
  // Which auction produced which block, to link auction sales to their auction
  const saleByBlock = new Map(mine.filter((a) => a.blockIndex !== undefined).map((a) => [String(a.blockIndex), a]));
  const owner = currentOwner(art);
  const isOwner = owner && String(owner) === session.principal;
  const last = art.history[art.history.length - 1];

  render(el, html`
    <a class="back" href="#/">${icons.back} Collection</a>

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
          <div><dt>Current owner</dt><dd>${who(owner, { name: names?.[names.length - 1] })}</dd></div>
          <div><dt>Owner since</dt><dd>${last ? fmtDate(last.ownershipDate) : '—'}</dd></div>
          <div><dt>Ownership blocks</dt><dd>${art.history.length}</dd></div>
          <div><dt>Latest block</dt><dd><code title="${last?.hash ?? ''}">${last ? shortHash(last.hash) : '—'}</code></dd></div>
        </dl>

        <div class="action-box" id="actions">${actionBox(art, live, isOwner)}</div>
      </div>
    </article>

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

      ${names && html`<p class="note">${icons.stamp} As the certifier you also see registered names. Everyone else sees only principals.</p>`}

      <ol class="timeline">
        ${art.history.map((block, i) => blockItem(block, i, names?.[i], saleByBlock.get(String(block.index))))}
      </ol>

      <details class="explainer">
        <summary>How the chain is checked</summary>
        <p>
          Each block stores the SHA-256 hash of
          <code>artworkId|index|owner|ownershipDate|timestamp|transferType|certifier|previousHash</code>.
          Block 0 points to <code>GENESIS</code>, and every later block points to the hash of the block before it.
          <b>Verify in my browser</b> downloads the blocks and recomputes every hash on this computer, so the result
          does not depend on trusting the canister's own answer. <b>Ask the canister</b> runs the same check on the backend.
        </p>
      </details>
    </section>
  `);

  // --- Verification ---
  const status = el.querySelector('#verifyStatus');
  const showVerdict = (ok, message, failedIndex) => {
    status.hidden = false;
    status.className = `verify-status ${ok ? 'is-ok' : 'is-bad'}`;
    render(status, html`${ok ? icons.check : icons.cross}<span>${message}</span>`);
    el.querySelectorAll('.block').forEach((li, i) => {
      li.classList.toggle('is-verified', ok || (failedIndex !== undefined && i < failedIndex));
      li.classList.toggle('is-broken', !ok && i === failedIndex);
    });
  };

  el.querySelector('#verifyBrowser').onclick = (e) => run(e.currentTarget, 'Checking…', async () => {
    const fresh = await session.backend.getArtwork(id);
    const check = await verifyChain(fresh);
    if (check.ok) showVerdict(true, `All ${check.blocks} blocks recomputed in your browser. Every hash and link matches.`);
    else showVerdict(false, `Block ${check.blockIndex}: ${check.reason}.`, check.blockIndex);
  });

  el.querySelector('#verifyCanister').onclick = (e) => run(e.currentTarget, 'Asking…', async () => {
    const result = await session.backend.verifyChain(id);
    if (result.__kind__ === 'ok') showVerdict(true, `The canister checked ${result.ok} blocks and reports the chain intact.`);
    else {
      const index = Number(result.err.match(/Block (\d+)/)?.[1]);
      showVerdict(false, `The canister reports: ${result.err}`, Number.isNaN(index) ? undefined : index);
    }
  });

  // --- Start an auction ---
  const form = el.querySelector('#auctionForm');
  if (form) {
    form.onsubmit = (e) => {
      e.preventDefault();
      const data = new FormData(form);
      run(form.querySelector('button[type=submit]'), 'Opening auction…', async () => {
        const auctionId = unwrap(await session.auction.createAuction(
          id,
          BigInt(data.get('reserve')),
          BigInt(data.get('increment')),
          BigInt(data.get('duration')),
          BigInt(data.get('extension')),
        ));
        toast(`Auction ${auctionId} is live`, 'success');
        location.hash = `#/auction/${auctionId}`;
      });
    };
  }
}

function actionBox(art, live, isOwner) {
  if (live) {
    const left = countdown(live.endTime);
    return html`
      <div class="action-head">${statePill(live)}<span class="muted">Auction ${live.id}${left ? ` · ends in ${left}` : ''}</span></div>
      <div class="action-price">${priceLine(live)}</div>
      <a class="btn btn-primary" href="#/auction/${live.id}">${icons.gavel} ${isOwner ? 'Follow your auction' : 'Go to the auction'}</a>`;
  }

  if (isOwner) {
    return html`
      <h3>Sell at auction</h3>
      <p class="muted small">English auction with a reserve. Only collectors registered by the certifier can bid, and the winner becomes the next owner on the chain.</p>
      <form id="auctionForm" class="form-grid">
        <label>Reserve (CHF)<input name="reserve" type="number" min="0" step="1" value="1000" required></label>
        <label>Minimum raise (CHF)<input name="increment" type="number" min="1" step="1" value="100" required></label>
        <label>Duration
          <select name="duration">${DURATIONS.map(([s, label]) => html`<option value="${s}" ${s === 300 ? html`selected` : ''}>${label}</option>`)}</select>
        </label>
        <label>Soft close
          <select name="extension">${EXTENSIONS.map(([s, label]) => html`<option value="${s}" ${s === 30 ? html`selected` : ''}>${label}</option>`)}</select>
        </label>
        <p class="hint span-2">With a soft close, a bid in the final moments extends the auction, so nobody can win by sniping.</p>
        <button class="btn btn-primary span-2" type="submit">${icons.gavel} Start auction</button>
      </form>`;
  }

  if (session.isCertifier) {
    return html`
      <h3>Certifier actions</h3>
      <p class="muted small">Record a sale or gift that happened outside the platform.</p>
      <a class="btn" href="#/certifier?artwork=${art.id}">${icons.stamp} Certify a transfer</a>`;
  }

  if (!session.principal) {
    return html`<p class="muted small">You are browsing as a guest. Switch to a collector to buy and sell, or verify the provenance below.</p>`;
  }
  return html`<p class="muted small">Not for sale at the moment. When the owner puts it up for auction, it appears under <a href="#/auctions">Auctions</a>.</p>`;
}

function blockItem(block, i, name, sale) {
  const isSale = block.transferType === 'auction';
  const certifier = block.certifier.__kind__ === 'human'
    ? who(block.certifier.human)
    : html`<span class="who"><span class="who-demo">Platform</span><span class="muted small">auction settlement</span></span>`;
  return html`<li class="block" data-index="${i}">
    <div class="node" aria-hidden="true"><span>${i}</span></div>
    <div class="block-card">
      <div class="block-top">
        <span class="pill ${isSale ? 'type-auction' : 'type-cert'}">${isSale ? 'Auction sale' : i === 0 ? 'Registration' : 'Certified transfer'}</span>
        <span class="block-seal" aria-hidden="true">${icons.check}</span>
        <span class="block-broken" aria-hidden="true">${icons.cross} Broken</span>
      </div>
      <div class="block-owner">${who(block.owner, { name })}</div>
      <dl class="kv">
        <div><dt>Acquired</dt><dd>${fmtDate(block.ownershipDate)}</dd></div>
        <div><dt>Recorded</dt><dd>${fmtDateTime(block.timestamp)}</dd></div>
        <div><dt>${isSale ? 'Settled by' : 'Certified by'}</dt><dd>${certifier}</dd></div>
        ${sale && html`<div><dt>Auction</dt><dd><a href="#/auction/${sale.id}">Auction ${sale.id}</a>${sale.highestBid !== undefined ? ` · ${chf(sale.highestBid)}` : ''}</dd></div>`}
      </dl>
      <div class="hashes">
        <div><span>Hash</span><code title="${block.hash}">${shortHash(block.hash)}</code><button class="copy" type="button" data-copy="${block.hash}" aria-label="Copy hash">${icons.copy}</button></div>
        <div><span>Previous</span><code title="${block.previousHash}">${shortHash(block.previousHash)}</code></div>
      </div>
    </div>
  </li>`;
}
