// Accès aux données : Supabase (base, connexion, photos) et service d'adresses wallon (ICAR).
// Les autres modules appellent api('/chemin') comme avant ; ce fichier traduit chaque appel.
// Seule la clé publique (« publishable ») de Supabase est présente dans le navigateur :
// les règles d'accès (RLS) de la base limitent toutes les données au compte connecté.
import config from './config.js';
import * as geo from './geo.js';
import { validateAddress, validateUnit, validateTransaction, isId, PROPERTY_TYPES, CONDITIONS, PEB } from './validate.js';
import { DEMO, DEMO_POSTERS } from './demo-data.js';

export class NetworkError extends Error {}
export class ApiError extends Error {
  constructor(message, status, body) { super(message); this.status = status; this.body = body; }
}

let onUnauthorized = () => {};
// Phase 8 : données gardées hors connexion (offline.js), servies quand le serveur est injoignable
let offlineSrc = null;
export const setOfflineSource = (s) => { offlineSrc = s; };
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

export const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));

// ---------------------------------------------------------------- Client Supabase
let netFailures = 0;
async function timedFetch(input, init = {}) {
  const t = AbortSignal.timeout(init.method && init.method !== 'GET' ? 60000 : 20000);
  const signal = init.signal && AbortSignal.any ? AbortSignal.any([init.signal, t]) : (init.signal || t);
  try {
    // Phase 8 : aucune réponse du serveur (données, photos) n'est gardée en clair dans le cache du navigateur
    return await fetch(input, { ...init, signal, cache: 'no-store' });
  } catch (e) {
    netFailures++;
    throw e;
  }
}

export const sb = window.supabase.createClient(config.supabaseUrl, config.supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'mpm-auth' },
  global: { fetch: timedFetch },
});

const NET_RE = /failed to fetch|load failed|networkerror|network request failed|timeout|aborted|fetch failed/i;

// Exécute une requête Supabase et convertit les erreurs en messages clairs
async function run(fn) {
  // Appareil hors ligne : réponse immédiate plutôt que plusieurs secondes de nouvelles tentatives
  if (navigator.onLine === false) throw new NetworkError('Connexion impossible avec le serveur.');
  const before = netFailures;
  let r;
  try { r = await fn(); } catch (e) {
    if (netFailures > before || NET_RE.test(e?.message || '')) throw new NetworkError('Connexion impossible avec le serveur.');
    throw e;
  }
  if (!r?.error) return r;
  const e = r.error;
  if (netFailures > before || r.status === 0 || NET_RE.test(e.message || '')) throw new NetworkError('Connexion impossible avec le serveur.');
  if (r.status === 401 || e.code === 'PGRST301' || e.code === 'PGRST303' || /JWT/i.test(e.message || '')) {
    onUnauthorized();
    throw new ApiError('Session expirée : reconnectez-vous.', 401);
  }
  throw dbError(e, r.status);
}

function dbError(e, status) {
  if (e.code === '23503' && /photo/.test(e.message || '')) {
    return new ApiError('Certains champs sont à corriger.', 422, { fields: { 'tx.photo': 'La photo n’a pas encore été envoyée. Réessayez.' } });
  }
  if (e.code === 'P0001') return new ApiError(e.message, 422, { error: e.message });
  if (e.code === '23514') return new ApiError('Une valeur ne respecte pas le format attendu.', 422);
  if (e.code === '42501') return new ApiError('Accès refusé.', 403);
  return new ApiError(e.message || `Erreur ${status}`, status || 500);
}

// Phase 5 : photos masquées en mode client (la photo reste visible en mode professionnel)
async function clientHiddenPhotos() {
  const { data } = await run(() => sb.from('photos').select('id').eq('client_hidden', true));
  return (data || []).map((r) => r.id);
}
async function setClientHidden(id, hidden) {
  if (!isId(id)) throw new ApiError('Identifiant de photo invalide.', 400);
  await run(() => sb.from('photos').update({ client_hidden: hidden }).eq('id', id));
  return { ok: true, id, hidden };
}

async function currentUser() {
  const { data } = await sb.auth.getSession();
  return data.session?.user || null;
}

// Lit toutes les lignes d'une table, par pages de 1000. Phase 3 (ouverture rapide) : la première page donne le
// nombre total de lignes, les pages suivantes sont demandées en parallèle (4 à la fois) au lieu d'une par une.
const PAGE = 1000;
async function selectAll(table, columns, modify = (q) => q) {
  const page = (from, opts) => run(() => modify(sb.from(table).select(columns, opts)).order('id').range(from, from + PAGE - 1));
  const first = await page(0, { count: 'exact' });
  const total = first.count ?? first.data.length;
  if (first.data.length < PAGE || total <= PAGE) return first.data;
  const froms = [];
  for (let from = PAGE; from < total; from += PAGE) froms.push(from);
  const pages = new Array(froms.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, froms.length) }, async () => {
    while (next < froms.length) { const i = next++; pages[i] = (await page(froms[i])).data; }
  }));
  const out = first.data.concat(...pages);
  // des fiches ajoutées pendant la lecture (autre appareil) : lire la fin pour ne rien perdre
  if (pages.length && pages[pages.length - 1].length === PAGE) {
    for (let from = froms[froms.length - 1] + PAGE; ; from += PAGE) {
      const { data } = await page(from);
      out.push(...data);
      if (data.length < PAGE) break;
    }
  }
  return out;
}

const TX_LIST = 'id,unit_id,kind,tx_date,tx_date_precision,price,asking_price,rent,charges,asking_rent,condition,peb,photo_id,is_demo,has_notes,created_at,updated_at,'
  + 'property_type,bedrooms,living_area,land_area,garden,terrace,parking,features_review,listed_on,price_changes,closing_date,tx_date_event,origin,source';

// Phase 3 (ouverture rapide) : toute la liste en une réponse compacte, voir list_references() dans la base.
// L'ordre des valeurs suit exactement celui de la fonction SQL.
const A_COLS = ['id', 'street', 'number', 'postal_code', 'localite', 'commune', 'commune_ins', 'lat', 'lng', 'position_source', 'is_demo'];
const U_COLS = ['id', 'address_id', 'label', 'property_type', 'bedrooms', 'living_area', 'land_area', 'garden', 'terrace', 'parking', 'is_demo', 'updated_at'];
const T_COLS = ['id', 'unit_id', 'kind', 'tx_date', 'tx_date_precision', 'price', 'asking_price', 'rent', 'charges', 'asking_rent', 'condition', 'peb',
  'photo_id', 'is_demo', 'has_notes', 'property_type', 'bedrooms', 'living_area', 'land_area', 'garden', 'terrace', 'parking', 'features_review',
  'listed_on', 'price_changes', 'closing_date', 'tx_date_event', 'origin', 'source'];
const toRows = (cols, arr) => arr.map((v) => { const o = {}; for (let i = 0; i < cols.length; i++) o[cols[i]] = v[i]; return o; });

async function listCompact() {
  let data;
  try { ({ data } = await run(() => sb.rpc('list_references'))); }
  catch (e) { if (e instanceof NetworkError || e?.status === 401) throw e; return null; } // fonction absente : lecture table par table
  if (data?.v !== 1) return null;
  return { addresses: toRows(A_COLS, data.a), units: toRows(U_COLS, data.u), txs: toRows(T_COLS, data.t) }; // transactions déjà triées
}

async function listAll() {
  let r = await listCompact();
  if (!r) {
    const [addresses, units, txs] = await Promise.all([
      selectAll('addresses', '*'),
      selectAll('units', '*'),
      selectAll('transactions', TX_LIST, (q) => q.is('archived_at', null)),
    ]);
    txs.sort((a, b) => b.tx_date.localeCompare(a.tx_date) || b.created_at.localeCompare(a.created_at));
    r = { addresses, units, txs };
  }
  const { addresses, units, txs } = r;
  const byUnit = new Map();
  for (const t of txs) {
    if (!byUnit.has(t.unit_id)) byUnit.set(t.unit_id, []);
    byUnit.get(t.unit_id).push(t);
  }
  const byAddr = new Map();
  for (const u of units) {
    u.transactions = byUnit.get(u.id) || [];
    if (!byAddr.has(u.address_id)) byAddr.set(u.address_id, []);
    byAddr.get(u.address_id).push(u);
  }
  return addresses.map((a) => ({ ...a, units: byAddr.get(a.id) || [] }));
}

async function count(table, modify) {
  const { count: n } = await run(() => modify(sb.from(table).select('id', { count: 'exact', head: true })));
  return n ?? 0;
}

async function stats() {
  const [transactions, archived, demo, photos] = await Promise.all([
    count('transactions', (q) => q.is('archived_at', null)),
    count('transactions', (q) => q.not('archived_at', 'is', null)),
    count('transactions', (q) => q.eq('is_demo', true)),
    count('photos', (q) => q),
  ]);
  return { transactions, archived, demo, photos };
}

async function getUnit(id) {
  if (!isId(id)) throw new ApiError('Référence introuvable.', 404);
  const { data: unit } = await run(() => sb.from('units').select('*').eq('id', id).maybeSingle());
  if (!unit) throw new ApiError('Référence introuvable.', 404);
  const [{ data: address }, { data: txs }] = await Promise.all([
    run(() => sb.from('addresses').select('*').eq('id', unit.address_id).single()),
    run(() => sb.from('transactions').select('*').eq('unit_id', id).is('archived_at', null).order('tx_date', { ascending: false }).order('created_at', { ascending: false })),
  ]);
  const ids = txs.map((t) => t.id);
  const { data: photos } = ids.length
    ? await run(() => sb.from('photos').select('id,transaction_id,position,room,mime,client_hidden').in('transaction_id', ids).order('position'))
    : { data: [] };
  for (const t of txs) {
    t.photos = photos.filter((p) => p.transaction_id === t.id);
    // ancienne photo unique non encore rattachée : affichée comme galerie d'une photo
    if (!t.photos.length && t.photo_id) t.photos = [{ id: t.photo_id, position: 0, room: null }];
  }
  return { ...unit, address, transactions: txs };
}

const FEATURES = ['property_type', 'bedrooms', 'living_area', 'land_area', 'garden', 'terrace', 'parking'];
const pickFeatures = (t) => Object.fromEntries(FEATURES.map((k) => [k, t[k] ?? null]));

// Enregistrement idempotent : les identifiants sont générés par l'appareil.
async function save(body = {}) {
  const errors = {};
  const { address: a = {}, unit: u = {}, transaction: t } = body;
  if (!isId(a.id) || !isId(u.id) || (t && !isId(t.id))) throw new ApiError('Identifiants invalides.', 400);
  const va = validateAddress(a); Object.assign(errors, va.errors);
  const vu = validateUnit(u); Object.assign(errors, vu.errors);
  const vt = t ? validateTransaction(t) : null; if (vt) Object.assign(errors, vt.errors);
  if (!t && !vu.value.property_type) errors['unit.property_type'] = 'Choisissez le type de bien.';
  let photos = null;
  if (Array.isArray(body.photos)) {
    if (body.photos.length > 40) errors['tx.photo'] = 'Au maximum 40 photos par transaction.';
    if (body.photos.some((ph) => !isId(ph.id))) errors['tx.photo'] = 'Identifiant de photo invalide.';
    photos = body.photos.map((ph) => ({ id: ph.id, room: ph.room ? String(ph.room).trim().slice(0, 40) : null }));
  }
  if (Object.keys(errors).length) throw new ApiError('Certains champs sont à corriger.', 422, { fields: errors });
  const { data } = await run(() => sb.rpc('save_reference', {
    p_address: { ...va.value, id: a.id, is_demo: Boolean(a.is_demo) },
    // à la création du lot, sa situation actuelle est celle de la transaction encodée
    p_unit: { ...(vt ? pickFeatures(vt.value) : {}), ...vu.value, property_type: vu.value.property_type || vt?.value.property_type || null, id: u.id, is_demo: Boolean(u.is_demo) },
    p_tx: vt ? { ...vt.value, id: t.id, is_demo: Boolean(t.is_demo) } : null,
    p_photos: vt ? photos : null,
  }));
  if (data?.error) throw new ApiError(data.error, 422, { error: data.error });
  if (data?.removed_photos?.length) await removePhotoFiles(data.removed_photos).catch(() => {});
  return { ok: true, unit: await getUnit(u.id) };
}

async function setArchived(id, archived) {
  const { data } = await run(() => sb.from('transactions')
    .update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', id).select('id'));
  if (!data.length) throw new ApiError('Référence introuvable.', 404);
  return { ok: true };
}

async function listArchived() {
  const { data: txs } = await run(() => sb.from('transactions').select('id,unit_id,kind,tx_date,price,rent,asking_price,asking_rent,archived_at')
    .not('archived_at', 'is', null).order('archived_at', { ascending: false }));
  if (!txs.length) return [];
  const unitIds = [...new Set(txs.map((t) => t.unit_id))];
  const { data: units } = await run(() => sb.from('units').select('id,address_id,label,property_type').in('id', unitIds));
  const { data: addrs } = await run(() => sb.from('addresses').select('id,street,number,postal_code,localite')
    .in('id', [...new Set(units.map((u) => u.address_id))]));
  const U = new Map(units.map((u) => [u.id, u])), A = new Map(addrs.map((x) => [x.id, x]));
  return txs.map((t) => {
    const u = U.get(t.unit_id) || {}, ad = A.get(u.address_id) || {};
    return { ...t, label: u.label, property_type: u.property_type, street: ad.street, number: ad.number, postal_code: ad.postal_code, localite: ad.localite };
  });
}

// Suppression définitive (archives, données de démonstration) : base puis fichiers photo devenus inutiles
async function deleteTransactions(ids) {
  if (!ids.length) return 0;
  const { data } = await run(() => sb.rpc('delete_transactions', { p_ids: ids }));
  if (data.photos?.length) await removePhotoFiles(data.photos);
  return data.deleted;
}

// ---------------------------------------------------------------- Photos (espace privé)
// Les photos ne sont jamais exposées par un lien public : elles sont téléchargées avec la session
// du compte connecté, puis affichées depuis la mémoire de l'appareil.
const photoPath = (uid, id) => `${uid}/${id}`;
const photoCache = new Map();

async function uploadPhoto(id, blob) {
  if (!isId(id)) throw new ApiError('Identifiant invalide.', 400);
  const user = await currentUser();
  if (!user) { onUnauthorized(); throw new ApiError('Session expirée : reconnectez-vous.', 401); }
  const type = blob.type || 'image/jpeg';
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) throw new ApiError('Format de photo non pris en charge (JPEG, PNG ou WebP).', 400);
  await run(() => sb.storage.from('photos').upload(photoPath(user.id, id), blob, { contentType: type, upsert: true, cacheControl: '0' }));
  await run(() => sb.from('photos').upsert({ id, mime: type, bytes: blob.size }, { onConflict: 'id', ignoreDuplicates: true }));
  return { ok: true, id };
}

export async function photoBlob(id) {
  if (offlineSrc?.serving()) return offlineSrc.photo(id);
  try { return await photoBlobOnline(id); } catch (e) {
    if (e instanceof NetworkError && offlineSrc?.unlocked()) return offlineSrc.photo(id);
    throw e;
  }
}
async function photoBlobOnline(id) {
  const user = await currentUser();
  if (!user) throw new ApiError('Session expirée : reconnectez-vous.', 401);
  const { data } = await run(() => sb.storage.from('photos').download(photoPath(user.id, id)));
  return data;
}

export async function photoUrl(id) {
  if (!photoCache.has(id)) {
    const p = photoBlob(id).then((b) => URL.createObjectURL(b));
    photoCache.set(id, p);
    p.catch(() => photoCache.delete(id));
  }
  return photoCache.get(id);
}

// Remplit les <img data-photo="id"> d'un fragment affiché
export function hydratePhotos(root = document) {
  for (const img of root.querySelectorAll('img[data-photo]:not([src])')) {
    img.addEventListener('load', () => img.classList.remove('skel'), { once: true });
    photoUrl(img.dataset.photo).then((u) => { img.src = u; }).catch(() => {
      img.classList.remove('skel');
      img.replaceWith(Object.assign(document.createElement('p'), { className: 'field-hint', textContent: 'Photo indisponible hors connexion.' }));
    });
  }
}

async function removePhotoFiles(ids) {
  const user = await currentUser();
  if (!user || !ids.length) return;
  await run(() => sb.storage.from('photos').remove(ids.map((id) => photoPath(user.id, id))));
  ids.forEach((id) => photoCache.delete(id));
}

// ---------------------------------------------------------------- Affiches publicitaires (espace séparé)
// Emplacements, poses et retraits. Tables distinctes des références : une affiche n'est jamais une vente ni une location.
const SITE_COLS = ['street', 'number', 'postal_code', 'localite', 'commune', 'commune_ins', 'lat', 'lng', 'position_source', 'note'];

async function listPosters() {
  const [sites, events, photos] = await Promise.all([
    selectAll('poster_sites', 'id,street,number,postal_code,localite,commune,commune_ins,lat,lng,position_source,note,is_demo,created_at,updated_at'),
    selectAll('poster_events', 'id,site_id,kind,qty,event_date,created_at'),
    selectAll('poster_photos', 'id,site_id,mime,created_at'),
  ]);
  const ev = new Map(), ph = new Map();
  for (const e of events) { if (!ev.has(e.site_id)) ev.set(e.site_id, []); ev.get(e.site_id).push(e); }
  for (const p of photos) { if (!ph.has(p.site_id)) ph.set(p.site_id, []); ph.get(p.site_id).push(p); }
  const byDate = (a, b) => a.event_date.localeCompare(b.event_date) || a.created_at.localeCompare(b.created_at);
  return sites.map((s) => {
    const events_ = (ev.get(s.id) || []).sort(byDate);
    const inPlace = events_.reduce((n, e) => n + (e.kind === 'pose' ? e.qty : -e.qty), 0);
    const poses = events_.filter((e) => e.kind === 'pose');
    const last = events_[events_.length - 1];
    return {
      ...s, events: events_, photos: (ph.get(s.id) || []).sort((a, b) => b.created_at.localeCompare(a.created_at)),
      in_place: inPlace, installed: poses.reduce((n, e) => n + e.qty, 0),
      first_pose: poses[0]?.event_date || null, removed_on: inPlace === 0 && last?.kind === 'retrait' ? last.event_date : null,
    };
  });
}

function validatePoster(body) {
  const errors = {};
  const s = body.site || {};
  if (!isId(s.id)) throw new ApiError('Identifiant invalide.', 400);
  const site = { id: s.id, is_demo: Boolean(s.is_demo) };
  if (s.lat != null || s.lng != null) {
    const lat = Number(s.lat), lng = Number(s.lng);
    if (!(lat >= 49.4 && lat <= 51.6 && lng >= 2.4 && lng <= 6.5)) errors['site.position'] = 'Placez le repère en Belgique sur la carte.';
    for (const k of SITE_COLS) site[k] = s[k] == null ? null : (typeof s[k] === 'string' ? s[k].trim() : s[k]);
    site.lat = +lat.toFixed(7); site.lng = +lng.toFixed(7);
    if (site.postal_code && !/^\d{4}$/.test(site.postal_code)) errors['site.postal_code'] = 'Code postal à 4 chiffres.';
    if (!['icar', 'gps', 'manuel'].includes(site.position_source)) site.position_source = 'manuel';
    if (site.note && site.note.length > 500) errors['site.note'] = 'Note de 500 caractères au maximum.';
    if (site.street && site.street.length > 150) site.street = site.street.slice(0, 150);
  }
  let event = null;
  if (body.event) {
    const e = body.event;
    const qty = Number(e.qty);
    if (!isId(e.id) || !['pose', 'retrait'].includes(e.kind)) throw new ApiError('Opération invalide.', 400);
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) errors['event.qty'] = 'Indiquez un nombre d’affiches entre 1 et 99.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.event_date || '')) errors['event.date'] = 'Indiquez la date.';
    event = { id: e.id, kind: e.kind, qty, event_date: e.event_date };
  }
  const photo = body.photo && isId(body.photo.id) ? { id: body.photo.id, mime: body.photo.mime, bytes: body.photo.bytes } : null;
  if (Object.keys(errors).length) throw new ApiError('Certains champs sont à corriger.', 422, { fields: errors });
  return { site, event, photo };
}

async function savePoster(body = {}) {
  const { site, event, photo } = validatePoster(body);
  await run(() => sb.rpc('save_poster', { p_site: site, p_event: event, p_photo: photo }));
  return { ok: true, id: site.id };
}

// Photo d'un emplacement : même espace privé que les autres photos (dossier du compte), aucun lien public
async function uploadPosterPhoto(id, blob) {
  if (!isId(id)) throw new ApiError('Identifiant invalide.', 400);
  const user = await currentUser();
  if (!user) { onUnauthorized(); throw new ApiError('Session expirée : reconnectez-vous.', 401); }
  const type = blob.type || 'image/jpeg';
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) throw new ApiError('Format de photo non pris en charge (JPEG, PNG ou WebP).', 400);
  await run(() => sb.storage.from('photos').upload(photoPath(user.id, id), blob, { contentType: type, upsert: true, cacheControl: '0' }));
  return { ok: true, id, mime: type, bytes: blob.size };
}

async function deletePoster(id) {
  if (!isId(id)) throw new ApiError('Emplacement introuvable.', 404);
  const { data: photos } = await run(() => sb.from('poster_photos').select('id').eq('site_id', id));
  const { data } = await run(() => sb.from('poster_sites').delete().eq('id', id).select('id'));
  if (!data.length) throw new ApiError('Emplacement introuvable.', 404);
  if (photos.length) await removePhotoFiles(photos.map((p) => p.id)).catch(() => {});
  return { ok: true };
}

async function deletePosterPhoto(id) {
  if (!isId(id)) throw new ApiError('Photo introuvable.', 404);
  await run(() => sb.from('poster_photos').delete().eq('id', id));
  await removePhotoFiles([id]).catch(() => {});
  return { ok: true };
}

// ---------------------------------------------------------------- Démo
async function loadDemo() {
  let n = 0;
  for (const d of DEMO) {
    const address = { ...d.address, id: uuid(), position_source: 'manuel', is_demo: true };
    for (const u of d.units) {
      const { transactions, ...unitData } = u;
      const unit = { ...unitData, id: uuid(), is_demo: true };
      const { label, id, is_demo, ...features } = unit;
      for (const t of transactions) {
        await save({ address, unit, transaction: { ...features, ...t, id: uuid(), is_demo: true } });
        n++;
      }
    }
  }
  await loadDemoPosters();
  return n;
}

// Affiches fictives (espace « Affiches publicitaires »), marquées « Démo » comme les biens
export async function loadDemoPosters() {
  const today = new Date();
  const day = (ago) => { const d = new Date(today); d.setDate(d.getDate() - ago); return d.toLocaleDateString('sv-SE'); };
  for (const p of DEMO_POSTERS) {
    const id = uuid();
    const { poses, retraits = [], ...site } = p;
    const all = [...poses.map(([ago, qty]) => ({ kind: 'pose', ago, qty })), ...retraits.map(([ago, qty]) => ({ kind: 'retrait', ago, qty }))]
      .sort((a, b) => b.ago - a.ago);
    let first = true;
    for (const e of all) {
      await savePoster({ site: first ? { ...site, id, is_demo: true, position_source: 'manuel' } : { id, is_demo: true },
        event: { id: uuid(), kind: e.kind, qty: e.qty, event_date: day(e.ago) } });
      first = false;
    }
  }
  return DEMO_POSTERS.length;
}

async function removeDemo() {
  const { data } = await run(() => sb.from('transactions').select('id').eq('is_demo', true));
  const n = await deleteTransactions(data.map((r) => r.id));
  const { data: sites } = await run(() => sb.from('poster_sites').select('id').eq('is_demo', true));
  for (const s of sites) await deletePoster(s.id);
  return n;
}

// ---------------------------------------------------------------- Connexion
const AUTH_MSG = {
  invalid_credentials: 'E-mail ou mot de passe incorrect.',
  email_not_confirmed: 'Adresse e-mail non confirmée.',
  over_request_rate_limit: 'Trop de tentatives. Patientez quelques minutes.',
  user_banned: 'Ce compte est bloqué.',
};

async function login({ email, password }) {
  const before = netFailures;
  const { error } = await sb.auth.signInWithPassword({ email: String(email || '').trim(), password: password || '' });
  if (!error) return { ok: true };
  if (netFailures > before || error.status === 0 || NET_RE.test(error.message)) throw new NetworkError('Serveur injoignable.');
  throw new ApiError(AUTH_MSG[error.code] || (error.status === 400 ? AUTH_MSG.invalid_credentials : error.message), error.status || 400);
}

async function logout() {
  photoCache.forEach((p) => p.then((u) => URL.revokeObjectURL(u)).catch(() => {}));
  photoCache.clear();
  await sb.auth.signOut({ scope: 'local' });
  return { ok: true };
}

sb.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') onUnauthorized(); });

// ---------------------------------------------------------------- Routeur
const appConfig = () => ({
  appName: config.appName, tagline: config.tagline, mapStart: config.mapStart, basemap: config.basemap,
  propertyTypes: PROPERTY_TYPES, conditions: CONDITIONS, peb: PEB,
});

export async function api(path, { method = 'GET', body, raw } = {}) {
  if (method === 'GET' && offlineSrc?.serving()) {
    const r = await offlineSrc.answer(path);
    if (r !== undefined) return r;
  }
  const [p, qs] = path.split('?');
  const q = new URLSearchParams(qs || '');
  const seg = p.split('/').filter(Boolean);
  const geoCall = async (fn) => {
    try { return await fn(); } catch (e) { throw e instanceof geo.GeoError ? new ApiError(e.message, 502) : e; }
  };
  switch (`${method} /${seg[0]}${seg[1] && seg[0] !== 'units' && seg[0] !== 'photos' && seg[0] !== 'transactions' && seg[0] !== 'posters' ? '/' + seg[1] : ''}`) {
    case 'GET /session': return { authenticated: Boolean(await currentUser()), appName: config.appName, tagline: config.tagline };
    case 'POST /login': return login(body || {});
    case 'POST /logout': return logout();
    case 'GET /config': return appConfig();
    case 'GET /references': { const [addresses, s] = await Promise.all([listAll(), stats()]); return { addresses, stats: s }; }
    case 'GET /units': return getUnit(seg[1]);
    case 'POST /save': return save(body);
    case 'POST /transactions':
      if (seg[2] === 'archive') return setArchived(seg[1], true);
      if (seg[2] === 'restore') return setArchived(seg[1], false);
      if (seg[2] === 'delete') return { ok: true, deleted: await deleteTransactions([seg[1]]) };
      break;
    case 'GET /archives': return listArchived();
    case 'POST /photos':
      if (seg[1] === 'client-hidden') return setClientHidden(body?.id, Boolean(body?.hidden));
      return uploadPhoto(seg[1], raw);
    case 'GET /photos': if (seg[1] === 'client-hidden') return clientHiddenPhotos(); break;
    case 'GET /geo/search': {
      const s = q.get('q')?.trim() || '';
      if (s.length < 3) return [];
      const lat = Number(q.get('lat')), lng = Number(q.get('lng'));
      return geoCall(() => geo.searchAddresses(s, Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : config.mapStart));
    }
    case 'GET /geo/geocode': {
      const a = Object.fromEntries(q);
      if (!a.street || !/^\d{4}$/.test(a.postal_code || '')) throw new ApiError('Indiquez au moins la rue et le code postal.', 400);
      return geoCall(() => geo.geocode(a));
    }
    case 'GET /geo/reverse': return geoCall(() => geo.reverse(Number(q.get('lat')), Number(q.get('lng'))));
    case 'GET /backup/status': { const { data } = await run(() => sb.rpc('backup_status')); return data; }
    case 'GET /posters': return listPosters();
    case 'POST /posters':
      if (seg[1] === 'save') return savePoster(body);
      if (seg[1] === 'photo') return uploadPosterPhoto(seg[2], raw);
      if (seg[1] === 'photo-delete') return deletePosterPhoto(seg[2]);
      if (seg[1] === 'delete') return deletePoster(seg[2]);
      break;
    case 'POST /demo/load': return { ok: true, loaded: await loadDemo() };
    case 'POST /demo/remove': return { ok: true, removed: await removeDemo() };
    default: break;
  }
  throw new ApiError('Adresse inconnue.', 404);
}

export { selectAll, run, currentUser, removePhotoFiles };
