// Phase 5 : mode présentation client.
// En mode client, l'application reste la même (carte, recherches, statistiques, comparaison) mais :
//  · jamais de notes privées, de sources, de mentions internes (« À compléter », « À vérifier ») ;
//  · adresses des références sans numéro ; repères décalés de 90 à 160 m ; distances arrondies ;
//  · photos marquées « masquées en mode client » jamais affichées ;
//  · aucun ajout, modification, archivage ni accès aux réglages ;
//  · sortie volontaire, avec confirmation, vers le mode professionnel.
// Le mode est gardé sur l'appareil (un rechargement de la page ne le quitte pas).
import { api } from './api.js';
import { $, toast } from './ui.js';
import { number } from './format.js';

const LS = 'mpm_client_v1';
let on = false;
try { on = localStorage.getItem(LS) === '1'; } catch { /* ignore */ }
let hidden = new Set();
let onChange = () => {};

export const isClient = () => on;
// Phase 6 : le rapport PDF applique les règles du mode client même depuis le mode professionnel
let forced = 0;
const rules = () => on || forced > 0;
export function withClientRules(fn) { forced++; try { return fn(); } finally { forced--; } }
export const photoHidden = (id) => Boolean(id) && rules() && hidden.has(id);
export const visiblePhotos = (photos) => (rules() ? (photos || []).filter((p) => !hidden.has(p.id)) : photos || []);
export const coverOf = (tx) => (tx?.photo_id && !photoHidden(tx.photo_id) ? tx.photo_id : null);

// Adresse d'une référence : sans numéro en mode client
export const streetLine = (a) => `${a.street}${a.number && !rules() ? ' ' + a.number : ''}`;

// Libellé du lot (« Boîte ou unité », texte libre) : en mode client, jamais de numéro de boîte ni d'identifiant
// du logement (« Bte 2 », « Appartement 011 », « App. 2B »…). Seul l'étage reste, s'il est indiqué.
export function unitLabel(label) {
  if (!label || !rules()) return label || '';
  const s = String(label).toLowerCase();
  if (/\brez\b|rez-de-chauss/.test(s)) return 'Rez-de-chaussée';
  const m = s.match(/(?:^|[\s,(–-])(\d{1,2})\s*(er|ère|re|e|ème|eme)\b(?!\s*\d)/);
  if (m) return `${m[1]}${m[1] === '1' ? 'er' : 'e'} étage`;
  for (const [re, w] of [[/dernier étage/, 'Dernier étage'], [/sous-sol/, 'Sous-sol'], [/penthouse/, 'Penthouse'], [/duplex/, 'Duplex'], [/triplex/, 'Triplex'], [/mansard/, 'Mansardé'], [/\bstudio\b/, 'Studio'], [/\bloft\b/, 'Loft']]) if (re.test(s)) return w;
  return '';
}

// Distance : arrondie en mode client (jamais au mètre près)
export function clientDistance(m) {
  if (m == null) return '';
  if (m < 200) return 'moins de 200 m';
  if (m < 1000) return `≈ ${Math.round(m / 100) * 100} m`;
  return `≈ ${number(Math.round(m / 100) / 10)} km`;
}

// Position affichée d'un repère : réelle en mode professionnel ; décalée de 90 à 160 m (toujours la même pour
// une adresse donnée) en mode client, pour ne pas révéler la localisation exacte.
const cache = new Map();
export function shownPos(a) {
  if (!rules()) return { lat: a.lat, lng: a.lng };
  let p = cache.get(a.id);
  if (!p) {
    let h = 2166136261;
    for (const c of String(a.id)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
    const ang = ((h % 3600) / 3600) * 2 * Math.PI;
    const d = 90 + ((h >>> 12) % 71); // 90 à 160 m
    p = { lat: a.lat + (d * Math.cos(ang)) / 111320, lng: a.lng + (d * Math.sin(ang)) / (111320 * Math.cos((a.lat * Math.PI) / 180)) };
    cache.set(a.id, p);
  }
  return p;
}

export async function loadHidden() {
  try { hidden = new Set(await api('/photos/client-hidden')); } catch { /* hors connexion : on garde la liste connue */ }
}
function apply() {
  document.body.classList.toggle('client-mode', on);
  const b = $('#client-btn');
  if (b) {
    b.setAttribute('aria-pressed', String(on));
    b.innerHTML = on ? `${EYE_OFF}<span>Mode client</span><small>Quitter</small>` : `${EYE_OFF}<span>Mode client</span>`;
    b.title = on ? 'Mode client actif : appuyez pour revenir au mode professionnel' : 'Passer en mode présentation client';
    b.setAttribute('aria-label', b.title);
  }
}
const EYE_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 4.4-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';

export async function enterClient() {
  if (on) return;
  await loadHidden();
  on = true; cache.clear();
  try { localStorage.setItem(LS, '1'); } catch { /* ignore */ }
  apply();
  onChange();
  toast('Mode client : notes, sources, numéros et positions exactes masqués. Modifications désactivées.', { type: 'ok', duration: 5000 });
}
function exitClient() {
  on = false; cache.clear();
  try { localStorage.removeItem(LS); } catch { /* ignore */ }
  apply();
  onChange();
  toast('Retour au mode professionnel.', { type: 'ok' });
}

// Sortie volontaire : confirmation explicite
export function askExit() {
  if (!on || $('#client-exit')) return;
  const veil = document.createElement('div');
  veil.className = 'client-exit-veil';
  veil.innerHTML = `<div class="client-exit" id="client-exit" role="alertdialog" aria-modal="true" aria-labelledby="client-exit-title" aria-describedby="client-exit-text">
      <h2 id="client-exit-title">Revenir au mode professionnel ?</h2>
      <p id="client-exit-text">Les notes privées, les sources, les numéros d’adresse et les positions exactes seront de nouveau visibles. Faites-le hors de la vue du client.</p>
      <div class="client-exit-actions"><button type="button" class="btn btn-secondary" data-act="stay">Rester en mode client</button>
        <button type="button" class="btn btn-primary" data-act="exit">Revenir au mode professionnel</button></div></div>`;
  document.body.append(veil);
  const close = () => { veil.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  veil.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (e.target === veil || b?.dataset.act === 'stay') close();
    else if (b?.dataset.act === 'exit') { close(); exitClient(); }
  });
  veil.querySelector('[data-act=stay]').focus();
}

// Mode professionnel : masquer ou montrer une photo en mode client
export async function setPhotoHidden(id, value) {
  await api('/photos/client-hidden', { method: 'POST', body: { id, hidden: value } });
  if (value) hidden.add(id); else hidden.delete(id);
  touched.add(id); // le choix fait ici prime sur une fiche gardée en mémoire
}
export const isPhotoMarked = (id) => hidden.has(id);
const touched = new Set();
export function markKnown(photos) { for (const p of photos || []) { if (touched.has(p.id)) continue; if (p.client_hidden) hidden.add(p.id); else hidden.delete(p.id); } }

export async function initClient({ changed } = {}) {
  if (changed) onChange = changed;
  const b = $('#client-btn');
  b?.addEventListener('click', () => (on ? askExit() : enterClient()));
  apply();
  if (on) await loadHidden(); // avant le premier affichage : aucune photo masquée ne doit apparaître
}

export const clientNote = () => (on ? '<p class="client-note">Mode client · adresses sans numéro, positions approximatives, distances arrondies.</p>' : '');
