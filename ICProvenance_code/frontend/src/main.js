import '@fontsource/playfair-display/latin-700.css';
import '@fontsource/playfair-display/latin-900.css';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import './styles.css';

import { html, render, toast, errorText } from './ui.js';
import { session, initSession, hasChosen, signOut } from './session.js';
import { loadCatalog, who } from './components.js';
import { icons } from './icons.js';
import { loginView } from './views/login.js';
import { galleryView } from './views/gallery.js';
import { artworkView } from './views/artwork.js';
import { collectionView } from './views/collection.js';
import { auctionsView } from './views/auctions.js';
import { auctionView } from './views/auction.js';
import { certifierView } from './views/certifier.js';

const app = document.getElementById('app');

// Routes: [pattern, view, nav section]. A view renders into the element it is
// given and may return a cleanup function (to stop timers) for when the user leaves.
const ROUTES = [
  [/^\/$/, galleryView, 'gallery'],
  [/^\/artwork\/(\d+)$/, artworkView, 'gallery'],
  [/^\/collection$/, collectionView, 'collection'],
  [/^\/auctions$/, auctionsView, 'auctions'],
  [/^\/auction\/(\d+)$/, auctionView, 'auctions'],
  [/^\/certifier$/, certifierView, 'certifier'],
];

let cleanup = null;
let navToken = 0;

function parseHash() {
  const [path, query = ''] = location.hash.replace(/^#/, '').split('?');
  return { path: path || '/', query: new URLSearchParams(query) };
}

async function route() {
  const token = ++navToken;
  cleanup?.();
  cleanup = null;

  if (!hasChosen()) {
    renderChrome(false);
    loginView(app, onSignedIn);
    return;
  }

  renderChrome(true);
  const { path, query } = parseHash();
  const match = ROUTES.map(([re, view, section]) => [path.match(re), view, section]).find(([m]) => m);
  if (!match) {
    location.hash = '#/';
    return;
  }
  const [params, view, section] = match;
  highlightNav(section);

  app.innerHTML = '<div class="loading" aria-busy="true"><span></span><span></span><span></span></div>';
  const container = document.createElement('div');
  container.className = 'page';
  try {
    const done = await view(container, ...params.slice(1), query);
    if (token !== navToken) return done?.(); // the user navigated away meanwhile
    cleanup = done ?? null;
    app.replaceChildren(container);
  } catch (e) {
    if (token !== navToken) return;
    console.error(e);
    render(
      app,
      html`<div class="page"><div class="empty">
      <h3>Something went wrong</h3>
      <p>${errorText(e)}</p>
      <p class="muted">
        Is the local network running? Try <code>icp network start -d</code> and <code>icp deploy</code>.
      </p>
      <a class="btn" href="#/">Back to the collection</a>
    </div></div>`,
    );
  }
  window.scrollTo(0, 0);
}

function renderChrome(visible) {
  document.getElementById('topbar').hidden = !visible;
  document.getElementById('footer').hidden = !visible;
  if (!visible) return;

  const links = [
    ['#/', 'gallery', 'Collection'],
    ['#/collection', 'collection', 'My works'],
    ['#/auctions', 'auctions', 'Auctions'],
    session.isCertifier && ['#/certifier', 'certifier', 'Certifier desk'],
  ].filter(Boolean);
  render(
    document.getElementById('nav'),
    html`${links.map(
      ([href, section, label]) => html`<a href="${href}" data-section="${section}">${label}</a>`,
    )}`,
  );

  render(
    document.getElementById('me'),
    html`
    <div class="me-who">
      <span class="me-label">${session.isCertifier ? icons.stamp : icons.user}${session.label}</span>
      ${session.principal ? who(session.principal) : html`<span class="muted small">read-only</span>`}
    </div>
    <button class="btn btn-ghost btn-small" id="switchUser" type="button">Switch user</button>`,
  );
  document.getElementById('switchUser').onclick = () => {
    signOut();
    location.hash = '#/';
    route();
  };
}

function highlightNav(section) {
  for (const a of document.querySelectorAll('#nav a')) {
    a.toggleAttribute('aria-current', a.dataset.section === section);
  }
}

function onSignedIn() {
  route();
}

// Copy buttons anywhere on the page: <button data-copy="text">
document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-copy]');
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  try {
    await navigator.clipboard.writeText(button.dataset.copy);
    toast('Copied to clipboard');
  } catch {
    toast('Could not copy', 'error');
  }
});

window.addEventListener('hashchange', route);

(async () => {
  try {
    await Promise.all([initSession(), loadCatalog()]);
  } catch (e) {
    console.error(e);
    render(
      app,
      html`<div class="page"><div class="empty">
      <h3>Cannot reach the canisters</h3>
      <p>${errorText(e)}</p>
      <p class="muted">
        Start the local network and deploy: <code>icp network start -d</code>, then <code>icp deploy</code>.
      </p>
    </div></div>`,
    );
    return;
  }
  route();
})();
