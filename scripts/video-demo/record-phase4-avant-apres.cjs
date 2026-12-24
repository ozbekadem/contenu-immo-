// Vidéo AVANT / APRÈS de la phase 4 (comparer 2 à 4 biens côte à côte) → segments MP4 1920 × 1080.
// « Avant » : phase 3 figée (MPM_AVANT, ex. http://localhost:8091) ; « Après » : version développée (http://localhost:8090).
// Même base Supabase LOCALE, mêmes biens fictifs (préparation : voir record-phase4-simulation.cjs prep).
// Usage : node record-phase4-avant-apres.cjs <sortie>
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const OUTDIR = process.argv[2] || path.join(__dirname, 'phase3-simulation');
const FRAMES = path.join(OUTDIR, 'frames');
const MODE = process.argv[3] || 'film';
let BASE = 'http://localhost:8090';
const APRES = BASE, AVANT = process.env.MPM_AVANT || 'http://localhost:8091';
const USER = 'proprio@exemple.test', PASS = 'Essai-MyPinMap-2026';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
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
    if (await f.isVisible('#login').catch(() => false)) {
      await f.fill('input[name=email]', USER); await f.fill('input[name=password]', PASS);
      await f.click('#login-form button[type=submit]'); await f.waitForSelector('#results-list .ref', { state: 'attached', timeout: 30000 });
      if (mobile) await f.evaluate(() => { document.documentElement.style.overflow = 'hidden'; document.body.style.overflow = 'hidden'; });
      await wait(2200);
    }
  };

  // ---------- Préparation hors caméra : base locale isolée, biens fictifs
  await page.evaluate(() => { localStorage.clear(); });
  await loadApp();
  if (await f.isVisible('#login')) {
    await f.fill('input[name=email]', USER); await f.fill('input[name=password]', PASS);
    await f.click('#login-form button[type=submit]'); await f.waitForSelector('#app:not([hidden])');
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
  // pixel clignotant : force une image toutes les 100 ms (les cartons fixes gardent leur durée)
  const blink = () => page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:.01;'; document.body.append(d); setInterval(() => { d.style.background = d.style.background === 'red' ? 'blue' : 'red'; }, 100); });
  await blink();
  // Bascule entre la phase 3 figée et la phase 4 (le studio est servi par chacune)
  const version = async (url) => { BASE = url; await page.goto(`${BASE}/studio.html`); if (mobile) await page.evaluate(() => setMode('mobile')); await blink(); await loadApp(); };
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
    if (mobile) await f.evaluate(() => { document.scrollingElement.scrollTop = 0; document.scrollingElement.scrollLeft = 0; });
    if (mobile) await page.evaluate(() => { const sc = document.querySelector('#screen'); sc.scrollLeft = 0; sc.scrollTop = 0; });
    await wait(200);
    const b = await loc.boundingBox();
    return { loc, x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const tap = async (sel, after = 800) => {
    const { loc, x, y } = await box(sel);
    await page.evaluate(([a, b]) => cursorTo(a, b), [x, y]); await wait(650);
    await page.evaluate(([a, b]) => ripple(a, b), [x, y]);
    await loc.click();
    if (mobile) await page.evaluate(() => { const sc = document.querySelector('#screen'); sc.scrollLeft = 0; sc.scrollTop = 0; }); // cadre du téléphone (studio)
    if (mobile) await f.evaluate(() => { for (const e of [document.documentElement, document.body, ...document.querySelectorAll('#app, #app *:not(.leaflet-pane *)')]) if (e.scrollLeft && e.id !== 'cmp-scroll' && !e.classList.contains('cmp-chips')) e.scrollLeft = 0; });
    await wait(after);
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

  const pinStart = (street) => `.leaflet-marker-icon[title^="${street}"]`;
  const ref = (txt) => `#results-list .ref:has-text("${txt}")`;
  const pick = async (txt, after = 1300) => { await f.locator(ref(txt)).first().evaluate((el) => el.scrollIntoView({ block: 'nearest' })); await wait(300); await tap(`${ref(txt)} .cmp-pick`, after); };
  const similar = async () => {
    await tap('[data-mk=sim]', 1100);
    await type('#sim-area', '130', 400);
    await tap('#sim-panel [data-go]', 2000);
  };
  const R = JSON.parse(process.env.MPM_RESULTS || '{}');
  const cell = (row, i) => `#cmp-view tr:has(th:text-is("${row}")) td >> nth=${i}`;

  // ================= Ouverture
  await version(AVANT);
  await rec();
  await card(`<div><img src="/icons/icon.svg" alt=""><h1>MyPinMap · phase 4 développée</h1><div class="tag">Avant / après · ordinateur et smartphone</div>
    <p>Chez le client : choisir <b>2 à 4 références</b> dans la liste ou sur la carte,<br>puis les montrer <b>côte à côte</b>, sans rien mélanger ni rien inventer.</p>
    <p style="font-size:17px">Environnement de test local · toutes les transactions sont fictives · rien n’est en ligne</p></div>`);
  await wait(7500);
  await card('');
  await cap('1', 'Avant · chez le client, Rue Pirotia 20 : ses biens similaires<small>Pour comparer, j’ouvre les fiches une à une et je retiens les chiffres de tête.</small>');
  await searchClient();
  await similar();
  await tap('[data-origin-view=all]', 1500);
  await tap(`${ref('Rue Pirotia 10')} .ref-line >> nth=0`, 2200);
  await point('#sheet .detail-price', 1800);
  await tap('#sheet-next', 2000);
  await point('#sheet .detail-price', 1600);
  await tap('#sheet-next', 2000);
  await cap('1', 'Avant · aucune vue d’ensemble<small>Prix, m², état, PEB, délai : d’une fiche à l’autre, impossible de les voir ensemble.</small>');
  await point('#sheet .detail-price', 2500);
  await hide();
  await segment('a10-avant');

  // ================= Après : ordinateur
  await version(APRES);
  await rec();
  await cap('2', 'Après · une case « Comparer » sur chaque fiche de la liste<small>Même recherche, mêmes biens similaires. La fiche s’ouvre toujours d’un appui ailleurs.</small>');
  await searchClient();
  await similar();
  await tap('[data-origin-view=all]', 1500);
  await pick('Rue Pirotia 10', 1500);
  await pick('Rue Ferme Blanche 51', 1500);
  await pick('Rue de l’Oseraie 12', 1800);
  await cap('2', 'Le bandeau garde la sélection, sous la carte<small>Il ne recouvre jamais la liste, la carte ni la fiche. ✕ retire un bien.</small>');
  await point('#cmp-tray', 3200);
  await cap('2', 'Depuis la carte : j’ouvre un repère, puis « Ajouter à la comparaison »');
  await f.evaluate(async () => (await import('/js/map.js')).getMap().setView([50.4252, 4.4995], 16, { animate: false })); await wait(1200);
  await tap(pinStart('Rue de la Poudrière 52'), 2200);
  await point('#sheet [data-act=cmp]', 1400);
  await tap('#sheet [data-act=cmp]', 1800);
  await cap('2', 'Quatre biens au maximum<small>Au-delà, un message demande d’en retirer un : le tableau reste lisible.</small>');
  await point('#cmp-tray', 2500);
  await f.click('#sheet-close').catch(() => {}); await wait(600);
  await hide();
  await segment('b10-selection');

  await rec();
  await cap('3', 'Comparer : les quatre biens côte à côte');
  await tap('#cmp-tray [data-act=go]', 2500);
  await cap('3', 'Ma vente ou référence du marché, en tête de chaque colonne<small>Photo principale, adresse, vente ou location.</small>');
  await point('#cmp-view tr.first td >> nth=0', 2200);
  await point('#cmp-view tr.first td >> nth=2', 2600);
  await cap('3', 'Prix réellement obtenus et écarts par rapport au bien de référence<small>Le prix demandé est affiché à part, jamais comparé à un prix obtenu.</small>');
  await point(cell('Prix ou loyer réellement obtenu', 1), 2600);
  await point(cell('Prix ou loyer demandé (annonce)', 1), 2600);
  await point(cell('Prix au m²', 2), 2400);
  await cap('3', 'Distance à vol d’oiseau depuis l’adresse recherchée<small>Rue Pirotia 20 : l’adresse du client.</small>');
  await point(cell('Distance à vol d’oiseau', 3), 2800);
  await cap('3', 'Je choisis le bien de référence : les écarts sont recalculés<small>Aucune estimation : seulement les montants encodés.</small>');
  await tap('#cmp-view .cmp-setref >> nth=1', 2600);
  await point(cell('Prix ou loyer réellement obtenu', 0), 2600);
  await cap('3', 'Le bien à cette date, puis la transaction<small>Ce qui n’a pas été encodé reste « Inconnu » : jamais deviné, jamais compté comme 0.</small>');
  await f.locator('#cmp-scroll').evaluate((el) => el.scrollBy({ top: 420, behavior: 'smooth' })); await wait(1500);
  await point(cell('PEB', 1), 2600);
  await point(cell('Délai de commercialisation', 0), 3200);
  await hide();
  await segment('c10-tableau');

  await rec();
  await cap('4', '« Nouvelle comparaison » : la sélection repart de zéro<small>Un bouton « Annuler » permet de revenir en arrière.</small>');
  await tap('#cmp-view .cmp-bar [data-act=new]', 2200);
  await tap('#sim-banner [data-mk=sim-off]', 1500);
  await tap('#kind-seg [data-kind=all]', 1500);
  await cap('4', 'Une vente, une location et une annonce : rien n’est mélangé');
  await pick('Rue Pirotia 10', 1100);
  await pick('Rue Pirotia 25', 1100);
  await pick('Rue de l’Annonce 5', 1100);
  await pick('Rue de l’Oseraie 12', 1300);
  await tap('#cmp-tray [data-act=go]', 2500);
  await cap('4', 'Le loyer n’est jamais comparé à un prix de vente<small>Une référence pour les ventes, une autre pour les locations.</small>');
  await point(cell('Prix ou loyer réellement obtenu', 1), 3200);
  await cap('4', 'Une annonce sans prix obtenu : « Inconnu », non comparée<small>Son prix demandé reste affiché comme tel, à part.</small>');
  await point(cell('Prix ou loyer réellement obtenu', 2), 3000);
  await point(cell('Prix ou loyer demandé (annonce)', 2), 2800);
  await cap('4', 'Jamais de notes personnelles ni de source : le tableau peut être montré au client');
  await f.locator('#cmp-scroll').evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })); await wait(1400);
  await point('#cmp-view .cmp-note', 3500);
  await tap('#cmp-view .cmp-bar [data-act=new]', 1500);
  await hide();
  await segment('c20-separation');

  // ================= Smartphone : avant puis après
  mobile = true; await version(AVANT); await rec();
  await sd('5 · avant', 'Smartphone, chez le client', 'Pour comparer, j’ouvre <b>les fiches une à une</b>.');
  await searchClient();
  await listFull();
  await tap(`${ref('Rue Pirotia 10')} .ref-line >> nth=0`, 2200);
  await tap('#sheet-next', 2000);
  await wait(1200);
  await hide();
  await segment('d10-smartphone-avant');

  await version(APRES); await rec();
  await sd('5 · après', 'Je coche « Comparer »', 'Directement sur les fiches de la liste.');
  await searchClient();
  await listFull();
  await tap('[data-origin-view=all]', 1200);
  await pick('Rue Pirotia 10', 1100);
  await pick('Rue Sart-Allet 27', 1100);
  await pick('Rue de l’Oseraie 12', 1300);
  await sd('5 · après', 'Le bandeau, en bas', 'Il prend sa propre place : il ne cache ni la liste, ni la carte, ni « Ajouter un bien ».');
  await f.evaluate(() => document.querySelector('#results').setAttribute('data-state', 'peek')); await wait(2500);
  await tap('#cmp-tray [data-act=go]', 2200);
  await sd('5 · après', 'Côte à côte, au doigt', 'Les intitulés restent à gauche ; je fais glisser pour voir les autres biens.');
  await wait(1500);
  for (let k = 0; k < 2; k++) { await f.locator('#cmp-scroll').evaluate((el) => el.scrollBy({ left: el.clientWidth * 0.64, behavior: 'smooth' })); await wait(2200); }
  await f.locator('#cmp-scroll').evaluate((el) => el.scrollTo({ left: 0, behavior: 'smooth' })); await wait(1200);
  await sd('5 · après', 'Toutes les informations', 'Prix, m², distance, caractéristiques, date, délai. « Inconnu » quand ce n’est pas encodé.');
  await f.locator('#cmp-scroll').evaluate((el) => el.scrollBy({ top: 520, behavior: 'smooth' })); await wait(2600);
  await f.locator('#cmp-scroll').evaluate((el) => el.scrollBy({ top: 520, behavior: 'smooth' })); await wait(2600);
  await f.locator('#cmp-scroll').evaluate((el) => el.scrollTo({ top: 0, behavior: 'smooth' })); await wait(1200);
  await sd('5 · après', 'Nouvelle comparaison', 'Un appui vide la sélection pour le client suivant.');
  await tap('#cmp-view .cmp-intro [data-act=new]', 2500);
  await hide();
  await segment('d20-smartphone-apres');

  // ================= Fin : récapitulatif
  mobile = false; await page.evaluate(() => setMode('desktop')); await rec();
  await card(`<div style="max-width:1150px;text-align:left"><div class="tag" style="text-align:center">Phase 4 développée</div><h1 style="font-size:36px;text-align:center">Comparer 2 à 4 biens</h1>
    <div style="margin-top:18px;display:grid;grid-template-columns:1fr 1fr;gap:14px;font-size:19px">
      <span style="${BOX}"><b style="color:#F2B84B">Choisir</b><br>Case « Comparer » dans la liste, bouton dans la fiche ouverte depuis la carte. 4 au maximum. « Nouvelle comparaison » repart de zéro.</span>
      <span style="${BOX}"><b style="color:#F2B84B">Comparer</b><br>Photos, prix, prix au m², distance à vol d’oiseau, type, surfaces, chambres, état, PEB, jardin, terrasse, garage, date, délai.</span>
      <span style="${BOX}"><b style="color:#F2B84B">Ne rien mélanger</b><br>Ma vente ou marché en tête de colonne. Ventes et loyers jamais comparés entre eux. Prix demandé jamais comparé à un prix obtenu.</span>
      <span style="${BOX}"><b style="color:#F2B84B">Rien d’inventé, rien de privé</b><br>« Inconnu » quand rien n’est encodé. Aucune estimation. Jamais de notes ni de source. Aucune donnée modifiée.</span>
    </div>
    <p style="text-align:center;font-size:20px;margin-top:22px"><b style="color:#F2B84B">${R.total || ''} tests réussis</b> · ${R.detail || ''}</p></div>`);
  await wait(13000);
  await card(`<div><img src="/icons/icon.svg" alt=""><h1>Phase 4 · terminée</h1><div class="tag">La phase 5 attend votre validation</div>
    <p>Design, couleurs, simplicité et encodage manuel inchangés. Aucune modification de la base de données.<br>Données fictives uniquement · rien n’est en ligne · aucune dépense.</p></div>`);
  await wait(6500);
  await segment('z99-fin');
  await browser.close();
})();
