// Phase 8 : consultation hors connexion sécurisée (lecture seule, aucune synchronisation).
// · Je choisis les références à garder sur l'appareil (fiche : « Garder hors connexion », ou Réglages :
//   les références affichées). Elles sont copiées depuis le serveur avec leurs photos.
// · Tout est CHIFFRÉ (AES-GCM 256) dans la base locale du navigateur (IndexedDB). La clé est elle-même
//   chiffrée par une clé tirée de mon mot de passe MyPinMap (PBKDF2, 310 000 itérations) : sans le mot de
//   passe, les données locales sont illisibles. La clé déchiffrée ne vit qu'en mémoire et se reverrouille
//   seule après 15 minutes en arrière-plan. 10 essais de mot de passe erronés effacent les données locales.
// · Hors connexion : consultation seule. Rien n'est modifié ni créé, donc rien à synchroniser au retour du
//   réseau : ni perte, ni doublon. Les règles du mode client s'appliquent comme en ligne (même affichage).
// · Déconnexion, changement de compte ou « Supprimer les données locales » : tout est effacé.
import { api, sb, photoBlob, setOfflineSource, NetworkError, ApiError, currentUser } from './api.js';
import { esc } from './format.js';
import { toast } from './ui.js';

const DB = 'mpm-offline-v1';
const ITER = 310000;
export const MAX_REFS = 150; // références gardées au maximum
export const MAX_PHOTOS_PER_REF = 8;
export const MAX_BYTES = 250 * 1024 * 1024; // photos : 250 Mo au maximum sur l'appareil
const AUTOLOCK_MS = 15 * 60 * 1000;
const MAX_FAILS = 10;
const te = new TextEncoder(), td = new TextDecoder();

let dek = null;            // clé de données, en mémoire uniquement
let meta = null;           // description en clair (aucune donnée immobilière : identifiants et dates seulement)
let serving = false;       // l'application affiche les données locales (serveur injoignable)
let cache = new Map();     // fiches déchiffrées (mémoire)
let hiddenIds = [];
const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
const changed = () => listeners.forEach((fn) => { try { fn(); } catch { /* ignore */ } });

// ---------------------------------------------------------------- IndexedDB
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { for (const s of ['meta', 'items', 'photos']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx(store, mode, fn) {
  const db = await idb();
  try {
    return await new Promise((res, rej) => {
      const t = db.transaction(store, mode);
      const out = fn(t.objectStore(store));
      t.oncomplete = () => res(out?.result ?? out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('abandon'));
    });
  } finally { db.close(); }
}
const get = (s, k) => tx(s, 'readonly', (os) => os.get(k));
const put = (s, k, v) => tx(s, 'readwrite', (os) => { os.put(v, k); });
const del = (s, k) => tx(s, 'readwrite', (os) => { os.delete(k); });

async function loadMeta() { try { meta = (await get('meta', 'meta')) || null; } catch { meta = null; } return meta; }
const saveMeta = () => put('meta', 'meta', meta);

// ---------------------------------------------------------------- chiffrement
async function kek(password, salt) {
  const base = await crypto.subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: meta?.iter || ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
}
async function seal(bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv, data: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, dek, bytes) };
}
const unseal = (rec) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.iv }, dek, rec.data);
const sealJson = (o) => seal(te.encode(JSON.stringify(o)));
const unsealJson = async (rec) => JSON.parse(td.decode(await unseal(rec)));

async function createKey(password, userId) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  meta = { v: 1, userId, iter: ITER, salt, iv, wrapped: null, fails: 0, saved: {}, photosOf: {}, bytes: 0, createdAt: Date.now() };
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  meta.wrapped = await crypto.subtle.wrapKey('raw', key, await kek(password, salt), { name: 'AES-GCM', iv });
  await saveMeta();
  dek = await crypto.subtle.unwrapKey('raw', meta.wrapped, await kek(password, salt), { name: 'AES-GCM', iv }, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  try { await navigator.storage?.persist?.(); } catch { /* facultatif */ }
}
// Nouveau mot de passe : la même clé de données est simplement rechiffrée (les données restent en place)
async function rewrap(oldDek, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  // la clé en mémoire n'est pas exportable : on la recrée à partir d'une copie exportable n'existant qu'ici
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  // re-chiffrer chaque élément avec la nouvelle clé
  const items = await tx('items', 'readonly', (os) => os.getAll());
  const ikeys = await tx('items', 'readonly', (os) => os.getAllKeys());
  const pkeys = await tx('photos', 'readonly', (os) => os.getAllKeys());
  const photos = await tx('photos', 'readonly', (os) => os.getAll());
  const reseal = async (rec) => { const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.iv }, oldDek, rec.data); const iv2 = crypto.getRandomValues(new Uint8Array(12)); return { ...rec, iv: iv2, data: await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv2 }, key, plain) }; };
  for (let i = 0; i < items.length; i++) await put('items', ikeys[i], await reseal(items[i]));
  for (let i = 0; i < photos.length; i++) await put('photos', pkeys[i], await reseal(photos[i]));
  meta.salt = salt; meta.iv = iv; meta.iter = ITER; meta.fails = 0;
  meta.wrapped = await crypto.subtle.wrapKey('raw', key, await kek(password, salt), { name: 'AES-GCM', iv });
  await saveMeta();
  dek = await crypto.subtle.unwrapKey('raw', meta.wrapped, await kek(password, salt), { name: 'AES-GCM', iv }, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// ---------------------------------------------------------------- état
export const exists = () => Boolean(meta?.wrapped);
export const unlocked = () => Boolean(dek);
export const isServing = () => serving && Boolean(dek);
export const count = () => Object.keys(meta?.saved || {}).length;
export const has = (unitId) => Boolean(meta?.saved?.[unitId]);
export const savedAt = (unitId) => meta?.saved?.[unitId] || null;
export const bytes = () => meta?.bytes || 0;
export const photoCount = () => Object.values(meta?.photosOf || {}).reduce((n, a) => n + a.length, 0);
// Date d'actualisation : la plus ancienne des références gardées (toutes sont au moins aussi récentes)
export const refreshedAt = () => { const v = Object.values(meta?.saved || {}); return v.length ? Math.min(...v) : null; };
export const newestAt = () => { const v = Object.values(meta?.saved || {}); return v.length ? Math.max(...v) : null; };
export function setServing(on) { serving = on; changed(); }

export async function init() {
  await loadMeta();
  setOfflineSource(source);
  // reverrouillage automatique après 15 minutes en arrière-plan
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (dek && hiddenAt && Date.now() - hiddenAt > AUTOLOCK_MS) lock({ reload: serving });
  });
}
// Un autre compte s'est connecté sur cet appareil : les données locales du précédent sont effacées
export async function checkOwner() {
  if (!meta) return;
  const u = await currentUser().catch(() => null);
  if (u && meta.userId && u.id !== meta.userId) await wipe();
}
export function lock({ reload = false } = {}) {
  dek = null; cache = new Map(); hiddenIds = [];
  if (reload) location.reload(); else changed();
}

// ---------------------------------------------------------------- mot de passe
// Boîte de dialogue du mot de passe ; `check(pw)` renvoie un message d'erreur, ou rien quand c'est bon
function passwordDialog({ title, text, action = 'Déverrouiller' }, check) {
  return new Promise((resolve) => {
    const dlg = document.createElement('div');
    dlg.className = 'off-dialog';
    dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-labelledby', 'off-dlg-title');
    dlg.innerHTML = `<form class="off-dialog-box">
      <h2 id="off-dlg-title">${esc(title)}</h2><p>${esc(text)}</p>
      <label class="field"><span class="field-label">Mot de passe MyPinMap</span>
        <input type="password" name="pw" autocomplete="current-password" required></label>
      <p class="off-err" role="alert" hidden></p>
      <div class="off-dialog-actions"><button type="button" class="btn btn-ghost" data-act="cancel">Annuler</button>
        <button type="submit" class="btn btn-primary">${esc(action)}</button></div></form>`;
    document.body.append(dlg);
    const form = dlg.querySelector('form'), err = dlg.querySelector('.off-err');
    const done = (v) => { dlg.remove(); resolve(v); };
    dlg.querySelector('[data-act=cancel]').onclick = () => done(false);
    dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); done(false); } });
    form.onsubmit = async (e) => {
      e.preventDefault();
      const btn = form.querySelector('[type=submit]'); btn.disabled = true;
      let r;
      try { r = await check(form.pw.value); } catch (ex) { r = ex.message || 'Opération impossible.'; }
      btn.disabled = false;
      if (typeof r === 'string') { err.textContent = r; err.hidden = false; form.pw.select(); return; }
      done(true);
    };
    setTimeout(() => form.pw.focus(), 30);
  });
}

export async function unlock() {
  if (dek) return true;
  if (!exists()) return false;
  const ok = await passwordDialog({
    title: 'Déverrouiller les références hors connexion',
    text: `${count()} référence${count() > 1 ? 's' : ''} ${count() > 1 ? 'sont gardées' : 'est gardée'} sur cet appareil, chiffrée${count() > 1 ? 's' : ''} avec votre mot de passe.`,
  }, async (pw) => {
    try {
      const k = await kek(pw, meta.salt);
      dek = await crypto.subtle.unwrapKey('raw', meta.wrapped, k, { name: 'AES-GCM', iv: meta.iv }, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    } catch {
      meta.fails = (meta.fails || 0) + 1;
      if (meta.fails >= MAX_FAILS) { await wipe(); return `Trop d’essais : les données hors connexion ont été effacées de cet appareil par sécurité.`; }
      await saveMeta();
      return `Mot de passe incorrect (${MAX_FAILS - meta.fails} essai${MAX_FAILS - meta.fails > 1 ? 's' : ''} restant${MAX_FAILS - meta.fails > 1 ? 's' : ''} avant effacement des données locales).`;
    }
    meta.fails = 0; await saveMeta();
    try { hiddenIds = (await get('items', '__hidden').then((r) => (r ? unsealJson(r) : []))) || []; } catch { hiddenIds = []; }
    return undefined;
  });
  if (ok) changed();
  return Boolean(ok && dek);
}

// Première utilisation (en ligne) : le mot de passe est vérifié auprès du serveur, puis sert à protéger la clé
async function setup() {
  const u = await currentUser();
  if (!u) throw new ApiError('Session expirée : reconnectez-vous.', 401);
  const ok = await passwordDialog({
    title: 'Protéger les références hors connexion',
    text: 'Les références gardées sur cet appareil seront chiffrées avec votre mot de passe MyPinMap. Il vous sera demandé pour les consulter sans connexion.',
    action: 'Protéger et continuer',
  }, async (pw) => {
    const { error } = await sb.auth.signInWithPassword({ email: u.email, password: pw });
    if (error) return /fetch|network/i.test(error.message || '') ? 'Connexion nécessaire pour cette première étape.' : 'Mot de passe incorrect.';
    await createKey(pw, u.id);
    return undefined;
  });
  if (ok) changed();
  return Boolean(ok && dek);
}
async function ensureKey() {
  if (dek) return true;
  return exists() ? unlock() : setup();
}

// Après un changement de mot de passe : les données locales suivent le nouveau mot de passe
export async function passwordChanged(newPw) {
  if (!exists()) return;
  if (dek) { await rewrap(dek, newPw); return; }
  await wipe();
  toast('Mot de passe modifié : les références hors connexion ont été effacées. Gardez-les à nouveau si besoin.', { duration: 7000 });
}

// ---------------------------------------------------------------- garder / retirer / actualiser
async function storeUnit(unitId) {
  let full;
  try { full = await api(`/units/${unitId}`); } catch (e) {
    if (e instanceof ApiError && e.status === 404) { await removeUnit(unitId); return 'gone'; }
    throw e;
  }
  const ids = [];
  for (const t of full.transactions) {
    for (const p of t.photos || []) if (!ids.includes(p.id)) ids.push(p.id);
    if (t.photo_id && !ids.includes(t.photo_id)) ids.push(t.photo_id);
  }
  const keep = ids.slice(0, MAX_PHOTOS_PER_REF);
  const before = meta.photosOf[unitId] || [];
  let skipped = ids.length - keep.length;
  const stored = [];
  for (const id of keep) {
    if (before.includes(id) && await get('photos', id)) { stored.push(id); continue; }
    if (meta.bytes >= MAX_BYTES) { skipped++; continue; }
    try {
      const blob = await photoBlob(id);
      const rec = await seal(await blob.arrayBuffer());
      rec.mime = blob.type || 'image/jpeg'; rec.size = blob.size;
      await put('photos', id, rec);
      meta.bytes += blob.size; stored.push(id);
    } catch (e) { if (e instanceof NetworkError) throw e; skipped++; }
  }
  for (const id of before) if (!stored.includes(id)) await dropPhoto(id);
  await put('items', unitId, await sealJson(full));
  cache.set(unitId, full);
  meta.photosOf[unitId] = stored;
  meta.saved[unitId] = Date.now();
  await saveMeta();
  return skipped;
}
async function dropPhoto(id) {
  const rec = await get('photos', id).catch(() => null);
  if (rec) { meta.bytes = Math.max(0, meta.bytes - (rec.size || 0)); await del('photos', id); }
}
async function removeUnit(unitId) {
  for (const id of meta.photosOf[unitId] || []) await dropPhoto(id);
  delete meta.photosOf[unitId]; delete meta.saved[unitId];
  cache.delete(unitId);
  await del('items', unitId);
  await saveMeta();
}
async function saveHidden() {
  try { hiddenIds = await api('/photos/client-hidden'); } catch (e) { if (e instanceof NetworkError) throw e; }
  await put('items', '__hidden', await sealJson(hiddenIds));
}

const online = () => navigator.onLine !== false && !serving;
function needOnline() { if (!online()) { toast('Connexion nécessaire pour garder ou actualiser des références.', { type: 'err' }); return false; } return true; }

// Garde des références (fiche ou liste affichée). Renvoie le nombre ajouté.
export async function keep(unitIds, { quiet = false } = {}) {
  if (!needOnline()) return 0;
  const todo = [...new Set(unitIds)].filter((id) => !has(id));
  const room = MAX_REFS - count();
  if (room <= 0) { toast(`${MAX_REFS} références au maximum hors connexion : retirez-en d’abord.`, { type: 'err' }); return 0; }
  if (!(await ensureKey())) return 0;
  const list = todo.slice(0, room);
  let skipped = 0, done = 0;
  try {
    for (const id of list) { const r = await storeUnit(id); if (r !== 'gone') { done++; skipped += r; } changed(); }
    await saveHidden();
  } catch (e) {
    toast(e instanceof NetworkError ? 'Connexion perdue : les références déjà copiées restent disponibles.' : e.message, { type: 'err' });
    changed(); return done;
  }
  changed();
  if (!quiet) {
    const more = todo.length > list.length ? ` ${todo.length - list.length} non ajoutée${todo.length - list.length > 1 ? 's' : ''} (maximum ${MAX_REFS}).` : '';
    toast(`${done} référence${done > 1 ? 's' : ''} disponible${done > 1 ? 's' : ''} hors connexion.${skipped ? ` ${skipped} photo${skipped > 1 ? 's' : ''} non copiée${skipped > 1 ? 's' : ''} (limite).` : ''}${more}`, { type: 'ok' });
  }
  return done;
}
export async function drop(unitId) {
  if (!meta) return;
  await removeUnit(unitId);
  if (!count()) await wipe(); else changed();
  toast('Référence retirée de l’appareil.', { type: 'ok' });
}
// Actualise toutes les références gardées depuis le serveur (fiches supprimées ou archivées : retirées)
export async function refresh({ quiet = false } = {}) {
  if (!exists() || !count()) return;
  if (!needOnline()) return;
  if (!(await ensureKey())) return;
  let gone = 0;
  try {
    for (const id of Object.keys(meta.saved)) { if ((await storeUnit(id)) === 'gone') gone++; changed(); }
    await saveHidden();
  } catch (e) { if (!quiet) toast(e instanceof NetworkError ? 'Connexion perdue pendant l’actualisation.' : e.message, { type: 'err' }); changed(); return; }
  changed();
  if (!quiet) toast(`Références hors connexion actualisées.${gone ? ` ${gone} retirée${gone > 1 ? 's' : ''} (supprimée${gone > 1 ? 's' : ''} ou archivée${gone > 1 ? 's' : ''}).` : ''}`, { type: 'ok' });
}

// Efface tout : données, photos, clé. Utilisé à la déconnexion et par « Supprimer les données locales ».
export async function wipe() {
  dek = null; meta = null; cache = new Map(); hiddenIds = []; serving = false;
  await new Promise((res) => { const r = indexedDB.deleteDatabase(DB); r.onsuccess = r.onerror = r.onblocked = () => res(); });
  changed();
}

// ---------------------------------------------------------------- lecture (application hors connexion)
async function detail(unitId) {
  if (cache.has(unitId)) return cache.get(unitId);
  const rec = await get('items', unitId);
  if (!rec) return null;
  const full = await unsealJson(rec);
  cache.set(unitId, full);
  return full;
}
export async function addresses() {
  const byAddr = new Map();
  for (const id of Object.keys(meta?.saved || {})) {
    const full = await detail(id).catch(() => null);
    if (!full) continue;
    const { address, transactions, ...unit } = full;
    if (!byAddr.has(address.id)) byAddr.set(address.id, { ...address, units: [] });
    byAddr.get(address.id).units.push({ ...unit, transactions: transactions.map((t) => ({ ...t, has_notes: Boolean(t.notes) })) });
  }
  return [...byAddr.values()];
}
// Titres des références gardées (Réglages)
export async function summary() {
  const out = [];
  for (const id of Object.keys(meta?.saved || {})) {
    const f = await detail(id).catch(() => null);
    if (f) out.push({ id, line: `${f.address.street} ${f.address.number || ''}${f.label ? ` · ${f.label}` : ''}, ${f.address.postal_code} ${f.address.localite}`, at: meta.saved[id] });
  }
  return out.sort((a, b) => a.line.localeCompare(b.line, 'fr'));
}
async function photo(id) {
  const rec = await get('photos', id);
  if (!rec) throw new NetworkError('Photo non gardée hors connexion.');
  return new Blob([await unseal(rec)], { type: rec.mime || 'image/jpeg' });
}

// Réponses données à api.js quand l'application affiche les données locales
const source = {
  serving: () => isServing(),
  unlocked: () => unlocked(),
  photo,
  async answer(path) {
    const seg = path.split('?')[0].split('/').filter(Boolean);
    if (seg[0] === 'references') return { addresses: await addresses(), stats: null };
    if (seg[0] === 'units') { const f = await detail(seg[1]); if (!f) throw new ApiError('Référence non gardée hors connexion.', 404); return f; }
    if (seg[0] === 'photos' && seg[1] === 'client-hidden') return hiddenIds;
    if (seg[0] === 'archives') return [];
    if (seg[0] === 'backup') return null;
    return undefined;
  },
};

// ---------------------------------------------------------------- textes
export const when = (ts) => { if (!ts) return ''; const d = new Date(ts); return `${d.toLocaleDateString('fr-BE', { day: '2-digit', month: '2-digit', year: 'numeric' })} à ${d.toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' })}`; };
export const sizeText = (b) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} Ko` : b < 1024 ** 3 ? `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} Mo` : `${(b / 1024 ** 3).toFixed(1).replace('.', ',')} Go`);
export const LIMITS = `Consultation seule : aucune modification n’est possible hors connexion. Fonds de carte : non gardés, le plan peut rester gris sans réseau (les repères restent affichés). Photos : ${MAX_PHOTOS_PER_REF} au maximum par référence, ${sizeText(MAX_BYTES)} en tout. Sur iPhone, ouvrez MyPinMap depuis son icône sur l’écran d’accueil : Safari peut effacer les données des sites non utilisés pendant plusieurs semaines, et un espace de stockage plein empêche l’ajout.`;
export function storageEstimate() { return navigator.storage?.estimate?.().catch(() => null) || Promise.resolve(null); }
export function isDialogOpen() { return Boolean(document.querySelector('.off-dialog')); }
