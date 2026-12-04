import { html, render, unwrap, run, toast, lot, todayInput, dateInputToNs, shortPrincipal } from '../ui.js';
import { session, DEMO_USERS, demoUser } from '../session.js';
import { currentOwner, emptyState } from '../components.js';
import { Principal } from '@icp-sdk/core/principal';
import { icons } from '../icons.js';

// The certifier's desk: register works, certify outside transfers, register names.
export async function certifierView(el, query) {
  if (!session.isCertifier) {
    render(el, emptyState('Certifier only', 'Only the certifier can register artworks, certify transfers and register names.',
      html`<a class="btn" href="#/">Back to the collection</a>`));
    return;
  }

  const artworks = (await session.backend.getArtworks()).sort((a, b) => Number(a.id - b.id));
  const preselect = query?.get('artwork');
  const collectors = DEMO_USERS.filter((u) => u.principal && u.key !== 'certifier');

  render(el, html`
    <section class="page-head">
      <p class="eyebrow">${icons.stamp} Certifier desk</p>
      <h1>Certify and register</h1>
      <p class="lede">Only you can write to the ledger directly. Each action adds a signed, hash-linked block, and blocks can never be edited afterwards.</p>
    </section>

    <datalist id="collectors">
      ${collectors.map((u) => html`<option value="${u.principal}">${u.label}</option>`)}
    </datalist>

    <div class="desk">
      <form class="panel" id="registerForm">
        <h2>Register an artwork</h2>
        <p class="muted small">Creates the artwork and its first ownership block (block 0).</p>
        <div class="form-grid">
          <label class="span-2">Title<input name="title" required maxlength="200"></label>
          <label>Artist<input name="artist" required maxlength="200"></label>
          <label>Year<input name="year" type="number" min="0" max="3000" required></label>
          <label class="span-2">Medium / description<input name="description" maxlength="500" placeholder="Oil on canvas"></label>
          <label class="span-2">Owner principal
            <input name="owner" list="collectors" required spellcheck="false" placeholder="Paste a principal or pick a demo collector">
          </label>
          <label class="span-2">Owner acquired it on<input name="date" type="date" value="${todayInput()}" max="${todayInput()}"></label>
        </div>
        <button class="btn btn-primary" type="submit">Register artwork</button>
      </form>

      <form class="panel" id="transferForm">
        <h2>Certify a transfer</h2>
        <p class="muted small">Records a sale or gift that happened outside the platform. Artworks in a running auction are blocked.</p>
        <div class="form-grid">
          <label class="span-2">Artwork
            <select name="artwork" required>
              <option value="">Choose a work…</option>
              ${artworks.map((a) => html`<option value="${a.id}" ${String(a.id) === preselect ? html`selected` : ''}>${lot(a.id)} · ${a.title}</option>`)}
            </select>
          </label>
          <p class="hint span-2" id="currentOwner"></p>
          <label class="span-2">New owner principal
            <input name="owner" list="collectors" required spellcheck="false" placeholder="Paste a principal or pick a demo collector">
          </label>
          <label class="span-2">Transfer date<input name="date" type="date" value="${todayInput()}" max="${todayInput()}"></label>
        </div>
        <button class="btn btn-primary" type="submit">Certify transfer</button>
      </form>

      <form class="panel" id="nameForm">
        <h2>Register a name</h2>
        <p class="muted small">Links a principal to a real name. Names stay off the public chain: only you can see them. A registered name also makes that user eligible to bid.</p>
        <div class="form-grid">
          <label class="span-2">User principal
            <input name="principal" list="collectors" required spellcheck="false">
          </label>
          <label class="span-2">Name<input name="name" required maxlength="200"></label>
        </div>
        <button class="btn btn-primary" type="submit">Save name</button>
      </form>
    </div>
  `);

  const toPrincipal = (text) => {
    try {
      return Principal.fromText(text.trim());
    } catch {
      throw new Error(`"${text}" is not a valid principal`);
    }
  };

  // Register artwork
  const registerForm = el.querySelector('#registerForm');
  registerForm.onsubmit = (e) => {
    e.preventDefault();
    const d = new FormData(registerForm);
    run(registerForm.querySelector('[type=submit]'), 'Registering…', async () => {
      const id = unwrap(await session.backend.registerArtwork(
        d.get('title').trim(),
        d.get('artist').trim(),
        BigInt(d.get('year')),
        d.get('description').trim(),
        toPrincipal(d.get('owner')),
        dateInputToNs(d.get('date')),
      ));
      toast(`Registered as ${lot(id)}`, 'success');
      location.hash = `#/artwork/${id}`;
    });
  };

  // Certify transfer
  const transferForm = el.querySelector('#transferForm');
  const select = transferForm.querySelector('select');
  const ownerHint = el.querySelector('#currentOwner');
  const showOwner = () => {
    const art = artworks.find((a) => String(a.id) === select.value);
    if (!art) { ownerHint.textContent = ''; return; }
    const owner = String(currentOwner(art));
    const demo = demoUser(owner);
    ownerHint.textContent = `Current owner: ${demo ? `${demo.label}, ` : ''}${shortPrincipal(owner)}`;
  };
  select.onchange = showOwner;
  showOwner();

  transferForm.onsubmit = (e) => {
    e.preventDefault();
    const d = new FormData(transferForm);
    run(transferForm.querySelector('[type=submit]'), 'Certifying…', async () => {
      const artworkId = BigInt(d.get('artwork'));
      const index = unwrap(await session.backend.certifyTransfer(artworkId, toPrincipal(d.get('owner')), dateInputToNs(d.get('date'))));
      toast(`Block ${index} added to ${lot(artworkId)}`, 'success');
      location.hash = `#/artwork/${artworkId}`;
    });
  };

  // Register name
  const nameForm = el.querySelector('#nameForm');
  nameForm.onsubmit = (e) => {
    e.preventDefault();
    const d = new FormData(nameForm);
    run(nameForm.querySelector('[type=submit]'), 'Saving…', async () => {
      unwrap(await session.backend.registerName(toPrincipal(d.get('principal')), d.get('name').trim()));
      toast('Name saved', 'success');
      nameForm.reset();
    });
  };
}
