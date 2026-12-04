import { html, render, countdown, every } from '../ui.js';
import { session } from '../session.js';
import { auctionCard, isLive, emptyState } from '../components.js';

const REFRESH_MS = 5000;

// What a redraw depends on: if this string is unchanged, the list on screen is current.
const signatureOf = (auctions) =>
  auctions.map((a) => `${a.id}:${a.state}:${a.bidCount}:${a.highestBid ?? ''}:${a.endTime}`).join(',');

// All auctions: live ones first, then the finished ones. Refreshes itself.
export async function auctionsView(el) {
  let tab = 'live';
  let auctions = [];
  let shownSignature = '';
  const artById = new Map();

  // Artworks only supply titles and images, so they are fetched once and again
  // only when an auction refers to one this page has not seen yet.
  const load = async () => {
    const [list, artworks] = await Promise.all([
      session.auction.listAuctions(),
      artById.size ? null : session.backend.getArtworks(),
    ]);
    let all = artworks;
    if (!all && list.some((a) => !artById.has(String(a.artworkId))))
      all = await session.backend.getArtworks();
    for (const art of all ?? []) artById.set(String(art.id), art);
    auctions = list.sort((a, b) => Number(b.id - a.id));
  };

  const draw = () => {
    shownSignature = signatureOf(auctions);
    const live = auctions.filter(isLive);
    const ended = auctions.filter((a) => !isLive(a));
    const shown = tab === 'live' ? live : ended;
    const canSell = session.principal && !session.isCertifier;
    render(
      el,
      html`
      <section class="page-head">
        <p class="eyebrow">Marketplace</p>
        <h1>Auctions</h1>
        <p class="lede">
          English auctions with a reserve and a soft close. Bidders appear under a pseudonym that changes
          from auction to auction, and the winner becomes the next owner on the provenance chain.
        </p>
      </section>

      <div class="toolbar">
        <div class="segmented" role="group" aria-label="Show">
          <button type="button" data-tab="live" aria-pressed="${tab === 'live'}">
            Live <span class="count">${live.length}</span>
          </button>
          <button type="button" data-tab="ended" aria-pressed="${tab === 'ended'}">
            Ended <span class="count">${ended.length}</span>
          </button>
        </div>
        ${canSell && html`<a class="btn btn-ghost" href="#/collection">Sell one of your works</a>`}
      </div>

      ${
        shown.length
          ? html`<div class="grid">${shown.map((a) => auctionCard(a, artById.get(String(a.artworkId))))}</div>`
          : tab === 'live'
            ? emptyState(
                'No live auctions',
                'When an owner puts a work up for sale, it shows up here.',
                canSell ? html`<a class="btn" href="#/collection">Sell one of your works</a>` : '',
              )
            : emptyState('No finished auctions yet', 'Sold, unsold and withdrawn auctions are listed here.')
      }
    `,
    );
  };

  // One listener for the tabs, which survives redraws
  el.addEventListener('click', (event) => {
    const button = event.target.closest('[data-tab]');
    if (!button || button.dataset.tab === tab) return;
    tab = button.dataset.tab;
    draw();
  });

  await load();
  draw();

  // Countdowns tick every second; the list is re-fetched every few seconds
  // and redrawn only when something changed.
  const tick = setInterval(() => {
    for (const span of el.querySelectorAll('[data-countdown]')) {
      const left = countdown(BigInt(span.dataset.countdown));
      span.textContent = left ? `ends in ${left}` : 'closing';
    }
  }, 1000);
  const stopRefresh = every(REFRESH_MS, async () => {
    await load();
    if (el.isConnected && signatureOf(auctions) !== shownSignature) draw();
  });

  return () => {
    clearInterval(tick);
    stopRefresh();
  };
}
