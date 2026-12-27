// Small helpers shared by the screens.

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function load(key) {
  try { return JSON.parse(localStorage.getItem('gsb.' + key)); } catch { return null; }
}
export function store(key, value) {
  try { localStorage.setItem('gsb.' + key, JSON.stringify(value)); } catch { /* private mode or full: carry on without */ }
}

/** Replace an element's contents, keeping keyboard focus on the same control (matched by data-k). */
export function swap(el, html) {
  const k = el.contains(document.activeElement) ? document.activeElement.dataset.k : null;
  el.innerHTML = html;
  if (k) el.querySelector(`[data-k="${k}"]`)?.focus({ preventScroll: true });
}
