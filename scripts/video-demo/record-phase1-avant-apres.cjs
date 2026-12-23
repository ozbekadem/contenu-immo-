// Vidéo avant / après de la phase 1 (fonctionnalités réellement développées) → segments MP4 1920 × 1080,
// assemblés ensuite avec les extraits « avant » (application v1 réelle, filmée dans la vidéo de simulation).
// Prérequis : Supabase LOCAL, site construit, studio.html et demo-photos copiés dans dist/, dist/ servi sur :8090.
// Usage : node scripts/video-demo/record-phase1-avant-apres.cjs <dossier de sortie> apres   (version phase 1 servie sur :8090 ; prépare les biens fictifs)
//         node scripts/video-demo/record-phase1-avant-apres.cjs <dossier de sortie> avant   (version stable 382fc20 servie sur :8091, mêmes biens)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const OUTDIR = process.argv[2] || path.join(__dirname, 'avant-apres');
const FRAMES = path.join(OUTDIR, 'frames');
const AVANT = process.argv[3] === 'avant';
const BASE = AVANT ? 'http://localhost:8091' : 'http://localhost:8090';
const USER = 'proprio@exemple.test', PASS = 'Essai-MyPinMap-2026';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUTDIR, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: 'fr-BE', timezoneId: 'Europe/Brussels' });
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
  };

  // ---------- Préparation hors caméra : base locale isolée, biens fictifs
  await page.evaluate(() => { localStorage.clear(); });
  await loadApp();
  if (await f.isVisible('#login')) {
    await f.fill('input[name=email]', USER); await f.fill('input[name=password]', PASS);
    await f.click('#login-form button[type=submit]'); await f.waitForSelector('#app:not([hidden])');
  }
  const prep = AVANT ? 'biens déjà préparés' : await f.evaluate(async () => {
    const { api, uuid } = await import('/js/api.js');
    const all = (await api('/references')).addresses.flatMap((a) => a.units).flatMap((u) => u.transactions).map((t) => t.id);
    for (const id of all) await api(`/transactions/${id}/delete`, { method: 'POST' });
    for (const t of (await api('/archives'))) await api(`/transactions/${t.id}/delete`, { method: 'POST' });
    const G = { postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011' };
    const up = async (files) => { const out = []; for (const [file, room] of files) { const id = uuid(); const blob = await (await fetch(`/demo-photos/${file}.jpg`)).blob(); await api(`/photos/${id}`, { method: 'POST', raw: new Blob([blob], { type: 'image/jpeg' }) }); out.push({ id, room }); } return out; };
    const save = async (a, u, t, files = []) => { const photos = await up(files); await api('/save', { method: 'POST', body: { address: { ...a, position_source: 'icar', is_demo: true }, unit: { ...u, is_demo: true }, transaction: { ...t, id: uuid(), is_demo: true, photo_id: photos[0]?.id ?? null }, photos } }); };
    // Rue Pirotia 10 : vendue en 2018 avant travaux, puis en 2025 après rénovation (même lot)
    const pa = { ...G, id: uuid(), street: 'Rue Pirotia', number: '10', lat: 50.42612, lng: 4.49918 };
    const pu = { id: uuid(), label: null };
    await save(pa, pu, { kind: 'vente', tx_date: '2018-03-12', price: 198000, asking_price: 215000, condition: 'a_renover', peb: 'F',
      property_type: 'maison', bedrooms: 2, living_area: 120, land_area: 310, garden: 1, terrace: null, parking: 0 },
      [['pirotia', 'Façade'], ['cuisine-a-renover', 'Cuisine'], ['sejour-ancien', 'Séjour']]);
    await save(pa, pu, { kind: 'vente', tx_date: '2025-10-14', price: 289000, asking_price: 318000, condition: 'renove', peb: 'B',
      property_type: 'maison', bedrooms: 3, living_area: 150, land_area: 310, garden: 1, terrace: 1, parking: 1,
      listed_on: '2025-07-08', price_changes: [{ date: '2025-08-12', amount: 309000 }, { date: '2025-09-02', amount: 299000 }], closing_date: '2026-01-16' },
      [['pirotia', 'Façade'], ['cuisine-renovee', 'Cuisine'], ['sejour-clair', 'Séjour'], ['sdb-renovee', 'Salle de bains'], ['jardin', 'Jardin']]);
    // Rue de la Poudrière 30 : location avec sa propre commercialisation
    await save({ ...G, id: uuid(), street: 'Rue de la Poudrière', number: '30', lat: 50.42373, lng: 4.49871 }, { id: uuid(), label: 'Appartement 1er étage' },
      { kind: 'location', tx_date: '2025-10-22', rent: 740, charges: 90, asking_rent: 760, condition: 'bon', peb: 'C', listed_on: '2025-10-01', closing_date: '2025-11-01',
        property_type: 'appartement', bedrooms: 2, living_area: 84, garden: 0, terrace: 1 }, [['fayt', 'Façade']]);
    // Rue de la Station 8 : rez commercial vendu en 2016, transformé en appartement puis loué en 2024
    const sa = { ...G, id: uuid(), street: 'Rue de la Station', number: '8', lat: 50.42205, lng: 4.49402 };
    const su = { id: uuid(), label: 'Rez' };
    await save(sa, su, { kind: 'vente', tx_date: '2016-05-20', price: 142000, property_type: 'commerce', living_area: 95, condition: 'a_rafraichir' }, [['oseraie', 'Façade']]);
    await save(sa, su, { kind: 'location', tx_date: '2024-02-01', rent: 690, charges: 60, property_type: 'appartement', bedrooms: 2, living_area: 88, terrace: 0, condition: 'renove', peb: 'C' }, [['sejour-clair', 'Séjour']]);
    await save({ ...G, id: uuid(), street: 'Rue Ferme Blanche', number: '51', lat: 50.42455, lng: 4.49454 }, { id: uuid(), label: null },
      { kind: 'vente', tx_date: '2025-09-18', price: 189000, asking_price: 205000, condition: 'a_renover', peb: 'F', property_type: 'maison', bedrooms: 3, living_area: 128, land_area: 260, garden: 1 }, [['ferme-blanche', 'Façade']]);
    return (await api('/references')).stats;
  });
  console.log('préparé :', prep);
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
    await tap('#suggestions .sugg:has(.sugg-tag.localite)', 1800);
  };
  const listFull = async () => { if (mobile) { await f.evaluate(() => document.querySelector('#results').setAttribute('data-state', 'full')); await wait(500); } };

  if (AVANT) { await avant(); await browser.close(); return; }

  // ================= AVANT : version stable 382fc20, mêmes biens fictifs
  async function avant() {
    await rec();
    await chapter('1 · avant', 'Encodage d’un bien', 'Version actuelle : un seul formulaire en 5 blocs, toutes les caractéristiques au niveau du lot.<br>Aucune saisie de « l’année seulement » ; un seul prix demandé, une seule date.', 5000);
    await card('');
    await cap('1', 'Avant · « Ajouter un bien » : le formulaire complet, à chaque fois<small>Adresse, lot, caractéristiques, transaction, photos et notes.</small>');
    await tap('#add-btn', 1500);
    for (const sel of ['#card-unit', '#card-features', '#card-tx', '#card-extras']) {
      await f.locator(sel).evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'start' })); await wait(1100);
      await point(`${sel} h3`, 1300);
    }
    await cap('1', 'Avant · la date de la transaction doit être exacte (jj/mm/aaaa)<small>Une ancienne transaction dont seule l’année est connue ne peut pas être encodée sans inventer une date.</small>');
    await f.locator('#card-tx').evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'start' })); await wait(900);
    await point('[data-path="tx.tx_date"]', 3500);
    await hide();
    await tap('.editor [data-act=cancel]', 1200);
    await segment('a10-encodage-ordinateur');

    await mode('mobile'); await rec();
    await sd('1 · avant', 'Smartphone : le même long formulaire', 'Cinq blocs à parcourir pour chaque bien, même pour une simple vente dont on ne connaît que le prix.');
    await tap('#fab-add', 1500);
    for (const sel of ['#card-unit', '#card-features', '#card-tx', '#card-extras']) {
      await f.locator(sel).evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'start' })); await wait(1300);
    }
    await wait(1200);
    await tap('.editor [data-act=cancel]', 1000);
    await segment('a11-encodage-smartphone');

    await mode('desktop'); await rec();
    await chapter('2 · avant', 'Commercialisation', 'Version actuelle : un seul « prix demandé » et une seule date par transaction.<br>Ni mise en vente, ni baisses de prix, ni date d’acte, ni délai de vente.', 5000);
    await card('');
    await searchGilly();
    await tap('#results-list .ref:has-text("Pirotia 10")', 1600);
    await cap('2', 'Avant · la fiche : prix demandé et prix obtenu, rien de plus<small>Pas d’historique des prix, pas de délai de vente, pas d’acte authentique.</small>');
    await point('#sheet .detail-price', 4500);
    await hide();
    await segment('a20-commercialisation-ordinateur');

    await rec();
    await chapter('3 · avant', 'Un même bien, plusieurs transactions', 'Version actuelle : les caractéristiques appartiennent au lot.<br>La vente de 2018 affiche les chambres, la surface et le type d’aujourd’hui.', 5000);
    await card('');
    await cap('3', 'Avant · Rue Pirotia 10, vente de 2018 ouverte dans l’historique');
    await scrollTo('#sheet-body', '#detail-extra');
    await point('#sheet .history', 2000);
    await tap('#sheet .hist:not(.current)', 1600);
    await f.locator('#sheet-body').evaluate((el) => el.scrollTo({ top: 0, behavior: 'smooth' })); await wait(900);
    await cap('3', 'Avant · 2018 affiche « 3 chambres · 150 m² » : les valeurs actuelles du lot<small>En 2018 la maison avait 2 chambres et 120 m² : l’information de l’époque est perdue, aucune évolution n’est calculée.</small>');
    await f.locator('#sheet .facts').evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' })); await wait(900);
    await point('#sheet .facts', 6000);
    await hide();
    await cap('3', 'Avant · Rue de la Station 8 : la vente du commerce de 2016 apparaît comme « Appartement »');
    await tap('#sheet-close', 600);
    await tap('#results-list .ref:has-text("Station")', 1500);
    await scrollTo('#sheet-body', '#detail-extra');
    await tap('#sheet .hist:not(.current)', 1600);
    await f.locator('#sheet-body').evaluate((el) => el.scrollTo({ top: 0, behavior: 'smooth' })); await wait(900);
    await point('#sheet .detail-type', 4500);
    await hide();
    await segment('a30-plusieurs-transactions-ordinateur');

    await mode('mobile'); await rec();
    await sd('3 · avant', 'Sur smartphone', 'La vente de <b>2018</b> montre les caractéristiques <b>d’aujourd’hui</b> : 3 chambres, 150 m².');
    await searchGilly();
    await listFull();
    await tap('#results-list .ref:has-text("Pirotia 10")', 1500);
    await f.evaluate(() => document.querySelector('#sheet').classList.add('expanded'));
    await scrollTo('#sheet-body', '#detail-extra');
    await tap('#sheet .hist:not(.current)', 1500);
    await f.locator('#sheet .facts').evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'start' })); await wait(1200);
    await point('#sheet .facts', 5000);
    await hide();
    await segment('a31-plusieurs-transactions-smartphone');
  }

  // ================= Introduction
  await card(`<div><img src="/icons/icon.svg" alt=""><h1>MyPinMap · phase 1</h1><div class="tag">Avant / après · fonctionnalités réellement développées</div>
    <p>Encodage rapide, date ou année seule, choix du lot existant, historique de commercialisation,<br>caractéristiques propres à chaque transaction. Ordinateur et smartphone.<br>Environnement de test isolé · toutes les transactions sont <b>fictives</b>.</p></div>`);
  await rec(); await wait(7000);
  await segment('00-intro');

  // ================= 1. Encodage rapide (après)
  await rec();
  await chapter('1 · après', 'Encodage rapide', '« Ajouter un bien » ouvre désormais un seul écran : 5 informations obligatoires.<br>Le formulaire complet en 5 étapes reste disponible.');
  await card('');
  await cap('1', 'Après · « Ajouter un bien » : encodage rapide<small>Adresse, vente ou location, type, date, prix obtenu. Tout le reste est replié et facultatif.</small>');
  await tap('#add-btn', 1500);
  await point('.layout-switch', 2200);
  await type('#addr-search', 'Rue Ferme Blanche 30 Gilly', 400);
  await f.waitForSelector('#addr-sugg .sugg', { timeout: 15000 }); await wait(900);
  await tap('#addr-sugg .sugg', 400);
  await f.waitForSelector('#geo-status.ok', { timeout: 15000 });
  await wait(1200);
  await scrollTo('.editor-body', '#card-quick');
  await tap('[data-ptype=maison]', 500);
  await type('[data-path="tx.tx_date"]', '12032019', 300);
  await type('[data-path="tx.price"]', '198000', 900);
  await cap('1', 'C’est tout : « Enregistrer »<small>Chambres, surface, commercialisation, état, PEB, photos et notes : plus tard, depuis la fiche.</small>');
  await point('#fold-com summary', 1600);
  await point('#fold-more summary', 1400);
  await tap('#save-btn', 200);
  await f.waitForSelector('#sheet:not([hidden]) .review-banner', { timeout: 20000 });
  await wait(900);
  await cap('1', 'La fiche : ce qui n’est pas encodé reste « Inconnu », jamais 0<small>Bandeau « À compléter » et bouton « Compléter » ; la liste signale aussi la fiche.</small>');
  await point('#sheet .review-banner', 3000);
  await scrollIn('#sheet-body', 300); await wait(900);
  await point('#sheet .facts', 3000);
  await hide();
  await cap('1', 'Filtre « À compléter ou à vérifier »<small>Retrouve toutes les fiches encodées rapidement et les caractéristiques reprises à vérifier.</small>');
  await tap('#sheet-close', 600);
  await tap('#more-filters-btn', 800);
  await tap('[data-tocheck]', 600);
  await tap('[data-close]', 1200);
  await point('#results-list .ref:has-text("Ferme Blanche 30") .tag-todo', 2800);
  await tap('#active-filters .chip-x', 1000);

  await cap('1', 'Même adresse une seconde fois : choix du lot existant, pas de doublon<small>MyPinMap reconnaît l’adresse et propose de rattacher la nouvelle vente au même lot.</small>');
  await tap('#add-btn', 1200);
  await type('#addr-search', 'Rue Ferme Blanche 30 Gilly', 400);
  await f.waitForSelector('#addr-sugg .sugg', { timeout: 15000 }); await wait(700);
  await tap('#addr-sugg .sugg', 400);
  await f.waitForSelector('[data-act=attach-existing]', { timeout: 15000 });
  await point('#existing-banner', 2600);
  await tap('[data-act=attach-existing]', 1200);
  await tap('#unit-choice .cand[data-unit]:not([data-unit=new])', 1200);
  await cap('1', 'Le lot existant est choisi : caractéristiques proposées, à vérifier<small>Elles s’appliquent à cette nouvelle transaction seulement ; la vente de 2019 n’est pas modifiée.</small>');
  await point('.prefill-note', 3000);
  await type('[data-path="tx.tx_date"]', '14102025', 300);
  await type('[data-path="tx.price"]', '289000', 300);
  await type('[data-path="unit.bedrooms"]', '3', 200);
  await type('[data-path="unit.living_area"]', '150', 700);
  await tap('#save-btn', 200);
  await f.waitForSelector('#sheet:not([hidden]) .history .hist >> nth=1', { timeout: 20000 });
  await wait(600);
  await scrollTo('#sheet-body', '#detail-extra');
  await cap('1', 'Un seul repère, un seul lot, deux transactions dans l’historique');
  await point('#sheet .history', 3500);
  await hide();
  await segment('10-rapide-ordinateur');

  await mode('mobile'); await rec();
  await sd('1 · après', 'Smartphone : date inconnue', 'Ancienne location dont la date exacte du bail est inconnue : <b>« Année seulement »</b>.<br>Aucune date n’est inventée.');
  await tap('#fab-add', 1500);
  await type('#addr-search', 'Rue Pirotia 43 Gilly', 400);
  await f.waitForSelector('#addr-sugg .sugg', { timeout: 15000 }); await wait(700);
  await tap('#addr-sugg .sugg', 400);
  await f.waitForSelector('#geo-status.ok', { timeout: 15000 });
  await scrollTo('.editor-body', '#card-quick');
  await tap('.kind-toggle [data-kind=location]', 600);
  await tap('[data-ptype=appartement]', 500);
  await tap('[data-dmode=annee]', 700);
  await type('[data-path="tx.tx_date"]', '2014', 300);
  await type('[data-path="tx.rent"]', '520', 900);
  await tap('#save-btn', 200);
  await f.waitForSelector('#sheet:not([hidden]) .detail-price', { timeout: 20000 });
  await sd('1 · après', 'Fiche : « Loué en 2014 »', 'La fiche indique <b>« date exacte inconnue »</b>.<br>Délais et écarts ne sont pas calculés sur une année seule.');
  await point('#sheet .detail-sub >> nth=1', 4500);
  await hide();
  await segment('11-rapide-smartphone');

  // ================= 2. Commercialisation (après)
  await mode('desktop'); await rec();
  await chapter('2 · après', 'Historique de commercialisation', 'Avant : un seul prix demandé et une seule date.<br>Après : mise en vente, changements de prix, compromis, acte — délais et écarts calculés.');
  await card('');
  await cap('2', 'Compléter la vente de 2025 : section « Commercialisation »<small>Toujours facultative ; les calculs n’apparaissent que si les informations nécessaires sont connues.</small>');
  await searchGilly();
  await tap('#results-list .ref:has-text("Ferme Blanche 30")', 1500);
  await tap('#sheet .detail-actions [data-act=edit]', 1500);
  await scrollTo('.editor-body', '#card-tx');
  await type('[data-path="tx.asking_price"]', '318000', 300);
  await tap('#fold-com summary', 800);
  await scrollTo('.editor-body', '#fold-com');
  await type('[data-path="tx.listed_on"]', '08072025', 500);
  await tap('[data-act=chg-add]', 400);
  await type('[data-chg="0"][data-k=date]', '12082025', 200);
  await type('[data-chg="0"][data-k=amount]', '309000', 700);
  await tap('[data-act=chg-add]', 400);
  await type('[data-chg="1"][data-k=date]', '02092025', 200);
  await type('[data-chg="1"][data-k=amount]', '299000', 900);
  await cap('2', 'Chaque changement de prix : son écart avec le prix précédent');
  await point('[data-chg-pct="1"]', 2200);
  await type('[data-path="tx.closing_date"]', '16012026', 800);
  await f.locator('#calc').evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' })); await wait(800);
  await cap('2', 'Calculs automatiques : écarts et délais<small>Prix initial → obtenu −9,1 % · dernier prix → obtenu −3,3 % · vendu en 98 jours · acte 94 jours après le compromis.</small>');
  await point('#calc', 5500);
  await tap('#save-btn', 200);
  await f.waitForSelector('#sheet:not([hidden]) .timeline', { timeout: 20000 });
  await wait(500);
  await f.locator('#sheet .pills').evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'start' })); await wait(900);
  await cap('2', 'Dans la fiche : la frise de commercialisation<small>Dates distinctes : mise en vente, changements de prix, compromis (date de la transaction), acte authentique.</small>');
  await point('#sheet .timeline', 6000);
  await hide();
  await segment('20-commercialisation-ordinateur');

  await mode('mobile'); await rec();
  await sd('2 · après', 'Une location : ses propres dates', '<b>Mise en location</b> → <b>signature du bail</b> (date de la transaction) → <b>début du bail</b>.<br>Loué en 21 jours, −2,6 % sur le loyer demandé.');
  await searchGilly();
  await listFull();
  await tap('#results-list .ref:has-text("Poudrière")', 1500);
  await f.waitForSelector('#sheet:not([hidden]) .timeline');
  await f.evaluate(() => document.querySelector('#sheet').classList.add('expanded'));
  await wait(500);
  await f.locator('#sheet .pills').evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'start' })); await wait(900);
  await point('#sheet .timeline', 6500);
  await hide();
  await segment('21-commercialisation-smartphone');

  // ================= 3. Un même bien, plusieurs transactions (après)
  await mode('desktop'); await rec();
  await chapter('3 · après', 'Un même bien, plusieurs transactions', 'Rue Pirotia 10 : vendue en 2018 avant travaux, puis en 2025 après rénovation.<br>Chaque vente garde ses caractéristiques, ses photos, son état et son PEB.');
  await card('');
  await searchGilly();
  await tap('#results-list .ref:has-text("Pirotia 10")', 1500);
  await f.waitForSelector('#sheet .history .hist >> nth=1', { timeout: 15000 });
  await cap('3', 'La vente de 2025 : 3 chambres, 150 m², rénovée, PEB B');
  await f.locator('#sheet .facts-title').evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'start' })); await wait(900);
  await point('#sheet .facts', 3500);
  await cap('3', 'J’ouvre la vente de 2018 dans l’historique du lot');
  await scrollTo('#sheet-body', '#detail-extra');
  await tap('#sheet .hist:not(.current)', 1600);
  await f.locator('#sheet-body').evaluate((el) => el.scrollTo({ top: 0, behavior: 'smooth' })); await wait(900);
  await cap('3', 'La vente de 2018 garde SES caractéristiques et SES photos<small>2 chambres, 120 m², à rénover, PEB F. La terrasse n’avait pas été notée : « Inconnu ».</small>');
  await point('#sheet .gal-cover', 2500);
  await f.locator('#sheet .facts-title').evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'start' })); await wait(900);
  await point('#sheet .facts', 4500);
  await f.locator('#sheet .evo').evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' })); await wait(900);
  await cap('3', 'Évolution jusqu’à la vente de 2025, calculée automatiquement<small>Prix +46 %, prix au m² +16,8 %, chambres 2 → 3, surface 120 → 150 m², à rénover → rénové, PEB F → B.</small>');
  await point('#sheet .evo', 6500);
  await hide();
  await cap('3', 'Un commerce transformé en appartement : chaque transaction garde son type');
  await tap('#sheet-close', 600);
  await tap('#results-list .ref:has-text("Station")', 1500);
  await f.waitForSelector('#sheet .history .hist >> nth=1', { timeout: 15000 });
  await scrollTo('#sheet-body', '#detail-extra');
  await point('#sheet .history', 2500);
  await tap('#sheet .hist:not(.current)', 1600);
  await f.locator('#sheet-body').evaluate((el) => el.scrollTo({ top: 0, behavior: 'smooth' })); await wait(800);
  await cap('3', 'Vente 2016 : « Commerce · Rez », 95 m² ; location 2024 : « Appartement · Rez »<small>Le lot affiche sa situation actuelle (appartement) ; l’historique reste exact.</small>');
  await point('#sheet .detail-type', 3000);
  await f.locator('#sheet .evo').evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' })); await wait(900);
  await point('#sheet .evo', 4000);
  await hide();
  await segment('30-plusieurs-transactions-ordinateur');

  await mode('mobile'); await rec();
  await sd('3 · après', 'Sur smartphone', 'La vente de <b>2018</b> avec ses caractéristiques de l’époque, puis l’évolution jusqu’en <b>2025</b>.');
  await searchGilly();
  await listFull();
  await tap('#results-list .ref:has-text("Pirotia 10")', 1500);
  await f.waitForSelector('#sheet .history .hist >> nth=1', { timeout: 15000 });
  await f.evaluate(() => document.querySelector('#sheet').classList.add('expanded'));
  await scrollTo('#sheet-body', '#detail-extra');
  await tap('#sheet .hist:not(.current)', 1500);
  await f.locator('#sheet .facts-title').evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'start' })); await wait(1200);
  await point('#sheet .facts', 3500);
  await f.locator('#sheet .evo').evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'start' })); await wait(1200);
  await point('#sheet .evo', 5000);
  await hide();
  await segment('31-plusieurs-transactions-smartphone');
  await browser.close();
})();
