// Vidéo de présentation AVANT développement de la phase 3 révisée (mes ventes / marché, biens similaires) → segments MP4 1920 × 1080.
// N'ajoute rien à l'application : la phase 3 est un PROTOTYPE superposé (proto-phase3.js, mêmes styles)
// qui filtre et calcule réellement sur les biens fictifs affichés. Base Supabase LOCALE, données fictives.
// Usage : node record-phase3-simulation.cjs <sortie> [prep]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const OUTDIR = process.argv[2] || path.join(__dirname, 'phase3-simulation');
const FRAMES = path.join(OUTDIR, 'frames');
const MODE = process.argv[3] || 'film';
const BASE = 'http://localhost:8090';
const USER = 'proprio@exemple.test', PASS = 'Essai-MyPinMap-2026';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const MK_CSS = /const CSS = `([\s\S]*?)`;/.exec(fs.readFileSync(path.join(__dirname, '../maquettes/maquettes.cjs'), 'utf8'))[1];
let PROTO = false;
// Références « du marché » de la simulation (biens fictifs que je n'ai pas vendus moi-même)
const MARKET = ['Rue de l’Oseraie 12', 'Rue du Fayt 4', 'Rue Sart-Allet 27', 'Rue de la Poudrière 52', 'Rue Émile Vandervelde 15', 'Chaussée de Bruxelles 210', 'Rue de Heigne 5', 'Rue de la Villette 60', 'Avenue Meurée 8', 'Rue Pirotia 25', 'Rue Houtart 33'];
fs.mkdirSync(OUTDIR, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: 'fr-BE', timezoneId: 'Europe/Brussels', acceptDownloads: true });
  // Toute fiche créée pendant le tournage est marquée « Démo – données fictives »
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
  const loadApp = async (view = { lat: 50.4245, lng: 4.4975, zoom: 15 }) => {
    await page.evaluate((v) => { sessionStorage.clear(); localStorage.removeItem('mpm_draft_v1'); localStorage.setItem('mpm_map_v1', JSON.stringify(v)); document.querySelector('#app').src = '/'; }, view);
    await wait(600);
    f = page.frame({ name: 'app' });
    await f.waitForSelector('#results-list .ref, #results-list .empty, #login:not([hidden])', { state: 'attached', timeout: 20000 });
    if (mobile) await f.evaluate(() => { document.documentElement.style.overflow = 'hidden'; document.body.style.overflow = 'hidden'; });
    await wait(2200);
    if (PROTO) await inject();
  };

  // ---------- Préparation hors caméra : base locale isolée, biens fictifs
  await page.evaluate(() => { localStorage.clear(); });
  await loadApp();
  if (await f.isVisible('#login')) {
    await f.fill('input[name=email]', USER); await f.fill('input[name=password]', PASS);
    await f.click('#login-form button[type=submit]'); await f.waitForSelector('#app:not([hidden])');
  }
  const inject = async () => {
    await f.addScriptTag({ type: 'module', content: `import { install } from '/proto-phase3.js'; install(${JSON.stringify({ mkCss: MK_CSS, ribbon: 'Maquette <i>·</i> mes ventes et marché <i>·</i> données fictives', market: MARKET })});` });
    await f.waitForFunction(() => window.__mk3, null, { timeout: 10000 });
    await wait(300);
  };
  // ---------- Préparation hors caméra (une fois) : biens FICTIFS supplémentaires, base locale
  if (MODE === 'prep') {
    await loadApp();
    if (await f.isVisible('#login')) {
      await f.fill('input[name=email]', USER); await f.fill('input[name=password]', PASS);
      await f.click('#login-form button[type=submit]'); await f.waitForSelector('#app:not([hidden])');
    }
    const r = await f.evaluate(async () => {
      const { api, uuid } = await import('/js/api.js');
      const C = { commune: 'Charleroi', commune_ins: '52011' };
      const G = { ...C, postal_code: '6060', localite: 'Gilly' }, J = { ...C, postal_code: '6040', localite: 'Jumet' }, M = { ...C, postal_code: '6001', localite: 'Marcinelle' };
      const photo = async (file) => { const id = uuid(); const b = await (await fetch(`/demo-photos/${file}.jpg`)).blob(); await api(`/photos/${id}`, { method: 'POST', raw: new Blob([b], { type: 'image/jpeg' }) }); return [{ id, room: 'Façade' }]; };
      const save = async (a, u, t, file) => { const photos = file ? await photo(file) : []; await api('/save', { method: 'POST', body: { address: { ...a, position_source: 'icar', is_demo: true }, unit: { ...u, is_demo: true }, transaction: { ...t, id: uuid(), is_demo: true, photo_id: photos[0]?.id ?? null }, photos } }); };
      const A = (L, street, number, lat, lng) => ({ ...L, id: uuid(), street, number, lat, lng });
      const U = (label = null) => ({ id: uuid(), label });
      const V = (o) => ({ kind: 'vente', ...o }), Lo = (o) => ({ kind: 'location', ...o });
      await save(A(G, 'Rue de l’Oseraie', '12', 50.4291, 4.5021), U(), V({ tx_date: '2025-06-02', price: 238000, asking_price: 249000, listed_on: '2025-03-10', tx_date_event: 'compromis', property_type: 'maison', bedrooms: 3, living_area: 135, land_area: 420, garden: 1, terrace: 1, parking: 1, condition: 'bon', peb: 'D' }), 'oseraie');
      await save(A(G, 'Rue du Fayt', '4', 50.4205, 4.4912), U(), V({ tx_date: '2025-03-21', price: 215000, property_type: 'maison', bedrooms: 2, living_area: 118, land_area: 180, garden: 0, terrace: 1, condition: 'a_rafraichir', peb: 'E' }), 'fayt');
      const fl = A(G, 'Chaussée de Fleurus', '112', 50.4232, 4.4889);
      await save(fl, U('Appartement 1er étage'), V({ tx_date: '2026-05-12', price: 168000, asking_price: 175000, listed_on: '2026-02-20', price_changes: [{ date: '2026-04-01', amount: 169000 }], tx_date_event: 'compromis', property_type: 'appartement', bedrooms: 2, living_area: 82, terrace: 1, condition: 'renove', peb: 'C' }), 'sejour-clair');
      await save(fl, U('Appartement 2e étage'), Lo({ tx_date: '2026-03-01', rent: 780, charges: 80, asking_rent: 795, listed_on: '2026-02-05', property_type: 'appartement', bedrooms: 2, living_area: 80, terrace: 1, condition: 'renove', peb: 'C' }));
      await save(A(G, 'Rue Sart-Allet', '27', 50.4301, 4.4951), U(), V({ tx_date: '2026-09-03', price: 262000, asking_price: 275000, listed_on: '2026-06-15', tx_date_event: 'compromis', property_type: 'maison', bedrooms: 4, living_area: 142, land_area: 390, garden: 1, parking: 1, condition: 'bon', peb: 'C' }), 'jardin');
      await save(A(G, 'Rue de la Poudrière', '52', 50.4229, 4.5003), U(), V({ tx_date: '2024-11-28', price: 199000, asking_price: 210000, listed_on: '2024-09-02', tx_date_event: 'compromis', property_type: 'maison', bedrooms: 3, living_area: 125, land_area: 240, garden: 1, condition: 'a_rafraichir', peb: 'E' }));
      await save(A(G, 'Rue Ferme Blanche', '88', 50.4262, 4.4931), U('Appartement rez'), V({ tx_date: '2026-02-10', price: 149000, asking_price: 159000, listed_on: '2025-11-18', price_changes: [{ date: '2026-01-05', amount: 152000 }], tx_date_event: 'compromis', property_type: 'appartement', bedrooms: 1, living_area: 74, condition: 'bon', peb: 'D' }));
      await save(A(G, 'Rue Émile Vandervelde', '15', 50.4196, 4.4968), U(), V({ tx_date: '2019-01-01', tx_date_precision: 'annee', price: 175000, property_type: 'maison', bedrooms: 3, living_area: 120, garden: 1, condition: 'bon' }));
      await save(A(G, 'Rue des Haies', '40', 50.4318, 4.5048), U(), V({ tx_date: '2026-07-20', price: 69000, property_type: 'terrain', land_area: 820 }));
      await save(A(G, 'Rue Pirotia', '25', 50.4257, 4.4983), U(), Lo({ tx_date: '2026-08-15', rent: 1050, asking_rent: 1100, listed_on: '2026-07-01', property_type: 'maison', bedrooms: 3, living_area: 130, garden: 1, condition: 'bon', peb: 'D' }), 'pirotia');
      await save(A(G, 'Rue de la Station', '14', 50.4214, 4.4951), U('Studio'), Lo({ tx_date: '2025-09-01', rent: 540, charges: 45, listed_on: '2025-08-10', property_type: 'studio', bedrooms: 0, living_area: 36, condition: 'bon', peb: 'D' }));
      await save(A(G, 'Rue Ferme Blanche', '12', 50.4252, 4.4967), U('Appartement rez'), Lo({ tx_date: '2025-07-15', rent: 650, charges: 60, asking_rent: 650, property_type: 'appartement', bedrooms: 1, living_area: 62, condition: 'renove', peb: 'C' }));
      await save(A(J, 'Chaussée de Bruxelles', '210', 50.4447, 4.4262), U(), V({ tx_date: '2026-04-18', price: 205000, asking_price: 219000, listed_on: '2026-01-22', tx_date_event: 'compromis', property_type: 'maison', bedrooms: 3, living_area: 130, garden: 1, condition: 'bon', peb: 'D' }));
      await save(A(J, 'Rue de Heigne', '5', 50.4473, 4.4321), U(), V({ tx_date: '2025-12-02', price: 178000, property_type: 'maison', bedrooms: 3, living_area: 110, condition: 'a_rafraichir', peb: 'E' }));
      await save(A(J, 'Rue Houtart', '33', 50.4412, 4.4229), U('Appartement 2e'), V({ tx_date: '2026-10-07', price: 155000, asking_price: 162000, listed_on: '2026-08-01', tx_date_event: 'compromis', property_type: 'appartement', bedrooms: 2, living_area: 78, condition: 'bon', peb: 'C' }));
      await save(A(M, 'Rue de la Villette', '60', 50.3958, 4.4452), U(), V({ tx_date: '2026-06-30', price: 249000, asking_price: 259000, listed_on: '2026-04-02', tx_date_event: 'compromis', property_type: 'maison', bedrooms: 3, living_area: 145, garden: 1, parking: 1, condition: 'renove', peb: 'C' }));
      await save(A(M, 'Avenue Meurée', '8', 50.3921, 4.4387), U('Appartement'), V({ tx_date: '2025-10-20', price: 172000, property_type: 'appartement', bedrooms: 2, living_area: 88, condition: 'bon', peb: 'C' }));
      return (await api('/references')).stats;
    });
    console.log('préparé :', r);
    await browser.close(); return;
  }
  await loadApp();

  // ---------- Capture par segments
  const cdp = await ctx.newCDPSession(page);
  let frames = [], seg = 0;
  fs.rmSync(FRAMES, { recursive: true, force: true }); fs.mkdirSync(FRAMES);
  cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
    const file = path.join(FRAMES, `s${seg}-${String(frames.length).padStart(5, '0')}.jpg`);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    frames.push({ file, t: metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:.01;'; document.body.append(d); setInterval(() => { d.style.background = d.style.background === 'red' ? 'blue' : 'red'; }, 100); });
  const rec = () => cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  const stop = () => cdp.send('Page.stopScreencast');
  const encode = (name) => {
    if (frames.length < 2) return;
    frames.push({ file: frames[frames.length - 1].file, t: frames[frames.length - 1].t + 0.4 });
    let list = 'ffconcat version 1.0\n';
    for (let i = 0; i < frames.length - 1; i++) list += `file '${frames[i].file}'\nduration ${Math.min(Math.max(frames[i + 1].t - frames[i].t, 0.001), 6).toFixed(4)}\n`;
    list += `file '${frames[frames.length - 1].file}'\n`;
    const lf = path.join(OUTDIR, `${name}.txt`);
    fs.writeFileSync(lf, list);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lf, '-vf', 'scale=1920:1080:flags=lanczos,fps=30,format=yuv420p',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', path.join(OUTDIR, `${name}.mp4`)], { stdio: 'inherit' });
    console.log('segment', name, frames.length);
  };
  const segment = async (name) => { await stop(); await wait(300); encode(name); frames = []; seg++; };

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
    await page.evaluate(([a, b]) => cursorTo(a, b), [x, y]); await wait(650);
    await page.evaluate(([a, b]) => ripple(a, b), [x, y]);
    await loc.click(); await wait(after);
  };
  const type = async (sel, text, after = 500) => { await tap(sel, 250); await f.locator(sel).first().pressSequentially(text, { delay: 65 }); await wait(after); };
  const point = async (sel, ms) => { const { x, y } = await box(sel); await page.evaluate(([a, b]) => cursorTo(a, b), [x, y]); await wait(ms); };
  const cap = (n, html) => page.evaluate(([a, b]) => caption(a, b), [n, html]);
  const sd = (a, b, c) => page.evaluate(([x, y, z]) => side(x, y, z), [a, b, c]);
  const card = (html) => page.evaluate((h) => window.card(h), html);
  const hide = () => page.evaluate(() => cursorHide());
  const scrollIn = (sel, top) => f.locator(sel).first().evaluate((el, t) => el.scrollBy({ top: t, behavior: 'smooth' }), top);
  const scrollTo = (sel, inner) => f.locator(inner).first().evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'start' })).then(() => wait(900));
  const mode = async (m) => { mobile = m === 'mobile'; await page.evaluate((x) => setMode(x), m); await loadApp(); };
  const chapter = async (n, title, text, ms = 4500) => { await card(`<div><div class="tag">${n}</div><h1>${title}</h1><p>${text}</p></div>`); await wait(ms); };
  const searchGilly = async () => {
    await type('#search-input', 'Gilly', 300);
    await f.waitForSelector('#suggestions .sugg-tag.localite');
    await f.waitForFunction(() => !/Recherche des adresses/.test(document.querySelector('#suggestions')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
    await wait(400);
    await tap('#suggestions .sugg:has(.sugg-tag.localite)', 1800);
  };
  const listFull = async () => { if (mobile) { await f.evaluate(() => document.querySelector('#results').setAttribute('data-state', 'full')); await wait(500); } };
  const BOX = 'display:block;background:#1d4550;border:2px solid #2f5f6b;border-radius:14px;padding:14px 18px;text-align:left';
  const PERF = JSON.parse(process.env.MPM_PERF || '{}');
  const pin = (street) => `.leaflet-marker-icon[title="${street}"]`;
  const searchClient = async () => {
    await type('#search-input', 'Rue Pirotia 20 Gilly', 300);
    await f.waitForSelector('#suggestions .sugg:has(.sugg-tag:text("Autour"))', { timeout: 20000 });
    await f.waitForFunction(() => !/Recherche des adresses/.test(document.querySelector('#suggestions')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
    await wait(400);
    await tap('#suggestions .sugg:has(.sugg-tag:text("Autour")) >> nth=0', 2000);
  };

  // ================= Ouverture
  await rec();
  await card(`<div><img src="/icons/icon.svg" alt=""><h1>MyPinMap · phase 3</h1><div class="tag">Mes ventes d’abord, le marché en repère · présentation avant développement</div>
    <p>Chez le client : montrer <b>ce que j’ai vendu</b> autour de chez lui, pour des biens <b>similaires au sien</b>.<br>Les prix du marché restent discrets et ne se mélangent pas à mes ventes.</p>
    <p style="font-size:17px">Maquette superposée à l’application réelle · toutes les transactions sont fictives · rien n’est encore développé</p></div>`);
  await wait(8000);
  await card('');
  await cap('1', 'Aujourd’hui · Gilly : mes ventes et les autres références se mélangent<small>Mêmes repères, mêmes fiches : impossible de distinguer d’un coup d’œil ce que j’ai vendu moi-même.</small>');
  await searchGilly();
  await f.evaluate(async () => (await import('/js/map.js')).getMap().flyTo([50.4262, 4.4968], 16, { duration: 1.2 })); await wait(2500);
  await point('#map', 3500);
  await hide();
  await segment('a10-aujourdhui');

  // ================= Maquette : deux familles bien distinctes
  PROTO = true; await loadApp(); await rec();
  await cap('2', 'Maquette · mes ventes en couleur, le marché en gris<small>Repère plein rouge (ventes) ou bleu (locations) pour mes transactions ; repère blanc à contour gris pour les références du marché.</small>');
  await searchGilly();
  await f.evaluate(async () => (await import('/js/map.js')).getMap().flyTo([50.4262, 4.4968], 16, { duration: 1.2 })); await wait(2200);
  await point(pin('Rue Pirotia 43'), 3000);
  await point(pin('Rue Sart-Allet 27'), 3500);
  await cap('2', 'Dans la liste aussi : la mention « Marché » et une fiche plus discrète');
  await point('#results-list .ref.mk-mref', 3500);
  await hide();
  await segment('b10-distinction');

  await rec();
  await cap('3', 'Un appui : « Mes ventes », « Marché » ou « Tout »<small>Devant le client, je n’affiche que mes ventes ; le marché reste à un appui.</small>');
  await tap('#mk3-top [data-origin=mine]', 2800);
  await point('#map', 2500);
  await tap('#mk3-top [data-origin=market]', 2800);
  await point('#map', 2200);
  await tap('#mk3-top [data-origin=all]', 1600);
  await cap('3', 'Prix du marché : 3 chiffres seulement, hors mes ventes<small>Nombre de références, prix médian, prix médian au m². Rien de plus.</small>');
  await point('#mk3-market', 4500);
  await hide();
  await segment('b20-bascule');

  // ================= Chez le client : biens similaires
  await rec();
  await cap('4', 'Chez le client, Rue Pirotia 20 : recherche autour de son adresse');
  await f.click('#search-clear').catch(() => {}); await wait(500);
  await searchClient();
  await cap('4', '« Biens similaires au bien du client »<small>J’indique ce que je sais de sa maison : type, chambres, surface. Le reste peut rester vide.</small>');
  await tap('[data-mk3=sim]', 1200);
  await tap('#mk3-simpanel [data-b="1"]', 700);
  await tap('#mk3-simpanel [data-b="-1"]', 700);
  await point('#mk3-simpanel p:last-of-type', 2500);
  await tap('#mk3-simpanel [data-go]', 2200);
  await cap('4', 'Seules les ventes comparables restent : même type, 2 à 4 chambres, 98 à 163 m²<small>Mes ventes en couleur, le marché en gris, et les prix du marché de ces seuls biens similaires.</small>');
  await point('#mk3-top .mk3-sim', 3000);
  await point('#mk3-market', 3000);
  await point('#map', 2500);
  await hide();
  await segment('c10-similaires');

  await rec();
  await cap('5', 'Je montre au client MA vente la plus proche : Rue Pirotia 10, à 30 m<small>La fiche, les photos et l’historique de commercialisation, comme aujourd’hui.</small>');
  await tap('#mk3-top [data-origin=mine]', 2200);
  await tap('#results-list .ref:has-text("Pirotia 10")', 2500);
  await f.waitForFunction(() => [...document.querySelectorAll('#sheet img')].some((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 }).catch(() => {});
  await point('#sheet .detail-price', 3500);
  await hide();
  await segment('c20-fiche');

  // ================= Smartphone
  await mode('mobile'); await rec();
  await sd('6 · maquette', 'Smartphone, chez le client', 'Recherche autour de son adresse, puis <b>« Biens similaires »</b>.');
  await searchClient();
  await listFull();
  await tap('[data-mk3=sim]', 1200);
  await tap('#mk3-simpanel [data-go]', 2000);
  await sd('6 · maquette', 'Mes ventes similaires d’abord', 'Le prix du marché en 3 chiffres, puis mes ventes comparables autour de chez lui.');
  await wait(3500);
  await sd('6 · maquette', 'Sur la carte', 'Mes ventes en couleur, le marché en gris discret : rien ne se mélange.');
  await tap('#results-head', 2500).catch(() => {});
  await f.evaluate(() => document.querySelector('#results').setAttribute('data-state', 'peek')); await wait(3500);
  await hide();
  await segment('d10-smartphone');

  // ================= Encodage, liste rapide, questions
  await mode('desktop'); await rec();
  await card(`<div style="max-width:1150px;text-align:left"><div class="tag" style="text-align:center">Encodage : toujours manuel, un seul choix en plus</div><h1 style="font-size:36px;text-align:center">« Ma vente » ou « Référence du marché »</h1>
    <div style="margin-top:18px;display:grid;grid-template-columns:1fr 1fr;gap:14px;font-size:19px">
      <span style="${BOX}"><b style="color:#F2B84B">Ma vente / ma location</b><br>Ce que j’ai réalisé moi-même. Repère en couleur. C’est le cas de toutes les fiches existantes.</span>
      <span style="${BOX}"><b style="color:#F2B84B">Référence du marché</b><br>Une vente d’une autre agence, connue par le notaire ou une connaissance. Repère gris. Photos facultatives.</span>
    </div><p style="text-align:center">Un interrupteur en tête du formulaire et de l’encodage rapide ; modifiable à tout moment. Aucune importation.</p></div>`);
  await wait(11000);
  const row = (l, a, b, ok) => `<tr><td style="padding:8px 14px;text-align:left">${l}</td><td style="padding:8px 14px">${a}</td><td style="padding:8px 14px;color:${ok ? '#9be3b5' : '#F2B84B'};font-weight:700">${b}</td></tr>`;
  await card(`<div style="max-width:1200px"><div class="tag">Liste rapide · test de charge réel, 5 000 transactions fictives</div><h1 style="font-size:38px">Filtres et fiches : déjà rapides</h1>
    <table style="margin:18px auto 0;font-size:20px;border-collapse:collapse;background:#1d4550;border-radius:14px">
      <tr style="color:#9fb6bb"><td style="padding:8px 14px"></td><td style="padding:8px 14px">Ordinateur</td><td style="padding:8px 14px">iPhone ralenti ×4, 4G</td></tr>
      ${row('Changer de filtre', PERF.dFiltre, PERF.mFiltre, true)}
      ${row('Recherche commune / rayon', PERF.dRayon, PERF.mRayon, true)}
      ${row('Ouvrir une fiche', PERF.dFiche, PERF.mFiche, true)}
      ${row('Ouverture de MyPinMap', PERF.dOuv, PERF.mOuv + ' · objectif sous 4 s', false)}
    </table>
    <p>Reste à accélérer <b>l’ouverture sur smartphone</b> avec beaucoup de transactions.</p></div>`);
  await wait(11000);
  await card(`<div style="max-width:1150px;text-align:left"><div class="tag" style="text-align:center">À valider avant le développement</div><h1 style="font-size:36px;text-align:center">Vos derniers choix</h1>
    <div style="margin-top:18px;display:grid;grid-template-columns:1fr 1fr;gap:14px;font-size:19px">
      <span style="${BOX}"><b style="color:#F2B84B">1. À l’ouverture</b><br>Afficher « Tout » (proposé) ou seulement « Mes ventes » ?</span>
      <span style="${BOX}"><b style="color:#F2B84B">2. Biens similaires</b><br>±1 chambre et surface ±25 % : est-ce la bonne tolérance ?</span>
      <span style="${BOX}"><b style="color:#F2B84B">3. Surface inconnue</b><br>Une de mes ventes sans surface : l’exclure des similaires (proposé) ?</span>
      <span style="${BOX}"><b style="color:#F2B84B">4. Ouverture rapide</b><br>Objectif : moins de 4 s sur smartphone avec 5 000 transactions</span>
    </div><p style="text-align:center">Détails : document « MyPinMap-phase3-specification ».</p></div>`);
  await wait(12000);
  await card(`<div><img src="/icons/icon.svg" alt=""><h1>Phase 3 · présentation révisée</h1><div class="tag">Aucun développement avant votre validation</div>
    <p>Design, couleurs et encodage manuel inchangés. Données fictives uniquement.</p></div>`);
  await wait(6000);
  await segment('z99-fin');
  await browser.close();
})();
