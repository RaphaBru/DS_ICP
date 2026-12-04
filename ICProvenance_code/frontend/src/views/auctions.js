import { html, render, countdown } from '../ui.js';
import { session } from '../session.js';
import { auctionCard, isLive, emptyState } from '../components.js';

const REFRESH_MS = 5000;

// All auctions: live ones first, then the finished ones. Refreshes itself.
export async function auctionsView(el) {
  let tab = 'live';
  let artById = new Map();

  const load = async () => {
    const [auctions, artworks] = await Promise.all([
      session.auction.listAuctions(),
      session.backend.getArtworks(),
    ]);
    artById = new Map(artworks.map((a) => [String(a.id), a]));
    return auctions.sort((a, b) => Number(b.id - a.id));
  };

  const draw = (auctions) => {
    const live = auctions.filter(isLive);
    const ended = auctions.filter((a) => !isLive(a));
    const shown = tab === 'live' ? live : ended;
    render(el, html`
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
          <button type="button" data-tab="live" aria-pressed="${tab === 'live'}">Live <span class="count">${live.length}</span></button>
          <button type="button" data-tab="ended" aria-pressed="${tab === 'ended'}">Ended <span class="count">${ended.length}</span></button>
        </div>
        ${session.principal && !session.isCertifier && html`<a class="btn btn-ghost" href="#/collection">Sell one of your works</a>`}
      </div>

      ${shown.length
        ? html`<div class="grid">${shown.map((a) => auctionCard(a, artById.get(String(a.artworkId))))}</div>`
        : tab === 'live'
          ? emptyState('No live auctions', 'When an owner puts a work up for sale, it shows up here.',
            session.principal && !session.isCertifier ? html`<a class="btn" href="#/collection">Sell one of your works</a>` : '')
          : emptyState('No finished auctions yet', 'Sold, unsold and withdrawn auctions are listed here.')}
    `);
    for (const b of el.querySelectorAll('[data-tab]')) {
      b.onclick = () => { tab = b.dataset.tab; draw(auctions); };
    }
  };

  let auctions = await load();
  draw(auctions);

  // Countdowns tick every second; the list itself refreshes every few seconds.
  const tick = setInterval(() => {
    for (const span of el.querySelectorAll('[data-countdown]')) {
      const left = countdown(BigInt(span.dataset.countdown));
      span.textContent = left ? `ends in ${left}` : 'closing';
    }
  }, 1000);
  const refresh = setInterval(async () => {
    try {
      auctions = await load();
      if (el.isConnected) draw(auctions);
    } catch { /* keep showing the last list */ }
  }, REFRESH_MS);

  return () => { clearInterval(tick); clearInterval(refresh); };
}
