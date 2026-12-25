// Phase 4 : comparer 2 à 4 références côte à côte.
// Sélection depuis la liste (case « Comparer ») ou depuis la fiche ouverte sur la carte (« Ajouter à la comparaison »).
// Règles :
//  · ventes et locations ne sont jamais comparées entre elles (une référence pour chaque genre) ;
//  · un prix demandé n'est jamais comparé à un prix réellement obtenu : seuls les montants obtenus ont des écarts ;
//  · aucune estimation : seulement les chiffres encodés, « Inconnu » quand l'information manque ;
//  · jamais de notes personnelles ni de source dans le tableau (il peut être montré au client) ;
//  · lecture seule : la comparaison ne modifie aucune donnée.
// La sélection est gardée pendant la visite (sessionStorage) et vidée à la fermeture de l'application.
import { store } from './store.js';
import { hydratePhotos } from './api.js';
import { analyse, txDate } from './commercial.js';
import { haversine, distance as fmtDist, esc, number, obtainedOf, askedOf } from './format.js';
import { $, toast, icons } from './ui.js';
import { isClient, streetLine, clientDistance, coverOf, unitLabel } from './client.js';

export const MAX = 4;
const SS = 'mpm_compare_v1';
const nf1 = new Intl.NumberFormat('fr-BE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const KIND_WORD = { vente: 'des ventes', location: 'des locations' };

// ---------- État : [{ unitId, txId }] dans l'ordre du choix ; référence choisie par genre
let sel = [];
let refs = { vente: null, location: null }; // txId choisi comme référence, sinon le premier bien du genre avec un montant obtenu
try { const s = JSON.parse(sessionStorage.getItem(SS)); if (Array.isArray(s?.sel)) { sel = s.sel.slice(0, MAX); refs = { ...refs, ...s.refs }; } } catch { /* ignore */ }
const save = () => { try { sessionStorage.setItem(SS, JSON.stringify({ sel, refs })); } catch { /* ignore */ } };
export function clearOnLogout() { try { sessionStorage.removeItem(SS); } catch { /* ignore */ } }

export const isPicked = (txId) => sel.some((x) => x.txId === txId);
export const pickIndex = (txId) => sel.findIndex((x) => x.txId === txId);
export const count = () => sel.length;
export const selection = () => sel.map((x) => ({ ...x }));

function item(x) {
  const f = store.findUnit(x.unitId);
  const tx = f?.unit.transactions.find((t) => t.id === x.txId);
  return tx ? { address: f.address, unit: f.unit, tx } : null;
}
const items = () => sel.map(item).filter(Boolean);

// Référence de chaque genre : celle choisie, si elle a toujours un montant obtenu ; sinon le premier choisi qui en a un
function refOf(kind, list) {
  const ok = list.filter((x) => x.tx.kind === kind && obtainedOf(x.tx) != null);
  return ok.find((x) => x.tx.id === refs[kind]) || ok[0] || null;
}

let view, tray, onChange = () => {};

function changed() {
  save();
  renderPicks();
  renderTray();
  onChange();
  if (view && !view.hidden) { if (items().length >= 2) renderView(); else closeView(); }
}

export function toggle(unitId, txId) {
  const i = pickIndex(txId);
  if (i >= 0) sel.splice(i, 1);
  else if (sel.length >= MAX) { toast('4 biens au maximum : retirez-en un pour en ajouter un autre.', { duration: 5000 }); return false; }
  else sel.push({ unitId, txId });
  changed();
  return true;
}

export function reset({ undo = true } = {}) {
  if (!sel.length) return;
  const before = { sel: sel.slice(), refs: { ...refs } };
  sel = []; refs = { vente: null, location: null };
  changed();
  if (undo) toast('Nouvelle comparaison : sélection vidée.', { action: 'Annuler', onAction: () => { ({ sel, refs } = before); changed(); }, duration: 6000 });
}

export function setReference(txId) {
  const x = items().find((y) => y.tx.id === txId);
  if (!x || obtainedOf(x.tx) == null) return;
  refs[x.tx.kind] = txId;
  changed();
}

// Après un rechargement des données : on oublie les biens archivés ou supprimés
// Changement de mode (professionnel / client) : tout est redessiné
export function rerender() {
  if (!tray) return;
  renderPicks(); renderTray();
  if (viewOpen()) renderView();
}

export function prune() {
  if (!tray) return;
  const before = sel.length;
  sel = sel.filter((x) => item(x));
  if (sel.length !== before) changed(); else { renderPicks(); renderTray(); }
}

// ---------- Cases « Comparer » des fiches de la liste (et de la fiche lots multiples)
export function pickHtml(unitId, txId) {
  const i = pickIndex(txId);
  const on = i >= 0;
  return `<span class="cmp-pick" role="checkbox" aria-checked="${on}" data-cmp-unit="${unitId}" data-cmp-tx="${txId}" title="${on ? 'Retirer de la comparaison' : 'Ajouter à la comparaison'}"><i aria-hidden="true">${on ? icons.check || '✓' : ''}</i>${on ? `Comparé ${i + 1}` : 'Comparer'}</span>`;
}
function renderPicks() {
  for (const p of document.querySelectorAll('.cmp-pick')) p.outerHTML = pickHtml(p.dataset.cmpUnit, p.dataset.cmpTx);
  for (const b of document.querySelectorAll('[data-act=cmp]')) b.outerHTML = sheetButton(b.dataset.unit, b.dataset.tx);
}
// Bouton de la fiche (ouverte depuis la carte ou la liste)
export function sheetButton(unitId, txId) {
  const i = pickIndex(txId);
  return `<button type="button" class="btn btn-secondary cmp-add${i >= 0 ? ' on' : ''}" data-act="cmp" data-unit="${unitId}" data-tx="${txId}" aria-pressed="${i >= 0}">${i >= 0 ? `✓ Dans la comparaison (${i + 1}/${sel.length}) · retirer` : '＋ Ajouter à la comparaison'}</button>`;
}

// ---------- Bandeau de sélection (sous l'espace de travail : ne recouvre jamais la liste, la carte ni la fiche)
function renderTray() {
  if (!tray) return;
  const list = items();
  tray.hidden = !list.length;
  document.body.classList.toggle('cmp-on', list.length > 0);
  if (!list.length) { tray.innerHTML = ''; return; }
  tray.innerHTML = `<div class="cmp-tray-head"><span class="cmp-tray-title"><span class="d-only">Comparaison · </span>${list.length}/${MAX}<span class="m-only"> biens</span><small>${list.length < 2 ? 'Choisissez au moins 2 biens' : 'Prêt à comparer'}</small></span>
      <button type="button" class="btn btn-ghost cmp-new" data-act="new" aria-label="Nouvelle comparaison : vider la sélection"><span class="d-only">Nouvelle comparaison</span><span class="m-only">Vider</span></button>
      <button type="button" class="btn btn-primary cmp-go" data-act="go" ${list.length < 2 ? 'disabled' : ''}>Comparer${list.length >= 2 ? ` ${list.length}` : ''}</button></div>
    <div class="cmp-chips" role="list">${list.map((x) => `<span class="cmp-chip${x.tx.origin === 'marche' ? ' mk' : ''}" role="listitem">${coverOf(x.tx) ? `<img class="skel" data-photo="${coverOf(x.tx)}" alt="">` : '<span class="ph" aria-hidden="true"></span>'}
      <span class="nm">${esc(streetLine(x.address))}</span>
      <button type="button" class="x" data-rm="${x.tx.id}" aria-label="Retirer ${esc(streetLine(x.address))} de la comparaison">${icons.x}</button></span>`).join('')}</div>`;
  hydratePhotos(tray);
}

// ---------- Tableau côte à côte
const UNK = '<span class="unk">Inconnu</span>';
const tri = (v) => (v == null ? UNK : v ? 'Oui' : 'Non');
const money = (t, n) => `${number(n)} €${t.kind === 'location' ? ' <small>/mois HC</small>' : ''}`;
const perM2 = (t) => {
  const o = obtainedOf(t);
  return o != null && t.living_area > 0 && !['terrain', 'garage'].includes(t.property_type) ? o / t.living_area : null;
};
const perLabel = (t, p) => (t.kind === 'vente' ? `${number(Math.round(p))} €/m²` : `${nf1.format(p)} €/m²/mois`);
function delta(from, to) {
  const r = Math.round(((to - from) / from) * 1000) / 10;
  return `<span class="cmp-delta ${r > 0 ? 'up' : r < 0 ? 'down' : 'eq'}">${r > 0 ? '+' : r < 0 ? '−' : ''}${nf1.format(Math.abs(r))} %</span>`;
}
function delay(t) {
  const k = analyse(t).k;
  if (k.marketing != null) return `<b>${k.marketing} jour${k.marketing > 1 ? 's' : ''}</b><span class="cmp-sub">de la mise en ${t.kind === 'vente' ? 'vente au compromis' : 'location à la signature du bail'}</span>`;
  if (k.toDeed != null) return `${UNK}<span class="cmp-sub">compromis inconnu (acte ${k.toDeed} jours après la mise en vente)</span>`;
  return `${UNK}<span class="cmp-sub">${t.listed_on ? 'date du compromis non précisée' : `date de mise en ${t.kind === 'vente' ? 'vente' : 'location'} inconnue`}</span>`;
}

function renderView() {
  const list = items();
  const center = store.state.search?.mode === 'radius' ? store.state.search : null;
  const ref = { vente: refOf('vente', list), location: refOf('location', list) };
  const kinds = new Set(list.map((x) => x.tx.kind));
  const types = store.config.propertyTypes, conds = store.config.conditions;
  const rows = [];
  const sec = (l) => rows.push(`<tr class="sec"><th scope="row" class="l">${l}</th>${list.map(() => '<td class="c"></td>').join('')}</tr>`);
  const row = (l, fn, cls = 'row') => rows.push(`<tr class="${cls}"><th scope="row" class="l">${l}</th>${list.map((x) => `<td class="c">${fn(x)}</td>`).join('')}</tr>`);

  row('<span class="sr-only">Bien</span>', (x) => {
    const t = x.tx, mk = t.origin === 'marche', isRef = ref[t.kind] === x;
    return `<div class="cmp-photo">${coverOf(t) ? `<img class="skel" data-photo="${coverOf(t)}" alt="Photo principale">` : '<span class="np">Pas de photo</span>'}
      <span class="cmp-origin ${mk ? 'mk' : 'mine'}">${mk ? 'Référence du marché' : t.kind === 'vente' ? 'Ma vente' : 'Ma location'}</span>
      <button type="button" class="cmp-rm" data-rm="${t.id}" aria-label="Retirer ce bien de la comparaison">${icons.x}</button></div>
    <div class="cmp-head"><b>${esc(streetLine(x.address))}${unitLabel(x.unit.label) ? ` · ${esc(unitLabel(x.unit.label))}` : ''}</b>
      <small>${esc(x.address.postal_code)} ${esc(x.address.localite)}</small>
      <span class="cmp-kind"><i class="dot ${t.kind}"></i>${t.kind === 'vente' ? 'Vente' : 'Location'}</span>
      ${obtainedOf(t) == null ? '' : isRef ? `<span class="cmp-ref">Référence ${KIND_WORD[t.kind]}</span>`
        : `<button type="button" class="link-btn cmp-setref" data-ref="${t.id}">Prendre comme référence ${KIND_WORD[t.kind]}</button>`}</div>`;
  }, 'first');

  sec('Prix');
  row('Prix ou loyer réellement obtenu', (x) => {
    const t = x.tx, o = obtainedOf(t), r = ref[t.kind];
    if (o == null) return `${UNK}<span class="cmp-sub">annonce : prix obtenu inconnu, non comparé</span>`;
    return `<span class="cmp-money">${money(t, o)}</span>${r === x ? '<span class="cmp-sub">référence des écarts</span>' : `<br>${delta(obtainedOf(r.tx), o)}<span class="cmp-sub">par rapport à la référence ${KIND_WORD[t.kind]}</span>`}`;
  });
  row('Prix ou loyer demandé (annonce)', (x) => {
    const a = askedOf(x.tx);
    return a == null ? UNK : `<span class="cmp-asked">${money(x.tx, a)}</span><span class="cmp-sub">demandé, jamais comparé à un prix obtenu</span>`;
  });
  row('Prix au m²', (x) => {
    const t = x.tx, p = perM2(t), r = ref[t.kind];
    if (p == null) return `${UNK}<span class="cmp-sub">${obtainedOf(t) == null ? 'prix obtenu inconnu' : 'surface habitable inconnue'}</span>`;
    const rp = r && perM2(r.tx);
    return `<b>${perLabel(t, p)}</b>${r === x ? '' : rp ? `<br>${delta(rp, p)}` : '<span class="cmp-sub">référence sans surface : pas d’écart</span>'}`;
  });
  row('Distance à vol d’oiseau', (x) => (center
    ? `<b>${(isClient() ? clientDistance : fmtDist)(haversine(center, x.address))}</b><span class="cmp-sub">depuis l’adresse recherchée</span>`
    : '<span class="unk">Pas d’adresse recherchée</span>'));

  sec('Le bien à cette date');
  row('Type de bien', (x) => esc(types[x.tx.property_type] || '') || UNK);
  row('Surface habitable', (x) => (x.tx.living_area ? `${number(x.tx.living_area)} m²` : UNK));
  row('Terrain', (x) => (x.tx.land_area ? `${number(x.tx.land_area)} m²` : UNK));
  row('Chambres', (x) => (x.tx.bedrooms != null ? String(x.tx.bedrooms) : UNK));
  row('État général', (x) => (x.tx.condition ? esc(conds[x.tx.condition] || x.tx.condition) : UNK));
  row('PEB', (x) => (x.tx.peb ? `<b>${esc(x.tx.peb)}</b>` : UNK));
  row('Jardin', (x) => tri(x.tx.garden));
  row('Terrasse', (x) => tri(x.tx.terrace));
  row('Garage / parking', (x) => tri(x.tx.parking));

  sec('Transaction');
  row('Date', (x) => `${x.tx.kind === 'vente' ? 'Vendu' : 'Loué'} ${x.tx.tx_date_precision === 'annee' ? 'en' : 'le'} ${txDate(x.tx)}`);
  row('Délai de commercialisation', (x) => delay(x.tx), 'row last');

  const mixed = kinds.size > 1;
  const expl = `${mixed ? 'Ventes et locations : écarts calculés séparément, jamais entre un prix et un loyer.' : `${kinds.has('vente') ? 'Ventes' : 'Locations'} : écarts par rapport au bien de référence.`}${center ? ` Distances à vol d’oiseau depuis l’adresse recherchée : ${esc(center.label)}.` : ''}`;
  view.innerHTML = `<header class="cmp-bar">
      <div class="cmp-title"><h2 id="cmp-title">Comparaison de ${list.length} biens</h2><small class="d-only">${expl}</small></div>
      <button type="button" class="btn btn-ghost d-only" data-act="new" aria-label="Nouvelle comparaison : vider la sélection"><span class="d-only">Nouvelle comparaison</span><span class="m-only">Vider</span></button>
      ${isClient() ? '' : '<button type="button" class="btn btn-secondary" data-act="open-report">Rapport PDF</button>'}
      <button type="button" class="btn btn-secondary" data-act="close">Fermer</button></header>
    <div class="cmp-scroll" id="cmp-scroll">
      <div class="cmp-intro m-only"><span>${mixed ? 'Ventes et locations : écarts séparés.' : 'Écarts par rapport au bien de référence.'}${center ? ' Distances à vol d’oiseau depuis l’adresse recherchée.' : ''}</span><button type="button" class="btn btn-ghost" data-act="new" aria-label="Nouvelle comparaison : vider la sélection"><span class="d-only">Nouvelle comparaison</span><span class="m-only">Vider</span></button></div>
      <table class="cmp-table" aria-labelledby="cmp-title">${rows.join('')}</table>
      <p class="cmp-note">« Inconnu » : information non encodée, jamais devinée ni comptée comme 0. Aucune estimation : seuls les montants encodés sont affichés.
      Un prix demandé n’est jamais comparé à un prix obtenu, ni un prix de vente à un loyer. Vos notes et vos sources ne figurent jamais dans ce tableau.${isClient() ? ' Mode client : adresses sans numéro, distances arrondies.' : ''}</p></div>`;
  hydratePhotos(view);
}

export function openView() {
  if (items().length < 2) return;
  renderView();
  view.hidden = false;
  document.body.classList.add('cmp-view-open');
  $('#cmp-scroll').scrollLeft = 0;
  view.querySelector('[data-act=close]').focus();
}
export function closeView() {
  if (!view || view.hidden) return;
  view.hidden = true;
  document.body.classList.remove('cmp-view-open');
}
export const viewOpen = () => Boolean(view && !view.hidden);

export function initCompare({ changed: cb } = {}) {
  view = $('#cmp-view'); tray = $('#cmp-tray');
  if (cb) onChange = cb;
  // Case « Comparer » d'une fiche de la liste : elle ne doit pas ouvrir la fiche
  document.addEventListener('click', (e) => {
    const p = e.target.closest('.cmp-pick');
    if (!p) return;
    e.preventDefault(); e.stopPropagation();
    toggle(p.dataset.cmpUnit, p.dataset.cmpTx);
  }, true);
  tray.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.rm) { const x = sel.find((y) => y.txId === b.dataset.rm); if (x) toggle(x.unitId, x.txId); }
    else if (b.dataset.act === 'go') openView();
    else if (b.dataset.act === 'new') reset();
  });
  view.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.rm) { const x = sel.find((y) => y.txId === b.dataset.rm); if (x) toggle(x.unitId, x.txId); }
    else if (b.dataset.ref) setReference(b.dataset.ref);
    else if (b.dataset.act === 'close') closeView();
    else if (b.dataset.act === 'new') { reset(); closeView(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && viewOpen() && !document.body.classList.contains('report-open')) closeView(); });
  renderTray();
}
