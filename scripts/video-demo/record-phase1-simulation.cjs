// Vidéo de présentation AVANT développement de la phase 1 (simulation) → MP4 1920 × 1080.
// N'ajoute rien à l'application : l'encodage actuel est filmé tel quel ; l'encodage rapide et la commercialisation
// sont un prototype superposé (mêmes styles), qui calcule réellement écarts et délais.
// Prérequis : Supabase LOCAL, site construit (BASEMAP=spw), studio.html et demo-photos copiés dans dist/,
// dist/ servi sur http://localhost:8090.   Usage : node scripts/video-demo/record-phase1-simulation.cjs sortie.mp4
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = __dirname;
const FRAMES = path.join(DIR, 'frames');
const BASE = 'http://localhost:8090';
const USER = 'proprio@exemple.test', PASS = 'Essai-MyPinMap-2026';
const OUT = process.argv[2] || path.join(DIR, 'mypinmap-phase1-simulation.mp4');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Styles des maquettes (repris tels quels du générateur de maquettes de la phase 0)
const MK_CSS = /const CSS = `([\s\S]*?)`;/.exec(fs.readFileSync(path.join(DIR, '../maquettes/maquettes.cjs'), 'utf8'))[1];
const EXTRA_CSS = `
.qf-req{font-size:11px;font-weight:700;color:var(--accent-ink);background:var(--accent);border-radius:6px;padding:1px 6px;margin-left:6px;vertical-align:1px}
.qf-sugg{display:grid;border:1px solid var(--line);border-radius:var(--radius-sm);background:#fff;overflow:hidden}
.qf-sugg button{border:0;border-bottom:1px solid var(--line);background:none;text-align:left;padding:9px 12px;font-size:14px}
.qf-sugg button small{display:block;color:var(--muted);font-size:12px}
.qf-calc{display:grid;gap:6px;background:var(--ink-soft);border-radius:var(--radius-sm);padding:10px 12px;font-size:14px;color:var(--ink)}
.qf-calc div{display:flex;justify-content:space-between;gap:10px} .qf-calc b{font-variant-numeric:tabular-nums}
.qf-chg{display:grid;grid-template-columns:1fr 1fr auto;gap:8px;align-items:center}
.qf-pct{font-weight:700;font-size:13px;color:var(--vente);min-width:64px;text-align:right}
.qf-types{display:flex;gap:6px;flex-wrap:wrap}
.qf-sec{border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--card);padding:12px 14px;display:grid;gap:10px}
.qf-sec>b{display:flex;justify-content:space-between;color:var(--ink);font-size:15px} .qf-sec>b small{color:var(--muted);font-weight:500}
.mk-hl{animation:hl 1.6s ease-out}
@keyframes hl{0%{box-shadow:0 0 0 0 rgba(242,184,75,.9)}100%{box-shadow:0 0 0 14px rgba(242,184,75,0)}}
.mk-evo{display:grid;gap:4px;margin:10px 0}
.mk-evo div{display:grid;grid-template-columns:1.3fr 1fr auto 1fr;gap:6px;align-items:center;font-size:14px;padding:6px 10px;background:var(--paper);border-radius:8px}
.mk-evo em{font-style:normal;color:var(--muted)} .mk-evo i{font-style:normal;color:var(--muted)}
.mk-up{color:var(--ok);font-weight:700}
`;

// ---------- Prototype de l'encodage rapide (exécuté dans la page de l'application)
function quickForm({ mobile, kind, open }) {
  document.querySelector('#qf-root')?.remove();
  const req = '<span class="qf-req">obligatoire</span>', opt = '<span class="opt">(facultatif)</span>';
  const vente = kind === 'vente';
  const body = `
    <div class="card mk-form" style="gap:12px">
      <div class="field"><span class="field-label">Adresse${req}</span><input id="qf-addr" autocomplete="off" placeholder="rue, numéro, localité"><div id="qf-sugg" class="qf-sugg" hidden></div><span id="qf-geo" class="field-hint"></span></div>
      <div class="kind-toggle"><button type="button" class="btn ${vente ? '' : 'btn-secondary'}" data-qk="vente" style="${vente ? 'background:var(--ink);color:#fff' : ''}">Vente</button><button type="button" class="btn ${vente ? 'btn-secondary' : ''}" data-qk="location" style="${vente ? '' : 'background:var(--ink);color:#fff'}">Location</button></div>
      <div class="field"><span class="field-label">Type de bien${req}</span><div class="qf-types">${['Maison', 'Appartement', 'Studio', 'Commerce', 'Terrain', 'Autre…'].map((t, i) => `<button type="button" class="chip" aria-pressed="${i === (vente ? 0 : 1)}">${t}</button>`).join('')}</div></div>
      <div class="mk-row"><div class="field"><span class="field-label">${vente ? 'Date du compromis' : 'Signature du bail'}${req}</span><input id="qf-date" placeholder="jj/mm/aaaa" inputmode="numeric"></div>
        <div class="field"><span class="field-label">${vente ? 'Prix obtenu' : 'Loyer obtenu HC'}${req}</span><span class="affix"><input id="qf-price" inputmode="numeric"><span class="suffix">${vente ? '€' : '€/mois'}</span></span></div></div>
      <div class="mk-row"><div class="field"><span class="field-label">Chambres ${opt}</span><input id="qf-bed" inputmode="numeric"></div>
        <div class="field"><span class="field-label">Surface habitable ${opt}</span><span class="affix"><input id="qf-area" inputmode="numeric"><span class="suffix">m²</span></span></div></div>
    </div>
    <div class="qf-sec" id="qf-com"><b>Commercialisation ${opt}<small id="qf-com-tog">${open ? 'ouvert ▾' : 'ajouter ›'}</small></b>
      <div id="qf-com-body" ${open ? '' : 'hidden'} style="display:grid;gap:10px">
        <div class="mk-row"><div class="field"><span class="field-label">${vente ? 'Mise en vente' : 'Mise en location'}</span><input id="qf-start" placeholder="jj/mm/aaaa"></div>
          <div class="field"><span class="field-label">${vente ? 'Prix initial demandé' : 'Loyer initial demandé'}</span><span class="affix"><input id="qf-initial"><span class="suffix">${vente ? '€' : '€/mois'}</span></span></div></div>
        <div class="field"><span class="field-label">Changements de prix</span><div id="qf-changes" style="display:grid;gap:8px"></div>
          <button type="button" class="btn btn-secondary" id="qf-add-change" style="justify-self:start">＋ Ajouter un changement de prix</button></div>
        <div class="field"><span class="field-label">${vente ? 'Acte authentique' : 'Début du bail (entrée)'}</span><input id="qf-end" placeholder="jj/mm/aaaa"></div>
        <div class="qf-calc" id="qf-calc"><div><span>Calculs automatiques</span><span></span></div></div>
      </div></div>
    <div class="mk-more">Caractéristiques au moment de la ${vente ? 'vente' : 'location'}, état, PEB <small>facultatif ›</small></div>
    <div class="mk-more">Photos et notes <small>facultatif ›</small></div>
    <button type="button" class="btn btn-primary btn-block" id="qf-save">Enregistrer</button>
    <div class="field-hint" style="text-align:center">Seuls les champs « obligatoire » sont nécessaires ; le reste peut être complété plus tard.</div>`;
  const root = document.createElement('div');
  root.id = 'qf-root';
  root.innerHTML = mobile
    ? `<div class="mk-overlay"><div class="mk-top"><button class="icon-btn">✕</button><div><h2>Encodage rapide</h2><small>Simulation · phase 1</small></div></div><div id="qf-scroll" style="overflow:auto;padding:12px 12px 90px;display:grid;gap:12px;align-content:start">${body}</div></div>`
    : `<div class="drawer"><div class="drawer-panel" id="qf-scroll" style="width:min(600px,100%)"><div style="display:flex;align-items:center;justify-content:space-between"><h2 style="margin:0;color:var(--ink);font-size:21px">Encodage rapide <span class="mk-pill acc" style="font-size:11px;vertical-align:3px">simulation</span></h2><button class="icon-btn">✕</button></div>${body}</div></div>`;
  document.body.append(root);
  const $ = (s) => root.querySelector(s);
  const nf = new Intl.NumberFormat('fr-BE', { maximumFractionDigits: 0 });
  const num = (el) => { const v = Number(String(el?.value || '').replace(/\D/g, '')); return v || null; };
  const day = (s) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s || ''); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : null; };
  const pct = (a, b) => { const p = (b / a - 1) * 100; return `${p > 0 ? '+' : '−'}${Math.abs(p).toFixed(1).replace('.', ',')} %`; };
  const fmtMoney = (e) => { if (!e.target.matches('#qf-price,#qf-initial,.qf-chg-price')) return; const d = e.target.value.replace(/\D/g, ''); e.target.value = d ? nf.format(+d) : ''; };
  const compute = () => {
    const rows = [...root.querySelectorAll('.qf-chg')];
    const seq = [num($('#qf-initial'))];
    rows.forEach((r) => { const p = num(r.querySelector('.qf-chg-price')); const prev = [...seq].reverse().find((x) => x); r.querySelector('.qf-pct').textContent = p && prev ? pct(prev, p) : ''; seq.push(p); });
    const init = seq[0], last = [...seq].reverse().find((x) => x), got = num($('#qf-price'));
    const d0 = day($('#qf-start').value), d1 = day($('#qf-date').value), d2 = day($('#qf-end').value);
    const L = [];
    if (init && got) L.push([`${vente ? 'Prix' : 'Loyer'} initial → obtenu`, pct(init, got)]);
    if (last && got && rows.length) L.push([`Dernier ${vente ? 'prix demandé' : 'loyer demandé'} → obtenu`, pct(last, got)]);
    if (rows.length && init && last) L.push(['Baisses de prix pendant la commercialisation', `${rows.length} · ${pct(init, last)}`]);
    if (d0 && d1) L.push([vente ? 'Délai de vente (mise en vente → compromis)' : 'Délai de location (mise en location → bail)', `${Math.round((d1 - d0) / 864e5)} jours`]);
    if (d1 && d2) L.push([vente ? 'Compromis → acte authentique' : 'Signature du bail → entrée', `${Math.round((d2 - d1) / 864e5)} jours`]);
    $('#qf-calc').innerHTML = `<div><span style="font-weight:700">Calculs automatiques</span><span></span></div>${L.length ? L.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('') : '<div><span style="color:var(--muted)">Apparaissent dès que les dates et prix sont encodés ; rien n’est calculé si une information manque.</span></div>'}`;
  };
  root.addEventListener('input', (e) => { fmtMoney(e); compute(); });
  $('#qf-add-change').onclick = () => {
    $('#qf-changes').insertAdjacentHTML('beforeend', `<div class="qf-chg"><input class="qf-chg-date" placeholder="jj/mm/aaaa"><span class="affix"><input class="qf-chg-price" placeholder="nouveau prix"><span class="suffix">€</span></span><span class="qf-pct"></span></div>`);
    compute();
  };
  $('#qf-com b').onclick = () => { const b = $('#qf-com-body'); b.hidden = !b.hidden; $('#qf-com-tog').textContent = b.hidden ? 'ajouter ›' : 'ouvert ▾'; };
  // Adresse : vraies suggestions du registre ICAR (module de l'application)
  let timer = null; window.__qfAddr = null;
  $('#qf-addr').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const { searchAddresses } = await import('/js/geo.js');
      const r = (await searchAddresses($('#qf-addr').value, { lat: 50.42, lng: 4.49 }).catch(() => [])).filter((x) => x.level === 'adresse').slice(0, 3);
      const box = $('#qf-sugg');
      box.innerHTML = r.map((x, i) => `<button type="button" data-i="${i}">${x.label}<small>${x.sub}</small></button>`).join('');
      box.hidden = !r.length;
      box.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; const x = r[+b.dataset.i]; window.__qfAddr = x; $('#qf-addr').value = x.label; box.hidden = true; $('#qf-geo').innerHTML = '✓ Trouvée dans le registre ICAR · repère placé'; };
    }, 350);
  });
  compute();
}

// Enregistrement réel (base locale) de la référence minimale saisie dans le prototype
async function quickSave() {
  const { api, uuid } = await import('/js/api.js');
  const a = window.__qfAddr; const v = (s) => Number(String(document.querySelector(s).value).replace(/\D/g, '')) || null;
  const [d, m, y] = document.querySelector('#qf-date').value.split('/');
  await api('/save', { method: 'POST', body: {
    address: { id: uuid(), street: a.street, number: a.number, postal_code: a.postal_code, localite: a.localite, commune: a.commune, commune_ins: a.commune_ins, lat: a.lat, lng: a.lng, position_source: 'icar', is_demo: true },
    unit: { id: uuid(), property_type: 'maison', bedrooms: v('#qf-bed'), living_area: v('#qf-area'), is_demo: true },
    transaction: { id: uuid(), kind: 'vente', tx_date: `${y}-${m}-${d}`, price: v('#qf-price'), is_demo: true } } });
  return a.label;
}

(async () => {
  fs.rmSync(FRAMES, { recursive: true, force: true });
  fs.mkdirSync(FRAMES);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: 'fr-BE', timezoneId: 'Europe/Brussels' });
  await ctx.route('**/rest/v1/rpc/save_reference', (route) => {
    const body = JSON.parse(route.request().postData());
    for (const k of ['p_address', 'p_unit', 'p_tx']) if (body[k]) body[k].is_demo = true;
    route.continue({ postData: JSON.stringify(body) });
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(`${BASE}/studio.html`);
  let f = null, mobile = false;
  const appFrame = () => page.frame({ name: 'app' });
  const loadApp = async (view = { lat: 50.4245, lng: 4.4975, zoom: 15 }) => {
    await page.evaluate((v) => { sessionStorage.clear(); localStorage.setItem('mpm_map_v1', JSON.stringify(v)); document.querySelector('#app').src = '/'; }, view);
    await wait(600);
    f = appFrame();
    await f.waitForSelector('#results-list .ref, #results-list .empty, #login:not([hidden])', { state: 'attached', timeout: 20000 });
    await f.addStyleTag({ content: MK_CSS + EXTRA_CSS });
    if (mobile) await f.evaluate(() => { document.documentElement.style.overflow = 'hidden'; document.body.style.overflow = 'hidden'; });
    await wait(2200);
  };

  // ---------- Préparation (hors caméra) : base locale isolée, biens fictifs
  await page.evaluate(() => localStorage.clear());
  await loadApp();
  if (await f.isVisible('#login')) {
    await f.fill('input[name=email]', USER); await f.fill('input[name=password]', PASS);
    await f.click('#login-form button[type=submit]'); await f.waitForSelector('#app:not([hidden])');
  }
  const prep = await f.evaluate(async () => {
    const { api, uuid } = await import('/js/api.js');
    const all = (await api('/references')).addresses.flatMap((a) => a.units).flatMap((u) => u.transactions).map((t) => t.id);
    for (const id of all) await api(`/transactions/${id}/delete`, { method: 'POST' });
    for (const t of (await api('/archives'))) await api(`/transactions/${t.id}/delete`, { method: 'POST' });
    const G = { postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011' };
    const up = async (files) => { const out = []; for (const [file, room] of files) { const id = uuid(); const blob = await (await fetch(`/demo-photos/${file}.jpg`)).blob(); await api(`/photos/${id}`, { method: 'POST', raw: new Blob([blob], { type: 'image/jpeg' }) }); out.push({ id, room }); } return out; };
    const save = async (a, u, t, files) => { const photos = await up(files); await api('/save', { method: 'POST', body: { address: { ...a, position_source: 'icar', is_demo: true }, unit: { ...u, is_demo: true }, transaction: { ...t, id: uuid(), is_demo: true, photo_id: photos[0]?.id ?? null }, photos } }); };
    // Rue Pirotia 10 : vendue en 2018 (avant travaux) puis en 2025 (après rénovation) — même lot
    const pa = { ...G, id: uuid(), street: 'Rue Pirotia', number: '10', lat: 50.42612, lng: 4.49918 };
    const pu = { id: uuid(), property_type: 'maison' };
    await save(pa, { ...pu, bedrooms: 2, living_area: 120, land_area: 310, garden: 1, terrace: 0, parking: 0 },
      { kind: 'vente', tx_date: '2018-03-12', price: 198000, asking_price: 215000, condition: 'a_renover', peb: 'F' }, [['pirotia', 'Façade'], ['cuisine-a-renover', 'Cuisine'], ['sejour-ancien', 'Séjour']]);
    // En 2025, comme aujourd'hui, on met à jour le lot (3 chambres, 150 m²) en encodant la nouvelle vente
    await save(pa, { ...pu, bedrooms: 3, living_area: 150, land_area: 310, garden: 1, terrace: 1, parking: 1 },
      { kind: 'vente', tx_date: '2025-10-14', price: 289000, asking_price: 299000, condition: 'renove', peb: 'B' }, [['pirotia', 'Façade'], ['cuisine-renovee', 'Cuisine'], ['sejour-clair', 'Séjour'], ['sdb-renovee', 'Salle de bains'], ['jardin', 'Jardin']]);
    await save({ ...G, id: uuid(), street: 'Rue Ferme Blanche', number: '51', lat: 50.42455, lng: 4.49454 }, { id: uuid(), property_type: 'maison', bedrooms: 3, living_area: 128, land_area: 260, garden: 1, terrace: 0, parking: 0 },
      { kind: 'vente', tx_date: '2025-09-18', price: 189000, asking_price: 205000, condition: 'a_renover', peb: 'F' }, [['ferme-blanche', 'Façade']]);
    await save({ ...G, id: uuid(), street: 'Rue de la Poudrière', number: '30', lat: 50.42373, lng: 4.49871 }, { id: uuid(), label: 'Appartement 1er étage', property_type: 'appartement', bedrooms: 2, living_area: 84, garden: 0, terrace: 1 },
      { kind: 'location', tx_date: '2025-10-22', rent: 740, charges: 90, asking_rent: 760, condition: 'bon', peb: 'C' }, [['fayt', 'Façade']]);
    return (await api('/references')).stats;
  });
  console.log('préparé :', prep);
  await loadApp();

  // ---------- Capture
  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
    const file = path.join(FRAMES, `f${String(frames.length).padStart(5, '0')}.jpg`);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    frames.push({ file, t: metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:.01;'; document.body.append(d); setInterval(() => { d.style.background = d.style.background === 'red' ? 'blue' : 'red'; }, 100); });
  const rec = () => cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  const stop = () => cdp.send('Page.stopScreencast');

  const box = async (sel) => {
    const loc = f.locator(sel).first();
    await loc.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
    if (mobile) await f.evaluate(() => { document.scrollingElement.scrollTop = 0; });
    await wait(200);
    const b = await loc.boundingBox();
    return { loc, x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const tap = async (sel, after = 800) => {
    const { loc, x, y } = await box(sel);
    await page.evaluate(([a, b]) => cursorTo(a, b), [x, y]); await wait(700);
    await page.evaluate(([a, b]) => ripple(a, b), [x, y]);
    await loc.click(); await wait(after);
  };
  const type = async (sel, text, after = 600) => { await tap(sel, 250); await f.locator(sel).first().pressSequentially(text, { delay: 70 }); await wait(after); };
  const point = async (sel, ms) => { const { x, y } = await box(sel); await page.evaluate(([a, b]) => cursorTo(a, b), [x, y]); await wait(ms); };
  const cap = (n, html) => page.evaluate(([a, b]) => caption(a, b), [n, html]);
  const sd = (a, b, c) => page.evaluate(([x, y, z]) => side(x, y, z), [a, b, c]);
  const card = (html) => page.evaluate((h) => window.card(h), html);
  const hide = () => page.evaluate(() => cursorHide());
  const scrollIn = (sel, top) => f.locator(sel).first().evaluate((el, t) => el.scrollBy({ top: t, behavior: 'smooth' }), top);
  const toMobile = async () => { await stop(); mobile = true; await page.evaluate(() => setMode('mobile')); await loadApp(); await rec(); };
  const toDesktop = async () => { await stop(); mobile = false; await page.evaluate(() => setMode('desktop')); await loadApp(); await rec(); };
  const chapter = async (n, title, text) => { await card(`<div><div class="tag">${n}</div><h1>${title}</h1><p>${text}</p></div>`); await wait(4200); };
  const searchGilly = async () => {
    await type('#search-input', 'Gilly', 300);
    await f.waitForSelector('#suggestions .sugg-tag.localite');
    await tap('#suggestions .sugg:has(.sugg-tag.localite)', 1800);
  };

  // ================= Intro
  await page.evaluate(() => card(`<div><img src="/icons/icon.svg" alt=""><h1>MyPinMap · phase 1</h1><div class="tag">Présentation avant développement</div>
    <p>Encodage actuel, <b>simulation</b> de l’encodage rapide et de l’historique de commercialisation,<br>un même bien vendu deux fois. Rien n’est encore modifié dans l’application.<br>Toutes les transactions sont <b>fictives</b>.</p></div>`));
  await rec();
  await wait(6000);

  // ================= 1. Encodage actuel (application réelle)
  await chapter('1', 'L’encodage aujourd’hui', 'Application actuelle, filmée telle quelle : un formulaire en 5 étapes.');
  await card('');
  await cap('1', 'Encodage actuel sur ordinateur · « Ajouter un bien »<small>Application v1 réelle, sans modification.</small>');
  await tap('#add-btn', 1500);
  await type('#addr-search', 'Rue Ferme Blanche 12 Gilly', 400);
  await f.waitForSelector('#addr-sugg .sugg', { timeout: 15000 }); await wait(1200);
  await tap('#addr-sugg .sugg', 400);
  await f.waitForSelector('#geo-status.ok', { timeout: 15000 }).catch(() => {});
  await cap('1', 'Étape 1 · adresse localisée par le registre ICAR<small>Puis étape 2 : le lot (maison entière ou appartement précis).</small>');
  await point('#geo-status', 2500);
  await point('#card-unit', 2500);
  await cap('1', 'Étape 3 · caractéristiques — enregistrées sur le LOT, pas sur la transaction<small>C’est ce point que la phase 1 corrige : une modification ultérieure du lot change aussi les anciennes ventes.</small>');
  await tap('[data-ptype=appartement]', 600);
  await type('[data-path="unit.bedrooms"]', '1', 300);
  await type('[data-path="unit.living_area"]', '62', 1500);
  await cap('1', 'Étape 4 · la transaction : type, date, prix<small>Une seule date par transaction aujourd’hui ; pas de date de mise en vente, ni de changements de prix.</small>');
  await tap('.kind-toggle [data-kind=location]', 600);
  await type('[data-path="tx.tx_date"]', '15072025', 300);
  await type('[data-path="tx.rent"]', '650', 300);
  await type('[data-path="tx.charges"]', '60', 1500);
  await cap('1', 'Étape 5 · photos et notes, puis « Enregistrer »<small>Tout se fait dans un long formulaire ; les champs facultatifs sont déjà possibles, mais dispersés dans les 5 étapes.</small>');
  await point('[data-act=photo]', 2500);
  await tap('#save-btn', 200);
  await f.waitForSelector('.toast.ok', { timeout: 20000 });
  await f.waitForSelector('#sheet:not([hidden]) .detail-price');
  await cap('1', 'Référence enregistrée : repère sur la carte et fiche ouverte');
  await point('#sheet .detail-price', 3500);
  await hide();

  await toMobile();
  await sd('1 · encodage actuel', 'Sur smartphone', 'Le même formulaire en <b>5 étapes</b>, à faire défiler.<br>Aujourd’hui, tout est encodé en une fois.');
  await tap('#fab-add', 1500);
  for (let i = 0; i < 5; i++) { await scrollIn('#editor .editor-body', 520); await wait(1300); }
  await hide(); await wait(1200);

  // ================= 2. Simulation : encodage rapide
  await stop(); mobile = false; await page.evaluate(() => setMode('desktop')); await loadApp();
  await rec();
  await chapter('2', 'Simulation · encodage rapide', 'Un seul écran, 5 informations obligatoires.<br>Tout le reste est facultatif et peut être complété plus tard.');
  await card('');
  await f.evaluate(quickForm, { mobile: false, kind: 'vente', open: false });
  await cap('2', 'Simulation · encodage rapide sur ordinateur<small>Les champs marqués « obligatoire » suffisent : adresse, vente/location, type, date, prix obtenu.</small>');
  await wait(2500);
  await type('#qf-addr', 'Rue Ferme Blanche 30 Gilly', 400);
  await f.waitForSelector('#qf-sugg:not([hidden]) button', { timeout: 15000 }); await wait(1000);
  await tap('#qf-sugg button', 800);
  await cap('2', 'Adresse : vraies suggestions du registre ICAR<small>Vente · Maison sont présélectionnés ; on change d’un toucher.</small>');
  await point('#qf-geo', 2000);
  await type('#qf-date', '19/12/2026', 300);
  await type('#qf-price', '246000', 1200);
  await cap('2', 'C’est tout : « Enregistrer »<small>Chambres, surface, commercialisation, état, PEB, photos et notes : plus tard, quand vous voulez.</small>');
  const label = await f.evaluate(quickSave);
  await tap('#qf-save', 800);
  await f.evaluate(() => document.querySelector('#qf-root')?.remove());
  await stop(); await loadApp(); await rec();
  await cap('2', `Référence minimale enregistrée · ${label}<small>Les informations non encodées restent « Inconnu » : jamais 0, jamais inventées.</small>`);
  await searchGilly();
  await tap('#results-list .ref:has-text("Ferme Blanche 30")', 1500);
  await f.waitForSelector('#sheet:not([hidden]) .detail-price');
  await f.evaluate(() => {
    const at = document.querySelector('#sheet-body .detail-address') || document.querySelector('#sheet-body .detail-sub');
    at.insertAdjacentHTML('afterend', '<div class="info-banner mk-new mk-hl" style="margin-top:12px;grid-template-columns:1fr auto;align-items:center"><span><b>À compléter</b> · chambres, surface, commercialisation, photos</span><button class="btn btn-primary" style="min-height:36px">Compléter</button></div>');
  });
  await point('#sheet .info-banner', 3500);
  await scrollIn('#sheet-body', 260); await wait(1500);
  await cap('2', 'Caractéristiques non encodées : « Inconnu »<small>Elles sont exclues des statistiques tant qu’elles ne sont pas complétées. Un filtre « À compléter » les retrouve toutes.</small>');
  await point('#sheet .fact.unknown', 4000);
  await hide();

  await toMobile();
  await f.evaluate(quickForm, { mobile: true, kind: 'location', open: false });
  await sd('2 · simulation', 'Encodage rapide sur smartphone', 'Une location : adresse, date de <b>signature du bail</b> et <b>loyer hors charges</b>.<br>Prêt en moins d’une minute.');
  await wait(1500);
  await type('#qf-addr', 'Rue de la Poudrière 8 Gilly', 400);
  await f.waitForSelector('#qf-sugg:not([hidden]) button', { timeout: 15000 }); await wait(800);
  await tap('#qf-sugg button', 600);
  await type('#qf-date', '03/12/2026', 300);
  await type('#qf-price', '690', 1000);
  await sd('2 · simulation', 'Compléter plus tard', 'Les sections facultatives restent repliées ; on les ouvre au besoin, maintenant ou plus tard depuis la fiche.');
  await point('#qf-save', 3000);
  await hide();

  // ================= 3. Simulation : historique de commercialisation
  await stop(); mobile = false; await page.evaluate(() => setMode('desktop')); await loadApp(); await rec();
  await chapter('3', 'Simulation · historique de commercialisation', 'Prix initial, changements de prix, prix obtenu, dates distinctes,<br>délais et écarts calculés automatiquement.');
  await card('');
  await f.evaluate(quickForm, { mobile: false, kind: 'vente', open: true });
  await f.evaluate(() => { const a = document.querySelector('#qf-addr'); a.value = 'Rue Pirotia 10, 6060 Gilly'; document.querySelector('#qf-geo').textContent = '✓ Trouvée dans le registre ICAR · repère placé'; });
  await cap('3', 'Vente de la Rue Pirotia 10 · section « Commercialisation » ouverte<small>Simulation : les calculs ci-dessous sont faits en direct à partir de ce qui est encodé.</small>');
  await wait(2000);
  await type('#qf-start', '08/07/2025', 300);
  await type('#qf-initial', '318000', 900);
  await cap('3', 'Changements de prix successifs<small>Chaque baisse affiche son écart avec le prix précédent.</small>');
  await tap('#qf-add-change', 500);
  await type('.qf-chg:nth-child(1) .qf-chg-date', '12/08/2025', 200);
  await type('.qf-chg:nth-child(1) .qf-chg-price', '309000', 900);
  await tap('#qf-add-change', 500);
  await type('.qf-chg:nth-child(2) .qf-chg-date', '02/09/2025', 200);
  await type('.qf-chg:nth-child(2) .qf-chg-price', '299000', 1200);
  await cap('3', 'La transaction : date du compromis et prix réellement obtenu<small>Écart avec le prix initial et avec le dernier prix demandé ; délai de vente calculé.</small>');
  await type('#qf-date', '14/10/2025', 300);
  await type('#qf-price', '289000', 1500);
  await point('#qf-calc', 3500);
  await cap('3', 'Acte authentique : date distincte du compromis<small>Le délai compromis → acte s’ajoute. Les dates restent séparées : mise en vente, compromis, acte.</small>');
  await type('#qf-end', '16/01/2026', 1200);
  await point('#qf-calc', 5000);
  await hide();
  await f.evaluate(() => document.querySelector('#qf-root')?.remove());

  await cap('3', 'Dans la fiche : la frise de commercialisation<small>Simulation superposée à la fiche réelle de la vente 2025.</small>');
  await searchGilly();
  await tap('#results-list .ref:has-text("Pirotia")', 1500);
  await f.waitForSelector('#sheet:not([hidden]) .detail-price');
  await f.evaluate(() => {
    const at = document.querySelector('#sheet-body .detail-address') || document.querySelector('#sheet-body .detail-sub');
    at.insertAdjacentHTML('afterend', `<div class="mk-new mk-hl" id="mk-com" style="padding:4px 2px;margin-top:10px"><h3 class="section-title" style="margin-top:4px">Commercialisation</h3>
      <div class="mk-delay"><span class="mk-pill acc">Vendu en 98 jours</span><span class="mk-pill">2 baisses · −6,0 %</span><span class="mk-pill">obtenu −9,1 % / prix initial</span></div>
      <div class="mk-timeline">
        <div class="mk-step done"><b>Mise en vente · 318 000 €</b><span>08/07/2025</span></div>
        <div class="mk-step done"><b>Nouveau prix · 309 000 €</b><span>12/08/2025 · −2,8 %</span></div>
        <div class="mk-step done"><b>Nouveau prix · 299 000 €</b><span>02/09/2025 · −3,2 %</span></div>
        <div class="mk-step key"><b>Compromis · 289 000 € obtenus</b><span>14/10/2025 · −3,3 % / dernier prix demandé</span></div>
        <div class="mk-step done"><b>Acte authentique</b><span>16/01/2026 · 94 jours après le compromis</span></div>
      </div></div>`);
  });
  await point('#mk-com', 6000);
  await hide();

  await toMobile();
  await sd('3 · simulation', 'Une location : ses propres dates', '<b>Mise en location</b> → <b>signature du bail</b> (date de la transaction) → <b>début du bail</b>.<br>Délai et écart calculés de la même façon.');
  await searchGilly();
  await f.evaluate(() => document.querySelector('#results').setAttribute('data-state', 'full')); await wait(500);
  await tap('[data-kind=location]', 800);
  await tap('#results-list .ref:has-text("Poudrière")', 1500);
  await f.waitForSelector('#sheet:not([hidden]) .detail-price');
  await f.evaluate(() => {
    document.querySelector('#sheet').classList.add('expanded');
    document.querySelector('#sheet-body #detail-gallery')?.remove();
    const at = document.querySelector('#sheet-body .detail-address') || document.querySelector('#sheet-body .detail-sub');
    at.insertAdjacentHTML('afterend', `<div class="mk-new mk-hl" id="mk-com" style="padding:4px 2px;margin-top:10px"><h3 class="section-title" style="margin-top:4px">Commercialisation</h3>
      <div class="mk-delay"><span class="mk-pill acc">Loué en 21 jours</span><span class="mk-pill">−2,6 % / loyer demandé</span></div>
      <div class="mk-timeline">
        <div class="mk-step done"><b>Mise en location · 760 €/mois</b><span>01/10/2025</span></div>
        <div class="mk-step key"><b>Signature du bail · 740 € HC</b><span>22/10/2025 · charges 90 €</span></div>
        <div class="mk-step done"><b>Début du bail</b><span>01/11/2025</span></div>
      </div></div>`);
  });
  await point('#mk-com', 6500);
  await hide();

  // ================= 4. Un même bien, plusieurs transactions
  await stop(); mobile = false; await page.evaluate(() => setMode('desktop')); await loadApp(); await rec();
  await chapter('4', 'Un même bien, deux ventes', 'Rue Pirotia 10 : vendue en 2018 avant travaux, puis en 2025 après rénovation.<br>D’abord l’application actuelle, puis la simulation après la phase 1.');
  await card('');
  await searchGilly();
  await tap('#results-list .ref:has-text("Pirotia")', 1500);
  await f.waitForSelector('#sheet:not([hidden]) .history .hist[data-tx]', { timeout: 15000 });
  await cap('4', 'Aujourd’hui · la vente 2025 : 3 chambres, 150 m², rénovée, PEB B<small>Application v1 réelle.</small>');
  await scrollIn('#sheet-body', 420); await wait(1200);
  await point('#sheet .facts', 3000);
  await cap('4', 'Aujourd’hui · j’ouvre la vente de 2018 dans l’historique du lot');
  await tap('#sheet .hist:not(.current)', 1800);
  await f.locator('#sheet-body').evaluate((el) => el.scrollTo({ top: 0 })); await wait(600);
  await point('#sheet .detail-price', 2500);
  await scrollIn('#sheet-body', 420); await wait(1200);
  await f.evaluate(() => document.querySelector('#sheet .facts')?.classList.add('mk-hl'));
  await cap('4', 'Problème actuel : la vente de 2018 affiche 3 chambres et 150 m²<small>Ce sont les caractéristiques d’aujourd’hui : la mise à jour de 2025 a modifié rétroactivement la vente de 2018. Prix, état, PEB et photos, eux, sont déjà propres à chaque vente.</small>');
  await point('#sheet .facts', 6500);
  await hide();

  const after2018 = () => {
    const facts = document.querySelector('#sheet .facts');
    const set = (label, v, unknown) => { for (const fct of facts.querySelectorAll('.fact')) if (fct.querySelector('span')?.textContent.trim() === label) { fct.querySelector('b').textContent = v; fct.classList.toggle('unknown', Boolean(unknown)); fct.classList.add('mk-hl'); } };
    set('Chambres', '2'); set('Surface habitable', '120 m²'); set('Terrasse', 'Inconnu', true); set('Garage / parking', 'Non');
    facts.insertAdjacentHTML('beforebegin', '<h3 class="section-title mk-new" style="display:flex;gap:8px;align-items:center">Caractéristiques au moment de la vente <span class="mk-pill" style="font-size:11px;padding:3px 8px;text-transform:none;letter-spacing:0">12/03/2018</span></h3>');
    facts.insertAdjacentHTML('afterend', `<div class="mk-new" id="mk-evo"><h3 class="section-title">Évolution jusqu’à la vente de 2025</h3><div class="mk-evo">
      <div><em>Prix obtenu</em><span>198 000 €</span><i>→</i><span>289 000 € <b class="mk-up">+46,0 %</b></span></div>
      <div><em>Prix au m²</em><span>1 650 €/m²</span><i>→</i><span>1 927 €/m² <b class="mk-up">+16,8 %</b></span></div>
      <div><em>Chambres</em><span>2</span><i>→</i><span>3</span></div>
      <div><em>Surface habitable</em><span>120 m²</span><i>→</i><span>150 m²</span></div>
      <div><em>État · PEB</em><span>À rénover · F</span><i>→</i><span>Rénové · B</span></div>
      <div><em>Terrasse</em><span>Inconnu</span><i>→</i><span>Oui</span></div></div>
      <div class="field-hint">Une information inconnue en 2018 reste « Inconnu » : elle n’est ni inventée, ni comptée comme 0.</div></div>`);
  };
  await cap('4', 'Après la phase 1 (simulation) · chaque vente garde SES caractéristiques<small>2018 : 2 chambres, 120 m², à rénover, PEB F, ses propres photos. La terrasse n’avait pas été notée : « Inconnu ».</small>');
  await f.evaluate(after2018);
  await point('#sheet .facts', 5500);
  await cap('4', 'L’évolution entre les deux ventes, calculée automatiquement<small>Prix +46 %, prix au m² +16,8 % : utile pour argumenter la valeur d’une rénovation.</small>');
  await point('#mk-evo', 6500);
  await cap('4', 'Les photos restent celles de chaque vente<small>Cuisine à rénover en 2018, cuisine rénovée en 2025 : déjà le cas aujourd’hui, conservé tel quel.</small>');
  await f.locator('#sheet-body').evaluate((el) => el.scrollTo({ top: 0, behavior: 'smooth' })); await wait(800);
  await point('#sheet .gal-cover, #sheet #detail-gallery', 4000);
  await hide();

  await toMobile();
  await sd('4 · simulation', 'Sur smartphone', 'La vente de <b>2018</b> avec ses caractéristiques de l’époque, et l’évolution jusqu’en <b>2025</b>.');
  await searchGilly();
  await f.evaluate(() => document.querySelector('#results').setAttribute('data-state', 'full')); await wait(500);
  await tap('#results-list .ref:has-text("Pirotia")', 1500);
  await f.waitForSelector('#sheet:not([hidden]) .history .hist[data-tx]', { timeout: 15000 });
  await f.evaluate(() => document.querySelector('#sheet').classList.add('expanded'));
  await tap('#sheet .hist:not(.current)', 1500);
  await f.evaluate(after2018);
  await f.evaluate(() => { document.querySelector('#sheet-body #detail-gallery')?.remove(); document.querySelector('#sheet-body').scrollTo({ top: 0 }); });
  await wait(800);
  await point('#sheet .detail-price', 2500);
  await scrollIn('#sheet-body', 330); await wait(3500);
  await scrollIn('#sheet-body', 380); await wait(4500);
  await hide();

  // ================= Fin
  await page.evaluate(() => card(`<div><img src="/icons/icon.svg" alt=""><h1>Phase 1 · en attente de votre accord</h1><div class="tag">Rien n’a encore été modifié dans l’application</div>
    <p>Après votre accord : développement de la phase 1 uniquement, sur l’environnement de test isolé,<br>puis vidéo avant/après, résultats des tests et récapitulatif.<br>Point de restauration : commit 382fc208837b5ca3f686c877d7279b01d220d977.</p></div>`));
  await wait(7000);
  await stop(); await wait(300);
  frames.push({ file: frames[frames.length - 1].file, t: frames[frames.length - 1].t + 0.5 });
  await browser.close();

  let list = 'ffconcat version 1.0\n';
  for (let i = 0; i < frames.length - 1; i++) {
    const d = Math.min(Math.max(frames[i + 1].t - frames[i].t, 0.001), 6);
    list += `file '${frames[i].file}'\nduration ${d.toFixed(4)}\n`;
  }
  list += `file '${frames[frames.length - 1].file}'\n`;
  fs.writeFileSync(path.join(DIR, 'frames.txt'), list);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(DIR, 'frames.txt'),
    '-vf', 'scale=1920:1080:flags=lanczos,fps=30,format=yuv420p', '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.1',
    '-preset', 'medium', '-crf', '20', '-movflags', '+faststart', '-metadata', 'title=MyPinMap — phase 1, présentation avant développement (données fictives)', OUT], { stdio: 'inherit' });
  console.log('images :', frames.length, '→', OUT);
})();
