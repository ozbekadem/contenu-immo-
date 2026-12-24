// Liste des résultats, bandeau de contexte (territoire / rayon), filtres et messages « aucun résultat ».
import { pickHtml } from './compare.js';
import { isClient, streetLine, clientDistance, unitLabel } from './client.js';
import { store, RADII, PERIODS, BEDROOMS, computeResults, activeFilterCount, toComplete } from './store.js';
import { txDate, txDateLong } from './commercial.js';
import { euro, date, distance, m2, esc, plural, shortPrice, askOnly, askedOf } from './format.js';
import { $, $$, badge, icons } from './ui.js';
import { communeInfo } from './search.js';
import { toolsHtml } from './market.js';

const NO_FILTERS = () => ({ types: [], minBedrooms: null, garden: false, period: null, toCheck: false });
const kindWord = (kind, n) => (kind === 'vente' ? plural(n, 'vente', 'ventes') : kind === 'location' ? plural(n, 'location', 'locations') : plural(n, 'référence', 'références'));
const noneWord = (kind) => (kind === 'vente' ? 'Aucune vente enregistrée' : kind === 'location' ? 'Aucune location enregistrée' : 'Aucune référence enregistrée');
export const radiusLabel = (r) => (r >= 1000 ? `${r / 1000} km` : `${r} m`);

export function typeLabel(t) { return store.config.propertyTypes[t] || 'Bien'; }
// « Appartement · Appartement 011 » → « Appartement 011 ». Le type est celui de la transaction affichée
// (un commerce devenu appartement garde son type de l'époque), à défaut la situation actuelle du lot.
export function unitTitle(u, tx) {
  const t = typeLabel(tx?.property_type || u.property_type);
  const label = unitLabel(u.label); // mode client : ni boîte, ni identifiant du logement
  if (!label) return t;
  return label.toLowerCase().startsWith(t.toLowerCase()) ? label : `${t} · ${label}`;
}

export function priceHtml(tx) {
  if (askOnly(tx)) {
    return `<span class="price price-asked">${euro(askedOf(tx))}</span> <small>${tx.kind === 'vente' ? '' : '/mois HC · '}demandé · obtenu inconnu</small>`;
  }
  return tx.kind === 'vente'
    ? `<span class="price">${euro(tx.price)}</span>`
    : `<span class="price">${euro(tx.rent)}</span> <small>/mois HC</small>`;
}

// Caractéristiques de la transaction (le bien à cette date)
function features(t) {
  const f = [];
  if (t.bedrooms != null) f.push(`${t.bedrooms} ch.`);
  if (t.property_type === 'terrain' && t.land_area != null) f.push(`${m2(t.land_area)} de terrain`);
  else if (t.living_area != null) f.push(m2(t.living_area));
  if (t.garden === 1) f.push('jardin');
  if (t.terrace === 1) f.push('terrasse');
  if (t.parking === 1) f.push('garage/parking');
  return f;
}

export function refCard(r, { selected = false, showDist = true } = {}) {
  const { address: a, unit: u, tx } = r;
  const title = unitTitle(u, tx);
  const verb = tx.kind === 'vente' ? 'Vendu' : 'Loué';
  const more = r.txs.length > 1 ? `<span class="tag-more">+${r.txs.length - 1} ${tx.kind === 'location' ? 'location' : 'transaction'}${r.txs.length > 2 ? 's' : ''} antérieure${r.txs.length > 2 ? 's' : ''}</span>` : '';
  const mkt = tx.origin === 'marche';
  const todo = !isClient() && toComplete(tx).any ? ` <span class="tag-todo">${tx.features_review ? 'À vérifier' : 'À compléter'}</span>` : '';
  return `<button type="button" class="ref${selected ? ' selected' : ''}${mkt ? ' ref-market' : ''}" data-unit="${u.id}" data-address="${a.id}" aria-label="${esc(`${mkt ? 'Référence du marché, ' : ''}${verb}, ${title}, ${shortPrice(tx)}, ${txDate(tx)}`)}">
    <span class="ref-badge">${badge(tx.kind)}</span>
    <span class="ref-top"><span class="ref-price">${priceHtml(tx)}</span></span>
    ${showDist && r.dist != null ? `<span class="ref-dist">${isClient() ? clientDistance(r.dist) : distance(r.dist)}</span>` : ''}
    <span class="ref-line"><b>${esc(title)}</b>${mkt ? ' <span class="tag-market">Marché</span>' : ''} · ${txDateLong(tx, verb)}</span>
    <span class="ref-line">${esc(streetLine(a))}, ${esc(a.postal_code)} ${esc(a.localite)}</span>
    <span class="ref-meta">${features(tx).map(esc).join(' · ')}${r.unit.is_demo ? ' <span class="tag-demo">Démo – données fictives</span>' : ''}${todo} ${more}</span>
    ${pickHtml(u.id, tx.id)}
  </button>`;
}

export function renderSkeletonList() {
  $('#results-list').innerHTML = Array.from({ length: 4 }, () => `<div class="skel-card"><div class="skel skel-line" style="width:40%"></div>
    <div class="skel skel-line" style="width:80%"></div><div class="skel skel-line" style="width:60%"></div></div>`).join('');
}

// ---- Bandeau de contexte : ce qui est recherché, rayon, et bouton pour retirer ----
export function renderContext(handlers) {
  const s = store.state.search;
  const el = $('#context');
  if (!s) { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  let text = '';
  let extra = '';
  if (s.mode === 'radius') {
    text = `Autour de <b>${esc(s.label)}</b><br><small>${esc(s.sub || '')} Distances à vol d’oiseau.</small>`;
    extra = `<div class="seg" role="radiogroup" aria-label="Rayon de recherche">${RADII.map((r) => `<button type="button" role="radio" data-radius="${r}" aria-checked="${s.radius === r}">${radiusLabel(r)}</button>`).join('')}</div>`;
  } else if (s.level === 'commune') {
    const c = communeInfo(s.ins);
    text = `Commune de <b>${esc(s.name)}</b><br><small>${c ? `${c.locs.length} localités : ${esc(c.locs.join(', '))}` : ''}</small>`;
  } else {
    text = `Localité de <b>${esc(s.name)}</b> (${esc(s.cp)})<br><small>Commune de ${esc(s.commune)}</small>`;
    extra = `<button type="button" class="chip" data-act="whole-commune">Toute la commune de ${esc(s.commune)}</button>`;
  }
  el.innerHTML = `<span class="context-text">${text}</span>${extra}
    <button type="button" class="icon-btn" data-act="clear" aria-label="Retirer la recherche">${icons.x}</button>`;
  el.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.radius) handlers.radius(Number(b.dataset.radius));
    else if (b.dataset.act === 'clear') handlers.clear();
    else if (b.dataset.act === 'whole-commune') handlers.wholeCommune();
  };
}

// ---- Filtres actifs (pastilles retirables) ----
export function renderActiveFilters() {
  const f = store.state.filters;
  const chips = [];
  for (const t of f.types) chips.push({ label: typeLabel(t), rm: () => store.setFilters({ types: f.types.filter((x) => x !== t) }) });
  if (f.minBedrooms != null) chips.push({ label: `${f.minBedrooms}+ chambre${f.minBedrooms > 1 ? 's' : ''}`, rm: () => store.setFilters({ minBedrooms: null }) });
  if (f.garden) chips.push({ label: 'Avec jardin', rm: () => store.setFilters({ garden: false }) });
  if (f.period) chips.push({ label: PERIODS[f.period], rm: () => store.setFilters({ period: null }) });
  if (f.toCheck) chips.push({ label: 'À compléter ou à vérifier', rm: () => store.setFilters({ toCheck: false }) });
  const box = $('#active-filters');
  box.innerHTML = chips.map((c, i) => `<button type="button" class="chip chip-x" data-i="${i}" aria-label="Retirer le filtre ${esc(c.label)}">${esc(c.label)}<span class="x">${icons.x}</span></button>`).join('')
    + (chips.length > 1 ? '<button type="button" class="link-btn" data-all="1">Tout retirer</button>' : '');
  box.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.all) store.setFilters(NO_FILTERS());
    else chips[Number(b.dataset.i)]?.rm();
  };
  const n = activeFilterCount(f);
  $('#filters-count').hidden = !n;
  $('#filters-count').textContent = n;
}

export function renderFiltersPanel() {
  const f = store.state.filters;
  const types = Object.entries(store.config.propertyTypes);
  $('#filters-panel').innerHTML = `
    <div class="filter-group"><h3>Type de bien</h3><div class="chips">
      ${types.map(([k, v]) => `<button type="button" class="chip" data-type="${k}" aria-pressed="${f.types.includes(k)}">${esc(v)}</button>`).join('')}</div></div>
    <div class="filter-group"><h3>Chambres</h3><div class="chips">
      <button type="button" class="chip" data-bed="" aria-pressed="${f.minBedrooms == null}">Peu importe</button>
      ${BEDROOMS.map((b) => `<button type="button" class="chip" data-bed="${b}" aria-pressed="${f.minBedrooms === b}">${b}+</button>`).join('')}</div></div>
    <div class="filter-group"><h3>Jardin</h3><div class="chips">
      <button type="button" class="chip" data-garden="1" aria-pressed="${f.garden}">Avec jardin</button></div>
      <span class="field-hint">Les biens dont la présence d’un jardin est inconnue sont exclus.</span></div>
    <div class="filter-group"><h3>Période de transaction</h3><div class="chips">
      <button type="button" class="chip" data-period="" aria-pressed="${!f.period}">Toutes</button>
      ${Object.entries(PERIODS).map(([k, v]) => `<button type="button" class="chip" data-period="${k}" aria-pressed="${f.period === k}">${v}</button>`).join('')}</div></div>
    <div class="filter-group"><h3>Fiches incomplètes</h3><div class="chips">
      <button type="button" class="chip" data-tocheck="1" aria-pressed="${Boolean(f.toCheck)}">À compléter ou à vérifier</button></div>
      <span class="field-hint">Encodages rapides à compléter et caractéristiques reprises automatiquement à vérifier.</span></div>
    <div class="filters-actions"><button type="button" class="btn btn-ghost" data-reset="1">Réinitialiser</button>
      <button type="button" class="btn btn-primary" data-close="1">Voir les résultats</button></div>`;
}

export function initFilters(onClosePanel) {
  $('#filters-panel').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const f = store.state.filters;
    if (b.dataset.type) {
      const t = b.dataset.type;
      store.setFilters({ types: f.types.includes(t) ? f.types.filter((x) => x !== t) : [...f.types, t] });
    } else if ('bed' in b.dataset) store.setFilters({ minBedrooms: b.dataset.bed ? Number(b.dataset.bed) : null });
    else if (b.dataset.garden) store.setFilters({ garden: !f.garden });
    else if (b.dataset.tocheck) store.setFilters({ toCheck: !f.toCheck });
    else if ('period' in b.dataset) store.setFilters({ period: b.dataset.period || null });
    else if (b.dataset.reset) store.setFilters(NO_FILTERS());
    else if (b.dataset.close) onClosePanel();
    renderFiltersPanel();
  });
}

// ---- Liste ----
export function renderList(results, handlers) {
  const s = store.state.search;
  const kind = store.state.kind;
  const n = results.length;
  if (store.notLoaded) { // ouverte sans réseau : rien n'est chargé, ne pas annoncer « aucune référence »
    $('#results-count').textContent = 'Hors connexion';
    $('#results-sort').textContent = '';
    $('#results-list').innerHTML = '<div class="empty"><strong>Vos biens et photos s’afficheront dès le retour du réseau.</strong></div>';
    return;
  }
  $('#results-count').textContent = n ? `${kindWord(kind, n)}${s?.mode === 'radius' ? ` à moins de ${radiusLabel(s.radius)}` : ''}` : noneWord(kind).replace(' enregistrée', '');
  $('#results-sort').textContent = n > 1 ? (s?.mode === 'radius' ? 'Du plus proche au plus éloigné' : 'Des plus récentes aux plus anciennes') : '';
  const list = $('#results-list');
  if (n) {
    // Affichage progressif : les premières fiches tout de suite, la suite au fil du défilement.
    // Le nombre affiché en tête, la carte et les calculs portent toujours sur TOUS les résultats.
    shown = { results, n: 0 };
    list.innerHTML = toolsHtml(results);
    appendCards();
    return;
  }
  shown = { results: [], n: 0 };
  // Aucun résultat : expliquer et proposer une action utile
  let msg, actions = [];
  const filtersOn = activeFilterCount(store.state.filters) > 0;
  if (!store.units().length) {
    msg = 'Aucune référence pour l’instant.';
    if (!isClient()) actions.push({ label: 'Ajouter un bien', primary: true, fn: handlers.add });
  } else if (s?.mode === 'radius') {
    msg = `${noneWord(kind)} à moins de ${radiusLabel(s.radius)}${filtersOn ? ' avec ces filtres' : ''}.`;
    const next = RADII.find((r) => r > s.radius);
    if (next) {
      const k = computeResults(store.state, { radius: next }).length;
      actions.push({ label: `Élargir à ${radiusLabel(next)}${k ? ` (${k})` : ''}`, primary: true, fn: () => handlers.radius(next) });
    } else {
      const nearest = computeResults(store.state, { ignoreSearch: true })[0];
      if (nearest) actions.push({ label: `Voir la plus proche (à ${isClient() ? clientDistance(nearest.dist) : distance(nearest.dist)})`, primary: true, fn: () => handlers.showNearest(nearest) });
    }
  } else if (s?.mode === 'territory') {
    msg = `${noneWord(kind)} ${s.level === 'commune' ? `dans la commune de ${s.name}` : `à ${s.name}`}${filtersOn ? ' avec ces filtres' : ''}.`;
    if (s.level === 'localite') actions.push({ label: `Voir toute la commune de ${s.commune}`, primary: true, fn: handlers.wholeCommune });
  } else {
    msg = `${noneWord(kind)}${filtersOn ? ' avec ces filtres' : ''}.`;
  }
  if (store.state.similar) {
    const k = computeResults({ ...store.state, similar: null }).length;
    actions.push({ label: `Retirer « biens similaires »${k ? ` (${k})` : ''}`, fn: () => store.set({ similar: null }) });
  }
  if (store.state.origin !== 'all') {
    const k = computeResults(store.state, { origin: 'all' }).length;
    if (k) actions.push({ label: `Voir tout (${k})`, fn: () => store.set({ origin: 'all' }) });
  }
  if (filtersOn) {
    const k = computeResults({ ...store.state, filters: NO_FILTERS() }).length;
    actions.push({ label: `Retirer les filtres${k ? ` (${k})` : ''}`, fn: () => store.setFilters(NO_FILTERS()) });
  }
  if (kind !== 'all') {
    const k = computeResults({ ...store.state, kind: 'all' }).length;
    if (k) actions.push({ label: `Voir aussi les ${kind === 'vente' ? 'locations' : 'ventes'} (${k})`, fn: () => store.set({ kind: 'all' }) });
  }
  list.innerHTML = `${store.units().length ? toolsHtml(results) : ''}<div class="empty"><strong>${esc(msg)}</strong>${actions.map((a, i) => `<button type="button" class="btn ${a.primary ? 'btn-primary' : 'btn-secondary'}" data-empty="${i}">${esc(a.label)}</button>`).join('')}</div>`;
  list.querySelectorAll('[data-empty]').forEach((b) => b.addEventListener('click', () => actions[Number(b.dataset.empty)].fn()));
}

// ---- Affichage progressif de la liste ----
const CHUNK = 40;
let shown = { results: [], n: 0 };
function appendCards(count = CHUNK) {
  const list = $('#results-list');
  const { results } = shown;
  if (shown.n >= results.length) return false;
  const sel = store.state.selected?.unitId;
  const next = results.slice(shown.n, shown.n + count);
  shown.n += next.length;
  list.querySelector('.list-more')?.remove();
  list.insertAdjacentHTML('beforeend', next.map((r) => refCard(r, { selected: r.unit.id === sel })).join('')
    + (shown.n < results.length ? `<div class="list-more" aria-hidden="true">${results.length - shown.n} autres références…</div>` : ''));
  return true;
}
// Ajoute des fiches tant que la liste n'est pas assez longue pour la position de défilement demandée
export function fillList(scrollTop = 0) {
  const list = $('#results-list');
  if (!list.clientHeight) return; // liste masquée (connexion, panneau replié) : rien à remplir
  let guard = 0;
  while (shown.n < shown.results.length && list.scrollHeight < scrollTop + list.clientHeight * 2 + 400 && guard++ < 500) appendCards();
}
// S'assure que la fiche d'une unité est affichée dans la liste (sélection depuis la carte)
export function revealCard(unitId) {
  const i = shown.results.findIndex((r) => r.unit.id === unitId);
  if (i >= shown.n) appendCards(i - shown.n + CHUNK);
}
export function restoreListScroll(y) {
  fillList(y || 0);
  $('#results-list').scrollTop = y || 0;
}
export function initProgressiveList() {
  const list = $('#results-list');
  list.addEventListener('scroll', () => {
    if (list.scrollTop + list.clientHeight > list.scrollHeight - 800) appendCards();
  }, { passive: true });
}

export function markSelected(unitId) {
  $$('#results-list .ref').forEach((el) => el.classList.toggle('selected', el.dataset.unit === unitId));
}
