import { html, render, unwrap, run, toast, lot, chf, countdown, fmtClock, fmtDateTime, shortHash, toDate } from '../ui.js';
import { session, demoUser } from '../session.js';
import { artImage, who, statePill, priceLine, emptyState, STATE_LABEL } from '../components.js';
import { verifyBidLog } from '../verifyBidLog.js';
import { icons } from '../icons.js';

const POLL_MS = 2000;

// One auction, live: price, countdown, bidding and the hash-chained bid log.
export async function auctionView(el, idParam) {
  const id = BigInt(idParam);
  const first = await session.auction.getAuction(id);
  if (!first) {
    render(el, emptyState(`Auction ${id} does not exist`, 'There is no auction with this number.',
      html`<a class="btn" href="#/auctions">All auctions</a>`));
    return;
  }

  const [art, myId] = await Promise.all([
    session.backend.getArtwork(first.artworkId),
    session.principal ? session.auction.myBidderId(id) : null,
  ]);
  let auction = first;
  let bids = await session.auction.getBids(id);
  let myBidderId = myId;
  let revealed = null; // pseudonym -> principal, once the certifier asks

  render(el, html`
    <a class="back" href="#/auctions">${icons.back} Auctions</a>
    <article class="detail">
      <div class="detail-media">
        <figure class="frame frame-large">${art ? artImage(art, { eager: true }) : ''}</figure>
      </div>
      <div class="detail-info">
        <span class="lot">Auction ${id} · ${lot(first.artworkId)}</span>
        <h1>${art?.title ?? 'Unknown artwork'}</h1>
        ${art && html`<p class="byline large">${art.artist}, ${art.year}</p>`}
        <p class="muted small">Offered by ${who(first.seller)} · <a href="#/artwork/${first.artworkId}">View provenance ${icons.arrow}</a></p>
        <div class="bid-panel" id="panel"></div>
      </div>
    </article>

    <section class="provenance">
      <div class="section-head">
        <div>
          <p class="eyebrow">Hash-chained like the provenance blocks</p>
          <h2>Bid log</h2>
        </div>
        <div class="button-row">
          <button class="btn" type="button" id="verifyBrowser">${icons.shield} Verify in my browser</button>
          <button class="btn btn-ghost" type="button" id="verifyCanister">Ask the canister</button>
          ${session.isCertifier && html`<button class="btn btn-ghost" type="button" id="reveal">${icons.stamp} Reveal bidders</button>`}
        </div>
      </div>
      <div class="verify-status" id="verifyStatus" role="status" hidden></div>
      <div id="log"></div>
    </section>
  `);

  const panel = el.querySelector('#panel');
  const log = el.querySelector('#log');

  // --- Rendering of the live parts ---

  const drawPanel = () => {
    const a = auction;
    const left = countdown(a.endTime);
    const running = a.state === 'active' && left !== null;
    const isSeller = String(a.seller) === session.principal;
    const leading = myBidderId && a.leaderId === myBidderId;
    const minNext = a.highestBid === undefined ? a.reserve : a.highestBid + a.minIncrement;
    const canBid = running && session.principal && !isSeller && !session.isCertifier;
    const typed = panel.querySelector('#amount')?.value;

    render(panel, html`
      <div class="action-head">${statePill(a)}
        ${running && html`<span class="countdown" aria-live="off">${icons.clock}<span id="left">${left}</span></span>`}
      </div>
      <div class="action-price">${priceLine(a)}</div>
      ${leading && running && html`<p class="leading">${icons.check} You are the highest bidder</p>`}
      ${myBidderId && !leading && running && bids.some((b) => b.bidderId === myBidderId) && html`<p class="outbid">You have been outbid</p>`}

      <dl class="facts compact">
        <div><dt>Reserve</dt><dd>${chf(a.reserve)}</dd></div>
        <div><dt>Minimum raise</dt><dd>${chf(a.minIncrement)}</dd></div>
        <div><dt>Bids</dt><dd>${a.bidCount}</dd></div>
        <div><dt>${running ? 'Ends' : 'Ended'}</dt><dd>${fmtDateTime(a.endTime)}</dd></div>
      </dl>
      ${running && a.extension > 0n && html`<p class="hint">Soft close: a bid in the last ${Number(a.extension / 1_000_000_000n)} s extends the auction.</p>`}

      ${canBid && html`
        <form class="bid-form" id="bidForm">
          <label for="amount">Your bid (CHF)</label>
          <div class="bid-row">
            <input id="amount" name="amount" type="number" min="${minNext}" step="1" value="${/^\d+$/.test(typed ?? '') && BigInt(typed) >= minNext ? typed : minNext}" required>
            <button class="btn btn-primary" type="submit">${icons.gavel} Place bid</button>
          </div>
          <p class="hint">At least ${chf(minNext)}. Bids are final.</p>
        </form>`}
      ${running && !session.principal && html`<p class="muted small">Switch to a collector to bid.</p>`}
      ${running && session.isCertifier && html`<p class="muted small">The certifier does not take part in auctions.</p>`}
      ${running && isSeller && html`<p class="muted small">This is your auction. Sellers cannot bid on their own work.</p>`}
      ${a.state === 'active' && isSeller && a.bidCount === 0n && html`<button class="btn btn-ghost" type="button" id="cancel">Withdraw auction</button>`}
      ${(a.state === 'settling' || (a.state === 'active' && !running)) && html`
        <p class="muted small">Time is up. The canister settles on its own within seconds. You can also push it along.</p>
        <button class="btn" type="button" id="settle">Settle now</button>`}
      ${outcome(a, art)}
    `);

    panel.querySelector('#bidForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const amount = BigInt(panel.querySelector('#amount').value);
      run(e.target.querySelector('[type=submit]'), 'Placing bid…', async () => {
        unwrap(await session.auction.placeBid(id, amount));
        toast(`Bid of ${chf(amount)} placed`, 'success');
        if (!myBidderId) myBidderId = await session.auction.myBidderId(id);
        await refresh(true);
      });
    });
    const cancel = panel.querySelector('#cancel');
    if (cancel) cancel.onclick = () => run(cancel, 'Withdrawing…', async () => {
      unwrap(await session.auction.cancelAuction(id));
      toast('Auction withdrawn');
      await refresh(true);
    });
    const settle = panel.querySelector('#settle');
    if (settle) settle.onclick = () => run(settle, 'Settling…', async () => {
      const state = unwrap(await session.auction.settle(id));
      toast(`Auction ${STATE_LABEL[state].toLowerCase()}`);
      await refresh(true);
    });
  };

  const drawLog = () => {
    if (!bids.length) {
      render(log, html`<p class="muted">No bids yet. The first bid must reach the reserve of ${chf(auction.reserve)}.</p>`);
      return;
    }
    render(log, html`<div class="table-wrap"><table class="bids">
      <thead><tr><th>#</th><th>Bidder</th><th class="num">Amount</th><th>Time</th><th>Hash</th></tr></thead>
      <tbody>
        ${[...bids].reverse().map((b) => html`<tr data-index="${b.index}">
          <td>${b.index}</td>
          <td>${bidder(b.bidderId)}</td>
          <td class="num">${chf(b.amount)}</td>
          <td title="${toDate(b.timestamp).toISOString()}">${fmtClock(b.timestamp)}</td>
          <td><code title="${b.hash}">${shortHash(b.hash)}</code><span class="row-seal">${icons.check}</span></td>
        </tr>`)}
      </tbody>
    </table></div>`);
  };

  const bidder = (pseudonym) => {
    const principal = revealed?.get(pseudonym);
    return html`<span class="who">
      ${pseudonym === myBidderId ? html`<span class="who-me">You</span>` : ''}
      <code class="who-id" title="${pseudonym}">${pseudonym.slice(0, 8)}</code>
      ${principal && html`<span class="revealed">${icons.arrow} ${demoUser(principal)?.label ?? ''} <code>${String(principal).slice(0, 5)}…</code></span>`}
    </span>`;
  };

  drawPanel();
  drawLog();

  // --- Live updates ---

  let signature = '';
  const sig = () => `${auction.state}|${auction.bidCount}|${auction.endTime}|${auction.blockIndex ?? ''}`;
  signature = sig();

  async function refresh(force = false) {
    const [a, b] = await Promise.all([session.auction.getAuction(id), session.auction.getBids(id)]);
    if (!a || !el.isConnected) return;
    const previousCount = auction.bidCount;
    auction = a;
    bids = b;
    if (force || sig() !== signature) {
      signature = sig();
      const typing = document.activeElement?.id === 'amount';
      drawPanel();
      drawLog();
      if (typing) panel.querySelector('#amount')?.focus();
      if (!force && a.bidCount > previousCount) toast(`New bid: ${chf(a.highestBid)}`);
    }
  }

  const tick = setInterval(() => {
    const span = panel.querySelector('#left');
    if (!span) return;
    const left = countdown(auction.endTime);
    if (left) span.textContent = left;
    else drawPanel(); // switch to the "time is up" view
  }, 1000);
  const poll = setInterval(() => { refresh().catch(() => {}); }, POLL_MS);

  // --- Verification and reveal ---

  const status = el.querySelector('#verifyStatus');
  const verdict = (ok, message, failedIndex) => {
    status.hidden = false;
    status.className = `verify-status ${ok ? 'is-ok' : 'is-bad'}`;
    render(status, html`${ok ? icons.check : icons.cross}<span>${message}</span>`);
    log.querySelectorAll('tr[data-index]').forEach((tr) => {
      const i = Number(tr.dataset.index);
      tr.classList.toggle('is-verified', ok || (failedIndex !== undefined && i < failedIndex));
      tr.classList.toggle('is-broken', !ok && i === failedIndex);
    });
  };

  el.querySelector('#verifyBrowser').onclick = (e) => run(e.currentTarget, 'Checking…', async () => {
    bids = await session.auction.getBids(id);
    drawLog();
    const check = await verifyBidLog(id, bids);
    if (check.ok) verdict(true, check.bids
      ? `All ${check.bids} bids recomputed in your browser. Hashes, links and rising amounts all check out.`
      : 'The bid log is empty, so there is nothing to break.');
    else verdict(false, `Bid ${check.bidIndex}: ${check.reason}.`, check.bidIndex);
  });

  el.querySelector('#verifyCanister').onclick = (e) => run(e.currentTarget, 'Asking…', async () => {
    const result = await session.auction.verifyBidLog(id);
    if (result.__kind__ === 'ok') verdict(true, `The canister checked ${result.ok} bids and reports the log intact.`);
    else verdict(false, `The canister reports: ${result.err}`, Number(result.err.match(/Bid (\d+)/)?.[1]));
  });

  const reveal = el.querySelector('#reveal');
  if (reveal) reveal.onclick = () => run(reveal, 'Revealing…', async () => {
    const pairs = unwrap(await session.auction.revealBidders(id));
    revealed = new Map(pairs.map(([pseudonym, principal]) => [pseudonym, principal.toText()]));
    drawLog();
    toast(pairs.length ? `Revealed ${pairs.length} ${pairs.length === 1 ? 'bidder' : 'bidders'}` : 'No bidders yet');
  });

  return () => { clearInterval(tick); clearInterval(poll); };
}

function outcome(a, art) {
  if (a.state === 'settled') {
    return html`<div class="outcome">
      <p><strong>Sold${a.highestBid !== undefined ? ` for ${chf(a.highestBid)}` : ''}.</strong>
      Ownership passed to the winner in block ${a.blockIndex} of the provenance chain.</p>
      <a class="btn" href="#/artwork/${a.artworkId}">See the new block ${icons.arrow}</a>
    </div>`;
  }
  if (a.state === 'unsold') return html`<div class="outcome"><p>Ended without bids. ${art ? art.title : 'The work'} stays with its owner.</p></div>`;
  if (a.state === 'cancelled') return html`<div class="outcome"><p>The seller withdrew this auction before any bid.</p></div>`;
  return '';
}
