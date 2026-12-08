
import { html, render, shortPrincipal, toast, errorText } from '../ui.js';
import { DEMO_USERS, signIn, signInAsGuest } from '../session.js';
import { icons } from '../icons.js';

const ROLE = {
  user1: 'Collector',
  user2: 'Collector',
  user3: 'Collector',
  certifier: 'Registers works and certifies transfers',
};

// Landing page: pick one of the local demo identities, or browse read-only.
export function loginView(el, onDone) {
  render(
    el,
    html`<div class="login">
    <div class="login-panel">
      <p class="eyebrow">Provenance ledger · Internet Computer</p>
      <h1 class="wordmark">
        <img src="/ICProvenance_logo.png" alt="ICProvenance">
      </h1>
      <p class="login-lede">
        Every artwork carries a chain of ownership blocks, each sealed with the hash
        of the one before it. Anyone can check the chain, and nobody can quietly rewrite it.
      </p>

      <h2 class="login-heading">Continue as</h2>
      <div class="identity-grid">
        ${DEMO_USERS.map(
          (u) => html`
          <button class="identity" type="button" data-user="${u.key}" ${u.missing ? html`disabled` : ''}>
            <span class="identity-icon">${u.key === 'certifier' ? icons.stamp : icons.user}</span>
            <span class="identity-name">${u.label}</span>
            <span class="identity-role">${ROLE[u.key]}</span>
            <code class="identity-id">${u.missing ? 'PEM file missing' : shortPrincipal(u.principal)}</code>
          </button>`,
        )}
      </div>
      <button class="btn btn-link" type="button" id="guest">Browse as a guest (read-only)</button>

      <p class="login-note">
        Local demo identities: their keys are served by this page, so this is a user picker,
        not a login. The canisters still check every call against the caller's principal.
        ${
          DEMO_USERS.some((u) => u.missing) &&
          html`<br />Run <code>./scripts/setup-identities.sh</code> and redeploy to create the missing PEM files.`
        }
      </p>
    </div>
  </div>`,
  );

  for (const button of el.querySelectorAll('[data-user]')) {
    button.onclick = () => {
      try {
        signIn(button.dataset.user);
        onDone();
      } catch (e) {
        toast(errorText(e), 'error');
      }
    };
  }
  el.querySelector('#guest').onclick = () => {
    signInAsGuest();
    onDone();
  };
}
