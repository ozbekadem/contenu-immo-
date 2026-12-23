// État de l'application et filtrage des références (tout se fait sur l'appareil : instantané).
import { haversine, norm } from './format.js';

const SS_KEY = 'mpm_state_v1';
const LS_MAP = 'mpm_map_v1';

export const RADII = [500, 1000, 3000];
export const PERIODS = { '12m': '12 derniers mois', '3y': '3 dernières années', '5y': '5 dernières années', '10y': '10 dernières années' };
export const BEDROOMS = [1, 2, 3, 4];

const defaults = () => ({
  kind: 'all',
  filters: { types: [], minBedrooms: null, garden: false, period: null, toCheck: false },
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
export function computeResults(state = store.state, { ignoreSearch = false, radius } = {}) {
  const { kind, filters: f, search } = state;
  const from = periodStart(f.period);
  const results = [];
  for (const { address: a, unit: u } of store.units()) {
    const txs = u.transactions.filter((t) => (kind === 'all' || t.kind === kind) && (!from || t.tx_date >= from)
      && (!f.types.length || f.types.includes(t.property_type))
      && (f.minBedrooms == null || (t.bedrooms != null && t.bedrooms >= f.minBedrooms))
      && (!f.garden || t.garden === 1)
      && (!f.toCheck || toComplete(t).any));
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
