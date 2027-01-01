// Réglages : vue à l'ouverture, fond de carte, sauvegarde téléchargeable, archives, données de démonstration, déconnexion.
import { isClient } from './client.js';
import { clearOnLogout as clearCompare } from './compare.js';
import { clearOnLogout as clearReport } from './report.js';
import { api, sb, NetworkError, selectAll } from './api.js';
import { createBackup, restoreBackup, download } from './backup.js';
import { store, defaultOrigin, setDefaultOrigin } from './store.js';
import { euro, date, esc } from './format.js';
import { $, toast, icons } from './ui.js';
import { setBasemap, getBasemap } from './map.js';
import { installHtml, promptInstall } from './install.js';
import { loadBackupStatus, backupCardHtml, bindBackupCard } from './autobackup.js';
import * as offline from './offline.js';

let handlers;
export function initSettings(h) { handlers = h; }

export async function openSettings() {
  if (isClient()) return; // mode client : réglages inaccessibles
  const el = $('#settings');
  el.hidden = false;
  const s = store.stats || {};
  let archives = [];
  const statusP = loadBackupStatus();
  try { archives = await api('/archives'); } catch { /* hors ligne */ }
  const backupStatus = await statusP;
  el.innerHTML = `<div class="drawer-panel">
    <div class="drawer-head"><h2 id="settings-title">Réglages</h2><button type="button" class="icon-btn" data-act="close" aria-label="Fermer">${icons.x}</button></div>
    <section class="card"><h3>Mes données</h3>
      <div class="stat-row"><span>Transactions actives</span><b>${s.transactions ?? '—'}</b></div>
      <div class="stat-row"><span>Dont fictives (démo)</span><b>${s.demo ?? 0}</b></div>
      <div class="stat-row"><span>Archivées</span><b>${s.archived ?? 0}</b></div>
      <div class="stat-row"><span>Photos</span><b>${s.photos ?? 0}</b></div>
      <div class="stat-row" id="quota-row" hidden><span>Espace photos (offre gratuite : 1 Go)</span><b id="quota-val"></b></div>
      <p class="field-hint quota-warn" id="quota-warn" hidden></p>
      ${!s.transactions && !s.archived ? `<button type="button" class="btn btn-secondary" data-act="demo-load">Charger des données de démonstration fictives</button>
        <span class="field-hint">Ajoute quelques biens inventés, marqués « Démo – données fictives », pour essayer l’application. Ils se retirent en un clic.</span>` : ''}
      ${s.demo ? `<button type="button" class="btn btn-danger" data-act="demo-remove">Retirer les données de démonstration</button>
        <span class="field-hint">Supprime uniquement les ${s.demo} transactions fictives marquées « Démo ». Vos propres fiches ne sont pas touchées.</span>` : ''}
    </section>
    <section class="card" id="off-card">${offlineCardHtml()}</section>
    <section class="card" id="bk-card">${backupCardHtml(backupStatus)}
      <button type="button" class="btn btn-primary" data-act="backup">Télécharger une sauvegarde</button>
      <button type="button" class="btn btn-secondary" data-act="restore-pick">Restaurer depuis une sauvegarde…</button>
      <input type="file" id="restore-input" accept=".zip,application/zip" hidden>
      <p class="field-hint" id="backup-status" role="status" style="margin:0">La restauration remet les fiches et photos du fichier dans leur état sauvegardé. Les fiches encodées depuis sont conservées. Aucun doublon n’est créé.</p>
    </section>
    <section class="card default-view"><h3>Vue à l’ouverture</h3>
      <div class="seg" role="radiogroup" aria-label="Vue à l’ouverture">
        ${[['all', 'Tout'], ['moi', 'Mes transactions'], ['marche', 'Marché']].map(([k, l]) => `<button type="button" role="radio" data-default-view="${k}" aria-checked="${defaultOrigin() === k}">${l}</button>`).join('')}
      </div>
      <span class="field-hint">Ce qui s’affiche quand j’ouvre MyPinMap, si des références du marché existent. On peut toujours basculer au-dessus de la liste.</span>
    </section>
    <section class="card"><h3>Fond de carte</h3>
      <div class="seg" role="radiogroup" aria-label="Fond de carte">
        <button type="button" role="radio" data-base="osm" aria-checked="${getBasemap() === 'osm'}">OpenStreetMap</button>
        <button type="button" role="radio" data-base="spw" aria-checked="${getBasemap() === 'spw'}">Plan wallon (SPW)</button>
      </div>
      <span class="field-hint">OpenStreetMap est plus rapide ; le plan du Service public de Wallonie montre le bâti officiel.</span>
    </section>
    <section class="card"><h3>Archives (${archives.length})</h3>
      ${archives.length ? archives.map((a) => `<div class="arch"><span><b>${a.kind === 'vente' ? euro(a.price ?? a.asking_price) : `${euro(a.rent ?? a.asking_rent)}/mois HC`}${(a.kind === 'vente' ? a.price : a.rent) == null ? ' demandé' : ''}</b> · ${a.kind === 'vente' ? 'vendu' : 'loué'} le ${date(a.tx_date)}<br>
        <small>${esc(a.street)} ${esc(a.number || '')}${a.label ? ` · ${esc(a.label)}` : ''}, ${esc(a.postal_code)} ${esc(a.localite)}</small></span>
        <span class="arch-actions"><button type="button" class="btn btn-secondary" data-restore="${a.id}">Restaurer</button>
        <button type="button" class="btn btn-ghost btn-danger-text" data-delete="${a.id}">Supprimer définitivement</button></span></div>`).join('') : '<p class="field-hint" style="margin:0">Aucune référence archivée.</p>'}
    </section>
    <section class="card"><h3>Application sur cet appareil</h3>
      <p class="field-hint" style="margin:0 0 4px">Une icône MyPinMap pour l’ouvrir dans sa propre fenêtre, sans retaper l’adresse. Mêmes biens et photos sur tous vos appareils.</p>
      <div id="install-zone">${installHtml()}</div>
    </section>
    <section class="card"><h3>Session</h3>
      <form id="pw-form" class="pw-change">
        <label class="field"><span class="field-label">Nouveau mot de passe <span class="opt">(10 caractères minimum)</span></span>
          <input name="pw" type="password" autocomplete="new-password" minlength="10" required></label>
        <button type="submit" class="btn btn-secondary">Changer mon mot de passe</button>
      </form>
      <button type="button" class="btn btn-secondary" data-act="logout">Se déconnecter de cet appareil</button>
      <p class="field-hint" style="margin:0">${esc(store.config.appName)} · ${esc(store.config.tagline)}</p>
    </section>
  </div>`;
  bindBackupCard($('#bk-card'));
  renderOfflineCard(false);
  showPhotoQuota();
  $('#pw-form').onsubmit = async (e) => {
    e.preventDefault();
    const pw = e.target.pw.value;
    if (pw.length < 10) return toast('Choisissez au moins 10 caractères.', { type: 'err' });
    const { error } = await sb.auth.updateUser({ password: pw });
    if (error) return toast(error.code === 'same_password' ? 'C’est déjà votre mot de passe actuel.' : error.code === 'weak_password' ? 'Mot de passe trop faible.' : errMsg(error), { type: 'err' });
    e.target.reset();
    await offline.passwordChanged(pw).catch(() => offline.wipe());
    toast('Mot de passe modifié', { type: 'ok' });
  };
  el.onclick = async (e) => {
    if (e.target === el) return close();
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'close') close();
    else if (b.dataset.act?.startsWith('off-')) await offlineAction(b);
    else if (b.dataset.act === 'install') { if (await promptInstall()) toast('MyPinMap est installé', { type: 'ok' }); $('#install-zone').innerHTML = installHtml(); }
    else if (b.dataset.base) { setBasemap(b.dataset.base); openSettings(); }
    else if (b.dataset.defaultView) {
      setDefaultOrigin(b.dataset.defaultView);
      store.set({ origin: b.dataset.defaultView }); // appliquée tout de suite
      el.querySelectorAll('[data-default-view]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      toast('Vue à l’ouverture enregistrée', { type: 'ok' });
    }
    else if (b.dataset.restore) {
      if (!await guard(() => api(`/transactions/${b.dataset.restore}/restore`, { method: 'POST' }))) return;
      toast('Référence restaurée', { type: 'ok' });
      await handlers.reload(); openSettings();
    } else if (b.dataset.delete) {
      if (!confirm('Supprimer définitivement cette référence et sa photo ? Cette action est irréversible (pensez à télécharger une sauvegarde avant).')) return;
      await guard(() => api(`/transactions/${b.dataset.delete}/delete`, { method: 'POST' }));
      toast('Référence supprimée définitivement', { type: 'ok' });
      await handlers.reload(); openSettings();
    } else if (b.dataset.act === 'backup') {
      const st = $('#backup-status');
      b.disabled = true;
      try {
        const r = await createBackup((m) => { st.textContent = m; });
        download(r.blob, r.filename);
        st.textContent = `Sauvegarde prête : ${r.counts.transactions} transactions, ${r.counts.photos + (r.counts.poster_photos || 0)} photos${r.counts.poster_sites ? `, ${r.counts.poster_sites} emplacements d’affiches` : ''} (${r.filename}).`;
        toast('Sauvegarde téléchargée', { type: 'ok' });
      } catch (err) { st.textContent = errMsg(err); toast(errMsg(err), { type: 'err' }); }
      b.disabled = false;
    } else if (b.dataset.act === 'restore-pick') {
      const input = $('#restore-input');
      input.onchange = async () => {
        const file = input.files[0];
        if (!file) return;
        const st = $('#backup-status');
        try {
          const r = await restoreBackup(file, (m) => { st.textContent = m; });
          toast(`Restauration terminée : ${r.counts.transactions} transactions, ${r.counts.photos - r.missingPhotos} photos`, { type: 'ok', duration: 6000 });
          await handlers.reload(); openSettings();
        } catch (err) { st.textContent = errMsg(err); toast(errMsg(err), { type: 'err' }); }
      };
      input.click();
    } else if (b.dataset.act === 'demo-load') {
      b.disabled = true; b.textContent = 'Chargement…';
      const r = await guard(() => api('/demo/load', { method: 'POST' }));
      if (r) toast(`${r.loaded} transactions fictives ajoutées`, { type: 'ok' });
      await handlers.reload(); openSettings();
    } else if (b.dataset.act === 'demo-remove') {
      if (!confirm('Retirer toutes les données de démonstration fictives ?')) return;
      const r = await guard(() => api('/demo/remove', { method: 'POST' }));
      if (!r) return;
      toast(`${r.removed} transactions fictives retirées`, { type: 'ok' });
      await handlers.reload(); openSettings();
    } else if (b.dataset.act === 'logout') {
      if (!navigator.onLine && !confirm('Vous êtes hors connexion : après la déconnexion, il faudra du réseau pour vous reconnecter. Les références hors connexion seront effacées. Continuer ?')) return;
      if (localStorage.getItem('mpm_draft_v1') && !confirm('Une saisie non enregistrée est en cours : elle sera effacée de cet appareil. Se déconnecter quand même ?')) return;
      await clearPrivateData();
      await api('/logout', { method: 'POST' }).catch(() => {});
      location.reload();
    }
  };
}

// Phase 8 : déconnexion = effacement de toutes les données privées gardées sur l'appareil
// (références hors connexion chiffrées, brouillons, sélection, recherche en cours). Les préférences
// sans donnée privée (fond de carte, vue à l'ouverture, coordonnées de l'agence) sont gardées.
export async function clearPrivateData() {
  clearCompare();
  clearReport();
  await offline.wipe();
  for (const k of ['mpm_draft_v1']) { try { localStorage.removeItem(k); } catch { /* ignore */ } }
  for (const k of ['mpm_state_v1', 'mpm_compare_v1']) { try { sessionStorage.removeItem(k); } catch { /* ignore */ } }
}

function offlineCardHtml(list = null) {
  const n = offline.count();
  const shown = handlers?.currentUnits?.() || [];
  const todo = shown.filter((id) => !offline.has(id)).length;
  return `<h3>Consultation hors connexion</h3>
    <p class="field-hint" style="margin:0">Pour vos rendez-vous sans réseau : les références choisies sont copiées sur cet appareil, <b>chiffrées avec votre mot de passe</b>, et consultables en lecture seule.</p>
    ${n ? `<div class="stat-row"><span>Références gardées</span><b>${n}</b></div>
      <div class="stat-row"><span>Photos gardées</span><b>${offline.photoCount()} · ${offline.sizeText(offline.bytes())}</b></div>
      <div class="stat-row"><span>Dernière actualisation</span><b>${offline.when(offline.refreshedAt())}</b></div>
      <div class="stat-row"><span>Protection</span><b>${offline.unlocked() ? 'Déverrouillée' : 'Verrouillée'}</b></div>
      <p class="field-hint" id="off-storage" style="margin:0"></p>` : '<div class="stat-row"><span>Références gardées</span><b>Aucune</b></div>'}
    <button type="button" class="btn btn-primary" data-act="off-keep" ${todo ? '' : 'disabled'}>Garder les références affichées${todo ? ` (${todo})` : ''}</button>
    <span class="field-hint">Ou, sur une fiche : « Garder hors connexion ». ${offline.MAX_REFS} références au maximum.</span>
    ${n ? `<button type="button" class="btn btn-secondary" data-act="off-refresh">Actualiser maintenant</button>
      ${list ? `<div class="off-list">${list.map((r) => `<div class="off-item"><span>${esc(r.line)}<small>gardée le ${esc(offline.when(r.at))}</small></span>
        <button type="button" class="btn btn-ghost btn-danger-text" data-act="off-drop" data-id="${r.id}">Retirer</button></div>`).join('')}</div>`
        : '<button type="button" class="btn btn-ghost" data-act="off-list">Voir et retirer des références…</button>'}
      <button type="button" class="btn btn-danger" data-act="off-wipe">Supprimer les données hors connexion</button>` : ''}
    <details class="off-limits"><summary>Limites à connaître</summary><p class="field-hint">${esc(offline.LIMITS)}</p></details>`;
}
async function renderOfflineCard(withList = false) {
  const card = $('#off-card');
  if (!card) return;
  let list = null;
  if (withList && offline.count()) { if (!(await offline.unlock())) return; list = await offline.summary(); }
  card.innerHTML = offlineCardHtml(list);
  const est = await offline.storageEstimate();
  const el = $('#off-storage');
  if (el && est?.quota) el.textContent = `Espace utilisé par MyPinMap sur cet appareil : ${offline.sizeText(est.usage || 0)} (disponible pour le navigateur : environ ${offline.sizeText(est.quota)}).`;
}
async function offlineAction(b) {
  const act = b.dataset.act;
  b.disabled = true;
  try {
    if (act === 'off-keep') await offline.keep(handlers.currentUnits());
    else if (act === 'off-refresh') await offline.refresh();
    else if (act === 'off-list') return renderOfflineCard(true);
    else if (act === 'off-drop') { await offline.drop(b.dataset.id); return renderOfflineCard(offline.count() > 0); }
    else if (act === 'off-wipe') {
      if (!confirm('Supprimer de cet appareil toutes les références et photos gardées hors connexion ? Vos données sur le serveur ne sont pas touchées.')) return;
      await offline.wipe();
      toast('Données hors connexion supprimées de cet appareil.', { type: 'ok' });
    }
  } finally { b.disabled = false; }
  return renderOfflineCard(false);
}

// Surveillance de la limite de l'offre gratuite Supabase pour les photos (1 Go) : alerte à 80 %
export const PHOTO_QUOTA = 1024 ** 3;
async function showPhotoQuota() {
  let rows;
  try { rows = await selectAll('photos', 'id,bytes'); } catch { return; }
  const used = rows.reduce((n, r) => n + (Number(r.bytes) || 0), 0);
  const pc = Math.round((100 * used) / PHOTO_QUOTA);
  const row = $('#quota-row'); if (!row) return;
  row.hidden = false;
  $('#quota-val').textContent = `${(used / 1024 / 1024).toFixed(used < 10 * 1024 * 1024 ? 1 : 0).replace('.', ',')} Mo · ${pc} %`;
  const w = $('#quota-warn');
  if (pc >= 80) { w.hidden = false; w.textContent = `Attention : ${pc} % de l’espace photos gratuit est utilisé. Prévoyez de passer à l’offre payante de Supabase (environ 25 $ par mois) ou de réduire les photos avant d’atteindre 100 %.`; }
}

const errMsg = (e) => (e instanceof NetworkError ? 'Connexion impossible. Vérifiez le réseau puis réessayez.' : e.message || 'Opération impossible.');
async function guard(fn) {
  try { return await fn(); } catch (e) { toast(errMsg(e), { type: 'err' }); return null; }
}

function close() { $('#settings').hidden = true; $('#settings').innerHTML = ''; }
