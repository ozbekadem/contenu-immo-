// Sauvegarde automatique : état affiché dans les Réglages et alerte à l'ouverture de l'application.
// L'état est écrit chaque nuit par la tâche de sauvegarde (rôle en lecture seule + journal) et lu ici
// par le seul compte propriétaire. Aucune clé ni aucun secret de sauvegarde n'arrive dans le navigateur.
import { api } from './api.js';
import { esc } from './format.js';

export const LATE_HOURS = 26;
const TEST_LATE_DAYS = 35;

export async function loadBackupStatus() {
  try { return await api('/backup/status'); } catch { return undefined; } // undefined : état indisponible (hors ligne)
}

const pad = (n) => String(n).padStart(2, '0');
function when(iso, now = new Date()) {
  const d = new Date(iso);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400e3);
  if (diff === 0) return `aujourd’hui à ${hm}`;
  if (diff === 1) return `hier à ${hm}`;
  return `le ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} à ${hm}`;
}
const dateOnly = (iso) => { const d = new Date(iso); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
const size = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1).replace('.', ',')} Go` : n >= 1e6 ? `${Math.round(n / 1e6)} Mo` : `${Math.max(1, Math.round(n / 1e3))} Ko`);
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

// État résumé : 'indisponible' | 'inactive' | 'ok' | 'retard' | 'echec'
export function backupState(s) {
  if (s === undefined) return { state: 'indisponible' };
  if (!s || !s.activated) return { state: 'inactive' };
  const now = new Date(s.now || Date.now());
  const last = s.last_success; const run = s.last_run;
  const hours = last ? (now - new Date(last.finished_at)) / 3600e3 : Infinity;
  if (run && !run.ok && (!last || new Date(run.finished_at) > new Date(last.finished_at))) return { state: 'echec', hours, now };
  if (hours > LATE_HOURS) return { state: 'retard', hours, now };
  return { state: 'ok', hours, now };
}

export function backupCardHtml(s) {
  const st = backupState(s);
  let box;
  if (st.state === 'indisponible') {
    box = `<div class="bk-status warn" id="bk-status"><span class="bk-dot">?</span><span><b>État de la sauvegarde automatique indisponible</b>
      <small>Connexion impossible pour l’instant. Réessayez quand l’appareil est en ligne.</small></span></div>`;
  } else if (st.state === 'inactive') {
    box = `<div class="bk-status warn" id="bk-status"><span class="bk-dot">!</span><span><b>Sauvegarde automatique : pas encore activée</b>
      <small>Aucune copie automatique n’est faite pour le moment. Seule la sauvegarde manuelle ci-dessous protège vos fiches et vos photos : pensez à la télécharger régulièrement.</small></span></div>`;
  } else {
    const last = s.last_success; const run = s.last_run;
    const detail = last ? `Toutes les fiches, caractéristiques, historiques, notes et photos · chiffrée${last.bytes_total ? ` · ${size(last.bytes_total)} stockés` : ''}${last.photos_transferred != null ? ` · ${plural(last.photos_transferred, 'photo')} nouvelle${last.photos_transferred > 1 ? 's' : ''} ou modifiée${last.photos_transferred > 1 ? 's' : ''} transférée${last.photos_transferred > 1 ? 's' : ''}` : ''}` : '';
    if (st.state === 'ok') {
      box = `<div class="bk-status" id="bk-status"><span class="bk-dot">✓</span><span><b>Dernière sauvegarde réussie : ${when(last.finished_at, st.now)}</b><small>${detail}</small></span></div>`;
    } else if (st.state === 'echec') {
      box = `<div class="bk-status err" id="bk-status"><span class="bk-dot">!</span><span><b>Échec de la sauvegarde ${when(run.finished_at, st.now)}</b>
        <small>${esc(run.message || 'Raison inconnue.')}<br>${last ? `Dernière sauvegarde réussie : ${when(last.finished_at, st.now)}.` : 'Aucune sauvegarde réussie jusqu’ici.'} Vos données dans MyPinMap ne sont pas touchées ; un e-mail d’alerte vous a été envoyé.</small></span></div>`;
    } else {
      box = `<div class="bk-status err" id="bk-status"><span class="bk-dot">!</span><span><b>Aucune sauvegarde depuis ${last ? `${Math.floor(st.hours)} heures` : 'l’activation'}</b>
        <small>${last ? `Dernière sauvegarde réussie : ${when(last.finished_at, st.now)}. ` : ''}La sauvegarde de nuit ne s’est pas déclenchée ; un e-mail d’alerte vous a été envoyé.</small></span></div>`;
    }
    if (last?.message) box += `<p class="bk-warn">${esc(last.message)}</p>`;
  }
  const active = st.state === 'ok' || st.state === 'echec' || st.state === 'retard';
  const test = s?.last_test;
  const testTxt = !test ? 'Pas encore effectué'
    : test.ok ? `${dateOnly(test.finished_at)} · réussi` : `${dateOnly(test.finished_at)} · échec`;
  const testLate = active && s.last_test_success && (Date.now() - new Date(s.last_test_success)) / 86400e3 > TEST_LATE_DAYS;
  const versions = s?.last_success?.versions;
  const hist = s?.history || [];
  return `<h3>Sauvegardes</h3>
    ${box}
    ${active ? '' : '<p class="bk-planned">Réglages prévus à l’activation :</p>'}
    <div class="bk-grid${active ? '' : ' planned'}">
      <div>Sauvegarde automatique<b>Chaque nuit · 03 h 17</b></div>
      <div>Fonctionne appareils éteints<b>Oui (serveur externe)</b></div>
      <div>Chiffrement<b>AES-256, clé hors de l’application</b></div>
      <div>Versions conservées<b>30 quotidiennes + 12 mensuelles${versions ? ` · ${versions} disponibles` : ''}</b></div>
      <div${testLate || test?.ok === false ? ' class="bad"' : ''}>Dernier test de restauration intégrale<b>${testTxt}</b></div>
      <div>Alerte par e-mail<b>Uniquement en cas d’échec ou d’absence de sauvegarde</b></div>
    </div>
    ${hist.length ? `<button type="button" class="bk-link" data-act="bk-history" aria-expanded="false">Voir les derniers passages (${hist.length})</button>
      <div class="bk-vers" id="bk-history" hidden>${hist.map((h) => `<div><span>${when(h.finished_at)}</span><span class="${h.ok ? '' : 'bad'}">${h.kind === 'test_restauration' ? 'test de restauration' : 'sauvegarde'} · ${h.ok ? 'réussie' : 'échec'}${h.kind === 'sauvegarde' && h.ok && h.photos_transferred != null ? ` · ${plural(h.photos_transferred, 'photo')} transférée${h.photos_transferred > 1 ? 's' : ''}` : ''}</span></div>`).join('')}</div>` : ''}
    <button type="button" class="bk-link" data-act="bk-key" aria-expanded="false">Clé de chiffrement : procédure de récupération</button>
    <div class="bk-key" id="bk-key" hidden>
      <p>Les sauvegardes s’ouvrent avec <b>l’une de deux clés</b> ; aucune n’est enregistrée dans MyPinMap ni sur vos appareils.</p>
      <ol>
        <li><b>Clé de service</b> : rangée dans le coffre à secrets du dépôt privé de sauvegarde, utilisée par la tâche de nuit.</li>
        <li><b>Clé de secours</b> : sur votre fiche papier et dans votre gestionnaire de mots de passe.</li>
      </ol>
      <p>Clé de service perdue ou exposée : ouvrez les sauvegardes avec la clé de secours, créez une nouvelle clé de service, puis retirez l’ancienne (procédure détaillée et testée : « Récupération des clés » du dossier de sauvegarde).</p>
    </div>
    <hr class="bk-sep">
    <p class="field-hint" style="margin:0"><b>Sauvegarde manuelle complémentaire</b> : un seul fichier .zip avec toutes vos fiches (archives et notes comprises) et toutes les photos. Conservez-le hors de l’application : ordinateur, clé USB, iCloud Drive…</p>`;
}

export function bindBackupCard(root) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act="bk-history"], [data-act="bk-key"]');
    if (!b) return;
    const box = root.querySelector(b.dataset.act === 'bk-key' ? '#bk-key' : '#bk-history');
    box.hidden = !box.hidden; b.setAttribute('aria-expanded', String(!box.hidden));
  });
}

// Alerte à l'ouverture : uniquement si la sauvegarde automatique est activée et en échec ou en retard
export function backupAlertText(s) {
  const st = backupState(s);
  if (st.state === 'echec') return 'La dernière sauvegarde automatique a échoué.';
  if (st.state === 'retard') return `Aucune sauvegarde automatique depuis ${Number.isFinite(st.hours) ? `${Math.floor(st.hours)} heures` : 'l’activation'}.`;
  return null;
}
