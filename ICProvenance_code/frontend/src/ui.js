// Small rendering and formatting helpers shared by all views.

// --- HTML templating -------------------------------------------------------
// html`...` escapes every interpolated value unless it is itself the result of
// html`...` (or raw()). Arrays are joined, and null / undefined / false render
// as nothing, so `${cond && html`...`}` works.

class Raw {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}

/**
 * Marks a string as trusted HTML, so html`` inserts it without escaping.
 * @param {unknown} s
 * @returns {Raw}
 */
export const raw = (s) => new Raw(String(s));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/**
 * Escapes &, <, >, " and ' for use in HTML text or attribute values.
 * @param {unknown} s
 * @returns {string}
 */
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

function part(v) {
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(part).join('');
  if (v === null || v === undefined || v === false) return '';
  return esc(v);
}

/**
 * Tagged template that builds escaped HTML (see the notes at the top of this file).
 * @example html`<p>${userText}</p>`
 * @returns {Raw}
 */
export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => {
    out += part(v) + strings[i + 1];
  });
  return new Raw(out);
}

/**
 * Replaces the contents of `el` with `content` (the result of html``).
 * @param {Element} el
 * @param {Raw | string} content
 */
export function render(el, content) {
  el.innerHTML = String(content);
}

// --- Canister results ------------------------------------------------------

/**
 * Turns a canister Result into its value: returns `ok`, throws on `err`.
 * Values that are not a Result pass through unchanged.
 * @template T
 * @param {{ __kind__: 'ok', ok: T } | { __kind__: 'err', err: string } | T} result
 * @returns {T}
 */
export function unwrap(result) {
  if (result && result.__kind__ === 'err') throw new Error(result.err);
  return result && result.__kind__ === 'ok' ? result.ok : result;
}

/**
 * A short, human-readable message for an error. Agent errors carry a long
 * technical dump, so only the canister's reject text (or the first line) is kept.
 * @param {unknown} e
 * @returns {string}
 */
export function errorText(e) {
  const message = e?.message ?? String(e);
  const reject = message.match(/Reject text:\s*(.+)/i);
  if (reject) return reject[1].trim();
  return message.split('\n')[0].slice(0, 240);
}

// --- Formatting ------------------------------------------------------------

const nsToMs = (ns) => Number(BigInt(ns) / 1_000_000n);
export const nowNs = () => BigInt(Date.now()) * 1_000_000n;
export const toDate = (ns) => new Date(nsToMs(ns));

export const fmtDate = (ns) =>
  toDate(ns).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export const fmtDateTime = (ns) =>
  toDate(ns).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

export const fmtClock = (ns) =>
  toDate(ns).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export const chf = (n) => `CHF ${Number(n).toLocaleString('de-CH')}`;
export const lot = (id) => `Lot ${String(id).padStart(2, '0')}`;
export const shortHash = (h) => (h.length > 20 ? `${h.slice(0, 10)}…${h.slice(-6)}` : h);
export const shortPrincipal = (p) => (p.length > 14 ? `${p.slice(0, 5)}…${p.slice(-3)}` : p);

/**
 * Time left until `endNs`, such as "4m 05s" or "2d 3h".
 * @param {bigint} endNs  nanoseconds since 1970, as the canisters return times
 * @returns {string | null}  null once the time has passed
 */
export function countdown(endNs) {
  const ms = nsToMs(endNs) - Date.now();
  if (ms <= 0) return null;
  const s = Math.ceil(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m) return `${m}m ${sec}s`;
  return `${s}s`;
}

/**
 * Converts an <input type="date"> value to nanoseconds since 1970.
 * @param {string} value  "YYYY-MM-DD", or empty for now
 * @returns {bigint}
 */
export function dateInputToNs(value) {
  const ms = value ? Date.parse(value) : Date.now();
  return BigInt(ms) * 1_000_000n;
}

export const todayInput = () => new Date().toISOString().slice(0, 10);

// --- Timers ----------------------------------------------------------------

/**
 * Runs `fn` every `ms` while the tab is visible. A hidden tab makes no calls,
 * and coming back runs `fn` at once so the page catches up. Calls never overlap,
 * and a failed call keeps the last state on screen.
 * @param {number} ms
 * @param {() => Promise<void> | void} fn
 * @returns {() => void}  stops the timer
 */
export function every(ms, fn) {
  let running = false;
  const tick = async () => {
    if (document.hidden || running) return;
    running = true;
    try {
      await fn();
    } catch {
      /* keep the last state on screen */
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, ms);
  const onVisible = () => {
    if (!document.hidden) tick();
  };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
  };
}

// --- Feedback --------------------------------------------------------------

/**
 * Shows a short message in the corner. Errors stay a little longer.
 * @param {string} message
 * @param {'info' | 'success' | 'error'} [kind]
 */
export function toast(message, kind = 'info') {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.textContent = message;
  box.append(el);
  setTimeout(() => el.classList.add('leaving'), kind === 'error' ? 6000 : 3500);
  setTimeout(() => el.remove(), kind === 'error' ? 6400 : 3900);
}

/**
 * Runs an action triggered by `button`: disables it and shows `workingLabel`
 * while `fn` runs (update calls take a second or two), then restores it.
 * A thrown error is shown as a toast instead of propagating.
 * @template T
 * @param {HTMLButtonElement | null} button
 * @param {string} workingLabel
 * @param {() => Promise<T>} fn
 * @returns {Promise<T | undefined>}  fn's result, or undefined if it threw
 */
export async function run(button, workingLabel, fn) {
  const label = button?.innerHTML;
  if (button) {
    button.disabled = true;
    button.classList.add('working');
    button.textContent = workingLabel;
  }
  try {
    return await fn();
  } catch (e) {
    toast(errorText(e), 'error');
    return undefined;
  } finally {
    if (button && button.isConnected) {
      button.disabled = false;
      button.classList.remove('working');
      button.innerHTML = label;
    }
  }
}
