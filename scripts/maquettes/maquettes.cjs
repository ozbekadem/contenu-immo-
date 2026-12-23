// Simulations visuelles des évolutions proposées (phase 0). N'ajoute rien à l'application :
// chaque maquette est superposée à l'application réelle (même CSS, mêmes couleurs) le temps d'une capture.
// Prérequis : Supabase LOCAL, site construit (BASEMAP=spw) servi sur http://localhost:8080,
// photos fictives copiées dans dist/demo-photos.   Usage : node scripts/maquettes/maquettes.cjs <dossier-sortie>
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = 'http://localhost:8080';
const USER = 'proprio@exemple.test', PASS = 'Essai-MyPinMap-2026';
const OUT = process.argv[2] || path.join(__dirname, 'sortie');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const B64 = (f) => `data:image/jpeg;base64,${fs.readFileSync(path.join(__dirname, '../video-demo/photos', `${f}.jpg`)).toString('base64')}`;

// ---------- Biens fictifs à Gilly (mêmes que la vidéo « galerie », complétés)
const G = { postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011' };
const REFS = [
  { a: { ...G, street: 'Rue Pirotia', number: '10', lat: 50.42612, lng: 4.49918 }, u: { property_type: 'maison', bedrooms: 3, living_area: 150, land_area: 310, garden: 1, terrace: 1, parking: 1 },
    t: { kind: 'vente', tx_date: '2025-10-14', price: 289000, asking_price: 299000, condition: 'renove', peb: 'B', notes: 'Acheteurs : jeune couple, financement validé. Vendeurs pressés (mutation).' },
    photos: [['pirotia', 'Façade'], ['cuisine-renovee', 'Cuisine'], ['sejour-clair', 'Séjour'], ['sdb-renovee', 'Salle de bains'], ['jardin', 'Jardin']] },
  { a: { ...G, street: 'Rue Ferme Blanche', number: '51', lat: 50.42455, lng: 4.49454 }, u: { property_type: 'maison', bedrooms: 3, living_area: 128, land_area: 260, garden: 1, terrace: 0, parking: 0 },
    t: { kind: 'vente', tx_date: '2025-09-18', price: 189000, asking_price: 205000, condition: 'a_renover', peb: 'F' },
    photos: [['ferme-blanche', 'Façade'], ['cuisine-a-renover', 'Cuisine'], ['sejour-ancien', 'Séjour'], ['chambre-ancienne', 'Chambre']] },
  { a: { ...G, street: 'Rue de l’Oseraie', number: '12', lat: 50.4291, lng: 4.5021 }, u: { property_type: 'maison', bedrooms: 3, living_area: 135, land_area: 420, garden: 1, terrace: 1, parking: 1 },
    t: { kind: 'vente', tx_date: '2025-06-02', price: 238000, asking_price: 249000, condition: 'bon', peb: 'D' }, photos: [['oseraie', 'Façade'], ['sejour-clair', 'Séjour']] },
  { a: { ...G, street: 'Rue du Fayt', number: '4', lat: 50.4205, lng: 4.4912 }, u: { property_type: 'maison', bedrooms: 2, living_area: 118, land_area: 180, garden: 0, terrace: 1, parking: 0 },
    t: { kind: 'vente', tx_date: '2025-03-21', price: 215000, condition: 'a_rafraichir', peb: 'E' }, photos: [['fayt', 'Façade']] },
  { a: { ...G, street: 'Rue de la Poudrière', number: '30', lat: 50.42373, lng: 4.49871 }, u: { label: 'Appartement 1er étage', property_type: 'appartement', bedrooms: 2, living_area: 84, garden: 0, terrace: 1 },
    t: { kind: 'location', tx_date: '2025-11-01', rent: 740, charges: 90, asking_rent: 760, condition: 'bon', peb: 'C' }, photos: [] },
  { a: { ...G, street: 'Rue Ferme Blanche', number: '12', lat: 50.4252, lng: 4.4967 }, u: { label: 'Appartement rez', property_type: 'appartement', bedrooms: 1, living_area: 62, garden: 0, terrace: 0 },
    t: { kind: 'location', tx_date: '2025-07-15', rent: 650, charges: 60, asking_rent: 650, condition: 'renove', peb: 'C' }, photos: [] },
  { a: { ...G, street: 'Rue de la Station', number: '8', lat: 50.4188, lng: 4.4988 }, u: { label: 'Studio', property_type: 'studio', bedrooms: 0, living_area: 38, garden: 0, terrace: 0 },
    t: { kind: 'location', tx_date: '2025-04-01', rent: 520, charges: 45, condition: 'bon', peb: 'D' }, photos: [] },
];

// ---------- Statistiques réelles des biens ci-dessus (même règle que la future synthèse : manquants exclus)
const nf = new Intl.NumberFormat('fr-BE', { maximumFractionDigits: 0 });
const eur = (n) => `${nf.format(Math.round(n))} €`;
const pct = (n) => `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(1).replace('.', ',')} %`;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
function stats(kind) {
  const T = REFS.filter((r) => r.t.kind === kind);
  const v = T.map((r) => (kind === 'vente' ? r.t.price : r.t.rent));
  const m2 = T.filter((r) => r.u.living_area).map((r) => (kind === 'vente' ? r.t.price : r.t.rent) / r.u.living_area);
  const gap = T.filter((r) => (kind === 'vente' ? r.t.asking_price : r.t.asking_rent)).map((r) => (kind === 'vente' ? r.t.price / r.t.asking_price : r.t.rent / r.t.asking_rent) - 1);
  return { n: T.length, mean: mean(v), median: median(v), min: Math.min(...v), max: Math.max(...v), m2: mean(m2), nm2: m2.length, gap: mean(gap) * 100, ngap: gap.length };
}
const SV = stats('vente'), SL = stats('location');

// ---------- Styles communs des maquettes (uniquement les variables et formes de MyPinMap)
const CSS = `
.mk-ribbon{position:fixed;right:14px;bottom:10px;z-index:99999;background:var(--ink);color:#fff;font:700 12px/1 var(--font);letter-spacing:.04em;text-transform:uppercase;padding:8px 14px;border-radius:999px;box-shadow:var(--shadow);border:2px solid var(--accent);pointer-events:none;white-space:nowrap}
.mk-ribbon i{font-style:normal;color:var(--accent)}
@media (max-width:600px){.mk-ribbon{right:auto;left:50%;transform:translateX(-50%);bottom:calc(4px + env(safe-area-inset-bottom));top:auto;font-size:9.5px;padding:5px 10px;white-space:normal;text-align:center;max-width:94vw;opacity:.95}}
.mk-new{outline:3px dashed var(--accent);outline-offset:3px;border-radius:var(--radius)}
.mk-card{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:12px;margin:0 0 10px}
.mk-h{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
.mk-h b{font-size:14px;color:var(--ink)} .mk-h small{color:var(--muted);font-size:12px}
.mk-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:6px}
.mk-kpi{background:var(--paper);border-radius:var(--radius-sm);padding:8px 10px;display:grid;gap:1px}
.mk-kpi span{font-size:12px;color:var(--muted)} .mk-kpi b{font-size:17px;font-variant-numeric:tabular-nums;color:var(--text)} .mk-kpi em{font-style:normal;font-size:11px;color:var(--muted)}
.mk-note{font-size:12px;color:var(--muted);margin-top:8px;line-height:1.35}
.mk-seg{display:inline-flex;background:var(--paper);border:1px solid var(--line);border-radius:999px;padding:3px}
.mk-seg button{border:0;background:none;border-radius:999px;padding:5px 11px;font-weight:600;font-size:13px;color:var(--muted)}
.mk-seg button.on{background:var(--card);color:var(--ink);box-shadow:0 1px 2px rgba(20,50,58,.15)}
.mk-check{position:absolute;top:10px;right:10px;width:24px;height:24px;border-radius:7px;border:2px solid var(--line-strong);background:#fff;display:grid;place-items:center;color:#fff;font-weight:800;font-size:14px}
.mk-check.on{background:var(--ink);border-color:var(--ink)}
.ref.mk-sel{border-color:var(--ink);box-shadow:0 0 0 2px var(--ink) inset}
.mk-bar{position:sticky;bottom:0;display:flex;align-items:center;justify-content:space-between;gap:10px;background:var(--ink);color:#fff;border-radius:var(--radius);padding:10px 10px 10px 16px;margin:6px 0 8px;box-shadow:var(--shadow)}
.mk-bar b{font-size:15px}
.mk-overlay{position:fixed;inset:0;z-index:5000;background:var(--paper);display:grid;grid-template-rows:auto 1fr;font-family:var(--font)}
.mk-top{display:flex;align-items:center;gap:12px;padding:12px 16px;padding-top:max(12px,env(safe-area-inset-top));background:var(--card);border-bottom:1px solid var(--line)}
.mk-top h2{margin:0;font-size:18px;color:var(--ink)} .mk-top small{color:var(--muted);font-size:13px;display:block;font-weight:500}
.mk-cmp{overflow:auto;padding:14px}
.mk-table{border-collapse:separate;border-spacing:0;min-width:100%}
.mk-table th,.mk-table td{padding:9px 12px;border-bottom:1px solid var(--line);text-align:left;font-size:14px;vertical-align:top;background:var(--card);font-variant-numeric:tabular-nums}
.mk-table th{position:sticky;left:0;z-index:2;background:var(--paper);color:var(--muted);font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.04em;width:150px}
.mk-table td{min-width:220px}
.mk-table tr.mk-price td{font-weight:800;font-size:18px}
.mk-table td.best{background:var(--ok-soft)}
.mk-ph{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:var(--radius-sm);display:block}
.mk-timeline{display:grid;gap:0;margin:6px 0 4px;border-left:2px solid var(--line-strong);padding-left:14px}
.mk-step{position:relative;padding:6px 0}
.mk-step::before{content:'';position:absolute;left:-21px;top:11px;width:12px;height:12px;border-radius:50%;background:#fff;border:2px solid var(--ink-2)}
.mk-step.done::before{background:var(--ink-2)} .mk-step.key::before{background:var(--accent);border-color:var(--accent-ink)}
.mk-step b{display:block;font-size:14px} .mk-step span{font-size:13px;color:var(--muted)}
.mk-delay{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}
.mk-pill{background:var(--ink-soft);color:var(--ink);font-weight:700;font-size:13px;padding:6px 10px;border-radius:999px}
.mk-pill.acc{background:var(--accent);color:var(--accent-ink)}
.mk-form{display:grid;gap:12px}
.mk-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.mk-more{display:flex;align-items:center;justify-content:space-between;border:1px dashed var(--line-strong);border-radius:var(--radius-sm);padding:12px 14px;color:var(--ink);font-weight:600;font-size:15px;background:var(--card)}
.mk-more small{color:var(--muted);font-weight:500;font-size:13px}
.mk-pres{display:inline-flex;align-items:center;gap:6px;background:var(--ink);color:#fff;font-weight:700;font-size:12px;padding:6px 10px;border-radius:999px;white-space:nowrap}
.mk-pres i{width:8px;height:8px;border-radius:50%;background:var(--accent);display:inline-block}
.mk-zone{position:absolute;border-radius:50%;background:rgba(242,184,75,.28);border:2px solid var(--accent);z-index:650;pointer-events:none}
.mk-switch{width:44px;height:26px;border-radius:999px;background:var(--line-strong);position:relative;flex:none}
.mk-switch::after{content:'';position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.2)}
.mk-switch.on{background:var(--ink)} .mk-switch.on::after{left:21px}
.mk-opt{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid var(--line);font-size:15px}
.mk-opt small{display:block;color:var(--muted);font-size:13px}
.mk-ok{color:var(--ok);font-weight:700}
.mk-float{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(84px + var(--safe-b));z-index:800;display:inline-flex;background:var(--ink);border-radius:999px;padding:4px;box-shadow:var(--shadow)}
.mk-float button{border:0;background:none;color:#fff;font-weight:700;font-size:14px;padding:9px 16px;border-radius:999px}
.mk-float button.on{background:var(--accent);color:var(--accent-ink)}
.mk-split{display:flex;gap:3px;margin-top:2px}
`;

async function setup(page, mobile) {
  await page.goto(BASE);
  if (await page.isVisible('#login')) {
    await page.fill('input[name=email]', USER);
    await page.fill('input[name=password]', PASS);
    await page.click('#login-form button[type=submit]');
  }
  await page.waitForSelector('#results-list .ref, #results-list .empty', { state: 'attached', timeout: 30000 });
  await page.addStyleTag({ content: CSS });
}
const ribbon = (page, text) => page.evaluate((t) => {
  document.querySelector('.mk-ribbon')?.remove();
  const d = Object.assign(document.createElement('div'), { className: 'mk-ribbon' });
  d.innerHTML = `<i>Maquette</i> · ${t} · données fictives`; document.body.append(d);
}, text);
async function shot(page, name, text) {
  await ribbon(page, text);
  await wait(500);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log('  ✔', name);
}
async function searchGilly(page) {
  await page.fill('#search-input', 'Gilly');
  await page.waitForSelector('#suggestions .sugg-tag.localite');
  await page.click('#suggestions .sugg:has(.sugg-tag.localite)');
  await wait(1200);
  await page.waitForFunction(() => [...document.querySelectorAll('.leaflet-tile')].filter((t) => t.complete).length > 4, null, { timeout: 15000 }).catch(() => {});
  await wait(1200);
}
const setKind = (page, k) => page.click(`[data-kind=${k}]`).then(() => wait(1500));
const openList = async (page) => { if ((await page.getAttribute('#results', 'data-state')) === 'peek') { await page.click('#results-head'); await wait(500); } };
const listFull = async (page) => { await page.evaluate(() => document.querySelector('#results').setAttribute('data-state', 'full')); await wait(400); };
const panMap = async (page, dx, dy) => { const b = await page.locator('#map').boundingBox(); const x = b.x + b.width * 0.3, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y + dy, { steps: 12 }); await page.mouse.up(); await wait(1800);
  await page.evaluate(() => { for (const e of [document.scrollingElement, document.body, ...document.querySelectorAll('.app, .workspace, .map-wrap')]) e.scrollTop = 0; }); };
const openRef = async (page, street) => { await page.click(`#results-list .ref:has-text("${street}")`); await page.waitForSelector('#sheet:not([hidden]) .detail-price'); await wait(1500); };
const reset = (page, mobile) => setup(page, mobile);

// ================================================================ maquettes
const statsCard = (compact) => `
<div class="mk-card mk-new" id="mk-stats">
  <div class="mk-h"><b>Synthèse de la sélection</b><div class="mk-seg"><button class="on">Ventes · ${SV.n}</button><button>Locations · ${SL.n}</button></div></div>
  <div class="mk-grid">
    <div class="mk-kpi"><span>Prix médian</span><b>${eur(SV.median)}</b><em>sur ${SV.n} ventes</em></div>
    <div class="mk-kpi"><span>Prix moyen</span><b>${eur(SV.mean)}</b><em>sur ${SV.n} ventes</em></div>
    <div class="mk-kpi"><span>Minimum – maximum</span><b>${nf.format(SV.min / 1000)} – ${nf.format(SV.max / 1000)} k€</b><em>sur ${SV.n} ventes</em></div>
    <div class="mk-kpi"><span>Prix moyen au m²</span><b>${eur(SV.m2)}/m²</b><em>sur ${SV.nm2} ventes avec surface</em></div>
    ${compact ? '' : `<div class="mk-kpi"><span>Écart demandé → obtenu</span><b>${pct(SV.gap)}</b><em>sur ${SV.ngap} ventes avec prix demandé</em></div>
    <div class="mk-kpi"><span>Délai moyen de vente</span><b>74 jours</b><em>sur 2 ventes avec dates</em></div>`}
  </div>
  ${compact ? `<div class="mk-note">Écart demandé → obtenu : <b>${pct(SV.gap)}</b> (${SV.ngap} ventes) · <a style="color:var(--ink-2);font-weight:600">Voir tout</a></div>` :
  '<div class="mk-note">Calculée sur les résultats affichés (recherche + filtres). Les informations manquantes sont exclues ; les données de démonstration ne sont jamais mélangées aux vraies.</div>'}
</div>`;
const statsLoc = `
<div class="mk-card mk-new">
  <div class="mk-h"><b>Synthèse de la sélection</b><div class="mk-seg"><button>Ventes · ${SV.n}</button><button class="on">Locations · ${SL.n}</button></div></div>
  <div class="mk-grid">
    <div class="mk-kpi"><span>Loyer moyen HC</span><b>${eur(SL.mean)}</b><em>sur ${SL.n} locations</em></div>
    <div class="mk-kpi"><span>Loyer médian HC</span><b>${eur(SL.median)}</b><em>sur ${SL.n} locations</em></div>
    <div class="mk-kpi"><span>Minimum – maximum</span><b>${eur(SL.min)} – ${eur(SL.max)}</b><em>hors charges</em></div>
    <div class="mk-kpi"><span>Loyer moyen au m²</span><b>${SL.m2.toFixed(2).replace('.', ',')} €/m²</b><em>sur ${SL.nm2} locations avec surface</em></div>
    <div class="mk-kpi"><span>Écart demandé → obtenu</span><b>${pct(SL.gap)}</b><em>sur ${SL.ngap} locations</em></div>
    <div class="mk-kpi"><span>Délai moyen de location</span><b>19 jours</b><em>sur 1 location avec dates</em></div>
  </div>
</div>`;

const CMP = [REFS[0], REFS[1], REFS[2]];
const fmtDate = (d) => d.split('-').reverse().join('/');
const COND = { neuf: 'Neuf', renove: 'Rénové', bon: 'Bon état', a_rafraichir: 'À rafraîchir', a_renover: 'À rénover' };
const yn = (v) => (v === 1 ? 'Oui' : v === 0 ? 'Non' : 'Inconnu');
const DIST = ['220 m', '480 m', '650 m'];
function cmpTable() {
  const best = Math.min(...CMP.map((r) => r.t.price / r.u.living_area));
  const row = (label, f, cls = '') => `<tr class="${cls}"><th>${label}</th>${CMP.map((r, i) => f(r, i)).join('')}</tr>`;
  return `<table class="mk-table">
  ${row('', (r) => `<td><img class="mk-ph" src="${B64(r.photos[0][0])}"><div style="margin-top:8px"><span class="badge badge-vente"><span class="tri">V</span>Vendu</span></div></td>`)}
  ${row('Adresse', (r, i) => `<td><b>${r.a.street} ${r.a.number}</b><br><span style="color:var(--muted)">6060 Gilly · ${DIST[i]}</span></td>`)}
  ${row('Prix obtenu', (r) => `<td>${eur(r.t.price)}</td>`, 'mk-price')}
  ${row('Prix demandé', (r) => `<td>${r.t.asking_price ? `${eur(r.t.asking_price)} <span style="color:var(--muted)">(${pct((r.t.price / r.t.asking_price - 1) * 100)})</span>` : 'Inconnu'}</td>`)}
  ${row('Date', (r) => `<td>${fmtDate(r.t.tx_date)}</td>`)}
  ${row('Surface habitable', (r) => `<td>${r.u.living_area} m²</td>`)}
  ${row('Prix au m²', (r) => { const v = r.t.price / r.u.living_area; return `<td class="${v === best ? 'best' : ''}"><b>${eur(v)}/m²</b>${v === best ? ' <span class="mk-ok">· le plus bas</span>' : ''}</td>`; })}
  ${row('Chambres', (r) => `<td>${r.u.bedrooms}</td>`)}
  ${row('Jardin · terrasse · garage', (r) => `<td>${yn(r.u.garden)} · ${yn(r.u.terrace)} · ${yn(r.u.parking)}</td>`)}
  ${row('État général', (r) => `<td>${COND[r.t.condition]}</td>`)}
  ${row('PEB', (r) => `<td><b>${r.t.peb}</b></td>`)}
  </table>`;
}

async function maquettesOrdinateur(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'fr-BE', timezoneId: 'Europe/Brussels' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await setup(page);

  // 1. Statistiques
  await searchGilly(page); await setKind(page, 'vente');
  await page.evaluate((h) => document.querySelector('#results-list').insertAdjacentHTML('afterbegin', h), statsCard(false));
  await shot(page, 'D1-statistiques-ordinateur', 'Synthèse statistique');

  // 2. Comparaison : sélection puis écran côte à côte
  await page.evaluate(() => {
    document.querySelector('#mk-stats')?.remove();
    document.querySelectorAll('#results-list .ref').forEach((r, i) => {
      r.style.position = 'relative'; r.style.paddingRight = '44px';
      const on = /Pirotia|Ferme Blanche|Oseraie/.test(r.textContent);
      r.classList.toggle('mk-sel', on); r.insertAdjacentHTML('beforeend', `<span class="mk-check ${on ? 'on' : ''}">${on ? '✓' : ''}</span>`);
    });
    document.querySelector('#results-list').insertAdjacentHTML('afterbegin', '<div class="mk-bar mk-new"><b>3 biens sélectionnés</b><span style="display:flex;gap:6px"><button class="btn btn-ghost" style="color:#fff">Annuler</button><button class="btn btn-accent">Comparer</button></span></div>');
    document.querySelector('#results-head')?.insertAdjacentHTML('beforeend', '<button class="btn btn-secondary mk-new" style="position:absolute;right:12px;top:12px;min-height:36px;padding:0 12px;font-size:14px">☐ Sélectionner</button>');
  });
  await shot(page, 'D2a-selection-comparaison-ordinateur', 'Sélection pour comparaison');
  await page.evaluate((t) => document.body.insertAdjacentHTML('beforeend', `<div class="mk-overlay"><div class="mk-top"><button class="icon-btn" aria-label="Retour">‹</button><div><h2>Comparer 3 biens</h2><small>Ventes à Gilly · distances depuis Rue de la Poudrière 30</small></div>
    <span style="margin-left:auto;display:flex;gap:8px"><button class="btn btn-secondary">＋ Ajouter un bien</button><button class="btn btn-primary">Créer un rapport PDF</button></span></div><div class="mk-cmp">${t}</div></div>`), cmpTable());
  await shot(page, 'D2b-comparaison-ordinateur', 'Comparaison côte à côte');

  // 3. Commercialisation dans la fiche + encodage rapide
  await setup(page); await searchGilly(page); await setKind(page, 'vente');
  await openRef(page, 'Pirotia');
  await page.evaluate(() => {
    const at = document.querySelector('#sheet-body .detail-address') || document.querySelector('#sheet-body .detail-sub');
    at.insertAdjacentHTML('afterend', `<div class="mk-new" style="padding:4px 2px;margin-top:10px"><h3 class="section-title" style="margin-top:4px">Commercialisation</h3>
      <div class="mk-delay"><span class="mk-pill acc">Vendu en 98 jours</span><span class="mk-pill">2 baisses de prix</span><span class="mk-pill">−9,1 % depuis le prix initial</span></div>
      <div class="mk-timeline">
        <div class="mk-step done"><b>Mise en vente · 318 000 €</b><span>08/07/2025</span></div>
        <div class="mk-step done"><b>Nouveau prix · 309 000 €</b><span>12/08/2025 · −2,8 %</span></div>
        <div class="mk-step done"><b>Nouveau prix · 299 000 €</b><span>02/09/2025 · −3,2 %</span></div>
        <div class="mk-step key"><b>Compromis · 289 000 €</b><span>14/10/2025 · prix obtenu</span></div>
        <div class="mk-step"><b>Acte authentique</b><span>16/01/2026</span></div>
      </div></div>`);
    const f = document.querySelector('#sheet-body .facts');
    if (f) f.insertAdjacentHTML('beforebegin', '<h3 class="section-title mk-new" style="display:flex;gap:8px;align-items:center">Caractéristiques au moment de la vente <span class="mk-pill" style="font-size:11px;padding:3px 8px;text-transform:none;letter-spacing:0">figées à cette date</span></h3>');
  });
  await shot(page, 'D3a-commercialisation-fiche-ordinateur', 'Historique de commercialisation');

  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', `<div class="drawer"><div class="drawer-panel" style="width:min(560px,100%)">
    <div style="display:flex;align-items:center;justify-content:space-between"><h2 style="margin:0;color:var(--ink);font-size:20px">Encodage rapide</h2><button class="icon-btn">✕</button></div>
    <div class="card mk-form">
      <div class="field"><span class="field-label">Adresse</span><input value="Rue des Bruyères 7, 6060 Gilly"><span class="field-hint">✓ Trouvée dans le registre ICAR · repère placé</span></div>
      <div class="kind-toggle"><button class="btn" style="background:var(--ink);color:#fff">Vente</button><button class="btn btn-secondary">Location</button></div>
      <div class="mk-row"><div class="field"><span class="field-label">Date du compromis</span><input value="19/12/2026"></div><div class="field"><span class="field-label">Prix obtenu</span><span class="affix"><input value="246 000"><span class="suffix">€</span></span></div></div>
      <div class="mk-row"><div class="field"><span class="field-label">Type de bien</span><select><option>Maison</option></select></div><div class="field"><span class="field-label">Chambres <span class="opt">(facultatif)</span></span><input value="3"></div></div>
      <div class="mk-row"><div class="field"><span class="field-label">Surface habitable <span class="opt">(facultatif)</span></span><span class="affix"><input value="140"><span class="suffix">m²</span></span></div><div class="field"><span class="field-label">Prix demandé <span class="opt">(facultatif)</span></span><span class="affix"><input value="259 000"><span class="suffix">€</span></span></div></div>
    </div>
    <div class="card" style="gap:10px"><div class="mk-h" style="margin:0"><b>Commercialisation <span style="font-weight:400;color:var(--muted)">(facultatif)</span></b><small>ouvert</small></div>
      <div class="mk-row"><div class="field"><span class="field-label">Mise en vente</span><input value="03/10/2026"></div><div class="field"><span class="field-label">Prix initial demandé</span><span class="affix"><input value="269 000"><span class="suffix">€</span></span></div></div>
      <div class="field"><span class="field-label">Changements de prix</span><div class="info-banner" style="grid-template-columns:1fr auto;align-items:center"><span>14/11/2026 → <b>259 000 €</b></span><button class="link-btn">Retirer</button></div><button class="btn btn-secondary" style="justify-self:start">＋ Ajouter un changement de prix</button></div>
      <div class="mk-row"><div class="field"><span class="field-label">Acte authentique</span><input placeholder="jj/mm/aaaa"></div><div class="field"><span class="field-label">Délai calculé</span><input value="77 jours (mise en vente → compromis)" disabled></div></div>
    </div>
    <div class="mk-more">Caractéristiques, état, PEB <small>facultatif ›</small></div>
    <div class="mk-more">Photos et notes <small>facultatif ›</small></div>
    <button class="btn btn-primary btn-block">Enregistrer</button>
  </div></div>`));
  await shot(page, 'D3b-encodage-rapide-ordinateur', 'Encodage rapide en un écran');

  // 4. Mode présentation client
  await setup(page); await searchGilly(page); await setKind(page, 'vente');
  await openRef(page, 'Pirotia');
  await panMap(page, -60, -260);
  await presentation(page);
  await shot(page, 'D4-presentation-client-ordinateur', 'Mode présentation client');

  // 5. Ergonomie : barre d'outils compacte, bouton comparer, regroupement Ventes/Locations
  await setup(page); await searchGilly(page);
  await panMap(page, 0, -200);
  await ergonomie(page, false);
  await shot(page, 'D5-ergonomie-ordinateur', 'Ergonomie : barre compacte et bouton comparer');

  // 6. Fiabilité : réglages
  await setup(page);
  await page.click('#settings-btn'); await wait(600);
  await fiabilite(page);
  await shot(page, 'D6-fiabilite-reglages-ordinateur', 'Sauvegarde automatique et hors connexion');

  // Carte pour le rapport : repères numérotés
  await setup(page); await searchGilly(page); await setKind(page, 'vente');
  await page.click('#fit-btn').catch(() => {}); await wait(1500);
  if (await page.locator('.pin-cluster').count()) { await page.locator('.pin-cluster').first().click(); await wait(1800); }
  await page.waitForFunction(() => [...document.querySelectorAll('.leaflet-tile')].filter((t) => t.complete).length > 6, null, { timeout: 15000 }).catch(() => {});
  await wait(2500);
  const mapBox = await page.locator('#map').boundingBox();
  await page.evaluate(() => { document.querySelectorAll('.pin-label').forEach((l) => { const s = l.closest('.pin-icon'); if (s) s.style.filter = 'grayscale(1) contrast(1.3)'; }); document.querySelector('#fab-add')?.remove(); document.querySelector('.map-tools')?.remove(); });
  await page.screenshot({ path: path.join(OUT, '_carte-rapport.png'), clip: { x: mapBox.x + 60, y: mapBox.y + 60, width: Math.min(900, mapBox.width - 120), height: 480 } });
  await ctx.close();
}

async function presentation(page) {
  await page.evaluate(() => {
    const body = document.querySelector('#sheet-body');
    body.querySelectorAll('.detail-actions, [data-act=notes], .notes-box, [data-act=edit], [data-act=archive]').forEach((e) => e.remove());
    body.querySelectorAll('.section-title').forEach((h) => { if (/Notes/.test(h.textContent)) h.remove(); });
    const ad = body.querySelector('.detail-address');
    if (ad) ad.innerHTML = 'Rue Pirotia, 6060 Gilly <span class="mk-pill" style="font-size:11px;padding:3px 8px">adresse exacte masquée</span>';
    const thumbs = body.querySelectorAll('.gal-thumb'); if (thumbs.length > 3) thumbs[thumbs.length - 1].remove();
    const cnt = body.querySelector('.gal-count'); if (cnt) cnt.lastChild.textContent = ' 4 photos';
    // Repère précis remplacé par une zone approximative
    const wrap = document.querySelector('.map-wrap'), w = wrap.getBoundingClientRect();
    document.querySelectorAll('.leaflet-marker-icon').forEach((pin) => {
      const p = pin.getBoundingClientRect(); if (!p.width) return;
      pin.style.visibility = 'hidden';
      const sel = pin.classList.contains('selected');
      const z = Object.assign(document.createElement('div'), { className: 'mk-zone' });
      const r = sel ? 60 : 42;
      Object.assign(z.style, { left: `${p.left - w.left + p.width / 2 - r}px`, top: `${p.top - w.top + p.height - r}px`, width: `${2 * r}px`, height: `${2 * r}px`, opacity: sel ? 1 : .55 });
      wrap.append(z);
    });
    document.querySelectorAll('#add-btn, #fab-add').forEach((e) => (e.style.display = 'none'));
    const set = document.querySelector('#settings-btn');
    set.insertAdjacentHTML('beforebegin', '<span class="mk-pres mk-new"><i></i>Présentation client</span>');
    document.querySelector('.ref-meta .tag-more')?.remove();
    body.insertAdjacentHTML('beforeend', '<div class="info-banner mk-new" style="margin-top:14px">Mode présentation : notes, commandes de modification, numéros et photos marquées « privées » sont masqués. Pour revenir au mode professionnel : appui long sur le badge, puis code à 4 chiffres.</div>');
  });
}

async function ergonomie(page, mobile) {
  await page.evaluate((mobile) => {
    const tb = document.querySelector('.toolbar');
    const more = document.querySelector('#more-filters-btn');
    if (more) { more.innerHTML = 'Filtres <span class="chip-count" style="margin-left:4px">2</span>'; more.classList.add('mk-new'); }
    if (mobile) {
      tb.style.flexWrap = 'nowrap'; tb.style.gap = '6px';
      tb.querySelectorAll('.seg button').forEach((b) => { b.style.padding = '6px 9px'; b.style.fontSize = '14px'; });
      if (more) { more.innerHTML = 'Filtres <span class="chip-count" style="margin-left:4px">2</span>'; more.style.padding = '0 10px'; }
      tb.insertAdjacentHTML('beforeend', '<button class="chip mk-new" aria-label="Comparer" style="padding:0 10px">⇄</button>');
      document.querySelector('#results').setAttribute('data-state', 'peek');
    } else tb.insertAdjacentHTML('beforeend', '<button class="chip mk-new" style="margin-left:auto">⇄ Comparer</button>');
    if (mobile) {
      const s = document.querySelector('.search input'); s.style.minHeight = '40px'; s.style.height = '40px';
      document.querySelector('.topbar').style.paddingBottom = '6px'; document.querySelector('.topbar').classList.add('mk-new');
      const ctxEl = document.querySelector('#context'); if (ctxEl) ctxEl.style.display = 'none';
      document.querySelector('#active-filters')?.style.setProperty('display', 'none');
      document.querySelector('.map-wrap').insertAdjacentHTML('beforeend', '<div class="mk-float mk-new"><button class="on">Carte</button><button>Liste · 4</button></div>');
      document.querySelector('#fab-add').style.bottom = 'calc(140px + var(--safe-b))';
    }
    // Regroupement : chaque groupe indique la part de ventes et de locations
    document.querySelectorAll('.pin-cluster .pin-label').forEach((l) => {
      const n = Number(l.querySelector('i')?.textContent || 0);
      l.insertAdjacentHTML('beforeend', `<span class="mk-split"><span class="tri" style="background:var(--vente);color:#fff;font-size:10px;padding:0 4px;border-radius:4px">V ${Math.ceil(n * 0.6)}</span><span class="tri" style="background:var(--location);color:#fff;font-size:10px;padding:0 4px;border-radius:4px">L ${Math.floor(n * 0.4)}</span></span>`);
    });
  }, mobile);
}

async function fiabilite(page) {
  await page.evaluate(() => {
    const panel = document.querySelector('#settings .drawer-panel') || document.querySelector('#settings');
    const first = panel.querySelector('.card');
    first.insertAdjacentHTML('beforebegin', `
    <div class="card mk-new" style="gap:6px"><div class="mk-h" style="margin:0"><b style="font-size:16px">Sauvegarde automatique</b><span class="mk-switch on"></span></div>
      <div class="mk-opt"><span>Fréquence<small>à l’ouverture de MyPinMap sur cet ordinateur</small></span><b>Chaque semaine</b></div>
      <div class="mk-opt"><span>Dossier<small>synchronisé hors de Supabase</small></span><b>OneDrive › MyPinMap</b></div>
      <div class="mk-opt" style="border:0"><span>Dernière sauvegarde<small>5 dernières conservées</small></span><span class="mk-ok">✓ lun. 21/12/2026 · 5,4 Mo</span></div>
      <button class="btn btn-secondary">Restaurer depuis une sauvegarde…</button></div>
    <div class="card mk-new" style="gap:6px"><div class="mk-h" style="margin:0"><b style="font-size:16px">Consultation hors connexion</b><span class="mk-switch on"></span></div>
      <div class="mk-opt"><span>Références gardées sur cet appareil<small>chiffrées, ouvertes avec votre code</small></span><b>Gilly, Charleroi · 128</b></div>
      <div class="mk-opt" style="border:0"><span>Photos principales incluses<small>les galeries complètes restent en ligne</small></span><span class="mk-switch on"></span></div></div>
    <div class="info-banner mk-new" style="grid-template-columns:auto 1fr;align-items:center"><b class="mk-pill acc">Base réelle</b><span>Aucune donnée de démonstration. Les données fictives ne s’affichent que dans l’espace de démonstration séparé.</span></div>`);
  });
}

// ================================================================ smartphone
async function maquettesSmartphone(browser) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'fr-BE', timezoneId: 'Europe/Brussels' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await setup(page, true);

  // 1. Statistiques (liste à mi-hauteur)
  await searchGilly(page); await setKind(page, 'vente');
  await listFull(page);
  await page.evaluate((h) => document.querySelector('#results-list').insertAdjacentHTML('afterbegin', h), statsCard(true));
  await shot(page, 'M1a-statistiques-ventes-smartphone', 'Synthèse : ventes');
  await setKind(page, 'location'); await listFull(page);
  await page.evaluate((h) => { document.querySelector('#mk-stats')?.remove(); document.querySelector('#results-list').insertAdjacentHTML('afterbegin', h); }, statsLoc);
  await shot(page, 'M1b-statistiques-locations-smartphone', 'Synthèse : locations');

  // 2. Comparaison
  await setKind(page, 'vente'); await listFull(page);
  await page.evaluate(() => {
    document.querySelectorAll('.mk-card').forEach((e) => e.remove());
    document.querySelectorAll('#results-list .ref').forEach((r) => {
      r.style.position = 'relative'; r.style.paddingRight = '44px';
      const on = /Pirotia|Ferme Blanche|Oseraie/.test(r.textContent);
      r.classList.toggle('mk-sel', on); r.insertAdjacentHTML('beforeend', `<span class="mk-check ${on ? 'on' : ''}">${on ? '✓' : ''}</span>`);
    });
    document.querySelector('#results-list').insertAdjacentHTML('beforeend', '<div class="mk-bar mk-new"><b>3 sélectionnés</b><button class="btn btn-accent">Comparer</button></div>');
  });
  await shot(page, 'M2a-selection-comparaison-smartphone', 'Sélection pour comparaison');
  await page.evaluate((t) => document.body.insertAdjacentHTML('beforeend', `<div class="mk-overlay"><div class="mk-top"><button class="icon-btn">‹</button><div><h2>Comparer 3 biens</h2><small>Glissez pour voir les autres →</small></div></div><div class="mk-cmp" style="padding:10px 0 60px 0">${t}</div></div>`), cmpTable());
  await page.addStyleTag({ content: '.mk-table th{width:96px;min-width:96px;font-size:10.5px;padding:8px}.mk-table td{min-width:168px;font-size:13px;padding:8px}.mk-table tr.mk-price td{font-size:16px}' });
  await shot(page, 'M2b-comparaison-smartphone', 'Comparaison côte à côte');

  // 3. Commercialisation dans la fiche (fiche agrandie)
  await setup(page, true); await searchGilly(page); await setKind(page, 'vente');
  await openList(page); await openRef(page, 'Pirotia');
  await page.evaluate(() => {
    document.querySelector('#sheet').classList.add('expanded');
    const body = document.querySelector('#sheet-body');
    body.querySelector('#detail-gallery')?.remove(); body.querySelector('.gal')?.remove();
    const at = body.querySelector('.detail-address') || body.querySelector('.detail-sub');
    at.insertAdjacentHTML('afterend', `<div class="mk-new" style="padding:4px 2px;margin-top:10px"><h3 class="section-title" style="margin-top:4px">Commercialisation</h3>
      <div class="mk-delay"><span class="mk-pill acc">Vendu en 98 jours</span><span class="mk-pill">−9,1 % depuis 318 000 €</span></div>
      <div class="mk-timeline">
        <div class="mk-step done"><b>Mise en vente · 318 000 €</b><span>08/07/2025</span></div>
        <div class="mk-step done"><b>Nouveau prix · 309 000 €</b><span>12/08/2025</span></div>
        <div class="mk-step done"><b>Nouveau prix · 299 000 €</b><span>02/09/2025</span></div>
        <div class="mk-step key"><b>Compromis · 289 000 €</b><span>14/10/2025</span></div>
        <div class="mk-step"><b>Acte authentique</b><span>16/01/2026</span></div>
      </div></div>
      <h3 class="section-title mk-new">Caractéristiques au moment de la vente</h3>`);
  });
  await shot(page, 'M3a-commercialisation-smartphone', 'Historique de commercialisation');

  // Encodage rapide (plein écran)
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', `<div class="mk-overlay"><div class="mk-top"><button class="icon-btn">✕</button><div><h2>Encodage rapide</h2><small>Les détails facultatifs s’ajoutent plus tard</small></div></div>
    <div style="overflow:auto;padding:14px 14px 80px" class="mk-form">
      <div class="field"><span class="field-label">Adresse</span><input value="Rue des Bruyères 7, Gilly"><span class="field-hint">✓ Trouvée dans le registre ICAR</span></div>
      <div class="kind-toggle"><button class="btn" style="background:var(--ink);color:#fff">Vente</button><button class="btn btn-secondary">Location</button></div>
      <div class="mk-row"><div class="field"><span class="field-label">Date</span><input value="19/12/2026"></div><div class="field"><span class="field-label">Prix obtenu</span><span class="affix"><input value="246 000"><span class="suffix">€</span></span></div></div>
      <div class="mk-row"><div class="field"><span class="field-label">Type</span><select><option>Maison</option></select></div><div class="field"><span class="field-label">Chambres</span><input value="3"></div></div>
      <div class="field"><span class="field-label">Surface habitable <span class="opt">(facultatif)</span></span><span class="affix"><input value="140"><span class="suffix">m²</span></span></div>
      <div class="mk-more">Commercialisation <small>mise en vente, prix, compromis, acte ›</small></div>
      <div class="mk-more">Caractéristiques, état, PEB <small>›</small></div>
      <div class="mk-more">Photos et notes <small>›</small></div>
      <button class="btn btn-primary btn-block">Enregistrer</button>
    </div></div>`));
  await shot(page, 'M3b-encodage-rapide-smartphone', 'Encodage rapide en un écran');

  // 4. Présentation client
  await setup(page, true); await searchGilly(page); await setKind(page, 'vente');
  await openList(page); await openRef(page, 'Pirotia');
  await page.click('#results-head').catch(() => {});
  await presentation(page);
  await shot(page, 'M4-presentation-client-smartphone', 'Mode présentation client');

  // 5. Ergonomie : avant / après
  await setup(page, true); await searchGilly(page);
  await page.screenshot({ path: path.join(OUT, '_M5-avant.png') });
  await ergonomie(page, true);
  await shot(page, 'M5-ergonomie-smartphone', 'Ergonomie : barre compacte, bascule carte/liste');

  // 6. Fiabilité
  await setup(page, true);
  await page.click('#settings-btn'); await wait(600);
  await fiabilite(page);
  await shot(page, 'M6-fiabilite-reglages-smartphone', 'Sauvegarde automatique et hors connexion');
  await ctx.close();
}

// ================================================================ rapport PDF (identité IMMO VISION : jaune, noir, blanc)
function rapportHtml(carte) {
  const Y = '#FFD200', K = '#111111';
  const comps = CMP.concat([REFS[3]]);
  const card = (r, i) => `<div class="c"><div class="n">${i + 1}</div><img src="${B64(r.photos[0][0])}"><div><b>${r.a.street} ${r.a.number}, 6060 Gilly</b>
    <div class="p">${eur(r.t.price)}</div><div class="s">Vendu le ${fmtDate(r.t.tx_date)} · ${r.u.living_area} m² · <b>${eur(r.t.price / r.u.living_area)}/m²</b></div>
    <div class="s">${r.u.bedrooms} ch. · jardin ${yn(r.u.garden).toLowerCase()} · ${COND[r.t.condition].toLowerCase()} · PEB ${r.t.peb}</div></div></div>`;
  const sv = { n: 4, mean: mean(comps.map((r) => r.t.price)), median: median(comps.map((r) => r.t.price)), m2: mean(comps.map((r) => r.t.price / r.u.living_area)) };
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><style>
  @page{size:A4;margin:0} *{box-sizing:border-box} body{margin:0;font-family:'Inter',Arial,sans-serif;color:${K};-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .pg{width:210mm;height:297mm;padding:16mm 15mm;position:relative;page-break-after:always;overflow:hidden;background:#fff}
  .hd{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid ${Y};padding-bottom:8px;margin-bottom:12px}
  .logo{background:${K};color:${Y};font-weight:900;letter-spacing:.08em;padding:8px 14px;font-size:16px;border-radius:4px}
  .logo small{display:block;color:#fff;font-weight:500;font-size:8px;letter-spacing:.12em}
  .ph{font-size:9px;color:#666;text-align:right}
  h1{font-size:28px;margin:6mm 0 2mm;line-height:1.1} h2{font-size:14px;margin:7mm 0 3mm;text-transform:uppercase;letter-spacing:.06em;border-left:5px solid ${Y};padding-left:8px}
  .sub{color:#444;font-size:12px}
  .subject{display:grid;grid-template-columns:1fr 1fr;gap:3mm;margin-top:4mm}
  .k{background:#F4F4F4;border-radius:4px;padding:3mm 4mm;font-size:11px} .k b{display:block;font-size:14px;margin-top:1mm}
  .map{width:100%;border:1px solid #ddd;border-radius:4px;display:block}
  .c{display:grid;grid-template-columns:8mm 42mm 1fr;gap:4mm;align-items:center;border-bottom:1px solid #e5e5e5;padding:3mm 0;font-size:11px}
  .c img{width:42mm;height:28mm;object-fit:cover;border-radius:3px} .n{width:8mm;height:8mm;border-radius:50%;background:${Y};display:grid;place-items:center;font-weight:900}
  .p{font-size:17px;font-weight:900;margin:1mm 0} .s{color:#444}
  table{width:100%;border-collapse:collapse;font-size:10.5px} th{background:${K};color:#fff;text-align:left;padding:2.2mm} td{padding:2.2mm;border-bottom:1px solid #e5e5e5}
  tr:nth-child(even) td{background:#FAFAFA}
  .range{display:grid;grid-template-columns:1fr 1fr 1fr;gap:0;margin-top:3mm;border:2px solid ${K};border-radius:4px;overflow:hidden;text-align:center}
  .range div{padding:4mm} .range .mid{background:${Y}} .range b{display:block;font-size:20px} .range span{font-size:10px;text-transform:uppercase;letter-spacing:.06em}
  .obs{font-size:11.5px;line-height:1.5;background:#F4F4F4;border-left:5px solid ${K};padding:4mm 5mm}
  .ft{position:absolute;left:15mm;right:15mm;bottom:9mm;font-size:8.5px;color:#666;display:flex;justify-content:space-between;border-top:1px solid #ddd;padding-top:2mm}
  .mk{position:absolute;top:5mm;right:15mm;background:${K};color:${Y};font-size:8px;font-weight:800;padding:2px 6px;border-radius:3px;letter-spacing:.06em}
  </style></head><body>
  <section class="pg"><div class="mk">MAQUETTE · DONNÉES FICTIVES</div>
    <div class="hd"><div class="logo">IMMO VISION<small>LOGO À FOURNIR</small></div><div class="ph">Rapport d’estimation · 23/12/2026<br>Dossier n° 2026-014</div></div>
    <h1>Estimation de votre bien<br>Rue de la Poudrière 30, 6060 Gilly</h1><div class="sub">Préparé pour M. et Mme Exemple · agent : [votre nom]</div>
    <h2>Le bien à estimer</h2>
    <div class="subject"><div class="k">Type<b>Maison 3 façades</b></div><div class="k">Surface habitable<b>140 m²</b></div><div class="k">Terrain<b>290 m²</b></div><div class="k">Chambres<b>3</b></div>
      <div class="k">Extérieurs<b>Jardin, terrasse, garage</b></div><div class="k">État général · PEB<b>Bon état · D</b></div></div>
    <h2>Références comparables vendues</h2><img class="map" src="${carte}">
    <div class="sub" style="margin-top:2mm">Carte : vos ventes retenues pour cette estimation (Gilly). Prix réellement obtenus, issus de nos propres transactions.</div>
    <div class="ft"><span>IMMO VISION · [adresse, téléphone, e-mail, n° IPI à compléter]</span><span>1 / 3</span></div></section>
  <section class="pg"><div class="mk">MAQUETTE · DONNÉES FICTIVES</div>
    <div class="hd"><div class="logo">IMMO VISION<small>LOGO À FOURNIR</small></div><div class="ph">Rapport d’estimation · Rue de la Poudrière 30, Gilly</div></div>
    <h2>Les biens retenus</h2>${comps.map(card).join('')}
    <div class="ft"><span>IMMO VISION</span><span>2 / 3</span></div></section>
  <section class="pg"><div class="mk">MAQUETTE · DONNÉES FICTIVES</div>
    <div class="hd"><div class="logo">IMMO VISION<small>LOGO À FOURNIR</small></div><div class="ph">Rapport d’estimation · Rue de la Poudrière 30, Gilly</div></div>
    <h2>Synthèse comparative</h2>
    <table><tr><th>#</th><th>Adresse</th><th>Prix obtenu</th><th>Surface</th><th>€/m²</th><th>Ch.</th><th>État</th><th>PEB</th><th>Date</th></tr>
    ${comps.map((r, i) => `<tr><td><b>${i + 1}</b></td><td>${r.a.street} ${r.a.number}</td><td><b>${eur(r.t.price)}</b></td><td>${r.u.living_area} m²</td><td>${eur(r.t.price / r.u.living_area)}</td><td>${r.u.bedrooms}</td><td>${COND[r.t.condition]}</td><td>${r.t.peb}</td><td>${fmtDate(r.t.tx_date)}</td></tr>`).join('')}
    <tr><td></td><td><b>Moyenne (4 ventes)</b></td><td><b>${eur(sv.mean)}</b></td><td></td><td><b>${eur(sv.m2)}</b></td><td colspan="4">Médiane : ${eur(sv.median)}</td></tr></table>
    <h2>Fourchette d’estimation</h2>
    <div class="range"><div><span>Basse</span><b>235 000 €</b></div><div class="mid"><span>Valeur conseillée</span><b>248 000 €</b></div><div><span>Haute</span><b>259 000 €</b></div></div>
    <div class="sub" style="margin-top:2mm">Fourchette définie par l’agent à partir des références ci-dessus ; elle n’est pas calculée automatiquement.</div>
    <h2>Observations et recommandations</h2>
    <div class="obs">Le bien se situe entre la référence n° 3 (bon état, 1 763 €/m²) et la référence n° 1 (rénovée, 1 927 €/m²). Sa surface supérieure et son garage justifient une valeur proche de 1 770 €/m². Nous recommandons une mise en vente à 259 000 €, avec une marge de négociation de 4 à 5 %, cohérente avec l’écart observé sur nos ventes à Gilly.</div>
    <div class="sub" style="margin-top:5mm;font-size:9px">Ce rapport constitue un avis de valeur établi par l’agent sur la base de transactions comparables ; il ne constitue pas une expertise.</div>
    <div class="ft"><span>IMMO VISION</span><span>3 / 3</span></div></section>
  </body></html>`;
}

(async () => {
  const browser = await chromium.launch();
  // Préparation des biens fictifs (hors capture)
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await setup(page);
    const n = await page.evaluate(async (REFS) => {
      const { api, uuid } = await import('/js/api.js');
      const all = (await api('/references')).addresses.flatMap((a) => a.units).flatMap((u) => u.transactions).map((t) => t.id);
      for (const id of all) await api(`/transactions/${id}/delete`, { method: 'POST' });
      for (const t of (await api('/archives'))) await api(`/transactions/${t.id}/delete`, { method: 'POST' });
      for (const r of REFS) {
        const photos = [];
        for (const [file, room] of r.photos) {
          const id = uuid();
          const blob = await (await fetch(`/demo-photos/${file}.jpg`)).blob();
          await api(`/photos/${id}`, { method: 'POST', raw: new Blob([blob], { type: 'image/jpeg' }) });
          photos.push({ id, room });
        }
        await api('/save', { method: 'POST', body: { address: { ...r.a, id: uuid(), position_source: 'icar', is_demo: true },
          unit: { ...r.u, id: uuid(), is_demo: true }, transaction: { ...r.t, id: uuid(), is_demo: true, photo_id: photos[0]?.id ?? null }, photos } });
      }
      return (await api('/references')).stats;
    }, REFS);
    console.log('Biens fictifs préparés :', JSON.stringify(n));
    await page.evaluate(() => localStorage.setItem('mpm_map_v1', JSON.stringify({ lat: 50.4245, lng: 4.4975, zoom: 15 })));
    await ctx.close();
  }
  await maquettesOrdinateur(browser);
  await maquettesSmartphone(browser);
  // Rapport : HTML A4 → PDF + aperçu PNG des pages
  const carte = `data:image/png;base64,${fs.readFileSync(path.join(OUT, '_carte-rapport.png')).toString('base64')}`;
  const ctx = await browser.newContext({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.setContent(rapportHtml(carte), { waitUntil: 'load' });
  await page.pdf({ path: path.join(OUT, 'R-rapport-estimation-maquette.pdf'), format: 'A4', printBackground: true });
  const pages = await page.$$('section.pg');
  for (let i = 0; i < pages.length; i++) { await pages[i].screenshot({ path: path.join(OUT, `R${i + 1}-rapport-page-${i + 1}.png`) }); console.log('  ✔ rapport page', i + 1); }
  await browser.close();
})();
