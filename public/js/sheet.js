// Fiche du bien : feuille montante (smartphone) ou panneau latéral (ordinateur).
import { api, hydratePhotos } from './api.js';
import * as offline from './offline.js';
import { store, toComplete } from './store.js';
import { analyse, pct, pctLabel, txDate, txDateLong } from './commercial.js';
import { euro, date, distance, m2, esc, number, askOnly, askedOf } from './format.js';
import { $, badge, icons, toast } from './ui.js';
import { unitTitle, refCard } from './results.js';
import { openLightbox, lightboxOpen } from './lightbox.js';
import { sheetButton, toggle as toggleCompare } from './compare.js';
import { isClient, streetLine, clientDistance, coverOf, visiblePhotos, markKnown, isPhotoMarked } from './client.js';
const dist$ = (m) => (isClient() ? clientDistance(m) : distance(m));

let ctx = null; // { results, handlers }
let detailCache = new Map();

const tri = (v) => (v == null ? null : v ? 'Oui' : 'Non');

function fact(label, value) {
  const unknown = value == null || value === '';
  return `<div class="fact${unknown ? ' unknown' : ''}"><span>${esc(label)}</span><b>${unknown ? 'Inconnu' : esc(value)}</b></div>`;
}

// Caractéristiques du bien AU MOMENT de la transaction (photographie propre à chaque transaction)
function factsHtml(tx) {
  const type = tx.property_type;
  const land = type === 'terrain';
  const parts = [];
  if (land) parts.push(fact('Superficie du terrain', m2(tx.land_area)));
  else {
    if (!['garage', 'entrepot', 'commerce'].includes(type)) parts.push(fact('Chambres', tx.bedrooms == null ? null : String(tx.bedrooms)));
    parts.push(fact(type === 'commerce' || type === 'entrepot' ? 'Surface utile' : 'Surface habitable', m2(tx.living_area)));
    if (['maison', 'immeuble', 'autre', 'commerce', 'entrepot'].includes(type) || tx.land_area != null) parts.push(fact('Terrain', m2(tx.land_area)));
    parts.push(fact('Jardin', tri(tx.garden)));
    parts.push(fact('Terrasse', tri(tx.terrace)));
  }
  parts.push(fact('Garage / parking', tri(tx.parking)));
  parts.push(fact('État général', tx.condition ? store.config.conditions[tx.condition] : null));
  if (!land) parts.push(fact('PEB', tx.peb));
  return `<h3 class="section-title facts-title">Caractéristiques au moment de la ${tx.kind === 'location' ? 'location' : 'vente'} <span class="pill pill-date">${txDate(tx)}</span></h3>
    <div class="facts">${parts.join('')}</div>`;
}

// Bandeau « à vérifier » (reprise automatique lors de la mise à jour) ou « à compléter » (encodage rapide)
function reviewHtml(tx) {
  const c = toComplete(tx);
  if (c.review === 'reprise') {
    return `<div class="info-banner review-banner"><span><b>À vérifier</b> · type de bien et caractéristiques repris automatiquement de la fiche du lot lors de la mise à jour de l’application.</span>
      <button type="button" class="btn btn-primary" data-act="edit">Vérifier</button></div>`;
  }
  if (c.review === 'inconnue') {
    return `<div class="info-banner review-banner"><span><b>À vérifier</b> · type de bien repris automatiquement de la fiche du lot ; les autres caractéristiques de l’époque sont inconnues. Rien n’a été inventé.</span>
      <button type="button" class="btn btn-primary" data-act="edit">Vérifier</button></div>`;
  }
  if (c.missing.length) {
    const words = { chambres: 'chambres', surface: 'surface', photos: 'photos' };
    return `<div class="info-banner review-banner${c.any ? '' : ' soft'}"><span><b>À compléter</b> · ${c.missing.map((m) => words[m]).join(', ')}</span>
      <button type="button" class="btn ${c.any ? 'btn-primary' : 'btn-secondary'}" data-act="edit">Compléter</button></div>`;
  }
  return '';
}

// Frise de commercialisation : mise en vente / location, changements de prix, transaction, acte / début du bail
function commercialHtml(tx) {
  const a = analyse(tx);
  if (!a.useful) return '';
  return `<h3 class="section-title">Commercialisation</h3>
    ${a.pills.length ? `<div class="pills">${a.pills.map((p) => `<span class="pill${p.acc ? ' acc' : ''}">${esc(p.text)}</span>`).join('')}</div>` : ''}
    <div class="timeline">${a.steps.map((st) => `<div class="tl-step${st.key ? ' key' : ''}"><b>${esc(st.label)}</b><span>${esc(st.when)}</span></div>`).join('')}</div>`;
}

// Évolution entre deux transactions du même lot (le bien à deux dates)
function evolutionHtml(u, tx) {
  const list = u.transactions;
  const i = list.findIndex((t) => t.id === tx.id);
  if (i < 0 || list.length < 2) return '';
  const newer = i > 0 ? list[i - 1] : null;
  const [from, to] = newer ? [tx, newer] : [list[i + 1], tx];
  const other = newer || list[i + 1];
  const word = (t) => (t.kind === 'location' ? 'location' : 'vente');
  const title = newer ? `Évolution jusqu’à la ${word(other)} ${other.tx_date_precision === 'annee' ? 'de' : 'du'} ${txDate(other)}`
    : `Évolution depuis la ${word(other)} ${other.tx_date_precision === 'annee' ? 'de' : 'du'} ${txDate(other)}`;
  const unk = (v) => (v == null || v === '' ? '<i>Inconnu</i>' : esc(v));
  const rows = [];
  const row = (label, a, b, delta = '') => rows.push(`<div><em>${esc(label)}</em><span>${unk(a)}</span><i aria-hidden="true">→</i><span>${unk(b)}${delta ? ` <b class="${delta.startsWith('+') ? 'up' : delta.startsWith('−') ? 'down' : ''}">${delta}</b>` : ''}</span></div>`);
  const money = (t) => (t.kind === 'vente' ? t.price : t.rent);
  if (from.kind === to.kind) {
    row(from.kind === 'vente' ? 'Prix obtenu' : 'Loyer HC', from.kind === 'vente' ? euro(from.price) : `${euro(from.rent)}/mois`, to.kind === 'vente' ? euro(to.price) : `${euro(to.rent)}/mois`, pctLabel(pct(money(from), money(to))));
    if (from.kind === 'vente' && from.price && to.price && from.living_area && to.living_area) {
      const a = from.price / from.living_area, b = to.price / to.living_area;
      row('Prix au m²', `${euro(a)}/m²`, `${euro(b)}/m²`, pctLabel(pct(a, b)));
    }
  }
  const types = store.config.propertyTypes;
  const typeOf = (t) => `${types[t.property_type]}${t.features_review ? ' (à vérifier)' : ''}`;
  if (from.property_type !== to.property_type) row('Type de bien', typeOf(from), typeOf(to));
  const nb = (v) => (v == null ? null : String(v));
  if (from.bedrooms != null || to.bedrooms != null) row('Chambres', nb(from.bedrooms), nb(to.bedrooms));
  if (from.living_area != null || to.living_area != null) row('Surface habitable', m2(from.living_area), m2(to.living_area));
  const cond = (t) => (t.condition ? store.config.conditions[t.condition] : null);
  if (cond(from) || cond(to)) row('État général', cond(from), cond(to));
  if (from.peb || to.peb) row('PEB', from.peb, to.peb);
  for (const [k, label] of [['garden', 'Jardin'], ['terrace', 'Terrasse'], ['parking', 'Garage / parking']]) {
    if (from[k] !== to[k]) row(label, tri(from[k]), tri(to[k]));
  }
  if (!rows.length) return '';
  return `<h3 class="section-title">${esc(title)}</h3><div class="evo">${rows.join('')}</div>
    <p class="field-hint">Une information inconnue reste « Inconnu » : elle n’est ni inventée, ni comptée comme 0.</p>`;
}

function priceBlock(tx, src = null) {
  const source = tx.origin === 'marche' && !isClient() ? `<span>Source : <b>${src ? esc(src) : 'non indiquée'}</b></span>` : '';
  if (askOnly(tx)) { // référence du marché connue par son annonce : le prix obtenu reste inconnu, rien n'est déduit
    const v = tx.kind === 'vente';
    return `<div class="detail-price price-asked">${euro(askedOf(tx))}${v ? '' : ' <small>/mois HC</small>'}</div><div class="detail-sub">
      <span>${v ? 'Prix demandé (annonce)' : 'Loyer demandé (annonce), hors charges'}</span><span>${v ? 'Prix' : 'Loyer'} réellement obtenu : <b>inconnu</b></span>${source}</div>`;
  }
  if (tx.kind === 'vente') {
    let sub = '<span>Prix réellement obtenu</span>';
    if (tx.asking_price) {
      const diff = ((tx.price - tx.asking_price) / tx.asking_price) * 100;
      sub += `<span>${tx.price_changes?.length ? 'Prix initial demandé' : 'Prix demandé'} : <b>${euro(tx.asking_price)}</b> (${diff > 0 ? '+' : ''}${number(Math.round(diff * 10) / 10)} %)</span>`;
    }
    return `<div class="detail-price">${euro(tx.price)}</div><div class="detail-sub">${sub}${source}</div>`;
  }
  let sub = '<span>Loyer mensuel hors charges</span>';
  sub += `<span>Charges : <b>${tx.charges != null ? `${euro(tx.charges)}/mois` : 'inconnues'}</b></span>`;
  if (tx.asking_rent) sub += `<span>${tx.price_changes?.length ? 'Loyer initial demandé' : 'Loyer demandé'} : <b>${euro(tx.asking_rent)}</b></span>`;
  return `<div class="detail-price">${euro(tx.rent)} <small>/mois HC</small></div><div class="detail-sub">${sub}${source}</div>`;
}

export function initSheet(handlers) {
  ctx = { handlers, results: [] };
  $('#sheet-close').addEventListener('click', () => handlers.close());
  $('#sheet-prev').addEventListener('click', () => step(-1));
  $('#sheet-next').addEventListener('click', () => step(1));
  document.addEventListener('keydown', (e) => {
    if ($('#sheet').hidden || !$('#editor').hidden || lightboxOpen() || document.body.classList.contains('report-open') || e.target.closest('input, textarea, select')) return;
    if (e.key === 'Escape') handlers.close();
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
  });
  // Glisser la poignée vers le haut / bas (smartphone)
  let y0 = null;
  const head = $('.sheet-head');
  head.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
  head.addEventListener('touchend', (e) => {
    if (y0 == null) return;
    const dy = e.changedTouches[0].clientY - y0;
    const sheet = $('#sheet');
    if (dy < -40) sheet.classList.add('expanded');
    else if (dy > 60) { if (sheet.classList.contains('expanded')) sheet.classList.remove('expanded'); else handlers.close(); }
    y0 = null;
  });
}

export function setResults(results) { if (ctx) ctx.results = results; }

function step(delta) {
  const sel = store.state.selected;
  if (!sel || !ctx.results.length) return;
  let i = ctx.results.findIndex((r) => r.unit.id === sel.unitId);
  if (i < 0) i = 0; else i = (i + delta + ctx.results.length) % ctx.results.length;
  const r = ctx.results[i];
  ctx.handlers.select({ addressId: r.address.id, unitId: r.unit.id, txId: r.tx.id }, { reveal: true });
}

function updateNav() {
  const sel = store.state.selected;
  const n = ctx.results.length;
  const i = sel?.unitId ? ctx.results.findIndex((r) => r.unit.id === sel.unitId) : -1;
  $('#sheet-pos').textContent = i >= 0 ? `${i + 1} / ${n}` : '';
  $('#sheet-prev').disabled = $('#sheet-next').disabled = n < 2 || i < 0;
}

// Choix de l'unité quand plusieurs lots partagent la même adresse
export function renderUnitChooser(addressId) {
  const a = store.findAddress(addressId);
  const items = ctx.results.filter((r) => r.address.id === addressId);
  $('#sheet').hidden = false;
  updateNav();
  $('#sheet-pos').textContent = `${items.length} lots`;
  $('#sheet-body').innerHTML = `
    <div class="detail-head">
      <div class="detail-kicker"><span class="detail-type">${items.length} logements ou lots à cette adresse</span></div>
      <div class="detail-address"><b>${esc(streetLine(a))}</b>, ${esc(a.postal_code)} ${esc(a.localite)} · commune de ${esc(a.commune)}</div>
      ${items[0]?.dist != null ? `<div class="detail-sub">à ${dist$(items[0].dist)} à vol d’oiseau</div>` : ''}
    </div>
    <h3 class="section-title">Choisissez l’unité</h3>
    <div class="unit-pick">${items.map((r) => refCard(r, { showDist: false })).join('')}</div>
    ${isClient() ? '' : '<div class="detail-actions"><button type="button" class="btn btn-secondary" data-act="add-unit">Ajouter un lot à cette adresse</button></div>'}`;
  $('#sheet-body').scrollTop = 0;
  $('#sheet-body').onclick = (e) => {
    const card = e.target.closest('.ref');
    if (card) {
      const r = items.find((x) => x.unit.id === card.dataset.unit);
      ctx.handlers.select({ addressId, unitId: r.unit.id, txId: r.tx.id, fromChooser: true });
    } else if (e.target.closest('[data-act=add-unit]') && !isClient()) ctx.handlers.addUnit(a);
  };
}

export async function renderDetail(sel) {
  const found = store.findUnit(sel.unitId);
  if (!found) { ctx.handlers.close(); return; }
  const { address: a, unit: u } = found;
  const r = ctx.results.find((x) => x.unit.id === u.id);
  const tx = u.transactions.find((t) => t.id === sel.txId) || r?.tx || u.transactions[0];
  const siblings = ctx.results.filter((x) => x.address.id === a.id && x.unit.id !== u.id);
  const dist = r?.dist ?? null;
  $('#sheet').hidden = false;
  updateNav();
  let gallery = [];
  const verb = tx.kind === 'vente' ? 'Vendu' : 'Loué';
  const body = $('#sheet-body');
  body.innerHTML = `
    ${sel.fromChooser ? `<button type="button" class="back-link" data-act="chooser">${icons.back}Retour aux ${siblings.length + 1} lots</button>` : ''}
    <div class="detail-head">
      <div class="detail-kicker">${badge(tx.kind)}<span class="detail-type">${esc(unitTitle(u, tx))}</span>${tx.origin === 'marche' ? '<span class="tag-market" title="Vente ou location que je n’ai pas réalisée moi-même">Référence du marché</span>' : ''}${tx.features_review && !isClient() ? '<span class="tag-todo" title="Type de bien repris automatiquement : à vérifier">Type à vérifier</span>' : ''}
        ${u.is_demo ? '<span class="tag-demo">Démo – données fictives</span>' : ''}</div>
      ${priceBlock(tx, tx.source)}
      <div class="detail-sub"><span>${tx.tx_date_precision === 'annee' ? `${verb} en <b>${txDate(tx)}</b> <small>(date exacte inconnue)</small>` : `${verb} le <b>${date(tx.tx_date)}</b>${tx.kind === 'vente' && tx.tx_date_event === 'acte' ? ' <small>(date de l’acte, compromis inconnu)</small>' : ''}`}</span>${dist != null ? `<span>à <b>${dist$(dist)}</b> à vol d’oiseau</span>` : ''}</div>
      <div class="detail-address">${esc(streetLine(a))}, ${esc(a.postal_code)} ${esc(a.localite)} · commune de ${esc(a.commune)}</div>
      ${sheetButton(u.id, tx.id)}
    </div>
    <div id="detail-gallery">${coverOf(tx) ? galleryHtml([{ id: coverOf(tx), room: null }], null) : ''}</div>
    ${isClient() ? '' : reviewHtml(tx)}
    ${factsHtml(tx)}
    ${commercialHtml(tx)}
    ${evolutionHtml(u, tx)}
    <div id="detail-extra">
      <h3 class="section-title">Historique de ce lot</h3>
      <div class="history"><div class="skel skel-line" style="height:52px"></div></div>
    </div>
    ${siblings.length ? `<h3 class="section-title">Autres lots à cette adresse (${siblings.length})</h3>
      <div class="unit-pick">${siblings.map((x) => refCard(x, { showDist: false })).join('')}</div>` : ''}
    ${isClient() ? '' : offline.isServing() ? `<p class="off-note">Hors connexion : consultation seule. Version gardée le ${offline.when(offline.savedAt(u.id))}.</p>` : `<div class="detail-actions">
      <button type="button" class="btn btn-secondary off-keep${offline.has(u.id) ? ' on' : ''}" data-act="offline" aria-pressed="${offline.has(u.id)}">${offline.has(u.id) ? '✓ Disponible hors connexion' : 'Garder hors connexion'}</button>
      <button type="button" class="btn btn-secondary" data-act="edit">Modifier</button>
      <button type="button" class="btn btn-secondary" data-act="new-tx">${tx.kind === 'location' ? 'Nouvelle location de ce lot' : 'Nouvelle transaction'}</button>
      <button type="button" class="btn btn-ghost" data-act="add-unit">Autre lot à cette adresse</button>
      <button type="button" class="btn btn-danger" data-act="archive">Archiver</button>
    </div>`}`;
  hydratePhotos(body);
  if (!sel.keepScroll) body.scrollTop = 0;
  body.onclick = (e) => {
    const b = e.target.closest('[data-act], .ref, .hist');
    if (!b) return;
    if (b.dataset.act === 'photo') {
      const list = gallery.length ? gallery : (coverOf(tx) ? [{ id: coverOf(tx), room: null }] : []);
      openLightbox(list, Number(b.dataset.i) || 0, isClient() ? {} : { clientToggle: true, onChange: () => renderDetail({ ...sel, keepScroll: true }) });
    } else if (b.classList.contains('ref')) {
      const x = ctx.results.find((y) => y.unit.id === b.dataset.unit);
      ctx.handlers.select({ addressId: a.id, unitId: x.unit.id, txId: x.tx.id, fromChooser: sel.fromChooser });
    } else if (b.classList.contains('hist')) {
      ctx.handlers.select({ ...sel, txId: b.dataset.tx, keepScroll: true });
    } else if (b.dataset.act === 'chooser') ctx.handlers.chooser(a.id);
    else if (isClient() && ['edit', 'new-tx', 'add-unit', 'archive'].includes(b.dataset.act)) return; // mode client : lecture seule
    else if (b.dataset.act === 'offline') toggleOffline(b, u.id);
    else if (b.dataset.act === 'edit') ctx.handlers.edit(u.id, tx.id);
    else if (b.dataset.act === 'new-tx') ctx.handlers.newTx(u.id, tx.kind);
    else if (b.dataset.act === 'add-unit') ctx.handlers.addUnit(a);
    else if (b.dataset.act === 'archive') ctx.handlers.archive(tx.id);
    else if (b.dataset.act === 'notes') toggleNotes(b);
    else if (b.dataset.act === 'cmp') toggleCompare(b.dataset.unit, b.dataset.tx);
  };

  // Détails complets (historique, notes) : chargés à la demande, silhouette pendant le chargement
  let full = detailCache.get(u.id);
  if (!full || full.updated_at !== u.updated_at || full.transactions.length !== u.transactions.length) {
    try { full = await api(`/units/${u.id}`); detailCache.set(u.id, full); }
    catch { $('#detail-extra').innerHTML = '<p class="field-hint">Historique indisponible hors connexion.</p>'; return; }
  }
  if (store.state.selected?.unitId !== u.id) return;
  const ftx = full.transactions.find((t) => t.id === tx.id);
  markKnown(ftx?.photos);
  gallery = visiblePhotos(ftx?.photos);
  const gEl = $('#detail-gallery');
  if (gallery.length > 1 || (gallery.length === 1 && (gallery[0].id !== tx.photo_id || gallery[0].room || (!isClient() && isPhotoMarked(gallery[0].id))))) {
    gEl.innerHTML = galleryHtml(gallery, coverOf(tx));
    hydratePhotos(gEl);
  } else if (!gallery.length) gEl.innerHTML = '';
  $('#detail-extra').innerHTML = `
    <h3 class="section-title">Historique de ce lot (${full.transactions.length})</h3>
    <div class="history">${full.transactions.map((t) => `<button type="button" class="hist${t.id === tx.id ? ' current' : ''}" data-tx="${t.id}">
      ${badge(t.kind)}<span><b>${askOnly(t) ? `${euro(askedOf(t))}${t.kind === 'vente' ? '' : '/mois HC'} demandé` : t.kind === 'vente' ? euro(t.price) : `${euro(t.rent)}/mois HC`}</b><br><small>${txDateLong(t, t.kind === 'vente' ? 'Vendu' : 'Loué')}${t.origin === 'marche' ? ' · marché' : ''}${t.property_type !== u.property_type ? ` · ${esc(store.config.propertyTypes[t.property_type] || '')}` : ''}</small></span>
      <small>${t.id === tx.id ? 'Affichée' : 'Voir'}</small></button>`).join('')}</div>
    ${ftx?.notes && !isClient() ? `<h3 class="section-title">Notes personnelles</h3>
      <button type="button" class="btn btn-secondary" data-act="notes" aria-expanded="false">${icons.eye}Afficher mes notes</button>
      <div class="notes-box" id="notes-box" hidden>${esc(ftx.notes)}</div>` : ''}`;
}

// Galerie de la transaction affichée : photo principale en grand, vignettes à faire défiler au doigt.
function galleryHtml(photos, coverId) {
  if (!photos.length) return '';
  let ci = photos.findIndex((p) => p.id === coverId);
  if (ci < 0) ci = 0;
  const cover = photos[ci];
  const n = photos.length;
  const label = (p, i) => `Photo ${i + 1} sur ${n}${p.room ? ' – ' + esc(p.room) : ''}`;
  return `<div class="gal">
    <button type="button" class="gal-cover" data-act="photo" data-i="${ci}" aria-label="${label(cover, ci)}, ouvrir en grand">
      <img class="detail-photo skel" data-photo="${cover.id}" alt="">
      ${n > 1 ? `<span class="gal-count">${icons.photos}${n} photos</span>` : ''}
      ${cover.room ? `<span class="gal-room-tag">${esc(cover.room)}</span>` : ''}
      ${hiddenTag(cover)}
    </button>
    ${n > 1 ? `<div class="gal-strip" role="list">${photos.map((p, i) => `<button type="button" role="listitem" class="gal-thumb${i === ci ? ' is-cover' : ''}" data-act="photo" data-i="${i}" aria-label="${label(p, i)}">
      <img class="skel" data-photo="${p.id}" alt="" loading="lazy">${hiddenTag(p)}<span>${p.room ? esc(p.room) : `Photo ${i + 1}`}</span></button>`).join('')}</div>` : ''}
  </div>`;
}

// Mode professionnel : repère des photos qui ne seront pas montrées au client
const hiddenTag = (p) => (!isClient() && isPhotoMarked(p.id) ? '<span class="gal-hidden" title="Cette photo n’est pas montrée en mode client">Masquée en mode client</span>' : '');

function toggleNotes(btn) {
  const box = $('#notes-box');
  box.hidden = !box.hidden;
  btn.setAttribute('aria-expanded', String(!box.hidden));
  btn.innerHTML = `${icons.eye}${box.hidden ? 'Afficher mes notes' : 'Masquer mes notes'}`;
}

export function invalidateDetail(unitId) { if (unitId) detailCache.delete(unitId); else detailCache.clear(); }

export function hideSheet() {
  $('#sheet').hidden = true;
  $('#sheet').classList.remove('expanded');
  $('#sheet-body').innerHTML = '';
}

// Phase 8 : garder cette référence sur l'appareil pour la consulter sans réseau (ou la retirer)
async function toggleOffline(b, unitId) {
  b.disabled = true;
  try {
    if (offline.has(unitId)) await offline.drop(unitId);
    else await offline.keep([unitId], { quiet: true }).then((n) => { if (n) toast('Référence disponible hors connexion, chiffrée sur cet appareil.', { type: 'ok' }); });
  } finally {
    b.disabled = false;
    const on = offline.has(unitId);
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
    b.textContent = on ? '✓ Disponible hors connexion' : 'Garder hors connexion';
  }
}
