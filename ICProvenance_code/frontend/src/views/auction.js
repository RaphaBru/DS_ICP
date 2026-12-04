// The page for one auction (#/auction/<id>): live price and countdown, bidding,
// the seller's and settlement buttons, and the hash-chained bid log.
//
// How it is organised:
//   auctionView()      loads the data, draws the page and starts the live updates
//   panelHtml() ...    pure functions that turn the current state into HTML
//   wire...()          attach the button handlers after each redraw
//   startLiveUpdates() polls the canister and redraws when something changed

import {
  html,
  render,
  unwrap,
  run,
  toast,
  lot,
  chf,
  countdown,
  fmtClock,
  fmtDateTime,
  shortHash,
  toDate,
  every,
} from '../ui.js';
import { session, demoUser } from '../session.js';
import {
  artImage,
  who,
  statePill,
  priceLine,
  emptyState,
  STATE_LABEL,
  showVerdict,
  failedIndexIn,
} from '../components.js';
import { verifyBidLog } from '../verifyBidLog.js';
import { icons } from '../icons.js';

const POLL_MS = 2000;
const NS_PER_SECOND = 1_000_000_000n;

/**
 * Renders auction `idParam` into `el`.
 * @returns {Promise<(() => void) | undefined>} a cleanup function that stops the timers
 */
export async function auctionView(el, idParam) {
  const id = BigInt(idParam);
  const auction = await session.auction.getAuction(id);
  if (!auction) {
    render(
      el,
      emptyState(
        `Auction ${id} does not exist`,
        'There is no auction with this number.',
        html`<a class="btn" href="#/auctions">All auctions</a>`,
      ),
    );
    return;
  }

  const [art, myBidderId, bids] = await Promise.all([
    session.backend.getArtwork(auction.artworkId),
    session.principal ? session.auction.myBidderId(id) : null,
    session.auction.getBids(id),
  ]);

  // Everything the page shows. The draw functions only read from it.
  const state = {
    id,
    auction,
    art,
    bids,
    myBidderId, // the current user's pseudonym in this auction, if they have one
    revealed: null, // pseudonym -> principal text, after the certifier asks
  };

  render(el, layoutHtml(state));
  const panel = el.querySelector('#panel');
  const log = el.querySelector('#log');

  const page = {
    drawPanel() {
      const typedAmount = panel.querySelector('#amount')?.value;
      render(panel, panelHtml(state, typedAmount));
      wirePanel(panel, state, page);
    },
    drawLog() {
      render(log, bidLogHtml(state));
    },
    async refresh(force = false) {
      await refresh(state, page, force);
    },
  };

  page.drawPanel();
  page.drawLog();
  wireBidLogButtons(el, log, state, page);

  return startLiveUpdates(el, panel, state, page);
}

// --- Live updates -----------------------------------------------------------

// What a redraw depends on: if this is unchanged, the panel on screen is current.
const signatureOf = (a) => `${a.state}|${a.bidCount}|${a.endTime}|${a.blockIndex ?? ''}`;

/**
 * Re-reads the auction. The bid log is fetched again only when the bid count has
 * changed, so a quiet auction costs a single query per poll. With `force`, both are
 * re-read and redrawn (used right after the user's own actions).
 */
async function refresh(state, page, force) {
  const latest = await session.auction.getAuction(state.id);
  if (!latest) return;

  const previous = state.auction;
  const bidsChanged = latest.bidCount !== BigInt(state.bids.length);
  if (force || bidsChanged) state.bids = await session.auction.getBids(state.id);
  state.auction = latest;

  if (!force && signatureOf(latest) === signatureOf(previous)) return;

  // Keep the cursor in the bid box if the user was typing when the panel redraws
  const wasTyping = document.activeElement?.id === 'amount';
  page.drawPanel();
  page.drawLog();
  if (wasTyping) document.getElementById('amount')?.focus();

  const someoneElseBid = !force && latest.bidCount > previous.bidCount;
  if (someoneElseBid) toast(`New bid: ${chf(latest.highestBid)}`);
}

/** Starts the countdown and the polling. Returns the function that stops both. */
function startLiveUpdates(el, panel, state, page) {
  const countdownTimer = setInterval(() => {
    const clock = panel.querySelector('#left');
    if (!clock) return;
    const left = countdown(state.auction.endTime);
    if (left) clock.textContent = left;
    else page.drawPanel(); // time is up: switch the panel to the "settling" view
  }, 1000);

  const stopPolling = every(POLL_MS, () => (el.isConnected ? page.refresh() : undefined));

  return () => {
    clearInterval(countdownTimer);
    stopPolling();
  };
}

// --- What the current user can do -------------------------------------------

/** Named facts about the auction and the current user, used by the panel. */
function situation(state) {
  const a = state.auction;
  const timeLeft = countdown(a.endTime);
  const isRunning = a.state === 'active' && timeLeft !== null;
  const isSeller = String(a.seller) === session.principal;
  const isGuest = !session.principal;
  const isLeading = Boolean(state.myBidderId) && a.leaderId === state.myBidderId;
  const hasBidHere = state.bids.some((b) => b.bidderId === state.myBidderId);

  return {
    timeLeft,
    isRunning,
    isSeller,
    isGuest,
    isLeading,
    wasOutbid: isRunning && hasBidHere && !isLeading,
    canBid: isRunning && !isGuest && !isSeller && !session.isCertifier,
    canWithdraw: a.state === 'active' && isSeller && a.bidCount === 0n,
    // The end time has passed but the canister has not finished settling yet
    awaitsSettlement: a.state === 'settling' || (a.state === 'active' && !isRunning),
    minimumBid: a.highestBid === undefined ? a.reserve : a.highestBid + a.minIncrement,
  };
}

// --- HTML -------------------------------------------------------------------

function layoutHtml({ id, auction, art }) {
  return html`
    <a class="back" href="#/auctions">${icons.back} Auctions</a>

    <article class="detail">
      <div class="detail-media">
        <figure class="frame frame-large">${art ? artImage(art, { eager: true }) : ''}</figure>
      </div>
      <div class="detail-info">
        <span class="lot">Auction ${id} · ${lot(auction.artworkId)}</span>
        <h1>${art?.title ?? 'Unknown artwork'}</h1>
        ${art && html`<p class="byline large">${art.artist}, ${art.year}</p>`}
        <p class="muted small">
          Offered by ${who(auction.seller)} ·
          <a href="#/artwork/${auction.artworkId}">View provenance ${icons.arrow}</a>
        </p>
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
          ${
            session.isCertifier &&
            html`
            <button class="btn btn-ghost" type="button" id="reveal">${icons.stamp} Reveal bidders</button>`
          }
        </div>
      </div>
      <div class="verify-status" id="verifyStatus" role="status" hidden></div>
      <div id="log"></div>
    </section>
  `;
}

/** The panel beside the image. `typedAmount` keeps what the user typed across redraws. */
function panelHtml(state, typedAmount) {
  const a = state.auction;
  const s = situation(state);

  return html`
    <div class="action-head">
      ${statePill(a)}
      ${
        s.isRunning &&
        html`
        <span class="countdown" aria-live="off">${icons.clock}<span id="left">${s.timeLeft}</span></span>`
      }
    </div>
    <div class="action-price">${priceLine(a)}</div>

    ${s.isRunning && s.isLeading && html`<p class="leading">${icons.check} You are the highest bidder</p>`}
    ${s.wasOutbid && html`<p class="outbid">You have been outbid</p>`}

    <dl class="facts compact">
      <div><dt>Reserve</dt><dd>${chf(a.reserve)}</dd></div>
      <div><dt>Minimum raise</dt><dd>${chf(a.minIncrement)}</dd></div>
      <div><dt>Bids</dt><dd>${a.bidCount}</dd></div>
      <div><dt>${s.isRunning ? 'Ends' : 'Ended'}</dt><dd>${fmtDateTime(a.endTime)}</dd></div>
    </dl>
    ${
      s.isRunning &&
      a.extension > 0n &&
      html`
      <p class="hint">Soft close: a bid in the last ${Number(a.extension / NS_PER_SECOND)} s extends the auction.</p>`
    }

    ${s.canBid && bidFormHtml(s.minimumBid, typedAmount)}
    ${s.isRunning && whyNoBidFormHtml(s)}
    ${s.canWithdraw && html`<button class="btn btn-ghost" type="button" id="cancel">Withdraw auction</button>`}
    ${
      s.awaitsSettlement &&
      html`
      <p class="muted small">Time is up. The canister settles on its own within seconds. You can also push it along.</p>
      <button class="btn" type="button" id="settle">Settle now</button>`
    }
    ${outcomeHtml(a, state.art)}
  `;
}

function bidFormHtml(minimumBid, typedAmount) {
  // Keep the user's own amount if it is still a valid bid, otherwise suggest the minimum
  const typedIsValid = /^\d+$/.test(typedAmount ?? '') && BigInt(typedAmount) >= minimumBid;
  const amount = typedIsValid ? typedAmount : minimumBid;

  return html`
    <form class="bid-form" id="bidForm">
      <label for="amount">Your bid (CHF)</label>
      <div class="bid-row">
        <input id="amount" name="amount" type="number" min="${minimumBid}" step="1" value="${amount}" required>
        <button class="btn btn-primary" type="submit">${icons.gavel} Place bid</button>
      </div>
      <p class="hint">At least ${chf(minimumBid)}. Bids are final.</p>
    </form>`;
}

/** Explains to guests, the certifier and the seller why they see no bid form. */
function whyNoBidFormHtml(s) {
  let reason = '';
  if (s.isGuest) reason = 'Switch to a collector to bid.';
  else if (session.isCertifier) reason = 'The certifier does not take part in auctions.';
  else if (s.isSeller) reason = 'This is your auction. Sellers cannot bid on their own work.';
  return reason && html`<p class="muted small">${reason}</p>`;
}

function outcomeHtml(a, art) {
  switch (a.state) {
    case 'settled': {
      const price = a.highestBid !== undefined ? ` for ${chf(a.highestBid)}` : '';
      return html`
        <div class="outcome">
          <p>
            <strong>Sold${price}.</strong>
            Ownership passed to the winner in block ${a.blockIndex} of the provenance chain.
          </p>
          <a class="btn" href="#/artwork/${a.artworkId}">See the new block ${icons.arrow}</a>
        </div>`;
    }
    case 'unsold':
      return html`
        <div class="outcome"><p>Ended without bids. ${art ? art.title : 'The work'} stays with its owner.</p></div>`;
    case 'cancelled':
      return html`<div class="outcome"><p>The seller withdrew this auction before any bid.</p></div>`;
    default:
      return '';
  }
}

function bidLogHtml(state) {
  if (!state.bids.length) {
    const reserve = chf(state.auction.reserve);
    return html`<p class="muted">No bids yet. The first bid must reach the reserve of ${reserve}.</p>`;
  }
  const newestFirst = [...state.bids].reverse();
  return html`
    <div class="table-wrap">
      <table class="bids">
        <thead>
          <tr><th>#</th><th>Bidder</th><th class="num">Amount</th><th>Time</th><th>Hash</th></tr>
        </thead>
        <tbody>
          ${newestFirst.map(
            (bid) => html`
            <tr data-index="${bid.index}">
              <td>${bid.index}</td>
              <td>${bidderHtml(state, bid.bidderId)}</td>
              <td class="num">${chf(bid.amount)}</td>
              <td title="${toDate(bid.timestamp).toISOString()}">${fmtClock(bid.timestamp)}</td>
              <td>
                <code title="${bid.hash}">${shortHash(bid.hash)}</code><span class="row-seal">${icons.check}</span>
              </td>
            </tr>`,
          )}
        </tbody>
      </table>
    </div>`;
}

/** A bidder as everyone sees them (a pseudonym), plus who it is once revealed. */
function bidderHtml(state, pseudonym) {
  const principal = state.revealed?.get(pseudonym);
  const isMe = pseudonym === state.myBidderId;
  return html`
    <span class="who">
      ${isMe && html`<span class="who-me">You</span>`}
      <code class="who-id" title="${pseudonym}">${pseudonym.slice(0, 8)}</code>
      ${
        principal &&
        html`
        <span class="revealed">
          ${icons.arrow} ${demoUser(principal)?.label ?? ''} <code>${principal.slice(0, 5)}…</code>
        </span>`
      }
    </span>`;
}

// --- Button handlers --------------------------------------------------------

/** Bid, withdraw and settle. Called after every panel redraw. */
function wirePanel(panel, state, page) {
  const { id } = state;

  panel.querySelector('#bidForm')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const amount = BigInt(panel.querySelector('#amount').value);
    run(event.target.querySelector('[type=submit]'), 'Placing bid…', async () => {
      unwrap(await session.auction.placeBid(id, amount));
      toast(`Bid of ${chf(amount)} placed`, 'success');
      // The pseudonym exists only after the first bid
      state.myBidderId ??= await session.auction.myBidderId(id);
      await page.refresh(true);
    });
  });

  const withdraw = panel.querySelector('#cancel');
  if (withdraw) {
    withdraw.onclick = () =>
      run(withdraw, 'Withdrawing…', async () => {
        unwrap(await session.auction.cancelAuction(id));
        toast('Auction withdrawn');
        await page.refresh(true);
      });
  }

  const settle = panel.querySelector('#settle');
  if (settle) {
    settle.onclick = () =>
      run(settle, 'Settling…', async () => {
        const newState = unwrap(await session.auction.settle(id));
        toast(`Auction ${STATE_LABEL[newState].toLowerCase()}`);
        await page.refresh(true);
      });
  }
}

/** The two verify buttons and the certifier's reveal button above the bid log. */
function wireBidLogButtons(el, log, state, page) {
  const { id } = state;
  const status = el.querySelector('#verifyStatus');
  const verdict = (ok, message, failedIndex) =>
    showVerdict(status, log.querySelectorAll('tr[data-index]'), ok, message, failedIndex);

  // Recompute every bid hash here, so the result does not depend on trusting the canister
  el.querySelector('#verifyBrowser').onclick = (event) =>
    run(event.currentTarget, 'Checking…', async () => {
      state.bids = await session.auction.getBids(id);
      page.drawLog();
      const check = await verifyBidLog(id, state.bids);
      if (!check.ok) {
        verdict(false, `Bid ${check.bidIndex}: ${check.reason}.`, check.bidIndex);
      } else if (check.bids === 0) {
        verdict(true, 'The bid log is empty, so there is nothing to break.');
      } else {
        verdict(
          true,
          `All ${check.bids} bids recomputed in your browser. Hashes, links and rising amounts all check out.`,
        );
      }
    });

  el.querySelector('#verifyCanister').onclick = (event) =>
    run(event.currentTarget, 'Asking…', async () => {
      const result = await session.auction.verifyBidLog(id);
      if (result.__kind__ === 'ok') {
        verdict(true, `The canister checked ${result.ok} bids and reports the log intact.`);
      } else {
        verdict(false, `The canister reports: ${result.err}`, failedIndexIn(result.err, 'Bid'));
      }
    });

  const reveal = el.querySelector('#reveal');
  if (reveal) {
    reveal.onclick = () =>
      run(reveal, 'Revealing…', async () => {
        const pairs = unwrap(await session.auction.revealBidders(id));
        state.revealed = new Map(pairs.map(([pseudonym, principal]) => [pseudonym, principal.toText()]));
        // Re-fetch first: a bid placed since the last poll would otherwise be missing from the log
        await page.refresh(true);
        const count = pairs.length;
        toast(count ? `Revealed ${count} ${count === 1 ? 'bidder' : 'bidders'}` : 'No bidders yet');
      });
  }
}
