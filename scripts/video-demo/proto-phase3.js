// PROTOTYPE de la phase 3 (révisée) — injecté dans l'application le temps d'une simulation vidéo, jamais chargé par MyPinMap.
//  · « Mes ventes » au premier plan, « Références du marché » en repère gris discret ; bascule Tout / Mes ventes / Marché
//  · Prix du marché en 3 chiffres (références du marché de la sélection uniquement)
//  · « Biens similaires » au bien du client : même type, ±1 chambre, surface ±25 %
// Le classement « marché » est simulé par une liste d'adresses fictives (la vraie version l'enregistrera dans chaque fiche).
import { store, computeResults } from '/js/store.js';

const nf = new Intl.NumberFormat('fr-BE', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('fr-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eur = (n) => `${nf.format(Math.round(n))} €`;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const TYPES = { maison: 'Maison', appartement: 'Appartement', studio: 'Studio', immeuble: 'Immeuble', commerce: 'Commerce', terrain: 'Terrain' };
const addrKey = (a) => `${a.street} ${a.number || ''}`.trim();

export function install({ mkCss, ribbon, market }) {
  if (window.__mk3) return;
  const MARKET = new Set(market);
  const isMarket = (a) => MARKET.has(addrKey(a));
  const FULL = store.addresses;
  const ui = { origin: 'all', similar: null, panel: false };
  const st = document.createElement('style');
  st.textContent = mkCss + `
  .leaflet-marker-icon.mk-market .pin-label{background:#fff;color:#56666A;box-shadow:0 0 0 1.5px #8A979A inset;font-weight:600}
  .leaflet-marker-icon.mk-market .pin-label i{background:#E6EAEA;color:#56666A}
  .leaflet-marker-icon.mk-market .pin-tail{border-top-color:#8A979A}
  .leaflet-marker-icon.mk-market{z-index:0 !important;opacity:.95}
  #results-list .ref.mk-mref{background:#FAFAF8}
  #results-list .ref.mk-mref .ref-price{color:#56666A}
  .mk-mtag{display:inline-block;font-size:11px;font-weight:700;color:#56666A;background:#fff;border:1.5px solid #8A979A;border-radius:6px;padding:0 6px;margin-left:4px}
  #mk3-top{display:grid;gap:8px;margin:0 0 10px}
  #mk3-top .mk-seg{justify-self:start}
  #mk3-top .mk-seg button{font-size:13px}
  #mk3-top .mk-seg button .dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px;vertical-align:0}
  #mk3-market{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;align-items:stretch}
  #mk3-market .mk-kpi b{font-size:16px}
  .mk3-title{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
  .mk3-title b{font-size:14px;color:var(--ink)} .mk3-title small{font-size:11.5px;color:var(--muted)}
  .mk3-sim{background:var(--ink-soft);border-radius:var(--radius-sm);padding:8px 10px;font-size:13px;display:flex;gap:8px;align-items:center;justify-content:space-between}
  .mk3-sim b{color:var(--ink)} .mk3-sim button{border:0;background:none;font-weight:700;color:var(--ink-2);text-decoration:underline;font-size:12.5px}
  #mk3-simpanel{position:fixed;z-index:3000;left:50%;top:50%;transform:translate(-50%,-50%);width:min(420px,92vw);background:var(--card);border-radius:var(--radius);box-shadow:var(--shadow);padding:16px;display:grid;gap:12px}
  #mk3-simpanel h3{margin:0;font-size:17px;color:var(--ink)} #mk3-simpanel p{margin:0;font-size:13px;color:var(--muted)}
  #mk3-veil{position:fixed;inset:0;background:rgba(20,50,58,.35);z-index:2999}
  .mk3-row{display:flex;gap:6px;flex-wrap:wrap} .mk3-line{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:14px}
  .mk3-step{display:inline-flex;align-items:center;gap:10px} .mk3-step button{width:34px;height:34px;border-radius:50%;border:1px solid var(--line);background:#fff;font-size:18px}
  .mk3-step b{min-width:22px;text-align:center;font-size:16px}
  #mk3-area{width:90px;text-align:right}
  .mk-simbtn{white-space:nowrap}
  @media (max-width:899px){#mk3-market .mk-kpi span{font-size:11px} #mk3-market .mk-kpi b{font-size:14px}}`;
  document.head.append(st);
  if (ribbon) { const r = document.createElement('div'); r.className = 'mk-ribbon'; r.innerHTML = ribbon; document.body.append(r); }

  // --- filtrage : origine (Tout / Mes ventes / Marché) et « similaires »
  const keepTx = (a, t) => {
    const m = isMarket(a);
    if (ui.origin === 'mine' && m) return false;
    if (ui.origin === 'market' && !m) return false;
    const s = ui.similar;
    if (s) {
      if (t.property_type !== s.type) return false;
      if (s.bedrooms != null && (t.bedrooms == null || Math.abs(t.bedrooms - s.bedrooms) > 1)) return false;
      if (s.area && (t.living_area == null || t.living_area < s.area * 0.75 || t.living_area > s.area * 1.25)) return false;
    }
    return true;
  };
  const view = (pred) => FULL.map((a) => ({ ...a, units: a.units.map((u) => ({ ...u, transactions: u.transactions.filter((t) => pred(a, t)) })) }));
  let tick = 0;
  // la liste et la carte de MyPinMap se recalculent quand les filtres changent : un marqueur interne suffit à les relancer
  const apply = () => { store.addresses = view(keepTx); store.setFilters({ __mk: ++tick }); setTimeout(decorate, 50); };
  // Prix du marché : références du marché de la sélection (recherche + filtres + similaires), quelle que soit la bascule
  const marketStats = () => {
    const saved = store.addresses;
    store.addresses = view((a, t) => isMarket(a) && (!ui.similar || keepSimilar(t)));
    const res = computeResults();
    store.addresses = saved;
    const kind = store.state.kind === 'location' ? 'location' : 'vente';
    const txs = res.map((r) => r.tx).filter((t) => t.kind === kind);
    const v = (t) => (kind === 'vente' ? t.price : t.rent);
    const m2 = txs.filter((t) => t.living_area > 0 && !['terrain', 'garage'].includes(t.property_type)).map((t) => v(t) / t.living_area);
    return { kind, n: txs.length, med: txs.length ? median(txs.map(v)) : null, m2: m2.length ? median(m2) : null, nm2: m2.length };
  };
  const keepSimilar = (t) => { const s = ui.similar; return t.property_type === s.type && (s.bedrooms == null || (t.bedrooms != null && Math.abs(t.bedrooms - s.bedrooms) <= 1)) && (!s.area || (t.living_area != null && t.living_area >= s.area * 0.75 && t.living_area <= s.area * 1.25)); };

  const list = document.querySelector('#results-list');
  const counts = () => {
    const saved = store.addresses;
    const c = {};
    for (const o of ['all', 'mine', 'market']) { const keep = ui.origin; ui.origin = o; store.addresses = view(keepTx); c[o] = computeResults().length; ui.origin = keep; }
    store.addresses = saved;
    return c;
  };
  const top = () => {
    const c = counts(), M = marketStats();
    const V = M.kind === 'vente';
    const s = ui.similar;
    const radius = store.state.search?.mode === 'radius';
    return `
    ${s ? `<div class="mk3-sim mk-new"><span>Similaires à <b>${TYPES[s.type]}${s.bedrooms != null ? ` · ${s.bedrooms} ch.` : ''}${s.area ? ` · ${s.area} m²` : ''}</b><br><small>même type · ${s.bedrooms != null ? `${Math.max(0, s.bedrooms - 1)} à ${s.bedrooms + 1} ch. · ` : ''}${s.area ? `${Math.round(s.area * 0.75)} à ${Math.round(s.area * 1.25)} m²` : ''}</small></span><button type="button" data-mk3="sim-off">Retirer</button></div>`
      : radius ? '<button type="button" class="btn btn-secondary mk-new mk-simbtn" data-mk3="sim" style="justify-self:start">Biens similaires au bien du client…</button>' : ''}
    <div class="mk-seg mk-new" role="radiogroup">
      <button type="button" data-origin="all" class="${ui.origin === 'all' ? 'on' : ''}">Tout · ${c.all}</button>
      <button type="button" data-origin="mine" class="${ui.origin === 'mine' ? 'on' : ''}"><span class="dot" style="background:var(--vente)"></span>Mes ventes · ${c.mine}</button>
      <button type="button" data-origin="market" class="${ui.origin === 'market' ? 'on' : ''}"><span class="dot" style="background:#fff;box-shadow:0 0 0 1.5px #8A979A inset"></span>Marché · ${c.market}</button>
    </div>
    ${M.n ? `<div class="mk-card mk-new" style="margin:0;padding:10px">
      <div class="mk3-title"><b>Prix du marché</b><small>hors mes ventes · ${s ? 'biens similaires' : 'sélection affichée'}</small></div>
      <div id="mk3-market" style="margin-top:6px">
        <div class="mk-kpi"><span>Références</span><b>${M.n}</b><em>${V ? 'ventes' : 'locations'}</em></div>
        <div class="mk-kpi"><span>${V ? 'Prix médian' : 'Loyer médian HC'}</span><b>${eur(M.med)}</b><em>&nbsp;</em></div>
        <div class="mk-kpi"><span>Médian au m²</span><b>${M.m2 == null ? '—' : V ? `${eur(M.m2)}/m²` : `${nf2.format(M.m2)} €/m²`}</b><em>${M.nm2 < M.n ? `sur ${M.nm2} avec surface` : '&nbsp;'}</em></div>
      </div></div>` : ''}`;
  };
  const render = () => {
    if (!computeResults().length && ui.origin === 'all' && !ui.similar) { list.querySelector('#mk3-top')?.remove(); return; }
    let el = list.querySelector('#mk3-top');
    if (!el) { el = document.createElement('div'); el.id = 'mk3-top'; list.prepend(el); }
    el.innerHTML = top();
  };
  // --- repères et fiches « marché »
  const decorate = () => {
    const byTitle = new Map(FULL.map((a) => [addrKey(a), a]));
    document.querySelectorAll('.leaflet-marker-icon.pin-icon').forEach((m) => {
      const a = byTitle.get(m.getAttribute('title') || '');
      m.classList.toggle('mk-market', Boolean(a && isMarket(a)));
    });
    list.querySelectorAll('.ref').forEach((c) => {
      const a = FULL.find((x) => x.id === c.dataset.address);
      const m = Boolean(a && isMarket(a));
      c.classList.toggle('mk-mref', m);
      if (m && !c.querySelector('.mk-mtag')) c.querySelector('.ref-line b')?.insertAdjacentHTML('afterend', ' <span class="mk-mtag">Marché</span>');
      const badge = c.querySelector('.ref-badge .badge, .ref-badge span');
      if (m && badge && !badge.dataset.mk) { badge.dataset.mk = 1; badge.style.filter = 'grayscale(1)'; badge.style.opacity = '.75'; }
    });
  };
  const simPanel = () => {
    const sel = { type: 'maison', bedrooms: 3, area: 130 };
    const veil = Object.assign(document.createElement('div'), { id: 'mk3-veil' });
    const p = Object.assign(document.createElement('div'), { id: 'mk3-simpanel', className: 'mk-new' });
    const draw = () => {
      p.innerHTML = `<h3>Biens similaires au bien du client</h3><p>Autour de ${store.state.search?.label || 'cette adresse'}. Indiquez ce que vous savez du bien ; le reste peut rester vide.</p>
      <div><div class="field-label" style="margin-bottom:6px">Type de bien</div><div class="mk3-row">${Object.entries(TYPES).map(([k, v]) => `<button type="button" class="chip" data-t="${k}" aria-pressed="${sel.type === k}">${v}</button>`).join('')}</div></div>
      <div class="mk3-line"><span>Chambres</span><span class="mk3-step"><button type="button" data-b="-1">−</button><b>${sel.bedrooms}</b><button type="button" data-b="1">+</button></span></div>
      <div class="mk3-line"><span>Surface habitable</span><span class="affix"><input id="mk3-area" inputmode="numeric" value="${sel.area}"><span class="suffix">m²</span></span></div>
      <p>Comparables : même type, ${sel.bedrooms - 1 >= 0 ? sel.bedrooms - 1 : 0} à ${sel.bedrooms + 1} chambres, surface de ${Math.round(sel.area * 0.75)} à ${Math.round(sel.area * 1.25)} m².</p>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn btn-ghost" data-x="1">Annuler</button><button type="button" class="btn btn-primary" data-go="1">Afficher les similaires</button></div>`;
    };
    draw();
    p.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.t) sel.type = b.dataset.t;
      if (b.dataset.b) sel.bedrooms = Math.max(0, sel.bedrooms + Number(b.dataset.b));
      if (b.dataset.x) { p.remove(); veil.remove(); return; }
      if (b.dataset.go) { sel.area = Number(p.querySelector('#mk3-area').value) || null; ui.similar = { ...sel }; store.state.kind = 'vente'; p.remove(); veil.remove(); apply(); return; }
      sel.area = Number(p.querySelector('#mk3-area').value) || sel.area;
      draw();
    });
    document.body.append(veil, p);
  };
  list.addEventListener('click', (e) => {
    const b = e.target.closest('#mk3-top button'); if (!b) return;
    e.stopPropagation();
    if (b.dataset.origin) { ui.origin = b.dataset.origin; apply(); }
    if (b.dataset.mk3 === 'sim') simPanel();
    if (b.dataset.mk3 === 'sim-off') { ui.similar = null; apply(); }
  }, true);
  new MutationObserver(() => { if (!list.querySelector('#mk3-top')) render(); decorate(); }).observe(list, { childList: true });
  new MutationObserver(() => decorate()).observe(document.querySelector('.leaflet-marker-pane'), { childList: true });
  store.on(() => setTimeout(() => { render(); decorate(); }, 0));
  window.__mk3 = { ui, apply, marketStats, simPanel, set: (o) => { Object.assign(ui, o); apply(); } };
  render(); decorate();
}
