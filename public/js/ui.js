import { esc } from './format.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// Les messages se placent au-dessus de ce qui est fixé en bas de l'écran (bouton
// Enregistrer, bandeau de comparaison, liste repliée) et disparaissent seuls ;
// un toucher sur le message le ferme tout de suite.
function toastOffset() {
  let top = innerHeight;
  for (const sel of ['.editor:not([hidden]) .editor-foot', '#cmp-tray:not([hidden])', '#results[data-state=peek]']) {
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      if (r.height && r.top < top && r.top > innerHeight * 0.5) top = r.top;
    }
  }
  return Math.max(0, innerHeight - top);
}

export function toast(message, { type = 'info', action, onAction, duration } = {}) {
  // confirmations brèves ; erreurs et messages avec action restent un peu plus longtemps
  duration ??= type === 'err' ? 6000 : action ? 6000 : 3500;
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', type === 'err' ? 'alert' : 'status');
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button class="btn" type="button">${esc(action)}</button>` : ''}`;
  let timer;
  const close = () => { clearTimeout(timer); el.remove(); };
  el.addEventListener('click', (e) => { if (!e.target.closest('button')) close(); });
  if (action) el.querySelector('button').addEventListener('click', () => { close(); onAction?.(); });
  box.style.bottom = `calc(${toastOffset() + 12}px + ${toastOffset() ? '0px' : 'var(--safe-b)'})`;
  while (box.children.length >= 3) box.firstElementChild.remove();
  box.append(el);
  timer = setTimeout(close, duration);
  return close;
}

export const icons = {
  commune: '<svg viewBox="0 0 24 24"><path d="M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6"/></svg>',
  localite: '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  address: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/></svg>',
  street: '<svg viewBox="0 0 24 24"><path d="M6 21 9 3M18 21 15 3M12 6v2M12 11v2M12 16v2"/></svg>',
  mine: '<svg viewBox="0 0 24 24"><path d="M3 11 12 4l9 7M5 10v10h14V10"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  photos: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="14" rx="2"/><circle cx="12" cy="13" r="3.5"/><path d="M8 6l1.5-2h5L16 6"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
};

export function badge(kind) {
  return kind === 'vente'
    ? '<span class="badge badge-vente"><i aria-hidden="true">V</i>Vendu</span>'
    : '<span class="badge badge-location"><i aria-hidden="true">L</i>Loué</span>';
}

export function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

export function isDesktop() { return window.matchMedia('(min-width: 900px)').matches; }
