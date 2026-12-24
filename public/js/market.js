// Phase 3 : mes ventes d'abord, le marché en repère.
// En tête de liste : bascule « Tout · Mes transactions · Marché », prix du marché (hors mes transactions)
// et « Biens similaires au bien du client » (même type, ±1 chambre, surface ±25 %, ventes uniquement).
import { store, originCounts, marketStats, similarRange, originOf, computeResults } from './store.js';
import { euro, esc } from './format.js';
import { $ } from './ui.js';
import { isClient } from './client.js';

const nf = new Intl.NumberFormat('fr-BE', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('fr-BE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const NO_BEDS = ['terrain', 'garage', 'commerce', 'entrepot', 'studio'];

// Y a-t-il au moins une référence du marché ? Sinon rien ne change par rapport à aujourd'hui.
export const hasMarket = () => store.hasMarket();

export function similarLabel(s) {
  const r = similarRange(s);
  const what = [store.config.propertyTypes[s.type] || 'Bien', s.bedrooms != null ? `${s.bedrooms} ch.` : null, s.area ? `${nf.format(s.area)} m²` : null].filter(Boolean).join(' · ');
  const range = ['même type', r.bedMin != null ? `${r.bedMin} à ${r.bedMax} ch.` : null, r.areaMin != null ? `${nf.format(r.areaMin)} à ${nf.format(r.areaMax)} m²` : null].filter(Boolean).join(' · ');
  return { what, range };
}

export function toolsHtml(shown = null) {
  const st = store.state;
  const market = hasMarket();
  const parts = [];
  if (st.similar) {
    const l = similarLabel(st.similar);
    parts.push(`<div class="sim-banner" id="sim-banner"><span>Ventes similaires à <b>${esc(l.what)}</b><br><small>${esc(l.range)}</small></span>
      <span class="sim-actions"><button type="button" class="link-btn" data-mk="sim-edit">Modifier</button><button type="button" class="link-btn" data-mk="sim-off">Retirer</button></span></div>`);
  } else if (st.search?.mode === 'radius') {
    parts.push('<button type="button" class="btn btn-secondary sim-btn" data-mk="sim">Biens similaires au bien du client…</button>');
  }
  // Phase 6 : rapport d'estimation (mode professionnel uniquement)
  if (st.search && !isClient()) parts.push('<button type="button" class="btn btn-secondary rp-open-btn" data-act="open-report">Rapport d’estimation PDF…</button>');
  if (market) {
    // en « Tout », les résultats affichés sont déjà ceux de toutes les origines : pas de second calcul
    const base = st.origin === 'all' && shown ? shown : computeResults(st, { origin: 'all' });
    const c = originCounts(st, base);
    const b = (k, label, dot) => `<button type="button" role="radio" data-origin-view="${k}" aria-checked="${st.origin === k}">${dot}${label} · ${c[k]}</button>`;
    parts.push(`<div class="seg origin-seg" role="radiogroup" aria-label="Afficher">
      ${b('all', 'Tout', '')}${b('moi', 'Mes transactions', '<i class="dot dot-mine"></i>')}${b('marche', 'Marché', '<i class="dot dot-market"></i>')}</div>`);
    if (st.origin !== 'moi') {
      const blocks = marketStats(st, base);
      if (blocks.length) {
        parts.push(`<div class="market-card" id="market-card" aria-label="Prix du marché">
          <div class="market-title"><b>Prix du marché</b><small>hors mes transactions · ${st.similar ? 'biens similaires' : 'sélection affichée'}${blocks.some((x) => x.demo) ? ' · démo' : ''}</small></div>
          ${blocks.map(blockHtml).join('')}
          <p class="market-note">Seuls les prix réellement obtenus sont comptés, jamais les prix d’annonce.</p></div>`);
      }
    }
  }
  return parts.length ? `<div class="list-tools" id="list-tools">${parts.join('')}</div>` : '';
}

// Un bloc par genre : ventes ou locations, jamais mélangées. Sous chaque chiffre, le nombre de références
// réellement utilisées pour le calculer.
const plur = (n, one, many) => `${n} ${n > 1 ? many : one}`;
function blockHtml(M) {
  const V = M.kind === 'vente';
  const w = (n) => plur(n, V ? 'vente' : 'location', V ? 'ventes' : 'locations');
  return `<div class="market-block" data-kind="${M.kind}">
    <div class="market-sub"><i class="dot ${V ? 'dot-vente' : 'dot-location'}"></i>${V ? 'Ventes' : 'Locations'}</div>
    <div class="market-kpis">
      <div class="kpi"><span>Références</span><b>${M.n}</b><em>${V ? (M.n > 1 ? 'ventes' : 'vente') : (M.n > 1 ? 'locations' : 'location')}</em></div>
      <div class="kpi"><span>${V ? 'Prix médian' : 'Loyer médian HC'}</span><b>${M.med == null ? '—' : euro(Math.round(M.med))}</b><em>${M.nObt ? `sur ${w(M.nObt)}` : 'aucun montant obtenu'}</em></div>
      <div class="kpi"><span>Médian au m²</span><b>${M.m2 == null ? '—' : V ? `${nf.format(Math.round(M.m2))} €/m²` : `${nf1.format(M.m2)} €/m²`}</b><em>${M.nm2 ? `sur ${w(M.nm2)} avec surface` : 'surface inconnue'}</em></div>
    </div>
    ${M.askOnly ? `<p class="market-excl">${plur(M.askOnly, V ? 'annonce' : 'annonce', 'annonces')} sans ${V ? 'prix' : 'loyer'} obtenu : non ${M.askOnly > 1 ? 'comptées' : 'comptée'}</p>` : ''}
  </div>`;
}

// ---------- Panneau « Biens similaires au bien du client » ----------
export function openSimilarPanel() {
  const types = Object.entries(store.config.propertyTypes);
  const prev = store.state.similar;
  const sel = { type: prev?.type || 'maison', bedrooms: prev ? prev.bedrooms : 3, area: prev?.area || null };
  const veil = Object.assign(document.createElement('div'), { className: 'sim-veil' });
  const p = Object.assign(document.createElement('div'), { className: 'sim-panel', id: 'sim-panel' });
  p.setAttribute('role', 'dialog'); p.setAttribute('aria-modal', 'true'); p.setAttribute('aria-labelledby', 'sim-title');
  const close = () => { p.remove(); veil.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const draw = () => {
    const beds = !NO_BEDS.includes(sel.type);
    const r = similarRange({ ...sel, bedrooms: beds ? sel.bedrooms : null });
    p.innerHTML = `<h3 id="sim-title">Biens similaires au bien du client</h3>
      <p>${esc(store.state.search?.mode === 'radius' ? `Autour de ${store.state.search.label}. ` : '')}Indiquez ce que vous savez du bien ; le reste peut rester vide.</p>
      <div><div class="field-label">Type de bien</div><div class="chips">${types.map(([k, v]) => `<button type="button" class="chip" data-t="${k}" aria-pressed="${sel.type === k}">${esc(v)}</button>`).join('')}</div></div>
      ${beds ? `<div class="sim-line"><span class="field-label">Chambres</span><span class="sim-step">
        <button type="button" data-b="-1" aria-label="Une chambre de moins">−</button><b id="sim-beds">${sel.bedrooms == null ? '—' : sel.bedrooms}</b><button type="button" data-b="1" aria-label="Une chambre de plus">+</button></span></div>` : ''}
      <div class="sim-line"><label class="field-label" for="sim-area">Surface habitable</label><span class="affix"><input id="sim-area" inputmode="numeric" maxlength="5" placeholder="inconnue" value="${sel.area ?? ''}"><span class="suffix">m²</span></span></div>
      <p class="sim-range">Comparables : ventes · même type${r.bedMin != null ? ` · ${r.bedMin} à ${r.bedMax} chambres` : ''}${r.areaMin != null ? ` · ${nf.format(r.areaMin)} à ${nf.format(r.areaMax)} m²` : ''}.
        ${r.areaMin != null ? 'Les ventes sans surface connue ne sont pas retenues.' : ''}</p>
      <div class="sim-actions-row"><button type="button" class="btn btn-ghost" data-close="1">Annuler</button>
        <button type="button" class="btn btn-primary" data-go="1">Afficher les similaires</button></div>`;
    const inp = p.querySelector('#sim-area');
    inp.addEventListener('input', () => { inp.value = inp.value.replace(/\D/g, ''); sel.area = Number(inp.value) || null; redrawRange(); });
  };
  const redrawRange = () => {
    const beds = !NO_BEDS.includes(sel.type);
    const r = similarRange({ ...sel, bedrooms: beds ? sel.bedrooms : null });
    const el = p.querySelector('.sim-range');
    if (el) el.textContent = `Comparables : ventes · même type${r.bedMin != null ? ` · ${r.bedMin} à ${r.bedMax} chambres` : ''}${r.areaMin != null ? ` · ${nf.format(r.areaMin)} à ${nf.format(r.areaMax)} m²` : ''}.${r.areaMin != null ? ' Les ventes sans surface connue ne sont pas retenues.' : ''}`;
  };
  p.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.close) return close();
    if (b.dataset.t) { sel.type = b.dataset.t; draw(); return; }
    if (b.dataset.b) {
      const d = Number(b.dataset.b);
      sel.bedrooms = sel.bedrooms == null ? (d > 0 ? 1 : null) : sel.bedrooms + d < 0 ? null : Math.min(20, sel.bedrooms + d);
      p.querySelector('#sim-beds').textContent = sel.bedrooms == null ? '—' : sel.bedrooms;
      redrawRange(); return;
    }
    if (b.dataset.go) {
      const beds = !NO_BEDS.includes(sel.type);
      close();
      store.set({ similar: { type: sel.type, bedrooms: beds ? sel.bedrooms : null, area: sel.area }, kind: 'vente' });
    }
  });
  veil.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  draw();
  document.body.append(veil, p);
  p.querySelector('[data-go]').focus();
}

// Clics dans le bloc d'en-tête de liste (délégation : la liste est redessinée à chaque changement)
export function initMarketTools() {
  $('#results-list').addEventListener('click', (e) => {
    const b = e.target.closest('#list-tools button');
    if (!b) return;
    if (b.dataset.originView) store.set({ origin: b.dataset.originView });
    else if (b.dataset.mk === 'sim' || b.dataset.mk === 'sim-edit') openSimilarPanel();
    else if (b.dataset.mk === 'sim-off') store.set({ similar: null });
  });
}
