// Vidéo AVANT / APRÈS de la phase 3 (mes ventes / références du marché, prix du marché, biens similaires,
// ouverture rapide) → segments MP4 1920 × 1080. « Avant » : version de la phase 2 (MPM_AVANT, ex. http://localhost:8091) ;
// « Après » : version développée (http://localhost:8090). Même base Supabase LOCALE, mêmes biens fictifs.
// Usage : node record-phase3-avant-apres.cjs <sortie>      (préparation des biens fictifs : record-phase3-simulation.cjs <sortie> prep)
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
  // Bascule entre l'ancienne et la nouvelle version (le studio est servi par chacune)
  let blink = async () => {};
  const version = async (url) => { BASE = url; await page.goto(`${BASE}/studio.html`); if (mobile) await page.evaluate(() => setMode('mobile')); await blink(); await loadApp(); };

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
  blink = () => page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:.01;'; document.body.append(d); setInterval(() => { d.style.background = d.style.background === 'red' ? 'blue' : 'red'; }, 100); });
  await blink();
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
  const R = JSON.parse(process.env.MPM_RESULTS || '{}');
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
  await version(AVANT);
  await rec();
  await card(`<div><img src="/icons/icon.svg" alt=""><h1>MyPinMap · phase 3 développée</h1><div class="tag">Avant / après · ordinateur et smartphone</div>
    <p>Chez le client : montrer <b>ce que j’ai vendu</b> autour de chez lui, pour des biens <b>similaires au sien</b>.<br>Le marché reste un repère discret, qui ne se mélange plus à mes ventes.</p>
    <p style="font-size:17px">Environnement de test local · toutes les transactions sont fictives · rien n’est en ligne</p></div>`);
  await wait(7500);
  await card('');
  await cap('1', 'Avant · Gilly : mes ventes et les ventes des autres se mélangent<small>Mêmes repères, mêmes fiches, aucun moyen de les séparer.</small>');
  await searchGilly();
  await f.evaluate(async () => (await import('/js/map.js')).getMap().flyTo([50.4262, 4.4968], 16, { duration: 1.2 })); await wait(2500);
  await point('#map', 3000);
  await point('#results-list .ref >> nth=1', 2500);
  await hide();
  await segment('a10-avant-melange');

  // ================= Après : deux familles bien distinctes
  await version(APRES); await rec();
  await cap('2', 'Après · Mes ventes en couleur, le marché en gris<small>Repère plein rouge (ventes) ou bleu (locations) pour moi ; blanc à contour gris pour les références du marché.</small>');
  await searchGilly();
  await f.evaluate(async () => (await import('/js/map.js')).getMap().flyTo([50.4262, 4.4968], 16, { duration: 1.2 })); await wait(2200);
  await point(pin('Rue Pirotia 10'), 2800);
  await point(pin('Rue Sart-Allet 27'), 3200);
  await cap('2', 'Après · Dans la liste aussi : la mention « Marché », une fiche plus discrète');
  await point('#results-list .ref.ref-market', 3200);
  await hide();
  await segment('b10-apres-distinction');

  await rec();
  await cap('2', 'Après · Un appui : « Mes ventes », « Marché » ou « Tout »<small>Carte et liste changent ensemble ; les nombres sont indiqués sur chaque bouton.</small>');
  await tap('[data-origin-view=moi]', 2600);
  await point('#map', 2200);
  await tap('[data-origin-view=marche]', 2600);
  await point('#map', 2000);
  await tap('[data-origin-view=all]', 1500);
  await cap('2', 'Après · Prix du marché : 3 chiffres, hors mes ventes<small>Nombre de références, prix médian, prix médian au m². Masqué en « Mes ventes ».</small>');
  await point('#market-card', 4200);
  await hide();
  await segment('b20-apres-bascule');

  await rec();
  await cap('2', 'Après · Encodage : « Ma vente » ou « Référence du marché »<small>Un interrupteur en tête de l’encodage rapide et du formulaire complet. Toujours manuel, aucune importation.</small>');
  await tap('#add-btn', 1500);
  await point('.origin-toggle', 1800);
  await tap('[data-origin=marche]', 1500);
  await point('#origin-hint', 2500);
  await tap('[data-origin=moi]', 1200);
  await tap('[data-act=cancel]', 1200);
  await hide();
  await segment('b30-apres-encodage');

  // ================= Chez le client
  await version(AVANT); await rec();
  await cap('1', 'Avant · Chez le client, Rue Pirotia 20 : tout ce qui est autour<small>Ventes, locations, maisons, appartements, terrains : à trier soi-même devant le client.</small>');
  await searchClient();
  await point('#results-list', 3500);
  await point('#map', 2500);
  await hide();
  await segment('c10-avant-client');

  await version(APRES); await rec();
  await cap('2', 'Après · « Biens similaires au bien du client »<small>J’indique ce que je sais de sa maison : type, chambres, surface. Le reste peut rester vide.</small>');
  await searchClient();
  await tap('[data-mk=sim]', 1200);
  await tap('#sim-panel [data-b="1"]', 600);
  await tap('#sim-panel [data-b="-1"]', 600);
  await type('#sim-area', '130', 600);
  await point('.sim-range', 2500);
  await tap('#sim-panel [data-go]', 2000);
  await cap('2', 'Après · Seules les ventes comparables restent : même type, 2 à 4 chambres, 98 à 163 m²<small>Et les prix du marché de ces seuls biens similaires.</small>');
  await point('#sim-banner', 2800);
  await point('#market-card', 2800);
  await hide();
  await segment('c20-apres-similaires');

  await rec();
  await cap('2', 'Après · Je montre au client MA vente la plus proche : Rue Pirotia 10, à 30 m<small>Fiche, photos et historique de commercialisation, comme avant.</small>');
  await tap('[data-origin-view=moi]', 2000);
  await tap('#results-list .ref:has-text("Pirotia 10")', 2500);
  await f.waitForFunction(() => [...document.querySelectorAll('#sheet img')].some((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 }).catch(() => {});
  await point('#sheet .detail-price', 3200);
  await hide();
  await segment('c30-apres-fiche');

  // ================= Smartphone
  await mode('mobile'); await rec();
  await sd('Smartphone · après', 'Chez le client', 'Recherche autour de son adresse, puis <b>« Biens similaires »</b>.');
  await searchClient();
  await listFull();
  await tap('[data-mk=sim]', 1000);
  await tap('#sim-panel [data-go]', 1800);
  await sd('Smartphone · après', 'Mes ventes similaires', 'Un appui sur <b>« Mes ventes »</b> : le marché disparaît.');
  await tap('[data-origin-view=moi]', 2500);
  await tap('[data-origin-view=all]', 1800);
  await sd('Smartphone · après', 'Sur la carte', 'Mes ventes en couleur, le marché en gris discret.');
  await f.evaluate(() => document.querySelector('#results').setAttribute('data-state', 'peek')); await wait(3500);
  await hide();
  await segment('d10-smartphone');

  // ================= Résultats
  await mode('desktop'); await rec();
  const P = R.perf || {};
  const row = (l, a, b, ok) => `<tr><td style="padding:8px 14px;text-align:left">${l}</td><td style="padding:8px 14px">${a}</td><td style="padding:8px 14px;color:${ok ? '#9be3b5' : '#F2B84B'};font-weight:700">${b}</td></tr>`;
  await card(`<div style="max-width:1200px"><div class="tag">Ouverture rapide · iPhone simulé (processeur ×4 plus lent, 4G), 5 000 transactions fictives</div><h1 style="font-size:38px">Ouverture de MyPinMap</h1>
    <table style="margin:18px auto 0;font-size:21px;border-collapse:collapse;background:#1d4550;border-radius:14px">
      <tr style="color:#9fb6bb"><td style="padding:8px 14px"></td><td style="padding:8px 14px">Avant</td><td style="padding:8px 14px">Après</td></tr>
      ${row('Serveur qui compresse (comme en ligne)', P.gzAvant, P.gzApres, true)}
      ${row('Serveur local sans compression', P.rawAvant, P.rawApres, true)}
      ${row('Données téléchargées', P.kbAvant, P.kbApres, true)}
    </table>
    <p>Une seule demande compacte au lieu de douze, lancée dès la connexion. Objectif : moins de 4 s.</p></div>`);
  await wait(11000);
  await card(`<div style="max-width:1100px"><div class="tag">Tests automatiques</div><h1 style="font-size:38px">${R.total || ''} tests réussis</h1>
    <p style="font-size:21px">${R.detail || ''}</p>
    <p style="font-size:17px">Design, couleurs, encodage manuel et fonctionnalités existantes inchangés.</p></div>`);
  await wait(9000);
  await card(`<div><img src="/icons/icon.svg" alt=""><h1>Phase 3 terminée en local</h1><div class="tag">À valider avant la phase 4</div>
    <p>Rien n’est en ligne, aucune dépense. Données fictives uniquement.</p></div>`);
  await wait(6000);
  await segment('z99-fin');
  await browser.close();
})();
