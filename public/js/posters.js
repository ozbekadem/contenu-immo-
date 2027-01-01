// Espace « Affiches publicitaires » : suivi des panneaux posés sur le terrain.
// Données et filtres séparés des références : une affiche n'est jamais comptée comme une vente ou une location.
// À chaque entrée dans l'espace, la carte montre tous les emplacements actifs, toutes communes confondues.
import { api, uuid, hydratePhotos, NetworkError } from './api.js';
import { $, $$, toast, isDesktop, debounce, icons } from './ui.js';
import { esc, norm, date as fmtDate, haversine } from './format.js';
import { getMap, makeBasemap, getBasemap, paddingFor } from './map.js';
import { store } from './store.js';
import { placeAt, setSearchText, close as closeSuggestions } from './search.js';

let sites = [];
let loaded = false;
let loadError = null;
let layer = null;
let on = false;
let filter = null; // { level: 'commune' | 'localite', ins, cp, name, commune, bbox }
let showHistory = false;
let selectedId = null;
let hooks = { workspace: () => {} };

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Brussels' });
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const affLabel = (n) => plural(n, 'affiche', 'affiches');
const siteLabel = (n) => plural(n, 'emplacement', 'emplacements');
const ico = {
  address: icons.address,
  gps: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
  map: '<svg viewBox="0 0 24 24"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/></svg>',
};

// Pancarte : panneau sur deux pieds, avec le nombre d'affiches en place
export function board(n, { off = false, cls = '' } = {}) {
  return `<span class="aff-board${off ? ' off' : ''} ${cls}" aria-hidden="true"><svg viewBox="0 0 40 46"><path d="M12 28v16M28 28v16" stroke-width="3.2" stroke-linecap="round"/>`
    + `<rect x="2.5" y="2.5" width="35" height="26" rx="4" stroke-width="2.6"/></svg><b>${off ? '0' : n}</b></span>`;
}

const addrLine = (s) => (s.street ? `${s.street}${s.number ? ' ' + s.number : ''}` : 'Emplacement sans adresse');
const placeLine = (s) => [s.postal_code && s.localite ? `${s.postal_code} ${s.localite}` : s.localite || s.postal_code,
  s.commune && norm(s.commune) !== norm(s.localite) ? `commune de ${s.commune}` : null].filter(Boolean).join(' · ');

function matches(s) {
  if (!filter) return true;
  const inBox = () => { const [w, so, e, n] = filter.bbox || []; return filter.bbox && s.lng >= w && s.lng <= e && s.lat >= so && s.lat <= n; };
  if (filter.level === 'commune') return s.commune_ins ? s.commune_ins === filter.ins : inBox();
  if (s.localite) return norm(s.localite) === norm(filter.name) && (!s.postal_code || s.postal_code === filter.cp);
  return inBox();
}
const activeSites = () => sites.filter((s) => s.in_place > 0 && matches(s));
const historySites = () => sites.filter((s) => s.in_place <= 0 && matches(s));
const visibleSites = () => [...activeSites(), ...(showHistory ? historySites() : [])];
const filterName = () => (filter ? (filter.level === 'commune' ? filter.name : `${filter.name} (${filter.cp})`) : '');

// ---------------------------------------------------------------- Entrée / sortie de l'espace
export function init(h) {
  hooks = { ...hooks, ...h };
  $('#aff-results-head').addEventListener('click', () => {
    if (isDesktop()) return;
    const order = { peek: 'half', half: 'peek', full: 'half' };
    setPanel(order[$('#aff-results').dataset.state] || 'half');
  });
  swipe($('#aff-results-head'));
  $('#aff-results-list').addEventListener('click', onListClick);
  $('#aff-bar').addEventListener('click', onListClick);
  $('#aff-sheet-close').addEventListener('click', () => closeSheet());
  $('#aff-sheet-body').addEventListener('click', onSheetClick);
  $('#aff-sheet-body').addEventListener('submit', (e) => e.preventDefault());
}

export async function enter() {
  on = true;
  // chaque ouverture repart de la vue complète : aucun filtre de commune, ni celui des biens ni une tournée précédente
  filter = null; showHistory = false; selectedId = null;
  setSearchText('');
  const map = getMap();
  if (!layer) {
    layer = L.layerGroup();
    map.on('zoomend', () => { if (on) renderMap(); });
  }
  layer.addTo(map);
  $('#aff-bar').hidden = false;
  $('#aff-results').hidden = false;
  closeSheet({ silent: true });
  setPanel('peek');
  render();
  if (loaded) fitAll({ animate: false });
  const before = signature();
  await load();
  if (!on) return;
  render();
  if (!loaded || signature() !== before || !before) fitAll({ animate: false });
}

export function leave() {
  on = false;
  layer?.remove();
  closeSheet({ silent: true });
  closeEditor();
  $('#aff-bar').hidden = true;
  $('#aff-results').hidden = true;
}
export const isOn = () => on;

const signature = () => sites.map((s) => `${s.id}:${s.in_place}:${s.lat}:${s.lng}`).join('|');

async function load() {
  try {
    sites = await api('/posters');
    loaded = true; loadError = null;
  } catch (e) {
    loadError = e instanceof NetworkError ? 'Connexion nécessaire : les affiches s’affichent dès le retour du réseau.' : e.message;
    if (!loaded) sites = [];
  }
}

// ---------------------------------------------------------------- Affichage
function render() {
  renderBar();
  renderList();
  renderMap();
}

function renderBar() {
  const act = activeSites();
  const n = act.reduce((k, s) => k + s.in_place, 0);
  const hist = historySites().length;
  const totals = loaded || !loadError ? `<b>${siteLabel(act.length)}</b> <span class="aff-sep">·</span> <b>${affLabel(n)} en place</b>` : '<b>Affiches publicitaires</b>';
  $('#aff-bar').innerHTML = `<div class="aff-totals" id="aff-totals" aria-live="polite">${filter ? `<span class="aff-where">${esc(filterName())}</span> ` : ''}${totals}</div>
    ${filter ? '<div class="aff-bar-actions"><button type="button" class="btn btn-accent aff-all" data-act="all">Voir tous les emplacements</button></div>' : ''}
    ${hist || showHistory ? `<button type="button" class="chip aff-hist-chip${showHistory ? ' on' : ''}" data-act="history" aria-pressed="${showHistory}">Historique<span class="chip-count">${hist}</span></button>` : ''}`;
  $('#aff-results-count').textContent = loaded || !loadError ? siteLabel(act.length) : 'Affiches publicitaires';
  $('#aff-results-sort').textContent = `${loaded ? `${affLabel(n)} en place · ` : ''}${filter ? filterName() : 'toutes communes'}`;
}

function card(s) {
  const off = s.in_place <= 0;
  const since = off ? `retirée${s.installed > 1 ? 's' : ''} le ${fmtDate(s.removed_on)}` : `posée${s.in_place > 1 ? 's' : ''} depuis le ${fmtDate(s.first_pose)}`;
  return `<button type="button" class="aff-card${off ? ' off' : ''}${s.id === selectedId ? ' selected' : ''}" data-site="${s.id}">
    ${board(s.in_place, { off })}
    <span class="aff-card-main"><span class="aff-card-title">${esc(addrLine(s))}</span>
      <span class="aff-card-sub">${esc(placeLine(s) || 'Position choisie sur la carte')}</span>
      <span class="aff-card-meta"><b>${off ? 'Aucune affiche en place' : `${affLabel(s.in_place)} en place`}</b> · ${since}${s.is_demo ? ' <span class="tag-demo">Démo</span>' : ''}</span></span></button>`;
}

function renderList() {
  const box = $('#aff-results-list');
  if (!loaded && !loadError) { box.innerHTML = '<div class="skel-card"><div class="skel skel-line"></div><div class="skel skel-line" style="width:60%"></div></div>'.repeat(3); return; }
  const act = activeSites().sort(byPlace);
  const hist = historySites().sort(byPlace);
  let html = loadError ? `<p class="form-error">${esc(loadError)}</p>` : '';
  if (!sites.length && !loadError) {
    html += `<div class="empty"><strong>Aucun emplacement enregistré</strong><span>Ajoutez l’endroit où vous venez de poser une affiche : adresse, position actuelle ou point sur la carte.</span>
      <button type="button" class="btn btn-primary" data-act="add">Ajouter un emplacement</button></div>`;
  } else if (!act.length && filter) {
    html += `<div class="empty"><strong>Aucune affiche en place à ${esc(filterName())}</strong>
      <button type="button" class="btn btn-accent" data-act="all">Voir tous les emplacements</button></div>`;
  } else if (!act.length && sites.length) {
    html += '<div class="empty"><strong>Aucune affiche en place</strong><span>Les emplacements retirés restent dans l’historique.</span></div>';
  }
  html += act.map(card).join('');
  if (hist.length) {
    html += `<button type="button" class="aff-hist-toggle" data-act="history" aria-expanded="${showHistory}">${showHistory ? 'Masquer' : 'Afficher'} l’historique · ${siteLabel(hist.length)} sans affiche</button>`;
    if (showHistory) html += hist.map(card).join('');
  }
  box.innerHTML = html;
}
const byPlace = (a, b) => (a.commune || '').localeCompare(b.commune || '', 'fr') || (a.localite || '').localeCompare(b.localite || '', 'fr')
  || (a.street || '').localeCompare(b.street || '', 'fr') || (parseInt(a.number, 10) || 0) - (parseInt(b.number, 10) || 0);

// Repères : pancartes, regroupées en bulle quand elles se touchent (toucher la bulle zoome)
function renderMap() {
  if (!layer) return;
  layer.clearLayers();
  const map = getMap();
  const zoom = map.getZoom();
  const groups = [];
  for (const s of visibleSites()) {
    const p = map.project([s.lat, s.lng], zoom);
    const g = zoom < 18 && s.id !== selectedId && groups.find((k) => !k.sel && Math.abs(k.p.x - p.x) < 46 && Math.abs(k.p.y - p.y) < 46);
    if (g) g.items.push(s); else groups.push({ p, items: [s], sel: s.id === selectedId });
  }
  for (const g of groups) {
    if (g.items.length > 1) {
      const nAff = g.items.reduce((k, s) => k + Math.max(0, s.in_place), 0);
      const bounds = L.latLngBounds(g.items.map((s) => [s.lat, s.lng]));
      const m = L.marker(bounds.getCenter(), {
        icon: L.divIcon({ className: 'aff-icon', iconSize: [56, 56], iconAnchor: [28, 28],
          html: `<div class="aff-cluster" title="${g.items.length} emplacements : touchez pour zoomer"><b>${g.items.length}</b><small>${nAff ? `${nAff} aff.` : 'retirées'}</small></div>` }),
        keyboard: true, title: `${g.items.length} emplacements regroupés, ${affLabel(nAff)} en place`,
      });
      m.on('click', () => {
        if (bounds.getNorthEast().equals(bounds.getSouthWest(), 1e-6)) map.setView(bounds.getCenter(), 19);
        else map.fitBounds(bounds.pad(0.5), { ...paddingFor(), maxZoom: 19 });
      });
      m.addTo(layer);
      continue;
    }
    const s = g.items[0];
    const off = s.in_place <= 0;
    const m = L.marker([s.lat, s.lng], {
      icon: L.divIcon({ className: 'aff-icon', iconSize: [40, 46], iconAnchor: [20, 46],
        html: `<div class="aff-pin${s.id === selectedId ? ' selected' : ''}" data-site="${s.id}">${board(s.in_place, { off })}</div>` }),
      keyboard: true, riseOnHover: true, zIndexOffset: s.id === selectedId ? 10000 : off ? -1000 : 0,
      title: `${addrLine(s)} · ${off ? 'aucune affiche en place' : `${affLabel(s.in_place)} en place`}`,
    });
    m.on('click', () => openSite(s.id));
    m.addTo(layer);
  }
}

// Cadre la carte sur tous les emplacements où au moins une affiche est en place (ou sur la tournée choisie)
export function fitAll({ animate = true } = {}) {
  const map = getMap();
  const pts = activeSites().map((s) => [s.lat, s.lng]);
  const pad = paddingFor();
  if (pts.length === 1) map.setView(pts[0], 16, { animate });
  else if (pts.length) map.fitBounds(L.latLngBounds(pts), { ...pad, animate, maxZoom: 16 });
  else if (filter?.bbox) { const [w, s, e, n] = filter.bbox; map.fitBounds([[s, w], [n, e]], { ...pad, animate, maxZoom: 16 }); }
  else if (!sites.length) { const c = store.config.mapStart; map.setView([c.lat, c.lng], c.zoom, { animate }); }
}

// ---------------------------------------------------------------- Recherche d'une commune ou d'une localité (tournée)
export function onSearchPick(item) {
  closeSuggestions();
  if (item.type === 'commune') filter = { level: 'commune', ins: item.c.ins, name: item.c.name, bbox: item.c.b };
  else if (item.type === 'localite') filter = { level: 'localite', ins: item.l.ins, cp: item.l.cp, name: item.l.l, commune: item.l.c, bbox: item.l.b };
  else if (item.type === 'address') {
    setSearchText(item.r.label);
    getMap().setView([item.r.lat, item.r.lng], 17);
    return;
  } else return;
  closeSheet({ silent: true });
  setSearchText(filter.level === 'commune' ? `${filter.name} (commune)` : `${filter.name} (${filter.cp})`);
  render();
  fitAll();
  if (!isDesktop()) setPanel('peek'); // la carte de la tournée reste entièrement visible
}

export function clearFilter() {
  filter = null;
  setSearchText('');
  closeSuggestions();
  render();
  fitAll();
}

function onListClick(e) {
  const b = e.target.closest('[data-act], [data-site]');
  if (!b) return;
  if (b.dataset.site) { openSite(b.dataset.site, { pan: true }); return; }
  if (b.dataset.act === 'all') clearFilter();
  else if (b.dataset.act === 'history') { showHistory = !showHistory; render(); }
  else if (b.dataset.act === 'add') openNew();
}

// ---------------------------------------------------------------- Panneau de liste (smartphone)
function setPanel(state) {
  const el = $('#aff-results');
  el.dataset.state = state;
  $('#aff-results-toggle').textContent = state === 'peek' ? 'Voir la liste' : 'Voir la carte';
}
function swipe(head) {
  let y0 = null;
  head.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
  head.addEventListener('touchend', (e) => {
    if (y0 == null) return;
    const dy = e.changedTouches[0].clientY - y0;
    const s = $('#aff-results').dataset.state;
    if (Math.abs(dy) > 40) e.preventDefault();
    if (dy < -40) setPanel(s === 'peek' ? 'half' : 'full');
    else if (dy > 40) setPanel(s === 'full' ? 'half' : 'peek');
    y0 = null;
  });
}

// ---------------------------------------------------------------- Fiche d'un emplacement
const siteById = (id) => sites.find((s) => s.id === id);

export function openSite(id, { pan = false } = {}) {
  const s = siteById(id);
  if (!s) return;
  selectedId = id;
  $('#aff-sheet').hidden = false;
  hooks.workspace();
  renderSheet();
  renderList();
  renderMap();
  setTimeout(() => {
    const map = getMap();
    map.invalidateSize({ pan: false });
    if (pan || !map.getBounds().contains([s.lat, s.lng])) revealPoint(s);
  }, 30);
}

function revealPoint(s) {
  const map = getMap();
  const size = map.getSize();
  const desktop = isDesktop();
  if (map.getZoom() < 15) map.setView([s.lat, s.lng], 16, { animate: false });
  const p = map.latLngToContainerPoint([s.lat, s.lng]);
  const bottom = desktop ? size.y : size.y * 0.3;
  const target = desktop ? L.point(size.x / 2, size.y / 2) : L.point(size.x / 2, bottom * 0.6);
  if (p.x < 50 || p.x > size.x - 60 || p.y < 60 || p.y > bottom - 20 || !desktop) map.panBy(p.subtract(target), { animate: true });
}

export function closeSheet({ silent = false } = {}) {
  const was = !$('#aff-sheet').hidden;
  $('#aff-sheet').hidden = true;
  $('#aff-sheet-body').innerHTML = '';
  selectedId = null;
  hooks.workspace();
  if (!silent && was) { renderList(); renderMap(); setTimeout(() => getMap().invalidateSize({ pan: false }), 30); }
}

function renderSheet(panel = null) {
  const s = siteById(selectedId);
  if (!s) { closeSheet(); return; }
  const off = s.in_place <= 0;
  $('#aff-sheet-title').textContent = off ? 'Emplacement (historique)' : 'Emplacement d’affichage';
  const hist = [...s.events].reverse().map((e) => `<li class="${e.kind}"><span>${fmtDate(e.event_date)}</span><b>${e.kind === 'pose'
    ? `${affLabel(e.qty)} posée${e.qty > 1 ? 's' : ''}` : `${affLabel(e.qty)} retirée${e.qty > 1 ? 's' : ''}`}</b></li>`).join('');
  const photos = s.photos.slice(0, 6).map((p) => `<img class="aff-photo skel" data-photo="${p.id}" alt="Photo de l’emplacement">`).join('');
  $('#aff-sheet-body').innerHTML = `<div class="aff-detail">
    <div class="aff-state${off ? ' off' : ''}">${board(s.in_place, { off, cls: 'lg' })}
      <div><b class="aff-count" id="aff-count">${off ? 'Aucune affiche en place' : `${affLabel(s.in_place)} en place`}</b>
      <span>${off ? `Dernière affiche retirée le ${fmtDate(s.removed_on)}` : `Première pose le ${fmtDate(s.first_pose)}${s.installed > s.in_place ? ` · ${s.installed - s.in_place} déjà retirée${s.installed - s.in_place > 1 ? 's' : ''}` : ''}`}</span></div></div>
    <div><h2 class="aff-addr">${esc(addrLine(s))}${s.is_demo ? ' <span class="tag-demo">Démo – données fictives</span>' : ''}</h2>
      <p class="aff-sub">${esc(placeLine(s) || 'Position choisie sur la carte')}</p></div>
    ${s.note ? `<p class="aff-note">${esc(s.note)}</p>` : ''}
    ${photos ? `<div class="aff-photos">${photos}</div>` : ''}
    <div class="aff-actions">
      ${off ? '' : '<button type="button" class="btn btn-secondary" data-act="remove">Retirer des affiches</button>'}
      <button type="button" class="btn ${off ? 'btn-primary' : 'btn-secondary'}" data-act="pose">${off ? 'Reposer des affiches ici' : 'Ajouter des affiches'}</button>
    </div>
    <div id="aff-panel">${panel ? panelHtml(panel, s) : ''}</div>
    <section class="aff-history"><h3>Historique</h3><ol>${hist || '<li>Aucune opération</li>'}</ol></section>
    <div class="aff-more">
      <button type="button" class="btn btn-ghost" data-act="edit">Modifier l’emplacement</button>
      <button type="button" class="btn btn-danger-text" data-act="delete">Supprimer (erreur d’encodage)</button>
    </div></div>`;
  hydratePhotos($('#aff-sheet-body'));
}

function stepper(name, value, max) {
  return `<div class="stepper" data-stepper><button type="button" class="icon-btn" data-step="-1" aria-label="Une affiche de moins">−</button>
    <input name="${name}" type="number" inputmode="numeric" min="1" max="${max}" value="${value}" aria-label="Nombre d’affiches">
    <button type="button" class="icon-btn" data-step="1" aria-label="Une affiche de plus">+</button></div>`;
}

function panelHtml(kind, s) {
  if (kind === 'remove') {
    return `<form class="aff-form" data-form="remove"><h3>Retirer des affiches</h3>
      <label class="field"><span class="field-label">Nombre d’affiches retirées <span class="opt">(sur ${s.in_place} en place)</span></span>${stepper('qty', 1, s.in_place)}</label>
      <label class="field"><span class="field-label">Date du retrait</span><input name="date" type="date" value="${today()}" max="${today()}" required></label>
      <p class="form-error" data-form-error hidden></p>
      <div class="aff-form-actions"><button type="button" class="btn btn-ghost" data-act="cancel-panel">Annuler</button>
        <button type="button" class="btn btn-primary" data-act="do-remove">Retirer <span data-qty-label>1 affiche</span></button>
        ${s.in_place > 1 ? `<button type="button" class="btn btn-danger" data-act="do-remove-all">Tout retirer (${s.in_place})</button>` : ''}</div></form>`;
  }
  return `<form class="aff-form" data-form="pose"><h3>${s.in_place > 0 ? 'Ajouter des affiches' : 'Reposer des affiches'}</h3>
    <label class="field"><span class="field-label">Nombre d’affiches posées</span>${stepper('qty', 1, 99)}</label>
    <label class="field"><span class="field-label">Date de pose</span><input name="date" type="date" value="${today()}" max="${today()}" required></label>
    <p class="form-error" data-form-error hidden></p>
    <div class="aff-form-actions"><button type="button" class="btn btn-ghost" data-act="cancel-panel">Annuler</button>
      <button type="button" class="btn btn-primary" data-act="do-pose">Enregistrer la pose</button></div></form>`;
}

function onStep(b) {
  const input = b.closest('[data-stepper]').querySelector('input');
  const v = Math.min(Number(input.max) || 99, Math.max(1, (parseInt(input.value, 10) || 1) + Number(b.dataset.step)));
  input.value = v;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function onSheetClick(e) {
  const st = e.target.closest('[data-step]');
  if (st) { onStep(st); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const s = siteById(selectedId);
  if (!s) return;
  const act = b.dataset.act;
  if (act === 'remove' || act === 'pose') {
    renderSheet(act);
    const form = $('#aff-panel form');
    form.addEventListener('input', () => {
      const n = parseInt(form.qty.value, 10) || 1;
      const l = form.querySelector('[data-qty-label]'); if (l) l.textContent = affLabel(n);
    });
    form.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return;
  }
  if (act === 'cancel-panel') { renderSheet(); return; }
  if (act === 'edit') { openEdit(s); return; }
  if (act === 'delete') {
    if (!confirm('Supprimer définitivement cet emplacement et tout son historique ?\nÀ utiliser uniquement pour corriger une erreur d’encodage : pour une affiche enlevée, utilisez « Retirer des affiches ».')) return;
    try { await api(`/posters/delete/${s.id}`, { method: 'POST' }); } catch (ex) { toast(ex.message, { type: 'err' }); return; }
    closeSheet({ silent: true });
    await load(); render();
    toast('Emplacement supprimé', { type: 'ok' });
    return;
  }
  if (act === 'do-remove' || act === 'do-remove-all' || act === 'do-pose') {
    const form = b.closest('form');
    const kind = act === 'do-pose' ? 'pose' : 'retrait';
    const qty = act === 'do-remove-all' ? s.in_place : parseInt(form.qty.value, 10);
    const err = form.querySelector('[data-form-error]');
    const d = form.date.value;
    const bad = !Number.isInteger(qty) || qty < 1 || (kind === 'retrait' && qty > s.in_place) ? `Indiquez un nombre entre 1 et ${kind === 'retrait' ? s.in_place : 99}.`
      : !d ? 'Indiquez la date.' : d > today() ? 'La date ne peut pas être dans le futur.' : '';
    if (bad) { err.textContent = bad; err.hidden = false; return; }
    $$('button', form).forEach((x) => { x.disabled = true; });
    try {
      await api('/posters/save', { method: 'POST', body: { site: { id: s.id }, event: { id: uuid(), kind, qty, event_date: d } } });
    } catch (ex) {
      err.textContent = ex instanceof NetworkError ? 'Connexion impossible : rien n’a été enregistré. Réessayez.' : ex.message;
      err.hidden = false;
      $$('button', form).forEach((x) => { x.disabled = false; });
      return;
    }
    await load();
    const now = siteById(s.id);
    if (kind === 'retrait' && now && now.in_place <= 0) {
      closeSheet({ silent: true });
      render();
      toast('Dernière affiche retirée : l’emplacement quitte la carte et reste dans l’historique.', { type: 'ok', duration: 6000 });
    } else {
      render();
      renderSheet();
      toast(kind === 'pose' ? `${affLabel(qty)} ajoutée${qty > 1 ? 's' : ''} · ${affLabel(now.in_place)} en place`
        : `${affLabel(qty)} retirée${qty > 1 ? 's' : ''} · ${affLabel(now.in_place)} encore en place`, { type: 'ok' });
    }
  }
}

// ---------------------------------------------------------------- Formulaire : nouvel emplacement / modification
let f = null;
let miniMap = null;
let pin = null;
let addrResults = [];

const emptyForm = () => ({
  mode: 'new', id: uuid(), street: '', number: '', postal_code: '', localite: '', commune: '', commune_ins: '',
  lat: null, lng: null, position_source: 'manuel', note: '', qty: 1, date: today(), photo: null, how: null, attachTo: null,
});

export function openNew() {
  if (navigator.onLine === false) { toast('Hors connexion : l’ajout d’un emplacement sera possible au retour du réseau.', { type: 'err' }); return; }
  f = emptyForm();
  renderEditor();
}

function openEdit(s) {
  f = { ...emptyForm(), mode: 'edit', id: s.id, street: s.street || '', number: s.number || '', postal_code: s.postal_code || '', localite: s.localite || '',
    commune: s.commune || '', commune_ins: s.commune_ins || '', lat: s.lat, lng: s.lng, position_source: s.position_source, note: s.note || '', is_demo: s.is_demo };
  renderEditor();
}

export const editorOpen = () => !$('#aff-editor').hidden;
function closeEditor() {
  const ed = $('#aff-editor');
  if (!ed || ed.hidden) return;
  ed.hidden = true;
  ed.innerHTML = '';
  if (miniMap) { miniMap.remove(); miniMap = null; pin = null; }
  f = null;
}

function renderEditor() {
  const ed = $('#aff-editor');
  const isNew = f.mode === 'new';
  ed.innerHTML = `<div class="editor-shell">
    <header class="editor-head"><button type="button" class="icon-btn" data-act="close" aria-label="Fermer">${icons.x}</button>
      <h2 id="aff-editor-title">${isNew ? 'Nouvel emplacement d’affichage' : 'Modifier l’emplacement'}</h2></header>
    <div class="editor-body"><div class="editor-inner">
      <section class="card"><h3><span class="step">1</span>Où se trouve l’affiche ?</h3>
        <div class="aff-how" role="group" aria-label="Choisir l’emplacement">
          <button type="button" class="aff-how-btn" data-how="address">${ico.address}<span>Taper une adresse</span></button>
          <button type="button" class="aff-how-btn" data-how="gps">${ico.gps}<span>Ma position</span></button>
          <button type="button" class="aff-how-btn" data-how="map">${ico.map}<span>Choisir sur la carte</span></button>
        </div>
        <div class="addr-search-wrap aff-addr-wrap" id="aff-addr-wrap" hidden>
          <label class="field"><span class="field-label">Adresse</span>
            <input id="aff-addr" type="search" autocomplete="off" spellcheck="false" placeholder="Rue, numéro, localité" enterkeyhint="search"></label>
          <div class="suggestions" id="aff-addr-sugg" hidden></div>
        </div>
        <div class="mini-map aff-mini-map" id="aff-mini-map" aria-label="Carte de placement de l’affiche"></div>
        <p class="geo-status" id="aff-geo" role="status">${f.lat ? 'Faites glisser la pancarte pour viser la bonne façade.' : 'Choisissez une des trois façons ci-dessus, ou touchez directement la carte.'}</p>
        <div id="aff-existing"></div>
        <details class="fold" id="aff-addr-fold"><summary>Adresse enregistrée <small id="aff-addr-summary">${esc(summaryText())}</small></summary>
          <div class="fold-body grid-2">
            <label class="field"><span class="field-label">Rue <span class="opt">(facultatif)</span></span><input data-k="street" maxlength="150" value="${esc(f.street)}"></label>
            <label class="field"><span class="field-label">Numéro <span class="opt">(facultatif)</span></span><input data-k="number" maxlength="20" value="${esc(f.number)}"></label>
            <label class="field"><span class="field-label">Code postal</span><input data-k="postal_code" inputmode="numeric" maxlength="4" value="${esc(f.postal_code)}"></label>
            <label class="field"><span class="field-label">Localité</span><input data-k="localite" maxlength="80" value="${esc(f.localite)}"></label>
          </div></details>
        <span class="field-error" data-error="site.position" hidden></span>
      </section>
      <section class="card"><h3><span class="step">2</span>${isNew ? 'Affiches posées' : 'Note'}</h3>
        ${isNew ? `<div class="grid-2">
          <label class="field"><span class="field-label">Date de pose</span><input id="aff-date" type="date" value="${f.date}" max="${today()}" required></label>
          <label class="field"><span class="field-label">Nombre d’affiches</span>${stepper('qty', f.qty, 99)}</label>
        </div>
        <span class="field-error" data-error="event" hidden></span>
        <div class="field"><span class="field-label">Photo <span class="opt">(facultatif)</span></span>
          <div id="aff-photo-zone">${photoZone()}</div><input type="file" id="aff-photo-input" accept="image/*" hidden></div>` : ''}
        <label class="field"><span class="field-label">Note <span class="opt">(facultatif)</span></span>
          <textarea id="aff-note" maxlength="500" rows="2" placeholder="ex. sur la clôture, côté parking">${esc(f.note)}</textarea></label>
      </section>
    </div></div>
    <footer class="editor-foot"><span class="save-msg" id="aff-save-msg" role="status"></span>
      <button type="button" class="btn btn-ghost" data-act="close">Annuler</button>
      <button type="button" class="btn btn-primary" data-act="save">Enregistrer</button></footer></div>`;
  ed.hidden = false;
  bindEditor();
  initMiniMap();
}

const summaryText = () => (f.street || f.localite ? [`${f.street}${f.number ? ' ' + f.number : ''}`.trim(), [f.postal_code, f.localite].filter(Boolean).join(' ')].filter(Boolean).join(', ') : 'facultatif · pour un terrain sans numéro, laissez vide');

function photoZone() {
  if (!f.photo) return '<button type="button" class="gal-add aff-photo-add" data-act="photo"><span>+</span>Ajouter une photo</button>';
  return `<figure class="aff-photo-prev"><img src="${f.photo.dataUrl}" alt="Photo de l’affiche"><button type="button" class="btn btn-ghost" data-act="photo-remove">Retirer la photo</button></figure>`;
}

function bindEditor() {
  const ed = $('#aff-editor');
  ed.onclick = async (e) => {
    const st = e.target.closest('[data-step]');
    if (st) { onStep(st); return; }
    const how = e.target.closest('[data-how]');
    if (how) { chooseHow(how.dataset.how); return; }
    const sg = e.target.closest('[data-aff-sugg]');
    if (sg) { pickAddress(Number(sg.dataset.affSugg)); return; }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'close') closeEditor();
    else if (b.dataset.act === 'save') save();
    else if (b.dataset.act === 'photo') $('#aff-photo-input').click();
    else if (b.dataset.act === 'photo-remove') { f.photo = null; $('#aff-photo-zone').innerHTML = photoZone(); }
    else if (b.dataset.act === 'attach') { f.attachTo = b.dataset.id; checkExisting(); }
    else if (b.dataset.act === 'detach') { f.attachTo = 'no'; checkExisting(); }
  };
  ed.oninput = (e) => {
    const k = e.target.dataset.k;
    if (k) { f[k] = e.target.value; if (k === 'postal_code' || k === 'localite') f.commune_ins = ''; $('#aff-addr-summary').textContent = summaryText(); }
    if (e.target.name === 'qty') f.qty = parseInt(e.target.value, 10) || 1;
    if (e.target.id === 'aff-date') f.date = e.target.value;
    if (e.target.id === 'aff-note') f.note = e.target.value;
  };
  $('#aff-addr')?.addEventListener('input', debounce(addressSearch, 250));
  $('#aff-photo-input')?.addEventListener('change', onPhoto);
}

function chooseHow(how) {
  f.how = how;
  $$('#aff-editor [data-how]').forEach((b) => b.classList.toggle('on', b.dataset.how === how));
  $('#aff-addr-wrap').hidden = how !== 'address';
  if (how === 'address') { $('#aff-addr').focus(); setGeo('', 'Tapez la rue et le numéro, puis choisissez l’adresse dans la liste.'); }
  else if (how === 'gps') locateMe();
  else setGeo('', 'Touchez la carte à l’endroit de l’affiche, puis faites glisser la pancarte si nécessaire.');
}

function setGeo(cls, text) { const el = $('#aff-geo'); if (el) { el.className = `geo-status ${cls}`; el.textContent = text; } }

async function addressSearch() {
  const q = $('#aff-addr').value.trim();
  const box = $('#aff-addr-sugg');
  if (q.length < 3) { box.hidden = true; return; }
  const c = getMap().getCenter();
  try { addrResults = await api(`/geo/search?q=${encodeURIComponent(q)}&lat=${c.lat}&lng=${c.lng}`); }
  catch { box.innerHTML = '<div class="sugg-empty">Service d’adresses indisponible : touchez la carte pour placer l’affiche.</div>'; box.hidden = false; return; }
  box.innerHTML = addrResults.length
    ? addrResults.map((r, i) => `<button type="button" class="sugg" data-aff-sugg="${i}"><span class="sugg-ico">${r.level === 'adresse' ? icons.address : icons.street}</span>
      <span class="sugg-main"><span class="sugg-title">${esc(r.label)}</span><span class="sugg-sub">${r.level === 'rue' ? 'Rue sans numéro · ' : ''}${esc(r.sub || '')}</span></span></button>`).join('')
    : '<div class="sugg-empty">Aucune adresse trouvée. Essayez « rue numéro localité », ou touchez la carte.</div>';
  box.hidden = false;
}

function pickAddress(i) {
  const r = addrResults[i];
  if (!r) return;
  $('#aff-addr-sugg').hidden = true;
  $('#aff-addr').value = r.label;
  Object.assign(f, { street: r.street || '', number: r.number || '', postal_code: r.postal_code || '', localite: r.localite || '', commune: r.commune || '', commune_ins: r.commune_ins || '' });
  syncAddrFields();
  placePin(r.lat, r.lng, 18, 'icar');
  setGeo('ok', r.level === 'adresse' ? 'Adresse trouvée. Faites glisser la pancarte sur la façade exacte si nécessaire.' : 'Rue trouvée (sans numéro) : faites glisser la pancarte à l’endroit exact.');
}

function locateMe() {
  if (!navigator.geolocation) { setGeo('err', 'Localisation indisponible sur cet appareil : touchez la carte.'); return; }
  setGeo('', 'Recherche de votre position…');
  navigator.geolocation.getCurrentPosition(async (p) => {
    if (!f) return;
    placePin(p.coords.latitude, p.coords.longitude, 18, 'gps');
    setGeo('ok', `Position trouvée (précision ± ${Math.round(p.coords.accuracy)} m). Faites glisser la pancarte si nécessaire.`);
    await fillFromPosition();
  }, () => setGeo('err', 'Position introuvable. Autorisez la localisation pour ce site, ou touchez la carte.'), { enableHighAccuracy: true, timeout: 12000 });
}

// Adresse la plus proche du point choisi (registre officiel), sinon la localité qui le contient
async function fillFromPosition() {
  const lat = f.lat, lng = f.lng;
  let r = null;
  try { r = await api(`/geo/reverse?lat=${lat}&lng=${lng}`); } catch { /* service indisponible */ }
  if (!f || f.lat !== lat) return;
  const place = placeAt(lat, lng);
  if (r?.street) Object.assign(f, { street: r.street, number: r.number || '', postal_code: r.postal_code || place?.postal_code || '', localite: r.localite || place?.localite || '', commune: r.commune || place?.commune || '', commune_ins: r.commune_ins || place?.commune_ins || '' });
  else if (place) Object.assign(f, { street: '', number: '', ...place });
  syncAddrFields();
  checkExisting();
}

function syncAddrFields() {
  for (const k of ['street', 'number', 'postal_code', 'localite']) { const el = $(`#aff-editor [data-k="${k}"]`); if (el) el.value = f[k] || ''; }
  const sm = $('#aff-addr-summary'); if (sm) sm.textContent = summaryText();
}

const pinIcon = () => L.divIcon({ className: 'aff-icon', iconSize: [40, 46], iconAnchor: [20, 46], html: `<div class="aff-pin selected">${board(f?.qty || 1)}</div>` });

function initMiniMap() {
  const el = $('#aff-mini-map');
  if (miniMap) { miniMap.remove(); miniMap = null; }
  pin = null;
  const c = f.lat ? { lat: f.lat, lng: f.lng } : getMap().getCenter();
  miniMap = L.map(el, { zoomControl: true, attributionControl: true }).setView([c.lat, c.lng], f.lat ? 18 : Math.max(14, Math.min(getMap().getZoom(), 16)));
  miniMap.attributionControl.setPrefix(false);
  makeBasemap(getBasemap()).addTo(miniMap);
  if (f.lat) placePin(f.lat, f.lng);
  miniMap.on('click', async (e) => {
    const first = !f.lat;
    placePin(e.latlng.lat, e.latlng.lng, Math.max(miniMap.getZoom(), 17), 'manuel');
    setGeo('ok', 'Emplacement placé. Faites glisser la pancarte pour l’ajuster.');
    if (f.how !== 'address' || first) await fillFromPosition();
  });
  setTimeout(() => miniMap?.invalidateSize(), 60);
}

function placePin(lat, lng, zoom, source) {
  if (!miniMap) return;
  f.lat = +lat.toFixed(7); f.lng = +lng.toFixed(7);
  if (source) f.position_source = source;
  if (!pin) {
    pin = L.marker([lat, lng], { draggable: true, icon: pinIcon(), autoPan: true, keyboard: true, title: 'Affiche (faites glisser pour ajuster)' }).addTo(miniMap);
    pin.on('dragend', async () => {
      const p = pin.getLatLng();
      f.lat = +p.lat.toFixed(7); f.lng = +p.lng.toFixed(7);
      f.position_source = 'manuel';
      setGeo('ok', 'Pancarte déplacée : elle sera enregistrée à cet endroit précis.');
      // adresse tapée : on la garde (ex. commerce d'angle) ; sinon l'adresse suit le point
      if (f.how !== 'address' || !f.street) await fillFromPosition(); else checkExisting();
    });
  } else pin.setLatLng([lat, lng]);
  if (zoom) miniMap.setView([lat, lng], zoom, { animate: false }); // sans animation : fermer le formulaire aussitôt reste sûr
  const err = $('#aff-editor [data-error="site.position"]'); if (err) err.hidden = true;
  checkExisting();
}

// Un emplacement actif existe déjà ici : proposer d'y ajouter les affiches plutôt que de créer un doublon
function checkExisting() {
  const box = $('#aff-existing');
  if (!box || f.mode !== 'new' || !f.lat) return;
  const near = sites.filter((s) => s.in_place > 0 && (haversine({ lat: s.lat, lng: s.lng }, { lat: f.lat, lng: f.lng }) <= 20
    || (f.street && s.street && norm(s.street) === norm(f.street) && norm(s.number || '') === norm(f.number || '') && s.postal_code === f.postal_code && f.number)));
  const s = near[0];
  if (!s) { box.innerHTML = ''; if (f.attachTo && f.attachTo !== 'no') f.attachTo = null; return; }
  if (f.attachTo === s.id) {
    box.innerHTML = `<div class="info-banner"><b>Les affiches seront ajoutées à l’emplacement existant : ${esc(addrLine(s))} (${affLabel(s.in_place)} en place).</b>
      <button type="button" class="btn btn-ghost" data-act="detach">Créer plutôt un emplacement séparé</button></div>`;
  } else {
    box.innerHTML = `<div class="info-banner"><b>Un emplacement actif existe déjà ici : ${esc(addrLine(s))} · ${affLabel(s.in_place)} en place.</b>
      <span>Ajoutez-y vos affiches pour garder un seul repère.</span>
      <button type="button" class="btn btn-primary" data-act="attach" data-id="${s.id}">Ajouter à cet emplacement</button></div>`;
    if (f.attachTo !== 'no') f.attachTo = null;
  }
}

async function resize(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}
async function onPhoto(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try { f.photo = { id: uuid(), dataUrl: await resize(file) }; } catch { toast('Cette image n’a pas pu être lue. Essayez une photo JPEG ou PNG.', { type: 'err' }); return; }
  $('#aff-photo-zone').innerHTML = photoZone();
}

let saving = false;
async function save() {
  if (saving || !f) return;
  const msg = $('#aff-save-msg');
  const posErr = $('#aff-editor [data-error="site.position"]');
  const evErr = $('#aff-editor [data-error="event"]');
  if (posErr) posErr.hidden = true;
  if (evErr) evErr.hidden = true;
  if (!f.lat) {
    posErr.textContent = 'Indiquez où se trouve l’affiche : adresse, position actuelle ou point sur la carte.';
    posErr.hidden = false; posErr.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return;
  }
  if (f.mode === 'new' && (!(f.qty >= 1 && f.qty <= 99) || !f.date || f.date > today())) {
    evErr.textContent = !f.date || f.date > today() ? 'Indiquez une date de pose qui n’est pas dans le futur.' : 'Indiquez un nombre d’affiches entre 1 et 99.';
    evErr.hidden = false; return;
  }
  if (!f.commune_ins && f.postal_code && f.localite) {
    const p = placeAt(f.lat, f.lng);
    if (p && p.postal_code === f.postal_code) { f.commune = p.commune; f.commune_ins = p.commune_ins; }
  }
  saving = true;
  const btn = $('#aff-editor [data-act="save"]'); btn.disabled = true;
  const attach = f.attachTo && f.attachTo !== 'no' ? f.attachTo : null;
  const siteId = attach || f.id;
  try {
    let photo = null;
    if (f.photo) {
      msg.textContent = 'Envoi de la photo…';
      const blob = await (await fetch(f.photo.dataUrl)).blob();
      photo = await api(`/posters/photo/${f.photo.id}`, { method: 'POST', raw: blob });
    }
    msg.textContent = 'Enregistrement…';
    const site = attach ? { id: attach } : {
      id: f.id, street: f.street, number: f.number, postal_code: f.postal_code, localite: f.localite, commune: f.commune, commune_ins: f.commune_ins,
      lat: f.lat, lng: f.lng, position_source: f.position_source, note: f.note, is_demo: Boolean(f.is_demo),
    };
    const event = f.mode === 'new' ? { id: uuid(), kind: 'pose', qty: f.qty, event_date: f.date } : null;
    await api('/posters/save', { method: 'POST', body: { site, event, photo } });
  } catch (e) {
    msg.textContent = '';
    toast(e instanceof NetworkError ? 'Connexion impossible : rien n’a été enregistré. Votre saisie est conservée, réessayez.' : e.message, { type: 'err', duration: 8000 });
    saving = false; btn.disabled = false;
    return;
  }
  saving = false;
  const mode = f.mode, qty = f.qty;
  closeEditor();
  await load();
  const s = siteById(siteId);
  if (s && !matches(s)) { filter = null; setSearchText(''); }
  render();
  if (s) openSite(siteId, { pan: true });
  toast(mode === 'new' ? `${affLabel(qty)} enregistrée${qty > 1 ? 's' : ''} · ${affLabel(s?.in_place || qty)} en place ici` : 'Emplacement modifié', { type: 'ok' });
}

// Sortie de session ou mode client : on oublie tout ce qui était affiché
export function reset() { sites = []; loaded = false; filter = null; selectedId = null; }
