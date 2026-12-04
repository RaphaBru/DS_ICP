import { html, render } from '../ui.js';
import { session } from '../session.js';
import { artCard, auctionCard, liveByArtwork, currentOwner, emptyState } from '../components.js';

// The works the current user owns, plus the auctions they are selling in.
export async function collectionView(el) {
  if (!session.principal) {
    render(
      el,
      html`
      <section class="page-head"><p class="eyebrow">My works</p><h1>Your collection</h1></section>
      ${emptyState('You are browsing as a guest', 'Switch to one of the collectors to see the works they own.')}`,
    );
    return;
  }

  // The full list is needed anyway (titles for the auction cards), so "mine" is
  // filtered from it rather than fetched again with getMyCollection.
  const [all, auctions] = await Promise.all([session.backend.getArtworks(), session.auction.listAuctions()]);
  const mine = all
    .filter((a) => String(currentOwner(a)) === session.principal)
    .sort((a, b) => Number(a.id - b.id));
  const live = liveByArtwork(auctions);
  const artById = new Map(all.map((a) => [String(a.id), a]));
  const selling = auctions
    .filter((a) => String(a.seller) === session.principal)
    .sort((a, b) => Number(b.id - a.id));

  render(
    el,
    html`
    <section class="page-head">
      <p class="eyebrow">My works</p>
      <h1>Your collection</h1>
      <p class="lede">
        ${
          mine.length
            ? `You are the current owner of ${mine.length} ${mine.length === 1 ? 'work' : 'works'}. ` +
              'Open one to sell it at auction.'
            : 'You do not own any works yet.'
        }
      </p>
    </section>

    ${
      mine.length
        ? html`<div class="grid">${mine.map((a) => artCard(a, live.get(String(a.id))))}</div>`
        : emptyState(
            'Nothing here yet',
            'Works appear here once the certifier registers them in your name or you win an auction.',
            html`<a class="btn" href="#/auctions">See live auctions</a>`,
          )
    }

    ${
      selling.length > 0 &&
      html`
      <section class="subsection">
        <h2>Your auctions</h2>
        <div class="grid">${selling.map((a) => auctionCard(a, artById.get(String(a.artworkId))))}</div>
      </section>`
    }
  `,
  );
}
