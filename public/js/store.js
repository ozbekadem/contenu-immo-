// État de l'application et filtrage des références (tout se fait sur l'appareil : instantané).
import { haversine, norm } from './format.js';

const SS_KEY = 'mpm_state_v1';
const LS_MAP = 'mpm_map_v1';
const LS_PREFS = 'mpm_prefs_v1';
const ORIGINS = ['all', 'moi', 'marche'];
// Vue affichée à l'ouverture (Réglages) : « Mes transactions » par défaut. Propre à chaque appareil.
export function defaultOrigin() {
  try { const v = JSON.parse(localStorage.getItem(LS_PREFS))?.defaultOrigin; return ORIGINS.includes(v) ? v : 'moi'; } catch { return 'moi'; }
}
export function setDefaultOrigin(v) {
  if (!ORIGINS.includes(v)) return;
  let p = {};
  try { p = JSON.parse(localStorage.getItem(LS_PREFS)) || {}; } catch { /* ignore */ }
  try { localStorage.setItem(LS_PREFS, JSON.stringify({ ...p, defaultOrigin: v })); } catch { /* ignore */ }
}

export const RADII = [500, 1000, 3000];
export const PERIODS = { '12m': '12 derniers mois', '3y': '3 dernières années', '5y': '5 dernières années', '10y': '10 dernières années' };
export const BEDROOMS = [1, 2, 3, 4];

const defaults = () => ({
  kind: 'all',
  filters: { types: [], minBedrooms: null, garden: false, period: null, toCheck: false },
  origin: defaultOrigin(), // phase 3 : 'all' | 'moi' (mes transactions : ventes et locations) | 'marche' (références du marché)
  similar: null, // biens similaires au bien du client : { type, bedrooms, area } (ventes uniquement)
  search: null, // { mode: 'territory', level, ins, cp, name, commune, bbox } | { mode: 'radius', label, sub, lat, lng, radius }
  selected: null, // { addressId, unitId, txId }
  panel: 'peek',
  listScroll: 0,
});

export const store = {
  state: defaults(),
  addresses: [],
  stats: null,
  config: null,
  listeners: new Set(),
  load() {
    try { Object.assign(this.state, JSON.parse(sessionStorage.getItem(SS_KEY)) || {}); } catch { /* ignore */ }
    this.state.filters = { ...defaults().filters, ...this.state.filters };
    if (!ORIGINS.includes(this.state.origin)) this.state.origin = defaultOrigin();
  },
  save() {
    try { sessionStorage.setItem(SS_KEY, JSON.stringify(this.state)); } catch { /* ignore */ }
  },
  set(patch) {
    Object.assign(this.state, patch);
    this.save();
    this.emit();
  },
  setFilters(patch) {
    this.state.filters = { ...this.state.filters, ...patch };
    this.save();
    this.emit();
  },
  emit() { for (const fn of this.listeners) fn(this.state); },
  on(fn) { this.listeners.add(fn); },
  mapView() {
    try { return JSON.parse(localStorage.getItem(LS_MAP)); } catch { return null; }
  },
  saveMapView(v) { try { localStorage.setItem(LS_MAP, JSON.stringify(v)); } catch { /* ignore */ } },

  // Toutes les unités avec leur adresse et leurs transactions actives
  units() {
    const out = [];
    for (const a of this.addresses) {
      for (const u of a.units) if (u.transactions.length) out.push({ address: a, unit: u });
    }
    return out;
  },
  findUnit(unitId) {
    for (const a of this.addresses) for (const u of a.units) if (u.id === unitId) return { address: a, unit: u };
    return null;
  },
  findAddress(id) { return this.addresses.find((a) => a.id === id) || null; },
  // Au moins une référence du marché ? (mémorisé tant que la liste chargée ne change pas)
  hasMarket() {
    if (this._mk?.a === this.addresses) return this._mk.v;
    let v = false;
    for (const a of this.addresses) { for (const u of a.units) if (u.transactions.some((t) => t.origin === 'marche')) { v = true; break; } if (v) break; }
    this._mk = { a: this.addresses, v };
    return v;
  },
};

function periodStart(p) {
  if (!p) return null;
  const d = new Date();
  if (p === '12m') d.setFullYear(d.getFullYear() - 1);
  else d.setFullYear(d.getFullYear() - parseInt(p, 10));
  return d.toISOString().slice(0, 10);
}

export function inTerritory(a, s) {
  if (s.level === 'commune') return (a.commune_ins && a.commune_ins === s.ins) || norm(a.commune) === norm(s.name);
  return a.postal_code === s.cp && norm(a.localite) === norm(s.name);
}

// Applique type de transaction, filtres et recherche. Ne tient pas compte de la recherche si ignoreSearch.
const NO_BEDS = ['terrain', 'garage', 'commerce', 'entrepot', 'studio'];
// Ce qu'il reste à compléter ou vérifier sur une transaction (rien n'est déduit : seulement ce qui manque)
export function toComplete(t) {
  const missing = [];
  if (!NO_BEDS.includes(t.property_type) && t.bedrooms == null) missing.push('chambres');
  if (t.property_type === 'terrain' ? t.land_area == null : t.living_area == null) missing.push('surface');
  if (!t.photo_id) missing.push('photos');
  return { review: t.features_review || null, missing, any: Boolean(t.features_review) || missing.some((m) => m !== 'photos') };
}

// Applique type de transaction, filtres et recherche. Ne tient pas compte de la recherche si ignoreSearch.
// Les filtres portent sur les caractéristiques de chaque transaction (le bien tel qu'il était à cette date).
export const originOf = (t) => (t.origin === 'marche' ? 'marche' : 'moi');
// Biens similaires : même type, ±1 chambre, surface habitable ±25 %. Un critère laissé vide n'est pas appliqué ;
// un critère indiqué exclut les biens dont l'information est inconnue (rien n'est deviné).
export function similarRange(sim) {
  return { bedMin: sim.bedrooms != null ? Math.max(0, sim.bedrooms - 1) : null, bedMax: sim.bedrooms != null ? sim.bedrooms + 1 : null,
    areaMin: sim.area ? Math.round(sim.area * 0.75) : null, areaMax: sim.area ? Math.round(sim.area * 1.25) : null };
}
export function isSimilar(t, sim) {
  if (!sim) return true;
  if (t.kind !== 'vente') return false;
  if (sim.type && t.property_type !== sim.type) return false;
  const r = similarRange(sim);
  if (r.bedMin != null && (t.bedrooms == null || t.bedrooms < r.bedMin || t.bedrooms > r.bedMax)) return false;
  if (r.areaMin != null && (t.living_area == null || t.living_area < sim.area * 0.75 || t.living_area > sim.area * 1.25)) return false;
  return true;
}

export function computeResults(state = store.state, { ignoreSearch = false, radius, origin = state.origin || 'all' } = {}) {
  const { filters: f, search, similar } = state;
  if (origin !== 'all' && !store.hasMarket()) origin = 'all'; // aucune référence du marché : la bascule n'existe pas
  const kind = similar ? 'vente' : state.kind;
  const from = periodStart(f.period);
  const results = [];
  for (const { address: a, unit: u } of store.units()) {
    const txs = u.transactions.filter((t) => (kind === 'all' || t.kind === kind) && (!from || t.tx_date >= from)
      && (!f.types.length || f.types.includes(t.property_type))
      && (f.minBedrooms == null || (t.bedrooms != null && t.bedrooms >= f.minBedrooms))
      && (!f.garden || t.garden === 1)
      && (!f.toCheck || toComplete(t).any)
      && (origin === 'all' || originOf(t) === origin)
      && (!similar || isSimilar(t, similar)));
    if (!txs.length) continue;
    let dist = null;
    if (!ignoreSearch && search?.mode === 'territory' && !inTerritory(a, search)) continue;
    if (search?.mode === 'radius') {
      dist = haversine(search, a);
      if (!ignoreSearch && dist > (radius ?? search.radius)) continue;
    }
    results.push({ key: u.id, address: a, unit: u, tx: txs[0], txs, dist });
  }
  if (search?.mode === 'radius') results.sort((x, y) => x.dist - y.dist || y.tx.tx_date.localeCompare(x.tx.tx_date));
  else results.sort((x, y) => y.tx.tx_date.localeCompare(x.tx.tx_date));
  return results;
}

export function groupByAddress(results) {
  const m = new Map();
  for (const r of results) {
    if (!m.has(r.address.id)) m.set(r.address.id, { address: r.address, items: [], dist: r.dist });
    m.get(r.address.id).items.push(r);
  }
  return [...m.values()];
}

export function activeFilterCount(f) {
  return f.types.length + (f.minBedrooms != null ? 1 : 0) + (f.garden ? 1 : 0) + (f.period ? 1 : 0) + (f.toCheck ? 1 : 0);
}

// Nombre de biens par origine pour la bascule « Tout · Mes transactions · Marché » (mêmes filtres et recherche).
// Un seul calcul : un bien compte dans « Mes transactions » s'il a au moins une transaction à moi qui correspond.
export function originCounts(state = store.state, base = computeResults(state, { origin: 'all' })) {
  let moi = 0, marche = 0;
  for (const r of base) {
    if (r.txs.some((t) => originOf(t) === 'moi')) moi++;
    if (r.txs.some((t) => originOf(t) === 'marche')) marche++;
  }
  return { all: base.length, moi, marche };
}

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
// Prix du marché, sur les seules références du marché de la sélection affichée (jamais mes transactions).
// Ventes et locations strictement séparées : un bloc par genre (les deux en « Tout », un seul si « Ventes » ou
// « Locations » est choisi, ventes seulement pour les biens similaires). Seuls les montants RÉELLEMENT OBTENUS
// sont comptés : une référence connue seulement par son prix demandé (annonce) n'entre jamais dans un calcul.
// Chaque chiffre donne le nombre de références réellement utilisées. Le m² : surface habitable connue, jamais
// pour un terrain ou un garage. Les fiches de démonstration ne sont pas mélangées aux vraies.
// Phase 6 : origin = 'moi' donne les mêmes chiffres pour mes transactions, toujours dans un bloc séparé.
export function marketStats(state = store.state, base = null, origin = 'marche') {
  const kinds = state.similar || state.kind === 'vente' ? ['vente'] : state.kind === 'location' ? ['location'] : ['vente', 'location'];
  // Les résultats « toutes origines » déjà calculés suffisent : on n'y garde que les transactions du marché.
  const all = base || computeResults({ ...state, kind: kinds.length > 1 ? 'all' : kinds[0] }, { origin });
  return kinds.map((kind) => {
    const rows = all.map((r) => r.txs.filter((t) => originOf(t) === origin && t.kind === kind)).filter((txs) => txs.length)
      .map((txs, i) => ({ tx: txs[0], demo: txs[0].is_demo }));
    const real = rows.filter((r) => !r.demo);
    const use = real.length ? real : rows; // que des fiches de démonstration : calcul sur la démonstration
    const amount = (t) => (kind === 'vente' ? t.price : t.rent);
    const txs = use.map((r) => r.tx);
    const got = txs.filter((t) => amount(t) > 0);
    const per = got.filter((t) => t.living_area > 0 && !['terrain', 'garage'].includes(t.property_type)).map((t) => amount(t) / t.living_area);
    return { kind, n: txs.length, nObt: got.length, askOnly: txs.length - got.length, med: median(got.map(amount)), m2: median(per), nm2: per.length,
      demo: !real.length && rows.length > 0 };
  }).filter((b) => b.n);
}
