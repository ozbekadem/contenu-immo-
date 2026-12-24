// PROTOTYPE de la phase 4 — comparaison de 2 à 4 références côte à côte.
// Injecté dans l'application le temps d'une simulation vidéo, jamais chargé par MyPinMap. Il lit les vraies fiches
// (fictives) déjà affichées : rien n'est enregistré, rien n'est modifié dans la base.
//  · Sélection depuis la liste (case « Comparer » sur chaque fiche) ou depuis la carte (bouton dans la fiche ouverte)
//  · Bandeau de sélection : 2 à 4 biens, retrait d'un appui
//  · Tableau côte à côte : photo principale, mes transactions / référence du marché, prix, distance, caractéristiques,
//    prix au m², état, PEB, extérieurs, date, délai de commercialisation ; « Inconnu » quand l'information manque
//  · Ventes et locations jamais mélangées dans les comparaisons financières
import { store, computeResults } from '/js/store.js';
import { photoUrl } from '/js/api.js';
import { analyse, txDate } from '/js/commercial.js';
import { haversine, distance as fmtDist, esc } from '/js/format.js';

const nf = new Intl.NumberFormat('fr-BE', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('fr-BE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const eur = (n) => `${nf.format(Math.round(n))} €`;
const MAX = 4;
const COND = { neuf: 'Neuf', renove: 'Rénové', bon: 'Bon état', a_rafraichir: 'À rafraîchir', a_renover: 'À rénover', a_demolir: 'À démolir' };
const TYPES = { maison: 'Maison', appartement: 'Appartement', studio: 'Studio', immeuble: 'Immeuble de rapport', commerce: 'Commerce', entrepot: 'Entrepôt', terrain: 'Terrain', garage: 'Garage', autre: 'Autre' };

const CSS = `
.cmp-pick{position:absolute;right:10px;top:10px;display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;color:var(--ink);
  background:var(--card);border:1.5px solid var(--line);border-radius:8px;padding:3px 8px 3px 5px;cursor:pointer;z-index:2}
.cmp-pick i{width:16px;height:16px;border-radius:4px;border:2px solid var(--ink);display:grid;place-items:center;font-style:normal;font-size:12px;line-height:1;color:#fff}
.cmp-pick[aria-checked=true]{background:var(--ink);color:#fff;border-color:var(--ink)}
.cmp-pick[aria-checked=true] i{background:#F2B84B;border-color:#F2B84B;color:#14323A}
#results-list .ref{position:relative}
#results-list .ref .ref-dist{right:96px}
.cmp-add{margin:8px 0 2px}
#cmp-tray{position:fixed;z-index:1200;left:50%;transform:translateX(-50%);bottom:18px;display:flex;align-items:center;gap:10px;background:#14323A;color:#fff;
  border-radius:16px;padding:8px 8px 8px 14px;box-shadow:0 10px 30px rgba(0,0,0,.3);max-width:calc(100vw - 20px)}
#cmp-tray .t{font-size:13.5px;font-weight:700;white-space:nowrap}
#cmp-tray .t small{display:block;font-weight:500;opacity:.8;font-size:11.5px}
#cmp-tray .cmpcs{display:flex;gap:6px;flex-wrap:nowrap}
#cmp-tray .cmpc{display:flex;align-items:center;gap:6px;background:#1d4550;border-radius:10px;padding:4px 6px 4px 4px;font-size:12px;max-width:170px;flex:none}
#cmp-tray .cmpc img,#cmp-tray .cmpc .ph{width:30px;height:30px;border-radius:7px;object-fit:cover;background:#2f5f6b;flex:none}
#cmp-tray .cmpc>span:not(.ph){white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;color:#fff}
#cmp-tray .cmpc.mk{box-shadow:0 0 0 1.5px #8A979A inset}
#cmp-tray .x{border:0;background:none;color:#cfdcde;font-size:15px;cursor:pointer;padding:0 2px}
#cmp-tray .go{border:0;border-radius:11px;background:#F2B84B;color:#14323A;font-weight:800;font-size:14px;padding:10px 14px;cursor:pointer;white-space:nowrap}
#cmp-tray .go[disabled]{opacity:.5}
#cmp-view{position:fixed;inset:0;z-index:2500;background:var(--paper,#F6F4EF);display:flex;flex-direction:column}
#cmp-view header{display:flex;align-items:center;gap:12px;padding:12px 18px;background:var(--card);border-bottom:1px solid var(--line)}
#cmp-view header h2{margin:0;font-size:18px;color:var(--ink)}
#cmp-view header small{color:var(--muted);font-size:12.5px}
#cmp-view header .sp{flex:1}
#cmp-view header button{border:1.5px solid var(--line);background:var(--card);border-radius:10px;padding:8px 12px;font-weight:700;color:var(--ink);cursor:pointer}
#cmp-scroll{flex:1;overflow:auto;padding:14px 18px 30px}
#cmp-table{border-collapse:separate;border-spacing:10px 0;margin:0 auto}
#cmp-table th,#cmp-table td{vertical-align:top;text-align:left}
#cmp-table td.l{position:sticky;left:0;z-index:2;background:var(--paper,#F6F4EF);font-size:12.5px;color:var(--muted);font-weight:600;padding:9px 8px 9px 0;width:150px;min-width:120px}
#cmp-table td.c{background:var(--card);padding:9px 12px;font-size:14px;width:250px;min-width:200px;border-left:1px solid var(--line);border-right:1px solid var(--line)}
#cmp-table tr.sec td.l{color:var(--ink);font-weight:800;font-size:12px;text-transform:uppercase;letter-spacing:.04em;padding-top:16px}
#cmp-table tr.sec td.c{background:transparent;border:0;padding:0}
#cmp-table tr.first td.c{border-top:1px solid var(--line);border-radius:12px 12px 0 0;padding:0;overflow:hidden}
#cmp-table tr.last td.c{border-bottom:1px solid var(--line);border-radius:0 0 12px 12px}
#cmp-table tr.row td.c{border-top:1px solid #efece6}
.cmp-photo{position:relative;height:150px;background:#dfe4e2}
.cmp-photo img{width:100%;height:100%;object-fit:cover;display:block}
.cmp-photo .np{position:absolute;inset:0;display:grid;place-items:center;color:var(--muted);font-size:12.5px}
.cmp-photo .o{position:absolute;left:8px;top:8px;font-size:11.5px;font-weight:800;border-radius:7px;padding:3px 7px}
.o-mine{background:#14323A;color:#fff}.o-mine b{color:#F2B84B}
.o-mk{background:#fff;color:#56666A;box-shadow:0 0 0 1.5px #8A979A inset}
.cmp-photo .rm{position:absolute;right:6px;top:6px;border:0;border-radius:8px;background:rgba(255,255,255,.9);font-weight:800;cursor:pointer;padding:2px 7px}
.cmp-head{padding:8px 12px 2px}
.cmp-head b{font-size:15px;color:var(--ink);display:block}
.cmp-head small{color:var(--muted);font-size:12.5px}
.cmp-kind{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;margin-top:4px}
.cmp-kind .dot{width:9px;height:9px;border-radius:50%}
.cmp-money{font-size:19px;font-weight:800;font-variant-numeric:tabular-nums;color:var(--text)}
.cmp-money small{font-size:12px;font-weight:600;color:var(--muted)}
.cmp-asked{color:#56666A;font-style:italic}
.cmp-sub{display:block;font-size:12px;color:var(--muted);margin-top:2px}
.cmp-delta{display:inline-block;font-size:12px;font-weight:800;border-radius:6px;padding:1px 6px;margin-top:3px}
.cmp-delta.up{background:#fde8e4;color:#a5321f}.cmp-delta.down{background:#e2f2e8;color:#1f6b3a}.cmp-delta.eq{background:#eef0ef;color:#56666A}
.cmp-ref{display:inline-block;font-size:11.5px;font-weight:800;color:#14323A;background:#F2B84B;border-radius:6px;padding:1px 6px;margin-top:3px}
.cmp-na{display:inline-block;font-size:11.5px;color:var(--muted);margin-top:3px}
.unk{color:#8A979A;font-style:italic}
.cmp-note{max-width:1060px;margin:14px auto 0;font-size:12.5px;color:var(--muted);text-align:center}
@media (max-width:899px){
  #cmp-tray{bottom:10px;left:10px;right:10px;transform:none;flex-wrap:wrap;padding:8px;max-width:none;box-sizing:border-box}
  #cmp-tray .cmpcs{order:3;flex:1 1 100%;min-width:0;max-width:100%;overflow-x:auto}
  #cmp-tray .cmpc{max-width:140px}
  #cmp-tray .t{flex:1}
  #cmp-view header{padding:10px 12px}
  #cmp-view header small{display:none}
  #cmp-scroll{padding:10px 0 24px 10px}
  #cmp-table{border-spacing:8px 0;margin:0}
  #cmp-table td.l{width:92px;min-width:92px;font-size:11.5px;padding-right:4px}
  #cmp-table td.c{width:62vw;min-width:62vw;font-size:13px}
  .cmp-photo{height:120px}
  .cmp-money{font-size:16px}
}`;

export function install() {
  if (window.__mk4) return;
  window.__mk4 = true;
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  const sel = []; // unit ids, dans l'ordre de sélection : le premier est la référence de comparaison
  const list = document.querySelector('#results-list');
  const shown = () => computeResults(store.state);
  const txOf = (unitId) => {
    const r = shown().find((x) => x.unit.id === unitId);
    const f = store.findUnit(unitId);
    return { address: f.address, unit: f.unit, tx: r?.tx || f.unit.transactions[0] };
  };
  const decorate = () => {
    for (const el of list.querySelectorAll('.ref[data-unit]')) {
      let p = el.querySelector('.cmp-pick');
      if (!p) { p = document.createElement('span'); p.className = 'cmp-pick'; p.setAttribute('role', 'checkbox'); el.append(p); }
      const on = sel.includes(el.dataset.unit);
      p.setAttribute('aria-checked', String(on));
      p.innerHTML = `<i>${on ? '✓' : ''}</i>${on ? `Comparé ${sel.indexOf(el.dataset.unit) + 1}` : 'Comparer'}`;
    }
  };
  const toast = (m) => { const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; (document.querySelector('#toasts') || document.body).append(t); setTimeout(() => t.remove(), 2600); };
  const toggle = (id) => {
    const i = sel.indexOf(id);
    if (i >= 0) sel.splice(i, 1);
    else if (sel.length >= MAX) { toast('4 biens au maximum : retirez-en un pour en ajouter un autre.'); return; }
    else sel.push(id);
    refresh();
  };
  list.addEventListener('click', (e) => {
    const p = e.target.closest('.cmp-pick');
    if (!p) return;
    e.preventDefault(); e.stopImmediatePropagation();
    toggle(p.closest('.ref').dataset.unit);
  }, true);
  new MutationObserver(decorate).observe(list, { childList: true });
  // Depuis la carte : la fiche ouverte (clic sur un repère) reçoit « Ajouter à la comparaison »
  const sheet = document.querySelector('#sheet-body');
  const decorateSheet = () => {
    const price = sheet.querySelector('.detail-sub');
    const cur = store.state.selected?.unitId;
    if (!price || !cur) return;
    let b = sheet.querySelector('.cmp-add');
    if (!b) { b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-secondary cmp-add'; price.after(b); }
    b.dataset.unit = cur;
    b.textContent = sel.includes(cur) ? `✓ Dans la comparaison (${sel.indexOf(cur) + 1}/${sel.length}) · retirer` : '＋ Ajouter à la comparaison';
  };
  sheet.addEventListener('click', (e) => { const b = e.target.closest('.cmp-add'); if (b) { e.stopPropagation(); toggle(b.dataset.unit); } });
  new MutationObserver(() => { if (!sheet.querySelector('.cmp-add')) decorateSheet(); }).observe(sheet, { childList: true, subtree: true });

  const tray = document.createElement('div'); tray.id = 'cmp-tray'; tray.hidden = true; document.body.append(tray);
  const thumbs = new Map();
  const thumb = async (id) => { if (!id) return null; if (!thumbs.has(id)) thumbs.set(id, await photoUrl(id).catch(() => null)); return thumbs.get(id); };
  const refresh = async () => {
    decorate(); decorateSheet();
    tray.hidden = !sel.length;
    if (!sel.length) return;
    const items = sel.map(txOf);
    const urls = await Promise.all(items.map((x) => thumb(x.tx.photo_id)));
    tray.innerHTML = `<span class="t">Comparaison · ${sel.length}/${MAX}<small>${sel.length < 2 ? 'Choisissez au moins 2 biens' : 'Prêt à comparer'}</small></span>
      <span class="cmpcs">${items.map((x, i) => `<span class="cmpc${x.tx.origin === 'marche' ? ' mk' : ''}">${urls[i] ? `<img src="${urls[i]}" alt="">` : '<span class="ph"></span>'}<span>${esc(x.address.street)} ${esc(x.address.number || '')}</span>
        <button type="button" class="x" data-rm="${x.unit.id}" aria-label="Retirer">✕</button></span>`).join('')}</span>
      <button type="button" class="go" data-go="1" ${sel.length < 2 ? 'disabled' : ''}>Comparer ${sel.length >= 2 ? sel.length : ''}</button>`;
  };
  tray.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.rm) toggle(b.dataset.rm);
    if (b.dataset.go) open();
  });

  // ---------- Tableau côte à côte
  const view = document.createElement('div'); view.id = 'cmp-view'; view.hidden = true; document.body.append(view);
  const unk = '<span class="unk">Inconnu</span>';
  const tri = (v) => (v === 1 ? 'Oui' : v === 0 ? 'Non' : unk);
  const obtained = (t) => (t.kind === 'vente' ? t.price : t.rent);
  const asked = (t) => (t.kind === 'vente' ? t.asking_price : t.asking_rent);
  const per = (t) => (obtained(t) && t.living_area && !['terrain', 'garage'].includes(t.property_type) ? obtained(t) / t.living_area : null);
  const delta = (a, b) => { const p = ((b - a) / a) * 100; const r = Math.round(p * 10) / 10; return `<span class="cmp-delta ${r > 0 ? 'up' : r < 0 ? 'down' : 'eq'}">${r > 0 ? '+' : r < 0 ? '−' : ''}${nf1.format(Math.abs(r))} %</span>`; };
  const open = async () => {
    const items = sel.map(txOf);
    const urls = await Promise.all(items.map((x) => thumb(x.tx.photo_id)));
    const center = store.state.search?.mode === 'radius' ? store.state.search : null;
    // la première vente (ou location) sélectionnée sert de référence pour les écarts, ventes et locations séparément
    const refOf = { vente: items.find((x) => x.tx.kind === 'vente' && obtained(x.tx)), location: items.find((x) => x.tx.kind === 'location' && obtained(x.tx)) };
    const kinds = new Set(items.map((x) => x.tx.kind));
    const rows = [];
    const sec = (l) => rows.push(`<tr class="sec"><td class="l">${l}</td>${items.map(() => '<td class="c"></td>').join('')}</tr>`);
    const row = (l, fn, cls = 'row') => rows.push(`<tr class="${cls}"><td class="l">${l}</td>${items.map((x, i) => `<td class="c">${fn(x, i)}</td>`).join('')}</tr>`);
    row('', (x, i) => `<div class="cmp-photo">${urls[i] ? `<img src="${urls[i]}" alt="Photo principale">` : '<span class="np">Pas de photo</span>'}
        <span class="o ${x.tx.origin === 'marche' ? 'o-mk' : 'o-mine'}">${x.tx.origin === 'marche' ? 'Référence du marché' : `<b>●</b> ${x.tx.kind === 'vente' ? 'Ma vente' : 'Ma location'}`}</span>
        <button type="button" class="rm" data-rm="${x.unit.id}" aria-label="Retirer">✕</button></div>
      <div class="cmp-head"><b>${esc(x.address.street)} ${esc(x.address.number || '')}${x.unit.label ? ` · ${esc(x.unit.label)}` : ''}</b><small>${esc(x.address.postal_code)} ${esc(x.address.localite)}</small><br>
      <span class="cmp-kind"><i class="dot" style="background:${x.tx.kind === 'vente' ? '#C0392B' : '#3F51B5'}"></i>${x.tx.kind === 'vente' ? 'Vente' : 'Location'}</span></div>`, 'first');
    sec('Prix');
    row('Prix ou loyer obtenu', (x) => {
      const t = x.tx, o = obtained(t), ref = refOf[t.kind];
      const unit = t.kind === 'location' ? ' <small>/mois HC</small>' : '';
      if (!o) return `<span class="cmp-money cmp-asked">${eur(asked(t))}${unit}</span><span class="cmp-sub">demandé (annonce) · obtenu inconnu</span><span class="cmp-na">non comparé : prix obtenu inconnu</span>`;
      const tail = ref === x ? `<span class="cmp-ref">Référence ${t.kind === 'vente' ? 'des ventes' : 'des locations'}</span>`
        : ref ? delta(obtained(ref.tx), o) : '';
      return `<span class="cmp-money">${eur(o)}${unit}</span><br>${tail}`;
    });
    row('Prix ou loyer demandé', (x) => (asked(x.tx) ? `${eur(asked(x.tx))}${x.tx.kind === 'location' ? '/mois' : ''}${obtained(x.tx) ? ` <span class="cmp-sub">écart obtenu : ${((obtained(x.tx) - asked(x.tx)) / asked(x.tx) * 100 > 0 ? '+' : '−')}${nf1.format(Math.abs((obtained(x.tx) - asked(x.tx)) / asked(x.tx) * 100))} %</span>` : ''}` : unk));
    row('Prix au m²', (x) => {
      const p = per(x.tx), ref = refOf[x.tx.kind];
      if (p == null) return `${unk}<span class="cmp-sub">${!obtained(x.tx) ? 'prix obtenu inconnu' : 'surface inconnue'}</span>`;
      const r = ref && per(ref.tx);
      return `<b>${x.tx.kind === 'vente' ? `${nf.format(Math.round(p))} €/m²` : `${nf1.format(p)} €/m²/mois`}</b>${ref === x ? '' : r ? `<br>${delta(r, p)}` : ''}`;
    });
    row('Distance', (x) => (center ? `<b>${fmtDist(haversine(center, x.address))}</b><span class="cmp-sub">du bien du client</span>` : '<span class="unk">Pas de recherche autour d’une adresse</span>'));
    sec('Le bien à cette date');
    row('Type de bien', (x) => esc(TYPES[x.tx.property_type] || '') || unk);
    row('Surface habitable', (x) => (x.tx.living_area ? `${nf.format(x.tx.living_area)} m²` : unk));
    row('Terrain', (x) => (x.tx.land_area ? `${nf.format(x.tx.land_area)} m²` : unk));
    row('Chambres', (x) => (x.tx.bedrooms != null ? String(x.tx.bedrooms) : unk));
    row('État général', (x) => (x.tx.condition ? COND[x.tx.condition] : unk));
    row('PEB', (x) => (x.tx.peb ? `<b>${x.tx.peb}</b>` : unk));
    row('Jardin', (x) => tri(x.tx.garden));
    row('Terrasse', (x) => tri(x.tx.terrace));
    row('Garage / parking', (x) => tri(x.tx.parking));
    sec('Transaction');
    row('Date', (x) => `${x.tx.kind === 'vente' ? 'Vendu' : 'Loué'} ${x.tx.tx_date_precision === 'annee' ? 'en' : 'le'} ${txDate(x.tx)}`);
    row('Délai de commercialisation', (x) => { const k = analyse(x.tx).k; return k.marketing != null ? `<b>${k.marketing} jours</b><span class="cmp-sub">de la mise en ${x.tx.kind === 'vente' ? 'vente' : 'location'} au ${x.tx.kind === 'vente' ? 'compromis' : 'bail'}</span>` : unk; }, 'row last');
    view.innerHTML = `<header><h2>Comparaison de ${items.length} biens</h2><small>${kinds.size > 1 ? 'Ventes et locations : écarts calculés séparément, jamais entre un prix et un loyer' : `${kinds.has('vente') ? 'Ventes' : 'Locations'} · écarts par rapport au premier bien choisi`}</small>
      <span class="sp"></span><button type="button" data-close="1">Fermer</button></header>
      <div id="cmp-scroll"><table id="cmp-table">${rows.join('')}</table>
      <p class="cmp-note">« Inconnu » : information non encodée, jamais devinée ni comptée comme 0. Un prix demandé n’est jamais comparé à un prix obtenu.</p></div>`;
    view.hidden = false;
    view.querySelector('#cmp-scroll').scrollLeft = 0;
  };
  view.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.close) view.hidden = true;
    if (b.dataset.rm) { toggle(b.dataset.rm); if (sel.length >= 2) open(); else view.hidden = true; }
  });
  window.__mk4api = { sel, toggle, open, close: () => { view.hidden = true; } };
  decorate();
}
