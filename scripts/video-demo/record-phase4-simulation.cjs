// Vidéo de présentation AVANT développement de la phase 4 (comparaison de 2 à 4 biens) → segments MP4 1920 × 1080.
// La phase 3 est réelle ; la comparaison est un PROTOTYPE superposé (proto-phase4.js, mêmes styles) qui lit les vraies
// fiches fictives affichées, sans rien enregistrer. Base Supabase LOCALE, données fictives.
// Préparation des biens : record-phase2-avant-apres.cjs prep, puis record-phase3-simulation.cjs prep, puis
// node record-phase4-simulation.cjs <sortie> prep (classement « marché » et une annonce sans prix obtenu).
// Usage : node record-phase4-simulation.cjs <sortie> [prep]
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
    await f.addScriptTag({ type: 'module', content: `import { install } from '/proto-phase4.js'; install();` });
    await f.waitForFunction(() => window.__mk4, null, { timeout: 10000 });
    await wait(300);
  };
  // ---------- Préparation hors caméra (une fois) : biens FICTIFS supplémentaires, base locale
  if (MODE === 'prep') {
    const r = await f.evaluate(async (MARKET) => {
      const { api, uuid } = await import('/js/api.js');
      const all = await api('/references');
      const out = [];
      // classement « référence du marché » des biens fictifs de la liste MARKET (comme dans la vidéo de la phase 3)
      for (const a of all.addresses) for (const u of a.units) for (const t of u.transactions) {
        if (MARKET.includes(`${a.street} ${a.number || ''}`.trim()) && t.origin !== 'marche') {
          const full = await api(`/units/${u.id}`); const ft = full.transactions.find((x) => x.id === t.id);
          const { photos, created_at, updated_at, archived_at, owner_id, unit_id, has_notes, ...tx } = ft;
          await api('/save', { method: 'POST', body: { address: { ...a, units: undefined }, unit: { id: u.id, label: u.label, is_demo: true }, transaction: { ...tx, origin: 'marche', source: 'Démo : confrère', is_demo: true }, photos: (photos || []).map((p) => ({ id: p.id, room: p.room })) } });
          out.push(`${a.street} ${a.number}`);
        }
      }
      if (!all.addresses.some((a) => a.street === 'Rue de l’Annonce')) {
        await api('/save', { method: 'POST', body: { address: { id: uuid(), street: 'Rue de l’Annonce', number: '5', postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011', lat: 50.4268, lng: 4.4962, position_source: 'manuel', is_demo: true },
          unit: { id: uuid(), label: null, is_demo: true }, transaction: { id: uuid(), kind: 'vente', tx_date: '2026-05-04', asking_price: 239000, listed_on: '2026-03-02', property_type: 'maison', bedrooms: 3, living_area: 135, land_area: 300, garden: 1, terrace: 1, condition: 'bon', origin: 'marche', source: 'Démo : annonce en ligne', is_demo: true } } });
      }
      return { marche: out, stats: (await api('/references')).stats };
    }, MARKET);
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
    if (mobile) await f.evaluate(() => { for (const e of [document.documentElement, document.body, ...document.querySelectorAll('#app, #app *:not(.leaflet-pane *)')]) if (e.scrollLeft && e.id !== 'cmp-scroll' && !e.classList.contains('cmpcs')) e.scrollLeft = 0; });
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
  const pick = (txt, after = 1300) => tap(`${ref(txt)} .cmp-pick`, after);
  const similar = async () => {
    await tap('[data-mk=sim]', 1100);
    await type('#sim-area', '130', 400);
    await tap('#sim-panel [data-go]', 2000);
  };

  // ================= Ouverture
  await rec();
  await card(`<div><img src="/icons/icon.svg" alt=""><h1>MyPinMap · phase 4</h1><div class="tag">Comparer des biens côte à côte · présentation avant développement</div>
    <p>Chez le client : choisir <b>2 à 4 références</b> dans la liste ou sur la carte, puis les voir <b>côte à côte</b> :<br>photos, prix, distance, surfaces, chambres, état, PEB, extérieurs, date et délai de vente.</p>
    <p style="font-size:17px">Maquette superposée à l’application réelle · toutes les transactions sont fictives · rien n’est encore développé</p></div>`);
  await wait(8500);
  await card('');
  PROTO = true; await loadApp();
  await cap('1', 'Chez le client, Rue Pirotia 20 : ses biens similaires<small>Maison, 3 chambres, 130 m² : la recherche de la phase 3, inchangée.</small>');
  await searchClient();
  await similar();
  await tap('[data-origin-view=all]', 1500);
  await cap('1', 'Une case « Comparer » sur chaque fiche de la liste<small>Mes transactions comme références du marché : je coche ce que je veux montrer.</small>');
  await pick('Rue Pirotia 10', 1500);
  await pick('Rue Ferme Blanche 51', 1500);
  await pick('Rue de l’Oseraie 12', 1800);
  await cap('1', 'Le bandeau garde ma sélection : 2 à 4 biens<small>Un appui sur ✕ retire un bien ; le premier choisi sert de référence pour les écarts.</small>');
  await point('#cmp-tray', 3500);
  await hide();
  await segment('a10-liste');

  await rec();
  await cap('2', 'Depuis la carte : j’ouvre un repère, puis « Ajouter à la comparaison »');
  await f.evaluate(async () => (await import('/js/map.js')).getMap().setView([50.4252, 4.4995], 16, { animate: false })); await wait(1200);
  await tap(pinStart('Rue de la Poudrière 52'), 2200);
  await point('#sheet .cmp-add', 1500);
  await tap('#sheet .cmp-add', 1800);
  await cap('2', 'Quatre biens au maximum<small>Au-delà, un message demande d’en retirer un : le tableau reste lisible, même sur smartphone.</small>');
  await point('#cmp-tray', 3000);
  await f.click('#sheet-close').catch(() => {}); await wait(600);
  await hide();
  await segment('b10-carte');

  await rec();
  await cap('3', 'Comparer : les quatre biens côte à côte');
  await tap('#cmp-tray [data-go]', 2500);
  await cap('3', 'Ma vente ou référence du marché : indiqué en tête de chaque colonne<small>Photo principale, adresse, vente ou location.</small>');
  await point('#cmp-table tr.first td.c >> nth=0', 2200);
  await point('#cmp-table tr.first td.c >> nth=2', 2600);
  await cap('3', 'Prix obtenus et écarts, par rapport au premier bien choisi<small>Prix demandé, prix au m², distance du bien du client.</small>');
  await point('#cmp-table tr.row >> nth=0', 3000);
  await point('#cmp-table tr.row >> nth=2', 3000);
  await point('#cmp-table tr.row >> nth=3', 2500);
  await cap('3', 'Le bien à cette date, puis la transaction<small>Ce qui n’a pas été encodé reste « Inconnu » : jamais deviné, jamais compté comme 0.</small>');
  await f.locator('#cmp-scroll').evaluate((el) => el.scrollBy({ top: 420, behavior: 'smooth' })); await wait(1500);
  await point('#cmp-table tr.row:has-text("PEB")', 3000);
  await point('#cmp-table tr.row:has-text("Délai")', 3500);
  await hide();
  await segment('c10-tableau');

  await rec();
  await cap('4', 'Une location ou une annonce dans la sélection : rien n’est mélangé');
  await tap('#cmp-view [data-close]', 1000);
  await tap('#sim-banner [data-mk=sim-off]', 1500);
  await tap('#kind-seg [data-kind=all]', 1500);
  await tap(`#cmp-tray [data-rm] >> nth=3`, 900);
  await tap(`#cmp-tray [data-rm] >> nth=1`, 900);
  await f.locator(ref('Rue Pirotia 25')).first().scrollIntoViewIfNeeded(); await wait(500);
  await pick('Rue Pirotia 25', 1200);
  await f.locator(ref('Rue de l’Annonce 5')).first().scrollIntoViewIfNeeded(); await wait(500);
  await pick('Rue de l’Annonce 5', 1200);
  await tap('#cmp-tray [data-go]', 2500);
  await cap('4', 'Le loyer n’est jamais comparé à un prix de vente<small>Les écarts se calculent entre ventes d’un côté, entre locations de l’autre.</small>');
  await point('#cmp-table tr.row >> nth=0', 3500);
  await cap('4', 'Une annonce sans prix obtenu : prix demandé affiché comme tel, non comparé<small>Prix d’annonce et prix réellement obtenu ne sont jamais mis sur le même plan.</small>');
  await point('#cmp-table tr.row >> nth=0', 3500);
  await point('#cmp-table tr.row >> nth=2', 3000);
  await tap('#cmp-view [data-close]', 1000);
  await f.evaluate(() => { const a = window.__mk4api; while (a.sel.length) a.toggle(a.sel[0]); });
  await hide();
  await segment('c20-separation');

  // ================= Smartphone
  await mode('mobile'); await rec();
  await sd('5 · maquette', 'Smartphone, chez le client', 'Je coche <b>« Comparer »</b> sur les fiches de la liste.');
  await searchClient();
  await listFull();
  await tap('[data-mk=sim]', 1000); await type('#sim-area', '130', 300); await tap('#sim-panel [data-go]', 1600);
  await tap('[data-origin-view=all]', 1200);
  await pick('Rue Pirotia 10', 1100);
  await pick('Rue de l’Oseraie 12', 1100);
  await pick('Rue Ferme Blanche 51', 1300);
  await sd('5 · maquette', 'Le bandeau en bas', 'Trois biens choisis : un appui sur <b>« Comparer »</b>.');
  await wait(2200);
  await tap('#cmp-tray [data-go]', 2200);
  await sd('5 · maquette', 'Côte à côte, au doigt', 'Les intitulés restent à gauche ; je fais glisser pour voir les autres biens.');
  await wait(1800);
  for (let k = 0; k < 2; k++) { await f.locator('#cmp-scroll').evaluate((el) => el.scrollBy({ left: el.clientWidth * 0.62, behavior: 'smooth' })); await wait(2200); }
  await f.locator('#cmp-scroll').evaluate((el) => el.scrollTo({ left: 0, behavior: 'smooth' })); await wait(1200);
  await sd('5 · maquette', 'Toutes les informations', 'Prix, m², distance, caractéristiques, date, délai. « Inconnu » quand ce n’est pas encodé.');
  await f.locator('#cmp-scroll').evaluate((el) => el.scrollBy({ top: 520, behavior: 'smooth' })); await wait(2800);
  await f.locator('#cmp-scroll').evaluate((el) => el.scrollBy({ top: 520, behavior: 'smooth' })); await wait(2800);
  await hide();
  await segment('d10-smartphone');

  // ================= Fin : ce qui sera développé, questions
  await mode('desktop'); await rec();
  await card(`<div style="max-width:1150px;text-align:left"><div class="tag" style="text-align:center">Ce qui sera développé</div><h1 style="font-size:36px;text-align:center">Comparer 2 à 4 biens</h1>
    <div style="margin-top:18px;display:grid;grid-template-columns:1fr 1fr;gap:14px;font-size:19px">
      <span style="${BOX}"><b style="color:#F2B84B">Choisir</b><br>Case « Comparer » dans la liste ; bouton dans la fiche ouverte depuis la carte. 4 au maximum.</span>
      <span style="${BOX}"><b style="color:#F2B84B">Comparer</b><br>Photos, prix, prix au m², distance, type, surfaces, chambres, état, PEB, jardin, terrasse, garage, date, délai.</span>
      <span style="${BOX}"><b style="color:#F2B84B">Ne rien mélanger</b><br>Ma vente ou marché en tête de colonne. Prix et loyers jamais comparés entre eux. Prix demandé jamais pris pour un prix obtenu.</span>
      <span style="${BOX}"><b style="color:#F2B84B">Rien d’inventé</b><br>Information non encodée : « Inconnu ». Aucune donnée n’est modifiée par la comparaison.</span>
    </div></div>`);
  await wait(12000);
  await card(`<div style="max-width:1150px;text-align:left"><div class="tag" style="text-align:center">À valider avant le développement</div><h1 style="font-size:36px;text-align:center">Vos choix</h1>
    <div style="margin-top:18px;display:grid;grid-template-columns:1fr 1fr;gap:14px;font-size:19px">
      <span style="${BOX}"><b style="color:#F2B84B">1. Écarts en %</b><br>Calculés par rapport au premier bien choisi (proposé), ou sans écarts ?</span>
      <span style="${BOX}"><b style="color:#F2B84B">2. Distance</b><br>Depuis l’adresse du client (recherche « autour de »). Sans cette recherche : non affichée.</span>
      <span style="${BOX}"><b style="color:#F2B84B">3. Sélection</b><br>Gardée pendant la visite (même si je ferme la comparaison), vidée à la fermeture de l’application.</span>
      <span style="${BOX}"><b style="color:#F2B84B">4. Présentation au client</b><br>Comparaison visible avec les notes masquées ; impression PDF prévue en phase 5.</span>
    </div><p style="text-align:center">Détails : document « MyPinMap-phase4-specification ».</p></div>`);
  await wait(13000);
  await card(`<div><img src="/icons/icon.svg" alt=""><h1>Phase 4 · présentation</h1><div class="tag">Aucun développement avant votre validation</div>
    <p>Design, couleurs, simplicité et encodage manuel inchangés. Données fictives uniquement.</p></div>`);
  await wait(6000);
  await segment('z99-fin');
  await browser.close();
})();
