// Réglages : fond de carte, sauvegarde téléchargeable, archives, données de démonstration, déconnexion.
import { api } from './api.js';
import { store } from './store.js';
import { euro, date, esc } from './format.js';
import { $, toast, icons } from './ui.js';
import { setBasemap, getBasemap } from './map.js';

let handlers;
export function initSettings(h) { handlers = h; }

export async function openSettings() {
  const el = $('#settings');
  el.hidden = false;
  const s = store.stats || {};
  let archives = [];
  try { archives = await api('/archives'); } catch { /* hors ligne */ }
  el.innerHTML = `<div class="drawer-panel">
    <div class="drawer-head"><h2 id="settings-title">Réglages</h2><button type="button" class="icon-btn" data-act="close" aria-label="Fermer">${icons.x}</button></div>
    <section class="card"><h3>Mes données</h3>
      <div class="stat-row"><span>Transactions actives</span><b>${s.transactions ?? '—'}</b></div>
      <div class="stat-row"><span>Dont fictives (démo)</span><b>${s.demo ?? 0}</b></div>
      <div class="stat-row"><span>Archivées</span><b>${s.archived ?? 0}</b></div>
      <div class="stat-row"><span>Photos</span><b>${s.photos ?? 0}</b></div>
      ${s.demo ? `<button type="button" class="btn btn-danger" data-act="demo-remove">Retirer les données de démonstration</button>
        <span class="field-hint">Supprime uniquement les ${s.demo} transactions fictives marquées « Démo ». Vos propres fiches ne sont pas touchées.</span>` : ''}
    </section>
    <section class="card"><h3>Sauvegarde</h3>
      <p class="field-hint" style="margin:0">Le serveur réalise une sauvegarde automatique chaque jour (14 dernières conservées). Téléchargez aussi régulièrement une copie sur votre ordinateur : base de données et photos dans un seul fichier.</p>
      <a class="btn btn-primary" href="/api/backup" download>Télécharger une sauvegarde</a>
      <p class="field-hint" style="margin:0">Restauration : voir la section « Sauvegarde et restauration » du fichier LISEZMOI / README.</p>
    </section>
    <section class="card"><h3>Fond de carte</h3>
      <div class="seg" role="radiogroup" aria-label="Fond de carte">
        <button type="button" role="radio" data-base="osm" aria-checked="${getBasemap() === 'osm'}">OpenStreetMap</button>
        <button type="button" role="radio" data-base="spw" aria-checked="${getBasemap() === 'spw'}">Plan wallon (SPW)</button>
      </div>
      <span class="field-hint">OpenStreetMap est plus rapide ; le plan du Service public de Wallonie montre le bâti officiel.</span>
    </section>
    <section class="card"><h3>Archives (${archives.length})</h3>
      ${archives.length ? archives.map((a) => `<div class="arch"><span><b>${a.kind === 'vente' ? euro(a.price) : `${euro(a.rent)}/mois HC`}</b> · ${a.kind === 'vente' ? 'vendu' : 'loué'} le ${date(a.tx_date)}<br>
        <small>${esc(a.street)} ${esc(a.number || '')}${a.label ? ` · ${esc(a.label)}` : ''}, ${esc(a.postal_code)} ${esc(a.localite)}</small></span>
        <button type="button" class="btn btn-secondary" data-restore="${a.id}">Restaurer</button></div>`).join('') : '<p class="field-hint" style="margin:0">Aucune référence archivée.</p>'}
    </section>
    <section class="card"><h3>Session</h3>
      <button type="button" class="btn btn-secondary" data-act="logout">Se déconnecter de cet appareil</button>
      <p class="field-hint" style="margin:0">${esc(store.config.appName)} · ${esc(store.config.tagline)}</p>
    </section>
  </div>`;
  el.onclick = async (e) => {
    if (e.target === el) return close();
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'close') close();
    else if (b.dataset.base) { setBasemap(b.dataset.base); openSettings(); }
    else if (b.dataset.restore) {
      await api(`/transactions/${b.dataset.restore}/restore`, { method: 'POST' });
      toast('Référence restaurée', { type: 'ok' });
      await handlers.reload(); openSettings();
    } else if (b.dataset.act === 'demo-remove') {
      if (!confirm('Retirer toutes les données de démonstration fictives ?')) return;
      const r = await api('/demo/remove', { method: 'POST' });
      toast(`${r.removed} transactions fictives retirées`, { type: 'ok' });
      await handlers.reload(); openSettings();
    } else if (b.dataset.act === 'logout') {
      await api('/logout', { method: 'POST' }).catch(() => {});
      location.reload();
    }
  };
}

function close() { $('#settings').hidden = true; $('#settings').innerHTML = ''; }
