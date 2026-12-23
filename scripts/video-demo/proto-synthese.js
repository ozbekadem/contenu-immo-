// PROTOTYPE de la synthèse statistique (phase 3) — injecté dans l'application le temps d'une simulation vidéo.
// N'est PAS chargé par MyPinMap. Il lit les résultats réellement affichés (mêmes fonctions que la liste) et
// calcule les chiffres en direct ; il se recalcule à chaque recherche, filtre ou rayon.
import { store, computeResults } from '/js/store.js';
import { analyse } from '/js/commercial.js';

const nf = new Intl.NumberFormat('fr-BE', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('fr-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eur = (n) => `${nf.format(Math.round(n))} €`;
const keur = (n) => `${nf.format(Math.round(n / 1000))} k€`;
const pctL = (p) => `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p).toFixed(1).replace('.', ',')} %`;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const TYPES = { maison: 'Maisons', appartement: 'Appartements', studio: 'Studios', immeuble: 'Immeubles', commerce: 'Commerces', entrepot: 'Entrepôts', terrain: 'Terrains', garage: 'Garages', autre: 'Autres' };
const NO_M2 = ['terrain', 'garage'];
const word = (kind, n) => (kind === 'vente' ? (n > 1 ? 'ventes' : 'vente') : (n > 1 ? 'locations' : 'location'));

export function compute(results, kind) {
  const all = results.flatMap((r) => r.txs).filter((t) => t.kind === kind);
  const real = all.filter((t) => !t.is_demo);
  const txs = real.length ? real : all;
  const demoExcluded = real.length ? all.length - real.length : 0;
  const v = (t) => (kind === 'vente' ? t.price : t.rent);
  const asked = (t) => (kind === 'vente' ? t.asking_price : t.asking_rent);
  const vals = txs.map(v).filter((x) => x > 0);
  const withM2 = txs.filter((t) => !NO_M2.includes(t.property_type) && t.living_area > 0 && v(t) > 0);
  const m2 = withM2.map((t) => v(t) / t.living_area);
  const gaps = txs.filter((t) => asked(t) && v(t)).map((t) => (v(t) / asked(t) - 1) * 100);
  const delays = txs.map((t) => analyse(t).k.marketing).filter((d) => d != null && d >= 0);
  const reduced = txs.filter((t) => (t.price_changes || []).length).length;
  const lots = new Set(results.filter((r) => r.txs.some((t) => txs.includes(t))).map((r) => r.unit.id)).size;
  const byType = {};
  for (const t of txs) (byType[t.property_type || 'autre'] ||= []).push(t);
  const types = Object.entries(byType).sort((a, b) => b[1].length - a[1].length).map(([k, T]) => {
    const tm = T.filter((t) => !NO_M2.includes(k) && t.living_area > 0).map((t) => v(t) / t.living_area);
    return { label: TYPES[k] || k, n: T.length, med: median(T.map(v)), m2: tm.length ? median(tm) : null };
  });
  return {
    kind, n: txs.length, lots, earlier: txs.length - lots, demoOnly: !real.length && all.length > 0, demoExcluded,
    years: txs.filter((t) => t.tx_date_precision === 'annee').length,
    median: vals.length ? median(vals) : null, mean: vals.length ? mean(vals) : null,
    min: vals.length ? Math.min(...vals) : null, max: vals.length ? Math.max(...vals) : null,
    m2med: m2.length ? median(m2) : null, m2mean: m2.length ? mean(m2) : null, nm2: m2.length, noM2: txs.length - m2.length,
    gap: gaps.length ? mean(gaps) : null, ngap: gaps.length, delay: delays.length ? mean(delays) : null, delayMed: delays.length ? median(delays) : null, ndelay: delays.length,
    reduced, types,
  };
}

const kpi = (label, value, sub, cls = '') => `<div class="mk-kpi ${cls}"><span>${label}</span><b>${value ?? '—'}</b><em>${sub}</em></div>`;
function html(S, { tabs, full, mobile }) {
  const V = S.kind === 'vente';
  const k = (n, what = '') => `sur ${n} ${word(S.kind, n)}${what}`;
  const money = (x) => (x == null ? null : V ? eur(x) : `${eur(x)}`);
  const m2v = (x) => (x == null ? null : V ? `${eur(x)}/m²` : `${nf2.format(x)} €/m²`);
  const cells = [
    kpi(V ? 'Prix médian' : 'Loyer médian HC', money(S.median), k(S.n)),
    kpi(V ? 'Prix moyen' : 'Loyer moyen HC', money(S.mean), k(S.n)),
    kpi('Minimum – maximum', S.min == null ? null : V ? `${keur(S.min)} – ${keur(S.max)}` : `${eur(S.min)} – ${eur(S.max)}`, k(S.n)),
    kpi(V ? 'Prix médian au m²' : 'Loyer médian au m²', m2v(S.m2med), S.nm2 ? `${k(S.nm2, ' avec surface')}${S.m2mean ? ` · moyen ${m2v(S.m2mean)}` : ''}` : 'aucune surface connue'),
  ];
  const more = [
    kpi('Écart demandé → obtenu', S.gap == null ? null : pctL(S.gap), S.ngap ? `moyenne ${k(S.ngap, V ? ' avec prix demandé' : ' avec loyer demandé')}` : 'aucun prix demandé connu'),
    kpi(V ? 'Délai moyen de vente' : 'Délai moyen de location', S.delay == null ? null : `${Math.round(S.delay)} jours`, S.ndelay ? `${k(S.ndelay, ' avec dates')} · médian ${Math.round(S.delayMed)} j` : V ? 'mise en vente et compromis requis' : 'mise en location et bail requis'),
  ];
  const typesHtml = S.types.length > 1 ? `<div class="mk-types"><div class="mk-th">Par type de bien</div>${S.types.map((t) => `<div><span>${t.label}</span><b>${t.n}</b><span>${money(t.med)}</span><span>${t.m2 == null ? '—' : m2v(t.m2)}</span></div>`).join('')}</div>` : '';
  const notes = [
    S.earlier > 0 ? `dont ${S.earlier} ${S.earlier > 1 ? 'transactions antérieures' : 'transaction antérieure'} d’un même bien` : '',
    S.noM2 ? `${S.noM2} sans surface exclue${S.noM2 > 1 ? 's' : ''} du prix au m²` : '',
    S.years ? `${S.years} à l’année seule : exclue${S.years > 1 ? 's' : ''} des délais` : '',
    S.reduced && V ? `${S.reduced} avec baisse de prix` : '',
  ].filter(Boolean);
  const warn = S.n < 3 ? `<div class="mk-warn">Seulement ${S.n} ${word(S.kind, S.n)} : chiffres indicatifs, à interpréter avec prudence.</div>` : '';
  const demo = S.demoOnly ? '<div class="mk-demo">Calcul sur des fiches de démonstration</div>' : S.demoExcluded ? `<div class="mk-note">${S.demoExcluded} fiche(s) de démonstration exclue(s) du calcul.</div>` : '';
  return `
  <div class="mk-h"><b>Synthèse de la sélection</b>${tabs || ''}</div>
  ${demo}${warn}
  <div class="mk-grid">${cells.join('')}${full ? more.join('') : ''}</div>
  ${full ? typesHtml : ''}
  ${!full ? `<div class="mk-note">Écart demandé → obtenu : <b>${S.gap == null ? '—' : pctL(S.gap)}</b>${S.ngap ? ` (${S.ngap})` : ''} · <button type="button" class="mk-link" data-mk="more">Voir tout</button></div>`
    : `<div class="mk-note"><b>Calculée sur ${S.n} ${word(S.kind, S.n)}</b> des résultats affichés (recherche + filtres)${notes.length ? ` : ${notes.join(' · ')}` : ''}. Repères pour votre analyse, pas une estimation.${mobile ? ' <button type="button" class="mk-link" data-mk="less">Réduire</button>' : ''}</div>`}`;
}

const CSS = `
#mk-stats{margin:0 0 10px}
#mk-stats .mk-kpi b{font-size:17px}
#mk-stats .mk-link{border:0;background:none;padding:0;color:var(--ink-2);font-weight:700;text-decoration:underline;font-size:12.5px;cursor:pointer}
#mk-stats .mk-warn{font-size:12.5px;color:var(--accent-ink);background:#FFF4DC;border-radius:8px;padding:6px 9px;margin:0 0 8px}
#mk-stats .mk-demo{font-size:11.5px;font-weight:800;letter-spacing:.03em;text-transform:uppercase;color:var(--accent-ink);background:var(--accent);display:inline-block;border-radius:6px;padding:3px 7px;margin:0 0 8px}
#mk-stats .mk-types{margin-top:8px;display:grid;gap:3px;font-size:12.5px}
#mk-stats .mk-th{font-weight:700;color:var(--ink);margin-bottom:2px}
#mk-stats .mk-types>div:not(.mk-th){display:grid;grid-template-columns:1.4fr .4fr 1.2fr 1fr;gap:6px;background:var(--paper);border-radius:7px;padding:4px 8px;font-variant-numeric:tabular-nums}
#mk-stats .mk-types b{text-align:right}
#mk-stats .mk-types span:nth-child(3),#mk-stats .mk-types span:nth-child(4){text-align:right}
#mk-stats.mk-flash{animation:mkfl 1.1s ease-out}
@keyframes mkfl{0%{box-shadow:0 0 0 0 rgba(242,184,75,.95)}100%{box-shadow:0 0 0 14px rgba(242,184,75,0)}}
`;

export function install({ mkCss, ribbon }) {
  if (window.__mkStats) return;
  const st = document.createElement('style'); st.textContent = mkCss + CSS; document.head.append(st);
  if (ribbon) { const r = document.createElement('div'); r.className = 'mk-ribbon'; r.innerHTML = ribbon; document.body.append(r); }
  const list = document.querySelector('#results-list');
  const ui = { tab: null, full: matchMedia('(min-width: 900px)').matches, sig: '' };
  const render = (force) => {
    const results = computeResults();
    const kinds = ['vente', 'location'].filter((k) => results.some((r) => r.txs.some((t) => t.kind === k)));
    const old = list.querySelector('#mk-stats');
    if (!kinds.length || store.notLoaded) { old?.remove(); return; }
    const kind = store.state.kind !== 'all' ? store.state.kind : (kinds.includes(ui.tab) ? ui.tab : kinds[0]);
    const S = compute(results, kind);
    const counts = Object.fromEntries(['vente', 'location'].map((k) => [k, compute(results, k).n]));
    const tabs = store.state.kind === 'all' && kinds.length > 1
      ? `<div class="mk-seg">${['vente', 'location'].map((k) => `<button type="button" data-tab="${k}" class="${k === kind ? 'on' : ''}">${k === 'vente' ? 'Ventes' : 'Locations'} · ${counts[k]}</button>`).join('')}</div>` : '';
    const sig = JSON.stringify([S, ui.full, tabs]);
    if (old && sig === ui.sig && !force) return;
    const changed = old && ui.sig && sig !== ui.sig;
    ui.sig = sig;
    const el = old || Object.assign(document.createElement('div'), { id: 'mk-stats', className: 'mk-card mk-new' });
    el.innerHTML = html(S, { tabs, full: ui.full, mobile: !matchMedia('(min-width: 900px)').matches });
    if (!old) list.prepend(el);
    if (changed) { el.classList.remove('mk-flash'); void el.offsetWidth; el.classList.add('mk-flash'); }
  };
  list.addEventListener('click', (e) => {
    const b = e.target.closest('#mk-stats button'); if (!b) return;
    e.stopPropagation();
    if (b.dataset.tab) ui.tab = b.dataset.tab;
    if (b.dataset.mk === 'more') ui.full = true;
    if (b.dataset.mk === 'less') ui.full = false;
    render(true);
  }, true);
  // la liste est reconstruite à chaque recherche / filtre : la synthèse se replace et se recalcule
  new MutationObserver(() => { if (!list.querySelector('#mk-stats')) { ui.sig = ''; render(true); } }).observe(list, { childList: true });
  store.on(() => setTimeout(() => render(), 0));
  window.__mkStats = { render, compute: () => compute(computeResults(), store.state.kind === 'all' ? (ui.tab || 'vente') : store.state.kind), ui };
  render(true);
}
