// Formulaire d'encodage : adresse → lot/unité → caractéristiques → transaction → photo et notes.
// Les identifiants sont créés sur l'appareil : « Réessayer » après une coupure ne crée jamais de doublon.
import { isClient } from './client.js';
import { api, uuid, NetworkError, ApiError, photoUrl } from './api.js';
import { store } from './store.js';
import { euro, date as fmtDate, parseDate, esc, norm } from './format.js';
import { $, $$, toast, debounce, icons } from './ui.js';
import { unitTitle } from './results.js';
import { calcLines, txDate } from './commercial.js';
import { getBasemap, makeBasemap } from './map.js';

const DRAFT_KEY = 'mpm_draft_v1';
const LAYOUT_KEY = 'mpm_editor_layout';
let f = null;           // état du formulaire
let miniMap = null, pinMarker = null;
let onSaved = () => {};
let saving = false;

const NO_BEDROOMS = ['terrain', 'garage', 'commerce', 'entrepot', 'studio'];
const NO_GARDEN = ['terrain', 'garage', 'commerce', 'entrepot'];
const NO_LAND = ['appartement', 'studio', 'garage'];

export function initEditor({ saved }) { onSaved = saved; }

function emptyUnit() {
  return { id: uuid(), label: '', property_type: '', bedrooms: '', living_area: '', land_area: '', garden: null, terrace: null, parking: null, existing: false };
}
function emptyTx(kind = 'vente') {
  return { id: uuid(), kind, tx_date: '', tx_date_precision: 'jour', price: '', asking_price: '', rent: '', charges: '', asking_rent: '', condition: '', peb: '', notes: '', photo_id: null,
    listed_on: '', price_changes: [], closing_date: '', tx_date_event: 'compromis', features_review: null, review_ok: false, existing: false, origin: 'moi', source: '' };
}
const numStr = (v) => (v == null ? '' : String(v).replace('.', ','));

function fromAddress(a) {
  return { id: a.id, street: a.street, number: a.number || '', postal_code: a.postal_code, localite: a.localite, commune: a.commune,
    commune_ins: a.commune_ins, lat: a.lat, lng: a.lng, position_source: a.position_source, existing: true };
}
// Lot + caractéristiques d'une transaction donnée (le bien à cette date). Sans transaction : situation actuelle du lot.
function fromUnit(u, t = u) {
  return { id: u.id, label: u.label || '', property_type: t.property_type || u.property_type, bedrooms: numStr(t.bedrooms), living_area: numStr(t.living_area),
    land_area: numStr(t.land_area), garden: t.garden ?? null, terrace: t.terrace ?? null, parking: t.parking ?? null, existing: true };
}
// Nouvelle transaction sur un lot existant : caractéristiques de la transaction précédente proposées, à vérifier
function prefillFrom(u) {
  const last = u.transactions[0];
  f.unit = fromUnit(u, last || u);
  f.prefillNote = last ? `Caractéristiques reprises de la ${last.kind === 'location' ? 'location' : 'vente'} ${last.tx_date_precision === 'annee' ? 'de' : 'du'} ${txDate(last)} : vérifiez-les, le bien a pu changer depuis. Elles ne modifient pas les transactions précédentes.` : '';
}

// ---------- Ouverture ----------
export async function openEditor(mode, opts = {}) {
  if (isClient()) return; // mode client : aucune modification
  let draft = null;
  try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY)); } catch { /* ignore */ }
  if (draft && mode === 'new' && !opts.ignoreDraft) {
    f = draft;
    if (!Array.isArray(f.photos)) f.photos = [];
    f.tx = { ...emptyTx(f.tx?.kind), ...f.tx };
    f.layout ||= 'full';
    render();
    toast('Saisie en cours reprise.', { action: 'Recommencer', onAction: () => { clearDraft(); openEditor('new', { ignoreDraft: true }); }, duration: 6000 });
    return;
  }
  f = { mode, address: { id: uuid(), street: '', number: '', postal_code: '', localite: '', commune: '', commune_ins: '', lat: null, lng: null, position_source: 'icar', existing: false },
    unit: emptyUnit(), tx: emptyTx(), photos: [], addressLocked: false, unitChoice: 'new', geo: null, prefillNote: '',
    // encodage rapide par défaut pour un nouveau bien ; formulaire complet pour modifier ou compléter
    layout: mode === 'new' ? (opts.layout || localStorage.getItem(LAYOUT_KEY) || 'quick') : 'full' };
  if (mode === 'new-tx' || mode === 'edit' || mode === 'add-unit') {
    const found = opts.unitId ? store.findUnit(opts.unitId) : null;
    const a = found?.address || opts.address;
    f.address = fromAddress(a);
    f.addressLocked = true;
    if (mode === 'add-unit') {
      f.unitChoice = 'new';
    } else {
      f.unit = fromUnit(found.unit);
      f.unitChoice = found.unit.id;
      if (mode === 'new-tx') prefillFrom(found.unit);
    }
    if (mode === 'new-tx') f.tx.kind = opts.kind || 'location';
    if (mode === 'edit') {
      let full;
      try { full = await api(`/units/${opts.unitId}`); } catch (e) { toast(e.message, { type: 'err' }); return; }
      const t = full.transactions.find((x) => x.id === opts.txId) || full.transactions[0];
      f.unit = fromUnit(full, t);
      f.tx = { id: t.id, kind: t.kind, tx_date_precision: t.tx_date_precision || 'jour',
        tx_date: t.tx_date_precision === 'annee' ? t.tx_date.slice(0, 4) : fmtDate(t.tx_date), price: numStr(t.price), asking_price: numStr(t.asking_price), rent: numStr(t.rent),
        charges: numStr(t.charges), asking_rent: numStr(t.asking_rent), condition: t.condition || '', peb: t.peb || '', notes: t.notes || '', photo_id: t.photo_id,
        listed_on: t.listed_on ? fmtDate(t.listed_on) : '', closing_date: t.closing_date ? fmtDate(t.closing_date) : '', tx_date_event: t.tx_date_event ?? null,
        price_changes: (t.price_changes || []).map((c) => ({ date: fmtDate(c.date), amount: numStr(c.amount) })),
        features_review: t.features_review || null, review_ok: false, existing: true, origin: t.origin || 'moi', source: t.source || '' };
      f.photos = await Promise.all((t.photos || []).map(async (ph) => ({
        id: ph.id, room: ph.room || '', uploaded: true, url: await photoUrl(ph.id).catch(() => '') })));
    }
  }
  render();
}

const title = () => (f.layout === 'quick' ? 'Encodage rapide' : {
  new: 'Ajouter un bien', 'new-tx': 'Nouvelle transaction pour ce lot', 'add-unit': 'Ajouter un lot à cette adresse', edit: 'Modifier la référence',
}[f.mode]);

// ---------- Rendu ----------
function render() {
  const ed = $('#editor');
  ed.hidden = false;
  document.body.style.overflow = 'hidden';
  ed.innerHTML = `<div class="editor-shell">
    <header class="editor-head">
      <button type="button" class="icon-btn" data-act="cancel" aria-label="Fermer sans enregistrer">${icons.x}</button>
      <h2 id="editor-title">${esc(title())}</h2>
      ${f.mode === 'new' ? `<button type="button" class="btn btn-ghost layout-switch" data-act="layout" data-layout="${f.layout === 'quick' ? 'full' : 'quick'}">${f.layout === 'quick' ? 'Formulaire complet' : 'Encodage rapide'}</button>` : ''}
    </header>
    <div class="editor-body"><form class="editor-inner${f.layout === 'quick' ? ' is-quick' : ''}" id="editor-form" novalidate>
      ${f.layout === 'quick' ? quickLayout() : `${addressCard()}
      ${unitCard()}
      ${featuresCard()}
      ${txCard()}
      ${extrasCard()}`}
    </form></div>
    <footer class="editor-foot">
      <span class="save-status" id="save-status" role="status" aria-live="polite"></span>
      <button type="button" class="btn btn-ghost" data-act="cancel">Annuler</button>
      <button type="button" class="btn btn-primary" data-act="save" id="save-btn">Enregistrer</button>
    </footer></div>`;
  bind();
  initMiniMap();
  refreshAdaptive();
}

function field(path, label, { type = 'text', mode, opt = false, suffix, hint, placeholder = '', autocomplete = 'off', max } = {}) {
  const val = get(path) ?? '';
  const input = `<input id="f-${path}" data-path="${path}" type="${type}" ${mode ? `inputmode="${mode}"` : ''} value="${esc(val)}" placeholder="${esc(placeholder)}" autocomplete="${autocomplete}" ${max ? `maxlength="${max}"` : ''}>`;
  return `<div class="field" data-field="${path}"><label class="field-label" for="f-${path}">${esc(label)}${opt ? ' <span class="opt">(facultatif)</span>' : ''}</label>
    ${suffix ? `<span class="affix">${input}<span class="suffix">${esc(suffix)}</span></span>` : input}
    ${mode === 'numeric' && /price|rent|charges/.test(path) ? `<span class="money-preview" data-preview="${path}"></span>` : ''}
    ${hint ? `<span class="field-hint">${esc(hint)}</span>` : ''}<span class="field-error" data-error="${path}" hidden></span></div>`;
}

function triField(path, label) {
  const v = get(path);
  const opts = [['1', 'Oui'], ['0', 'Non'], ['', 'Inconnu']];
  return `<div class="field tri-row" data-field="${path}"><span class="field-label" id="l-${path}">${esc(label)}</span>
    <span class="tri" role="radiogroup" aria-labelledby="l-${path}">${opts.map(([k, t]) => `<button type="button" role="radio" data-tri="${path}" data-v="${k}" aria-checked="${(v == null ? '' : String(v)) === k}">${t}</button>`).join('')}</span></div>`;
}

function addressCard() {
  const a = f.address;
  if (f.addressLocked) {
    const nUnits = store.findAddress(a.id)?.units.length || 0;
    return `<section class="card" id="card-address"><h3><span class="step">1</span>Adresse</h3>
      <div class="summary-line"><div><b>${esc(a.street)}${a.number ? ' ' + esc(a.number) : ''}</b><br>${esc(a.postal_code)} ${esc(a.localite)} · commune de ${esc(a.commune)}</div>
      <button type="button" class="btn btn-secondary" data-act="unlock-address">Modifier</button></div>
      ${nUnits > 1 ? `<span class="field-hint">Cette adresse regroupe ${nUnits} lots. Une modification de l’adresse ou du repère s’applique à tous.</span>` : ''}
      <div class="mini-map" id="mini-map" hidden></div></section>`;
  }
  return `<section class="card" id="card-address"><h3><span class="step">1</span>Adresse du bien</h3>
    <div class="field addr-search-wrap"><label class="field-label" for="addr-search">Rechercher l’adresse</label>
      <input id="addr-search" autocomplete="off" placeholder="ex. Rue des Nutons 22 Gilly" enterkeyhint="search">
      <span class="field-hint">Suggestions issues du registre officiel des adresses wallonnes (ICAR). Vous pouvez aussi remplir les champs ci-dessous.</span>
      <div class="suggestions" id="addr-sugg" hidden></div></div>
    ${f.layout === 'quick' ? `<details class="fold-inline" ${a.street ? 'open' : ''}><summary>Saisir ou corriger l’adresse à la main</summary>` : ''}
    <div class="grid-3">${field('address.street', 'Rue', { autocomplete: 'off' })}${field('address.number', 'Numéro', { opt: true, max: 20 })}
      ${field('address.postal_code', 'Code postal', { mode: 'numeric', max: 4 })}</div>
    <div class="grid-2">${field('address.localite', 'Localité', { hint: 'Ex. Gilly, Jumet, Marcinelle' })}${field('address.commune', 'Commune', { hint: 'Ex. Charleroi (rempli automatiquement)' })}</div>
    <datalist id="dl-localites"></datalist>
    <div class="choice"><button type="button" class="btn btn-secondary" data-act="geocode">Localiser l’adresse</button></div>
    ${f.layout === 'quick' ? '</details>' : ''}
    <div class="geo-status" id="geo-status">${a.lat ? 'Repère placé. Vous pouvez le déplacer si nécessaire.' : 'Localisez l’adresse pour vérifier le repère avant d’enregistrer.'}</div>
    <div class="cands" id="geo-cands"></div>
    <div class="mini-map" id="mini-map" aria-label="Position du bien : touchez la carte ou faites glisser le repère pour l’ajuster"></div>
    <span class="field-error" data-error="address.position" hidden></span>
    <div id="existing-banner"></div></section>`;
}

function unitChoiceHtml() {
  const a = store.findAddress(f.address.id);
  const units = (a?.units || []).filter((u) => u.transactions.length || u.id === f.unit.id);
  if (!units.length || f.mode === 'edit') return '';
  return `<div class="field"><span class="field-label">Quel logement ou lot à cette adresse ?</span><div class="cands" id="unit-choice">
      ${units.map((u) => `<button type="button" class="cand${f.unitChoice === u.id ? ' on' : ''}" data-unit="${u.id}"><b>${esc(unitTitle(u))}</b><br>
        <small>${u.transactions.length} transaction${u.transactions.length > 1 ? 's' : ''} · dernière ${u.transactions[0]?.tx_date_precision === 'annee' ? 'en' : 'le'} ${txDate(u.transactions[0] || {})}</small></button>`).join('')}
      <button type="button" class="cand${f.unitChoice === 'new' ? ' on' : ''}" data-unit="new"><b>+ Nouveau lot à cette adresse</b><br><small>ex. un autre appartement ou le rez commercial</small></button>
    </div><span class="field-hint">Pour une nouvelle vente ou relocation d’un lot déjà encodé, choisissez-le : l’historique est conservé et aucun doublon n’est créé.</span></div>`;
}
const labelField = () => field('unit.label', 'Boîte ou unité', { opt: true, placeholder: 'ex. Appartement 011, Rez commercial, Bte 2', hint: 'À remplir quand plusieurs logements ou lots partagent la même adresse.', max: 60 });

function unitCard() {
  return `<section class="card" id="card-unit"><h3><span class="step">2</span>Lot / unité</h3>
    ${unitChoiceHtml()}
    ${labelField()}
  </section>`;
}

// ---------- Morceaux de formulaire (utilisés par les deux présentations) ----------
function typeChips() {
  const types = Object.entries(store.config.propertyTypes);
  return `<div class="field" data-field="unit.property_type"><span class="field-label">Type de bien${f.layout === 'quick' ? '' : ' <span class="opt">(à cette date)</span>'}</span>
      <div class="choice" role="radiogroup">${types.map(([k, v]) => `<button type="button" class="chip" role="radio" data-ptype="${k}" aria-pressed="${f.unit.property_type === k}" aria-checked="${f.unit.property_type === k}">${esc(v)}</button>`).join('')}</div>
      <span class="field-error" data-error="unit.property_type" hidden></span></div>`;
}
const sizeFields = () => `<div class="grid-2">
      <div data-show="bedrooms">${field('unit.bedrooms', 'Nombre de chambres', { mode: 'numeric', opt: true, max: 2 })}</div>
      <div data-show="living">${field('unit.living_area', 'Surface habitable', { mode: 'decimal', suffix: 'm²', opt: true })}</div>
      ${f.layout === 'quick' ? '' : `<div data-show="land" id="land-wrap">${field('unit.land_area', 'Superficie du terrain', { mode: 'decimal', suffix: 'm²', opt: true })}</div>`}
    </div>`;
const outdoorFields = () => `${f.layout === 'quick' ? `<div class="grid-2"><div data-show="land" id="land-wrap">${field('unit.land_area', 'Superficie du terrain', { mode: 'decimal', suffix: 'm²', opt: true })}</div></div>` : ''}
    <div data-show="garden">${triField('unit.garden', 'Jardin')}</div>
    <div data-show="garden">${triField('unit.terrace', 'Terrasse')}</div>
    <div data-show="parking">${triField('unit.parking', 'Garage / parking')}</div>`;
function reviewNote() {
  if (f.tx.features_review) {
    return `<div class="prefill-note"><b>À vérifier :</b> ${f.tx.features_review === 'reprise' ? 'type de bien et caractéristiques repris automatiquement de la fiche du lot lors de la mise à jour.' : 'type de bien repris automatiquement de la fiche du lot ; les autres caractéristiques de l’époque sont inconnues.'}
      Cochez la case une fois le type et les caractéristiques contrôlés.
      <label style="display:flex;gap:8px;align-items:center;margin-top:6px;font-weight:600"><input type="checkbox" id="review-ok" style="width:20px;min-height:20px" ${f.tx.review_ok ? 'checked' : ''}> Type de bien et caractéristiques vérifiés</label></div>`;
  }
  return f.prefillNote ? `<div class="prefill-note">${esc(f.prefillNote)}</div>` : '';
}
// Phase 3 : ma propre transaction ou une référence du marché (autre agence, notaire, connaissance)
const originToggle = () => `<div class="field origin-field"><div class="seg origin-toggle" role="radiogroup" aria-label="Origine de la transaction">
      <button type="button" role="radio" data-origin="moi" aria-checked="${f.tx.origin !== 'marche'}">${f.tx.kind === 'location' ? 'Ma location' : 'Ma vente'}</button>
      <button type="button" role="radio" data-origin="marche" aria-checked="${f.tx.origin === 'marche'}">Référence du marché</button></div>
      <span class="field-hint" id="origin-hint">${f.tx.origin === 'marche' ? 'Bien que je n’ai pas réalisé moi-même : repère gris sur la carte, compté dans les prix du marché. Photos facultatives.' : 'Réalisée par moi : repère en couleur sur la carte.'}</span></div>`;
const kindToggle = () => `<div class="kind-toggle" role="radiogroup" aria-label="Type de transaction">
      <button type="button" role="radio" data-kind="vente" aria-checked="${f.tx.kind === 'vente'}"><span class="dot dot-vente"></span>Vente</button>
      <button type="button" role="radio" data-kind="location" aria-checked="${f.tx.kind === 'location'}"><span class="dot dot-location"></span>Location</button>
    </div>`;
function dateField() {
  const year = f.tx.tx_date_precision === 'annee';
  const loc = f.tx.kind === 'location';
  const ev = f.tx.tx_date_event;
  const label = loc ? 'Date de signature du bail' : ev === 'acte' ? 'Date de l’acte authentique' : ev === 'compromis' ? 'Date du compromis' : 'Date de la vente';
  const hint = year ? 'Date exacte inconnue : seule l’année est enregistrée, aucune date n’est inventée.'
    : loc ? 'Location : date de signature du bail.'
    : ev === 'acte' ? 'Compromis inconnu : la date de l’acte est utilisée, les délais sont calculés jusqu’à l’acte.'
    : ev === 'compromis' ? 'Date de signature du compromis.' : 'Compromis ou acte : non précisé. Précisez-le pour que les délais soient calculés.';
  return `<div class="date-wrap">${field('tx.tx_date', year ? (loc ? 'Année de la location' : 'Année de la vente') : label, { mode: 'numeric', placeholder: year ? 'aaaa' : 'jj/mm/aaaa', max: year ? 4 : 10, hint })}
    <div class="seg date-mode" role="radiogroup" aria-label="Précision de la date">
      <button type="button" role="radio" data-dmode="jour" aria-checked="${!year}">Date exacte</button>
      <button type="button" role="radio" data-dmode="annee" aria-checked="${year}">Année seulement</button></div>
    ${loc ? '' : `<div class="seg date-mode date-event" role="radiogroup" aria-label="Cette date est celle du">
      <button type="button" role="radio" data-devent="compromis" aria-checked="${ev === 'compromis'}">Compromis</button>
      <button type="button" role="radio" data-devent="acte" aria-checked="${ev === 'acte'}">Acte (compromis inconnu)</button></div>`}</div>`;
}
// Référence du marché : prix demandé (annonce) et prix réellement obtenu côte à côte, clairement distingués,
// le prix obtenu pouvant rester inconnu ; et la source de l'information. Mes transactions : inchangé.
function marketPriceFields() {
  return `<div data-show="vente" class="grid-2 market-prices">
      ${field('tx.asking_price', 'Prix demandé (annonce)', { mode: 'numeric', suffix: '€' })}
      ${field('tx.price', 'Prix réellement obtenu, si connu', { mode: 'numeric', suffix: '€' })}
    </div>
    <div data-show="location" class="grid-2 market-prices">
      ${field('tx.asking_rent', 'Loyer demandé (annonce)', { mode: 'numeric', suffix: '€/mois HC' })}
      ${field('tx.rent', 'Loyer réellement obtenu, si connu', { mode: 'numeric', suffix: '€/mois HC' })}
      ${field('tx.charges', 'Charges mensuelles', { mode: 'numeric', suffix: '€/mois', opt: true })}
    </div>
    <p class="field-hint market-price-hint">Au moins un des deux montants. Seuls les montants réellement obtenus comptent dans les prix du marché ; un prix d’annonce n’y entre jamais.</p>
    ${field('tx.source', 'Source', { opt: true, max: 120, placeholder: 'ex. annonce Immoweb, notaire, confrère, propriétaire' })}`;
}
const isMarket = () => f.tx.origin === 'marche';
function priceFields({ asking = true } = {}) {
  if (isMarket()) return marketPriceFields();
  return `<div data-show="vente" class="grid-2">
      ${field('tx.price', 'Prix réellement obtenu', { mode: 'numeric', suffix: '€' })}
      ${asking ? field('tx.asking_price', 'Prix initialement demandé', { mode: 'numeric', suffix: '€', opt: true }) : ''}
    </div>
    <div data-show="location" class="grid-2">
      ${field('tx.rent', 'Loyer mensuel hors charges', { mode: 'numeric', suffix: '€/mois HC' })}
      ${field('tx.charges', 'Charges mensuelles', { mode: 'numeric', suffix: '€/mois', opt: true })}
      ${asking ? field('tx.asking_rent', 'Loyer initialement demandé', { mode: 'numeric', suffix: '€/mois HC', opt: true }) : ''}
    </div>`;
}
function condPeb() {
  const t = f.tx;
  const conds = Object.entries(store.config.conditions);
  return `<div class="grid-2">
      <div class="field"><label class="field-label" for="f-tx.condition">État général <span class="opt">(facultatif)</span></label>
        <select id="f-tx.condition" data-path="tx.condition"><option value="">Inconnu</option>${conds.map(([k, v]) => `<option value="${k}" ${t.condition === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
      <div class="field" data-show="peb"><label class="field-label" for="f-tx.peb">PEB <span class="opt">(si connu)</span></label>
        <select id="f-tx.peb" data-path="tx.peb"><option value="">Inconnu</option>${store.config.peb.map((p) => `<option ${t.peb === p ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
    </div>`;
}
// Commercialisation : mise en vente / location, changements de prix, acte / début du bail, calculs en direct
function commercialBody({ asking = false } = {}) {
  if (isMarket()) asking = false; // déjà dans « L'essentiel » pour une référence du marché
  const loc = f.tx.kind === 'location';
  return `<div class="grid-2">
      ${field('tx.listed_on', loc ? 'Date de mise en location' : 'Date de mise en vente', { mode: 'numeric', placeholder: 'jj/mm/aaaa', max: 10, opt: true })}
      ${asking ? `<div data-show="vente">${field('tx.asking_price', 'Prix initial demandé', { mode: 'numeric', suffix: '€', opt: true })}</div>
        <div data-show="location">${field('tx.asking_rent', 'Loyer initial demandé', { mode: 'numeric', suffix: '€/mois HC', opt: true })}</div>` : ''}
    </div>
    <div class="field" data-field="tx.price_changes"><span class="field-label">Changements de ${loc ? 'loyer' : 'prix'} <span class="opt">(facultatif)</span></span>
      <div id="chg-list" style="display:grid;gap:8px">${chgRows()}</div>
      <button type="button" class="btn btn-secondary" data-act="chg-add" style="justify-self:start">＋ Ajouter un changement de ${loc ? 'loyer' : 'prix'}</button>
      <span class="field-error" data-error="tx.price_changes" hidden></span></div>
    ${!loc && f.tx.tx_date_event === 'acte' ? '<p class="field-hint" id="closing-na">Date de l’acte : déjà indiquée comme date de la vente (compromis inconnu).</p>'
      : `<div class="grid-2">${field('tx.closing_date', loc ? 'Début du bail (entrée)' : 'Date de l’acte authentique', { mode: 'numeric', placeholder: 'jj/mm/aaaa', max: 10, opt: true })}</div>`}
    <div class="calc" id="calc" aria-live="polite"></div>`;
}
function chgRows() {
  return f.tx.price_changes.map((c, i) => `<div class="chg-row">
      <input data-chg="${i}" data-k="date" inputmode="numeric" maxlength="10" placeholder="jj/mm/aaaa" value="${esc(c.date)}" aria-label="Date du changement ${i + 1}">
      <span class="affix"><input data-chg="${i}" data-k="amount" inputmode="numeric" placeholder="nouveau ${f.tx.kind === 'location' ? 'loyer' : 'prix'}" value="${esc(c.amount)}" aria-label="Montant du changement ${i + 1}"><span class="suffix">${f.tx.kind === 'location' ? '€/mois' : '€'}</span></span>
      <span class="chg-pct" data-chg-pct="${i}"></span>
      <button type="button" class="icon-btn" data-act="chg-del" data-i="${i}" aria-label="Retirer le changement ${i + 1}">${icons.x}</button></div>`).join('');
}
const commercialFold = (opts) => `<details class="fold" id="fold-com" ${hasCommercial() ? 'open' : ''}><summary>Commercialisation <small>${f.tx.kind === 'location' ? 'mise en location, loyers, entrée' : 'mise en vente, prix, acte'} · facultatif</small></summary>
    <div class="fold-body">${commercialBody(opts)}</div></details>`;
const hasCommercial = () => Boolean(f.tx.listed_on || f.tx.closing_date || f.tx.price_changes.length);

function photosNotes() {
  return `<div class="field photo-drop"><span class="field-label">Photos de ce bien à cette date <span class="opt">(facultatif)</span></span>
      <span class="field-hint">Ajoutez-en plusieurs d’un coup, nommez les pièces si vous le souhaitez, et touchez ★ pour choisir la photo principale.
        Elles restent attachées à cette ${f.tx.kind === 'location' ? 'location' : 'transaction'} : une future relocation aura ses propres photos.</span>
      <div id="photo-zone">${photoZone()}</div>
      <input type="file" id="photo-input" accept="image/*" multiple hidden>
      <datalist id="dl-rooms">${ROOMS.map((r) => `<option value="${r}">`).join('')}</datalist>
      <span class="field-error" data-error="tx.photo" hidden></span></div>
    <div class="field"><label class="field-label" for="f-tx.notes">Notes personnelles <span class="opt">(facultatif)</span></label>
      <textarea id="f-tx.notes" data-path="tx.notes" maxlength="5000" placeholder="Visibles uniquement par vous, masquées par défaut dans la fiche.">${esc(f.tx.notes)}</textarea></div>`;
}

// ---------- Formulaire complet (5 étapes) ----------
function featuresCard() {
  return `<section class="card" id="card-features"><h3><span class="step">3</span>Caractéristiques à cette date</h3>
    ${reviewNote()}
    ${typeChips()}
    ${sizeFields()}
    <div class="field-hint">Laissez vide ce que vous ne connaissez pas : ce sera affiché « Inconnu », jamais « 0 » ni « Non ». Ces caractéristiques sont propres à cette transaction.</div>
    ${outdoorFields()}
  </section>`;
}

function txCard() {
  return `<section class="card" id="card-tx"><h3><span class="step">4</span>Transaction</h3>
    ${originToggle()}
    ${kindToggle()}
    <div class="grid-2">${dateField()}</div>
    ${priceFields()}
    ${condPeb()}
    ${commercialFold({ asking: false })}
  </section>`;
}

function extrasCard() {
  return `<section class="card" id="card-extras"><h3><span class="step">5</span>Photos et notes</h3>${photosNotes()}</section>`;
}

// ---------- Encodage rapide : 5 informations obligatoires, le reste replié ----------
function quickLayout() {
  const a = store.findAddress(f.address.id);
  const showLots = (a?.units || []).some((u) => u.transactions.length);
  return `${addressCard()}
    ${showLots ? `<section class="card" id="card-unit"><h3>Lot à cette adresse</h3>${unitChoiceHtml()}${labelField()}</section>` : ''}
    <section class="card" id="card-quick"><h3>L’essentiel</h3>
      ${reviewNote()}
      ${originToggle()}
      ${kindToggle()}
      ${typeChips()}
      <div class="grid-2">${dateField()}</div>
      ${priceFields({ asking: false })}
      ${sizeFields()}
      <div class="field-hint">Seuls l’adresse, vente ou location, le type, la date et le prix ou loyer sont obligatoires. Tout le reste peut être complété plus tard depuis la fiche.</div>
    </section>
    ${commercialFold({ asking: true })}
    <details class="fold" id="fold-more"><summary>${showLots ? '' : 'Lot, '}autres caractéristiques, état, PEB <small>facultatif</small></summary>
      <div class="fold-body">${showLots ? '' : labelField()}${outdoorFields()}${condPeb()}</div></details>
    <details class="fold" id="fold-photos" ${f.photos.length || f.tx.notes ? 'open' : ''}><summary>Photos et notes <small>facultatif</small></summary>
      <div class="fold-body">${photosNotes()}</div></details>`;
}

const ROOMS = ['Façade', 'Séjour', 'Cuisine', 'Salle à manger', 'Salle de bains', 'Chambre', 'Bureau', 'Grenier', 'Cave', 'Garage', 'Jardin', 'Terrasse', 'Vue'];

const coverId = () => (f.photos.some((p) => p.id === f.tx.photo_id) ? f.tx.photo_id : f.photos[0]?.id || null);

function photoZone() {
  const cover = coverId();
  const n = f.photos.length;
  const tiles = f.photos.map((p, i) => `<figure class="gal-tile${p.id === cover ? ' is-cover' : ''}" data-pid="${p.id}">
      <img src="${esc(p.dataUrl || p.url || '')}" alt="Photo ${i + 1}${p.room ? ' – ' + esc(p.room) : ''}">
      <button type="button" class="gal-star" data-act="ph-cover" data-pid="${p.id}" aria-pressed="${p.id === cover}"
        aria-label="${p.id === cover ? 'Photo principale' : 'Choisir comme photo principale'}">${p.id === cover ? '★ Principale' : '☆'}</button>
      <input class="gal-room" data-room="${p.id}" list="dl-rooms" maxlength="40" placeholder="Pièce (facultatif)" value="${esc(p.room || '')}" aria-label="Nom de la pièce, photo ${i + 1}">
      <div class="gal-tools">
        <button type="button" data-act="ph-left" data-pid="${p.id}" aria-label="Déplacer vers la gauche" ${i === 0 ? 'disabled' : ''}>‹</button>
        <button type="button" data-act="ph-right" data-pid="${p.id}" aria-label="Déplacer vers la droite" ${i === n - 1 ? 'disabled' : ''}>›</button>
        <button type="button" data-act="ph-remove" data-pid="${p.id}" class="gal-del">Retirer</button>
      </div></figure>`).join('');
  return `<div class="gal-edit">${tiles}
    <button type="button" class="gal-add" data-act="photo"><span>+</span>Ajouter des photos</button></div>
    ${n ? `<span class="field-hint">${n} photo${n > 1 ? 's' : ''} · l’ordre ici est celui du défilement dans la fiche.</span>` : ''}`;
}

function refreshPhotos() { $('#photo-zone').innerHTML = photoZone(); }

// ---------- Lecture / écriture des champs ----------
function get(path) { const [o, k] = path.split('.'); return f[o]?.[k]; }
function set(path, v) { const [o, k] = path.split('.'); f[o][k] = v; }

const saveDraft = debounce(() => {
  if (!f || f.mode !== 'new') return;
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...f, photos: f.photos.filter((p) => p.uploaded).map(({ dataUrl, url, ...p }) => p) })); } catch {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...f, photos: [] })); } catch { /* plein */ }
  }
}, 300);
function clearDraft() { localStorage.removeItem(DRAFT_KEY); }

function bind() {
  const ed = $('#editor');
  ed.oninput = (e) => {
    const el = e.target;
    if (el.dataset.room) {
      const p = f.photos.find((x) => x.id === el.dataset.room);
      if (p) p.room = el.value;
      saveDraft(); return;
    }
    if (el.dataset.chg != null) {
      let v = el.value;
      if (el.dataset.k === 'date') v = maskDate(el, e);
      const c = f.tx.price_changes[Number(el.dataset.chg)];
      if (c) c[el.dataset.k] = v;
      clearError('tx.price_changes'); updateCalc(); saveDraft(); return;
    }
    if (el.id === 'review-ok') { f.tx.review_ok = el.checked; saveDraft(); return; }
    if (!el.dataset.path) return;
    let v = el.value;
    if (el.dataset.path === 'tx.tx_date' && f.tx.tx_date_precision === 'annee') { v = v.replace(/\D/g, '').slice(0, 4); el.value = v; }
    else if (['tx.tx_date', 'tx.listed_on', 'tx.closing_date'].includes(el.dataset.path)) v = maskDate(el, e);
    set(el.dataset.path, v);
    clearError(el.dataset.path);
    if (el.dataset.path === 'tx.closing_date' && v && f.tx.kind === 'vente' && !f.tx.tx_date_event) {
      f.tx.tx_date_event = 'compromis';
      document.querySelectorAll('[data-devent]').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.devent === 'compromis')));
    }
    if (el.dataset.path.startsWith('address.')) onAddressFieldChange(el.dataset.path);
    updatePreview(el.dataset.path);
    updateCalc();
    saveDraft();
  };
  ed.onchange = (e) => { if (e.target.dataset.path) { set(e.target.dataset.path, e.target.value); saveDraft(); } };
  ed.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'cancel') return close();
    if (b.dataset.act === 'layout') { f.layout = b.dataset.layout; try { localStorage.setItem(LAYOUT_KEY, f.layout); } catch { /* ignore */ } saveDraft(); return rerenderKeepScroll(); }
    if (b.dataset.act === 'chg-add') {
      if (f.tx.price_changes.length >= 30) return;
      f.tx.price_changes.push({ date: '', amount: '' });
      $('#chg-list').innerHTML = chgRows(); updateCalc();
      $(`[data-chg="${f.tx.price_changes.length - 1}"][data-k="date"]`)?.focus();
      saveDraft(); return;
    }
    if (b.dataset.act === 'chg-del') { f.tx.price_changes.splice(Number(b.dataset.i), 1); $('#chg-list').innerHTML = chgRows(); updateCalc(); saveDraft(); return; }
    if (b.dataset.devent) {
      if (f.tx.tx_date_event === b.dataset.devent) return;
      f.tx.tx_date_event = b.dataset.devent;
      if (b.dataset.devent === 'acte') f.tx.closing_date = ''; // une seule date d'acte
      clearError('tx.closing_date'); rerenderKeepScroll(); saveDraft(); return;
    }
    if (b.dataset.dmode) {
      if (f.tx.tx_date_precision === b.dataset.dmode) return;
      const prev = f.tx.tx_date;
      f.tx.tx_date_precision = b.dataset.dmode;
      // passage à l'année : on garde l'année déjà saisie ; retour à la date exacte : champ vide (jamais de date inventée)
      f.tx.tx_date = b.dataset.dmode === 'annee' ? (/(\d{4})$/.exec(prev)?.[1] || '') : '';
      rerenderKeepScroll(); saveDraft(); return;
    }
    if (b.dataset.act === 'save') return save();
    if (b.dataset.act === 'geocode') return geocodeFields();
    if (b.dataset.act === 'unlock-address') return unlockAddress();
    if (b.dataset.act === 'photo') return $('#photo-input').click();
    if (b.dataset.act?.startsWith('ph-')) {
      const i = f.photos.findIndex((x) => x.id === b.dataset.pid);
      if (i < 0) return;
      if (b.dataset.act === 'ph-cover') f.tx.photo_id = b.dataset.pid;
      else if (b.dataset.act === 'ph-remove') f.photos.splice(i, 1);
      else {
        const j = b.dataset.act === 'ph-left' ? i - 1 : i + 1;
        if (j >= 0 && j < f.photos.length) [f.photos[i], f.photos[j]] = [f.photos[j], f.photos[i]];
      }
      refreshPhotos(); saveDraft(); return;
    }
    if (b.dataset.tri) {
      const v = b.dataset.v === '' ? null : Number(b.dataset.v);
      set(b.dataset.tri, v);
      $$(`[data-tri="${b.dataset.tri}"]`).forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      saveDraft(); return;
    }
    if (b.dataset.ptype) {
      f.unit.property_type = b.dataset.ptype;
      $$('[data-ptype]').forEach((x) => { x.setAttribute('aria-pressed', String(x === b)); x.setAttribute('aria-checked', String(x === b)); });
      clearError('unit.property_type'); refreshAdaptive(); saveDraft(); return;
    }
    if (b.dataset.origin) {
      f.tx.origin = b.dataset.origin;
      $$('.origin-toggle [data-origin]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      const h = $('#origin-hint');
      if (h) h.textContent = f.tx.origin === 'marche' ? 'Bien que je n’ai pas réalisé moi-même : repère gris sur la carte, compté dans les prix du marché. Photos facultatives.' : 'Réalisée par moi : repère en couleur sur la carte.';
      saveDraft(); rerenderKeepScroll(); return; // champs de prix et source propres au marché
    }
    if (b.dataset.kind) {
      if (f.tx.kind === b.dataset.kind) return;
      f.tx.kind = b.dataset.kind;
      $$('.kind-toggle [data-kind]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      refreshAdaptive(); refreshKindLabels(); saveDraft(); return;
    }
    if (b.dataset.unit) return chooseUnit(b.dataset.unit);
    if (b.dataset.cand) return pickCandidate(Number(b.dataset.cand));
    if (b.dataset.addrSugg) return pickAddressSuggestion(Number(b.dataset.addrSugg));
    if (b.dataset.act === 'attach-existing') return attachExisting(b.dataset.id);
  };
  $('#photo-input').addEventListener('change', onPhoto);
  const as = $('#addr-search');
  if (as) {
    as.addEventListener('input', debounce(addressSearch, 250));
    as.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#addr-sugg .sugg')?.click(); } });
  }
  const loc = $('#f-address\\.localite');
  if (loc) loc.setAttribute('list', 'dl-localites');
  ['tx.price', 'tx.asking_price', 'tx.rent', 'tx.charges', 'tx.asking_rent'].forEach(updatePreview);
  updateLocalitesList();
  updateCalc();
}

// jj/mm/aaaa saisi au clavier numérique
function maskDate(el, e) {
  const digits = el.value.replace(/\D/g, '').slice(0, 8);
  const formatted = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
  if (e.inputType === 'deleteContentBackward') return el.value;
  el.value = formatted;
  return formatted;
}

// Libellés qui dépendent de vente / location (dates, commercialisation) : rendu partiel sans perdre la saisie
function refreshKindLabels() {
  const y = $('.editor-body')?.scrollTop || 0;
  const opens = $$('details.fold').map((d) => [d.id, d.open]);
  render();
  opens.forEach(([id, o]) => { const d = document.getElementById(id); if (d) d.open = o; });
  $('.editor-body').scrollTop = y;
}

// Aperçu en direct des écarts et délais (rien n'est calculé si une information manque)
function updateCalc() {
  const box = $('#calc');
  if (!box) return;
  const t = f.tx;
  const iso = (v) => parseDate(v) || null;
  const exact = t.tx_date_precision !== 'annee';
  const tx = {
    kind: t.kind, tx_date_precision: t.tx_date_precision, tx_date_event: t.kind === 'vente' ? t.tx_date_event : null,
    tx_date: exact ? iso(t.tx_date) : (/^\d{4}$/.test(t.tx_date) ? `${t.tx_date}-01-01` : null),
    price: toNum(t.price) || null, rent: toNum(t.rent) || null, asking_price: toNum(t.asking_price) || null, asking_rent: toNum(t.asking_rent) || null,
    listed_on: iso(t.listed_on), closing_date: iso(t.closing_date),
    price_changes: t.price_changes.map((c) => ({ date: iso(c.date), amount: toNum(c.amount) || null })).filter((c) => c.date && c.amount),
  };
  // écart de chaque changement avec le prix précédent
  let prev = t.kind === 'vente' ? tx.asking_price : tx.asking_rent;
  t.price_changes.forEach((c, i) => {
    const el = document.querySelector(`[data-chg-pct="${i}"]`);
    const a = toNum(c.amount);
    if (el) el.textContent = a && prev ? `${a >= prev ? '+' : '−'}${String(Math.abs(Math.round(((a - prev) / prev) * 1000) / 10)).replace('.', ',')} %` : '';
    if (a) prev = a;
  });
  const L = tx.tx_date ? calcLines(tx) : [];
  box.innerHTML = `<div><b>Calculs automatiques</b><span></span></div>${L.length ? L.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')
    : '<div class="calc-empty">Délais et écarts apparaissent dès que les dates et prix nécessaires sont encodés. Rien n’est calculé si une information manque.</div>'}`;
}

function updatePreview(path) {
  const el = document.querySelector(`[data-preview="${path}"]`);
  if (!el) return;
  const n = toNum(get(path));
  el.textContent = n != null ? (path.startsWith('tx.price') || path === 'tx.asking_price' ? euro(n) : `${euro(n)} par mois`) : '';
}

function refreshAdaptive() {
  const t = f.unit.property_type, k = f.tx.kind;
  const show = (key, on) => $$(`[data-show="${key}"]`).forEach((el) => { el.hidden = !on; });
  const land = t === 'terrain';
  show('land', land || !NO_LAND.includes(t));
  const lw = $('#land-wrap'); if (lw) lw.style.order = land ? '-1' : '2';
  show('bedrooms', !NO_BEDROOMS.includes(t));
  show('living', !land);
  show('garden', !NO_GARDEN.includes(t));
  show('parking', !land && t !== 'garage');
  show('peb', !land && t !== 'garage');
  show('vente', k === 'vente');
  show('location', k === 'location');
  const living = document.querySelector('[data-field="unit.living_area"] .field-label');
  if (living) living.innerHTML = `${['commerce', 'entrepot', 'garage'].includes(t) ? 'Surface utile' : 'Surface habitable'} <span class="opt">(facultatif)</span>`;
}

// ---------- Adresse ----------
let gazetteer = null;
async function loadGaz() {
  if (!gazetteer) gazetteer = (await (await fetch('/data/localites.json')).json()).items;
  return gazetteer;
}
async function updateLocalitesList() {
  const dl = $('#dl-localites');
  if (!dl) return;
  const cp = f.address.postal_code;
  if (!/^\d{4}$/.test(cp)) { dl.innerHTML = ''; return; }
  const items = (await loadGaz()).filter((x) => x.cp === cp && x.n >= 5);
  dl.innerHTML = items.map((x) => `<option value="${esc(x.l)}">${esc(x.l)} — commune de ${esc(x.c)}</option>`).join('');
}
async function onAddressFieldChange(path) {
  if (path === 'address.postal_code' || path === 'address.localite') {
    await updateLocalitesList();
    const g = await loadGaz();
    const cp = f.address.postal_code;
    const m = g.find((x) => x.cp === cp && norm(x.l) === norm(f.address.localite)) || (g.filter((x) => x.cp === cp).length && [...new Set(g.filter((x) => x.cp === cp).map((x) => x.ins))].length === 1 ? g.find((x) => x.cp === cp) : null);
    if (m) {
      f.address.commune = m.c; f.address.commune_ins = m.ins;
      const c = $('#f-address\\.commune'); if (c) c.value = m.c;
      if (path === 'address.postal_code' && !f.address.localite && g.filter((x) => x.cp === cp && x.n >= 30).length === 1) {
        f.address.localite = m.l; const l = $('#f-address\\.localite'); if (l) l.value = m.l;
      }
    }
  }
  if (f.address.position_source !== 'manuel' && f.address.lat) setGeoStatus('warn', 'Adresse modifiée : touchez « Localiser l’adresse » pour mettre le repère à jour.');
}

let addrResults = [];
async function addressSearch() {
  const q = $('#addr-search').value.trim();
  const box = $('#addr-sugg');
  if (q.length < 3) { box.hidden = true; return; }
  const c = store.config.mapStart;
  try { addrResults = await api(`/geo/search?q=${encodeURIComponent(q)}&lat=${c.lat}&lng=${c.lng}`, { timeout: 9000 }); }
  catch { box.innerHTML = '<div class="sugg-empty">Service d’adresses indisponible : remplissez les champs et placez le repère sur la carte.</div>'; box.hidden = false; return; }
  box.innerHTML = addrResults.length
    ? addrResults.map((r, i) => `<button type="button" class="sugg" data-addr-sugg="${i}"><span class="sugg-ico">${r.level === 'adresse' ? icons.address : icons.street}</span>
      <span class="sugg-main"><span class="sugg-title">${esc(r.label)}</span><span class="sugg-sub">${r.level === 'rue' ? 'Rue sans numéro · ' : ''}${esc(r.sub || '')}</span></span></button>`).join('')
    : '<div class="sugg-empty">Aucune adresse trouvée. Essayez « rue numéro localité ».</div>';
  box.hidden = false;
}

async function pickAddressSuggestion(i) {
  const r = addrResults[i];
  $('#addr-sugg').hidden = true;
  $('#addr-search').value = r.label;
  Object.assign(f.address, { street: r.street, number: r.number || '', postal_code: r.postal_code, localite: r.localite || '', commune: r.commune || '', commune_ins: r.commune_ins || '' });
  for (const k of ['street', 'number', 'postal_code', 'localite', 'commune']) { const el = $(`#f-address\\.${k}`); if (el) el.value = f.address[k]; clearError(`address.${k}`); }
  await updateLocalitesList();
  await geocodeFields();
}

let cands = [];
async function geocodeFields() {
  const a = f.address;
  if (!a.street || !/^\d{4}$/.test(a.postal_code)) {
    setGeoStatus('err', 'Indiquez au moins la rue et le code postal, puis localisez l’adresse.');
    return;
  }
  setGeoStatus('', 'Localisation en cours…');
  try {
    cands = await api(`/geo/geocode?${new URLSearchParams({ street: a.street, number: a.number, postal_code: a.postal_code, localite: a.localite })}`, { timeout: 10000 });
  } catch (e) {
    setGeoStatus('err', e instanceof NetworkError ? 'Connexion indisponible. Placez le repère en touchant la carte.' : e.message);
    return;
  }
  const box = $('#geo-cands');
  if (!cands.length) {
    box.innerHTML = '';
    setGeoStatus('err', 'Adresse introuvable dans le registre officiel. Vérifiez l’orthographe, ou touchez la carte pour placer le repère vous-même.');
    return;
  }
  if (cands.length > 1 && !(cands[0].precision === 'adresse' && norm(cands[0].street) === norm(a.street))) {
    box.innerHTML = `<span class="field-label">Plusieurs adresses correspondent : choisissez la bonne</span>${cands.map((c, i) => `<button type="button" class="cand" data-cand="${i}">${esc(c.street)} ${esc(c.number || '')}, ${esc(c.postal_code)} ${esc(c.localite || '')}<br><small>Commune de ${esc(c.commune || '?')} · ${c.precision === 'adresse' ? 'adresse exacte' : c.precision === 'rue' ? 'rue seulement' : 'commune seulement'}</small></button>`).join('')}`;
    setGeoStatus('warn', 'Adresse ambiguë : sélectionnez la bonne suggestion.');
    return;
  }
  box.innerHTML = '';
  pickCandidate(0);
}

function pickCandidate(i) {
  const c = cands[i];
  $$('#geo-cands .cand').forEach((b, j) => b.classList.toggle('on', j === i));
  Object.assign(f.address, {
    street: c.street || f.address.street, number: c.number || f.address.number, postal_code: c.postal_code || f.address.postal_code,
    localite: c.localite || f.address.localite, commune: c.commune || f.address.commune, commune_ins: c.commune_ins || f.address.commune_ins,
    lat: c.lat, lng: c.lng, position_source: 'icar',
  });
  for (const k of ['street', 'number', 'postal_code', 'localite', 'commune']) { const el = $(`#f-address\\.${k}`); if (el) el.value = f.address[k] || ''; }
  placePin(c.lat, c.lng, c.precision === 'adresse' ? 18 : 16);
  clearError('address.position');
  if (c.precision === 'adresse') setGeoStatus('ok', 'Adresse localisée (registre officiel ICAR). Vérifiez le repère : vous pouvez le faire glisser ou toucher la carte.');
  else if (c.precision === 'rue') setGeoStatus('warn', 'Numéro introuvable : le repère est placé au milieu de la rue. Faites-le glisser sur le bâtiment.');
  else setGeoStatus('warn', 'Seule la commune a été trouvée. Placez le repère sur le bâtiment en touchant la carte.');
  checkExisting();
  saveDraft();
}

function setGeoStatus(cls, text) {
  const el = $('#geo-status');
  if (el) { el.className = `geo-status ${cls}`; el.textContent = text; }
}

function unlockAddress() {
  f.addressLocked = false;
  const card = $('#card-address');
  card.outerHTML = addressCard();
  const as = $('#addr-search');
  as.addEventListener('input', debounce(addressSearch, 250));
  $('#f-address\\.localite')?.setAttribute('list', 'dl-localites');
  updateLocalitesList();
  initMiniMap();
  setGeoStatus('ok', 'Repère actuel affiché. Modifiez l’adresse ou déplacez le repère si nécessaire.');
}

// Même adresse déjà encodée ? → rattacher le nouveau lot / la nouvelle transaction au même repère
function checkExisting() {
  const a = f.address;
  const banner = $('#existing-banner');
  if (!banner || f.mode !== 'new') return;
  const match = store.addresses.find((x) => x.id !== a.id && x.postal_code === a.postal_code
    && norm(x.street) === norm(a.street) && norm(x.number || '') === norm(a.number || ''));
  if (!match) { banner.innerHTML = ''; return; }
  const n = match.units.filter((u) => u.transactions.length).length;
  banner.innerHTML = `<div class="info-banner"><b>Cette adresse figure déjà dans vos références (${n} lot${n > 1 ? 's' : ''}).</b>
    <span>Rattachez-y ce bien pour garder un seul repère et choisir l’unité (ex. appartement 011, rez commercial).</span>
    <button type="button" class="btn btn-primary" data-act="attach-existing" data-id="${match.id}">Rattacher à cette adresse</button></div>`;
}

function attachExisting(id) {
  const a = store.findAddress(id);
  f.address = fromAddress(a);
  f.addressLocked = true;
  f.unitChoice = 'new';
  rerenderKeepScroll();
  toast('Adresse existante sélectionnée. Choisissez maintenant le lot.');
}

function chooseUnit(id) {
  f.unitChoice = id;
  if (id === 'new') { f.unit = emptyUnit(); f.prefillNote = ''; }
  else {
    const found = store.findUnit(id);
    prefillFrom(found.unit);
    if (f.mode === 'new' || f.mode === 'add-unit') f.tx.kind = found.unit.transactions[0]?.kind || f.tx.kind;
  }
  rerenderKeepScroll();
}

function rerenderKeepScroll() {
  const y = $('.editor-body')?.scrollTop || 0;
  render();
  $('.editor-body').scrollTop = y;
}

// ---------- Mini-carte de vérification ----------
function initMiniMap() {
  const el = $('#mini-map');
  if (!el || el.hidden) { miniMap = null; return; }
  if (miniMap) { miniMap.remove(); miniMap = null; }
  const a = f.address;
  const start = a.lat ? [a.lat, a.lng] : [store.config.mapStart.lat, store.config.mapStart.lng];
  miniMap = L.map(el, { zoomControl: true, attributionControl: true }).setView(start, a.lat ? 18 : 13);
  miniMap.attributionControl.setPrefix(false);
  makeBasemap(getBasemap()).addTo(miniMap);
  pinMarker = null;
  if (a.lat) placePin(a.lat, a.lng);
  miniMap.on('click', (e) => {
    placePin(e.latlng.lat, e.latlng.lng, Math.max(miniMap.getZoom(), 17));
    markManual();
  });
  setTimeout(() => miniMap?.invalidateSize(), 50);
}

const editIcon = () => L.divIcon({ className: '', iconSize: [34, 44], iconAnchor: [17, 44],
  html: '<svg viewBox="0 0 34 44" width="34" height="44" style="filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))"><path d="M17 43s15-14.5 15-26A15 15 0 0 0 2 17c0 11.5 15 26 15 26z" fill="#14323A" stroke="#fff" stroke-width="2"/><circle cx="17" cy="17" r="6" fill="#F2B84B"/></svg>' });

function placePin(lat, lng, zoom) {
  if (!miniMap) return;
  f.address.lat = +lat.toFixed(7); f.address.lng = +lng.toFixed(7);
  if (!pinMarker) {
    pinMarker = L.marker([lat, lng], { draggable: true, icon: editIcon(), autoPan: true, keyboard: true, title: 'Repère du bien (déplaçable)' }).addTo(miniMap);
    pinMarker.on('dragend', () => {
      const p = pinMarker.getLatLng();
      f.address.lat = +p.lat.toFixed(7); f.address.lng = +p.lng.toFixed(7);
      markManual();
    });
  } else pinMarker.setLatLng([lat, lng]);
  if (zoom) miniMap.setView([lat, lng], zoom);
  saveDraft();
}

function markManual() {
  f.address.position_source = 'manuel';
  clearError('address.position');
  setGeoStatus('ok', 'Repère placé manuellement. Il sera enregistré à cet endroit.');
  saveDraft();
}

// ---------- Photo ----------
// Réduit chaque photo sur l'appareil (1600 px, JPEG) avant l'envoi : rapide même en 4G
async function resize(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}

async function onPhoto(e) {
  const files = [...(e.target.files || [])];
  e.target.value = '';
  if (!files.length) return;
  let failed = 0;
  for (const file of files) {
    if (f.photos.length >= 40) { showError('tx.photo', 'Au maximum 40 photos par transaction.'); break; }
    try {
      f.photos.push({ id: uuid(), dataUrl: await resize(file), uploaded: false, room: '' });
      refreshPhotos();
    } catch { failed++; }
  }
  if (!f.photos.some((p) => p.id === f.tx.photo_id)) f.tx.photo_id = f.photos[0]?.id || null;
  refreshPhotos();
  if (failed) showError('tx.photo', `${failed} image${failed > 1 ? 's' : ''} n’a pas pu être lue. Essayez des photos JPEG ou PNG.`);
  else clearError('tx.photo');
  saveDraft();
}

// ---------- Validation et enregistrement ----------
function toNum(v) {
  if (v == null || String(v).trim() === '') return null;
  const n = Number(String(v).replace(/[\s  .]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}
function toDec(v) {
  if (v == null || String(v).trim() === '') return null;
  const n = Number(String(v).replace(/[\s  ]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

function buildPayload() {
  const errors = {};
  const a = f.address, u = f.unit, t = f.tx;
  const type = u.property_type;
  const num = (path, v, { req = false, int = false, label } = {}) => {
    const n = int || /price|rent|charges/.test(path) ? toNum(v) : toDec(v);
    if (n == null) { if (req) errors[path] = `Indiquez ${label}.`; return null; }
    if (Number.isNaN(n)) { errors[path] = 'Saisissez uniquement des chiffres (ex. 245000).'; return null; }
    if (n < 0) { errors[path] = 'La valeur ne peut pas être négative.'; return null; }
    if (int && !Number.isInteger(n)) { errors[path] = 'Saisissez un nombre entier.'; return null; }
    if (req && n === 0) { errors[path] = `Indiquez ${label} (supérieur à 0).`; return null; }
    return n;
  };
  if (!a.street?.trim()) errors['address.street'] = 'Indiquez la rue.';
  if (!/^\d{4}$/.test(a.postal_code || '')) errors['address.postal_code'] = 'Le code postal belge comporte 4 chiffres (ex. 6060).';
  if (!a.localite?.trim()) errors['address.localite'] = 'Indiquez la localité (ex. Gilly).';
  if (!a.commune?.trim()) errors['address.commune'] = 'Indiquez la commune (ex. Charleroi).';
  if (!Number.isFinite(a.lat)) errors['address.position'] = 'Localisez l’adresse ou touchez la carte pour placer le repère.';
  if (!type) errors['unit.property_type'] = 'Choisissez le type de bien.';
  const yearOnly = t.tx_date_precision === 'annee';
  let isoDate = null;
  if (yearOnly) {
    const y = Number(t.tx_date);
    if (!t.tx_date) errors['tx.tx_date'] = 'Indiquez l’année (ex. 2014).';
    else if (!/^\d{4}$/.test(t.tx_date) || y < 1950) errors['tx.tx_date'] = 'Année invalide : 4 chiffres, à partir de 1950 (ex. 2014).';
    else if (y > new Date().getFullYear()) errors['tx.tx_date'] = 'L’année ne peut pas être dans le futur.';
    else isoDate = `${t.tx_date}-01-01`;
  } else {
    isoDate = parseDate(t.tx_date);
    if (!t.tx_date) errors['tx.tx_date'] = 'Indiquez la date au format jj/mm/aaaa, ou choisissez « Année seulement ».';
    else if (!isoDate) errors['tx.tx_date'] = 'Date invalide : utilisez le format jj/mm/aaaa (ex. 14/03/2025).';
    else if (isoDate > new Date().toISOString().slice(0, 10)) errors['tx.tx_date'] = 'La date ne peut pas être dans le futur.';
  }
  const optDate = (path, v) => {
    if (!v || !String(v).trim()) return null;
    const d = parseDate(v);
    if (!d) errors[path] = 'Date invalide : utilisez le format jj/mm/aaaa (ex. 14/03/2025).';
    return d;
  };
  const land = type === 'terrain';
  const feat = {
    property_type: type,
    bedrooms: NO_BEDROOMS.includes(type) ? null : num('unit.bedrooms', u.bedrooms, { int: true }),
    living_area: land ? null : num('unit.living_area', u.living_area),
    land_area: NO_LAND.includes(type) ? null : num('unit.land_area', u.land_area),
    garden: NO_GARDEN.includes(type) ? null : u.garden,
    terrace: NO_GARDEN.includes(type) ? null : u.terrace,
    parking: land || type === 'garage' ? null : u.parking,
  };
  if (type === 'studio') feat.bedrooms = 0;
  // Le lot : son identité. Les caractéristiques appartiennent à la transaction (le bien à cette date).
  const unit = { id: u.id, label: u.label, property_type: type };
  const changes = t.price_changes.filter((c) => String(c.date).trim() || String(c.amount).trim()).map((c) => {
    const d = parseDate(c.date), a = toNum(c.amount);
    if (!d || !a || Number.isNaN(a)) errors['tx.price_changes'] = 'Chaque changement doit avoir une date (jj/mm/aaaa) et un montant.';
    return { date: d, amount: a };
  });
  const tx = { id: t.id, kind: t.kind, tx_date: isoDate, tx_date_precision: yearOnly ? 'annee' : 'jour', condition: t.condition || null,
    peb: land || type === 'garage' ? null : (t.peb || null), notes: t.notes, photo_id: coverId(), ...feat,
    features_review: t.features_review && !t.review_ok ? t.features_review : null,
    listed_on: optDate('tx.listed_on', t.listed_on), price_changes: changes,
    closing_date: t.kind === 'vente' && t.tx_date_event === 'acte' ? null : optDate('tx.closing_date', t.closing_date),
    tx_date_event: t.kind === 'vente' ? (t.tx_date_event || null) : null, origin: t.origin === 'marche' ? 'marche' : 'moi',
    source: t.origin === 'marche' ? (String(t.source || '').trim().slice(0, 120) || null) : null };
  const market = tx.origin === 'marche';
  if (t.kind === 'vente') {
    tx.asking_price = num('tx.asking_price', t.asking_price);
    // marché : le prix obtenu peut rester inconnu si le prix demandé est connu
    tx.price = num('tx.price', t.price, { req: !market || !tx.asking_price, label: market ? 'le prix réellement obtenu ou, à défaut, le prix demandé' : 'le prix réellement obtenu' });
  } else {
    tx.asking_rent = num('tx.asking_rent', t.asking_rent);
    tx.rent = num('tx.rent', t.rent, { req: !market || !tx.asking_rent, label: market ? 'le loyer réellement obtenu ou, à défaut, le loyer demandé' : 'le loyer mensuel hors charges' });
    tx.charges = num('tx.charges', t.charges);
  }
  const address = { id: a.id, street: a.street, number: a.number, postal_code: a.postal_code, localite: a.localite, commune: a.commune, commune_ins: a.commune_ins, lat: a.lat, lng: a.lng, position_source: a.position_source };
  const photos = f.photos.map((p) => ({ id: p.id, room: p.room || null }));
  return { errors, payload: { address, unit, transaction: tx, photos } };
}

function showError(path, msg) {
  const el = document.querySelector(`[data-error="${CSS.escape(path)}"]`);
  const wrap = document.querySelector(`[data-field="${CSS.escape(path)}"]`);
  if (el) { el.textContent = msg; el.hidden = false; }
  wrap?.classList.add('invalid');
  const input = wrap?.querySelector('input, select, textarea');
  input?.setAttribute('aria-invalid', 'true');
  if (input && el) { el.id = `err-${path}`; input.setAttribute('aria-describedby', el.id); }
}
function clearError(path) {
  const el = document.querySelector(`[data-error="${CSS.escape(path)}"]`);
  if (el) el.hidden = true;
  const wrap = document.querySelector(`[data-field="${CSS.escape(path)}"]`);
  wrap?.classList.remove('invalid');
  wrap?.querySelector('[aria-invalid]')?.removeAttribute('aria-invalid');
}
function showErrors(errors) {
  $$('.field-error').forEach((e) => { e.hidden = true; });
  $$('.field.invalid').forEach((e) => e.classList.remove('invalid'));
  for (const [k, v] of Object.entries(errors)) {
    showError(k, v);
    document.querySelector(`[data-error="${CSS.escape(k)}"]`)?.closest('details')?.setAttribute('open', '');
  }
  const first = Object.keys(errors).map((k) => document.querySelector(`[data-error="${CSS.escape(k)}"]`)).find((x) => x && !x.closest('[hidden]'));
  first?.closest('.field, .card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function setSaving(state, text) {
  const btn = $('#save-btn'), st = $('#save-status');
  if (!btn) return;
  btn.disabled = state === 'busy';
  btn.innerHTML = state === 'busy' ? '<span class="spinner"></span>Enregistrement en cours…' : state === 'retry' ? 'Réessayer' : 'Enregistrer';
  st.className = `save-status ${state === 'retry' || state === 'invalid' ? 'err' : ''}`;
  st.textContent = text || '';
}

async function save() {
  if (saving) return;
  const { errors, payload } = buildPayload();
  if (Object.keys(errors).length) {
    showErrors(errors);
    setSaving('invalid', `${Object.keys(errors).length > 1 ? 'Des champs sont' : 'Un champ est'} à corriger.`);
    return;
  }
  saving = true;
  setSaving('busy', '');
  try {
    const pending = f.photos.filter((p) => !p.uploaded && p.dataUrl);
    let k = 0;
    for (const p of pending) {
      setSaving('busy', pending.length > 1 ? `Envoi des photos ${++k}/${pending.length}…` : 'Envoi de la photo…');
      const blob = await (await fetch(p.dataUrl)).blob();
      await api(`/photos/${p.id}`, { method: 'POST', raw: blob });
      p.uploaded = true;
    }
    const res = await api('/save', { method: 'POST', body: payload });
    clearDraft();
    const unitId = payload.unit.id, txId = payload.transaction.id;
    close(true);
    toast('Bien enregistré', { type: 'ok' });
    onSaved({ unitId, txId, addressId: payload.address.id, unit: res.unit });
  } catch (e) {
    if (e instanceof NetworkError) {
      saveDraft();
      setSaving('retry', 'Connexion perdue. Votre saisie est conservée : touchez « Réessayer » (aucun doublon ne sera créé).');
    } else if (e instanceof ApiError && e.body?.fields) {
      showErrors(e.body.fields);
      setSaving('invalid', e.message);
    } else if (e instanceof ApiError && e.status === 401) {
      saveDraft();
      setSaving('retry', 'Session expirée : reconnectez-vous, votre saisie est conservée.');
    } else {
      setSaving('retry', e.message || 'Enregistrement impossible.');
    }
  } finally {
    saving = false;
  }
}

function close(saved = false) {
  if (!saved && f && f.mode === 'new') saveDraft();
  if (miniMap) { miniMap.remove(); miniMap = null; }
  $('#editor').hidden = true;
  $('#editor').innerHTML = '';
  document.body.style.overflow = '';
  if (!saved && f?.mode === 'new' && (f.address.street || f.tx.price || f.tx.rent)) {
    toast('Saisie conservée sur cet appareil.', { action: 'Effacer', onAction: clearDraft, duration: 5000 });
  }
  f = null;
}

export const editorOpen = () => !$('#editor').hidden;
