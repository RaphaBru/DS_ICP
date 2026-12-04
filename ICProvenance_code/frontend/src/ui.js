// Small rendering and formatting helpers shared by all views.

// --- HTML templating -------------------------------------------------------
// html`...` escapes every interpolated value unless it is itself the result of
// html`...` (or raw()). Arrays are joined, and null / undefined / false render
// as nothing, so `${cond && html`...`}` works.

class Raw {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}

export const raw = (s) => new Raw(String(s));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

function part(v) {
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(part).join('');
  if (v === null || v === undefined || v === false) return '';
  return esc(v);
}

export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => { out += part(v) + strings[i + 1]; });
  return new Raw(out);
}

export function render(el, content) {
  el.innerHTML = String(content);
}

// --- Canister results ------------------------------------------------------

// Turns { __kind__: 'err', err } into a thrown Error and returns `ok` otherwise.
export function unwrap(result) {
  if (result && result.__kind__ === 'err') throw new Error(result.err);
  return result && result.__kind__ === 'ok' ? result.ok : result;
}

// Agent errors carry a long technical dump; keep the human-readable part.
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
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });

export const fmtClock = (ns) =>
  toDate(ns).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export const chf = (n) => `CHF ${Number(n).toLocaleString('de-CH')}`;
export const lot = (id) => `Lot ${String(id).padStart(2, '0')}`;
export const shortHash = (h) => (h.length > 20 ? `${h.slice(0, 10)}…${h.slice(-6)}` : h);
export const shortPrincipal = (p) => (p.length > 14 ? `${p.slice(0, 5)}…${p.slice(-3)}` : p);

// "4m 05s" until endNs, or null once it has passed.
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

// <input type="date"> value -> nanoseconds since 1970 (today if empty)
export function dateInputToNs(value) {
  const ms = value ? Date.parse(value) : Date.now();
  return BigInt(ms) * 1_000_000n;
}

export const todayInput = () => new Date().toISOString().slice(0, 10);

// --- Timers ----------------------------------------------------------------

// Runs `fn` every `ms` while the tab is visible. A hidden tab makes no calls;
// coming back runs `fn` at once so the page catches up. Calls never overlap.
// Returns a function that stops it.
export function every(ms, fn) {
  let running = false;
  const tick = async () => {
    if (document.hidden || running) return;
    running = true;
    try { await fn(); } catch { /* keep the last state on screen */ } finally { running = false; }
  };
  const timer = setInterval(tick, ms);
  const onVisible = () => { if (!document.hidden) tick(); };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
  };
}

// --- Feedback --------------------------------------------------------------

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

// Disables `button` while `fn` runs (update calls take a second or two) and
// reports a thrown error as a toast. Returns fn's result, or undefined on error.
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
