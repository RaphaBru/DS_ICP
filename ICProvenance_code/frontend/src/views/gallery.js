import { html, render } from '../ui.js';
import { session } from '../session.js';
import { artCard, liveByArtwork, emptyState } from '../components.js';
import { icons } from '../icons.js';

// The public catalogue: every registered artwork.
export async function galleryView(el) {
  const [artworks, auctions] = await Promise.all([
    session.backend.getArtworks(),
    session.auction.listAuctions(),
  ]);
  artworks.sort((a, b) => Number(a.id - b.id));
  const live = liveByArtwork(auctions);
  const blocks = artworks.reduce((n, a) => n + a.history.length, 0);

  render(
    el,
    html`
    <section class="page-head">
      <p class="eyebrow">Catalogue</p>
      <h1>The Collection</h1>
      <p class="lede">
        ${artworks.length} works and ${blocks} ownership blocks on the ledger.
        Open any lot to read its provenance and verify the chain in your own browser.
      </p>
    </section>

    <div class="toolbar">
      <label class="search">
        ${icons.search}
        <input type="search" id="q" placeholder="Search by title or artist" aria-label="Search by title or artist">
      </label>
      <div class="segmented" role="group" aria-label="Filter">
        <button type="button" data-filter="all" aria-pressed="true">All works</button>
        <button type="button" data-filter="live" aria-pressed="false">
          At auction <span class="count">${live.size}</span>
        </button>
      </div>
    </div>

    ${
      artworks.length
        ? html`<div class="grid" id="grid">${artworks.map((a) => artCard(a, live.get(String(a.id))))}</div>
             <div id="noMatch" hidden>${emptyState('No matching works', 'Try another title or artist.')}</div>`
        : emptyState(
            'The ledger is empty',
            'The certifier has not registered any artworks yet. Run ./scripts/seed.sh for the demo collection.',
          )
    }
  `,
  );

  const q = el.querySelector('#q');
  let filter = 'all';
  const apply = () => {
    const term = q.value.trim().toLowerCase();
    let shown = 0;
    for (const card of el.querySelectorAll('#grid .card')) {
      const visible = card.dataset.search.includes(term) && (filter === 'all' || card.dataset.live === 'yes');
      card.hidden = !visible;
      if (visible) shown++;
    }
    const none = el.querySelector('#noMatch');
    if (none) none.hidden = shown > 0;
  };
  q.addEventListener('input', apply);
  for (const b of el.querySelectorAll('[data-filter]')) {
    b.onclick = () => {
      filter = b.dataset.filter;
      for (const other of el.querySelectorAll('[data-filter]'))
        other.setAttribute('aria-pressed', String(other === b));
      apply();
    };
  }
}
