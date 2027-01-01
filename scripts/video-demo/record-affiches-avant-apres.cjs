// Vidéo AVANT / APRÈS du menu « Affiches publicitaires » (smartphone) → segments MP4 1920 × 1080.
// « Avant » : V1.0 en service (MPM_AVANT, ex. http://localhost:8091) ; « Après » : version de test (http://localhost:8090).
// Même base Supabase LOCALE. Emplacements d'affiches fictifs (données de démonstration), adresses fictives.
// Le service d'adresses est simulé (adresse fictive) ; le fond de carte n'est pas chargé dans cet environnement de test.
// Usage : node record-affiches-avant-apres.cjs <sortie>
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const OUTDIR = process.argv[2] || path.join(__dirname, 'affiches');
const FRAMES = path.join(OUTDIR, 'frames');
let BASE = 'http://localhost:8090';
const APRES = BASE, AVANT = process.env.MPM_AVANT || 'http://localhost:8091';
const USER = 'proprio@exemple.test', PASS = 'Essai-MyPinMap-2026';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUTDIR, { recursive: true });

(async () => {
  // L'application (dans le cadre du téléphone) appelle la base locale 127.0.0.1 : contrôle « réseau local » de Chromium désactivé pour ce tournage local
  const browser = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessRespectPreflightResults'] });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: 'fr-BE', timezoneId: 'Europe/Brussels', bypassCSP: true }); // le studio (cadre du téléphone) utilise un script intégré
  // Tournage seulement : le site interdit d'être affiché dans un cadre (frame-ancestors 'none') ;
  // dans ce navigateur de tournage, on retire cet en-tête pour montrer l'application dans le cadre du téléphone.
  await ctx.route(/^http:\/\/localhost:809[01]\/(\?.*)?$/, async (route) => {
    const r = await route.fetch();
    const h = { ...r.headers() }; delete h['content-security-policy']; delete h['x-frame-options'];
    route.fulfill({ response: r, headers: h });
  });
  // Tout emplacement créé pendant le tournage est marqué « Démo – données fictives »
  await ctx.route('**/rest/v1/rpc/save_poster', (route) => {
    const body = JSON.parse(route.request().postData());
    if (body.p_site) body.p_site.is_demo = true;
    route.continue({ postData: JSON.stringify(body) });
  });
  // Service d'adresses simulé : une seule adresse fictive
  await ctx.route('https://geoservices.wallonie.be/geocodeWS/**', (route) => {
    const u = new URL(route.request().url());
    const ep = u.pathname.split('/').pop();
    const q = (u.searchParams.get('address') || '').toLowerCase();
    const body = { candidates: [] };
    if (ep === 'searchAll' && q.includes('affiche')) {
      body.candidates = [{ geotag: { level: 4, ident: 424242, name: '5 Rue de la Démo Affiche 6060 Gilly', geometry: { coordinates: [4.4930, 50.4318] } } }];
    }
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await ctx.route('https://geoservices.wallonie.be/arcgis/**', (route) => route.fulfill({ status: 204, body: '' }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('dialog', (d) => d.accept());
  let f = null;
  const noScroll = () => f.evaluate(() => { document.documentElement.style.overflow = 'hidden'; document.body.style.overflow = 'hidden'; });
  const loadApp = async () => {
    await page.evaluate(() => { sessionStorage.clear(); localStorage.removeItem('mpm_draft_v1'); localStorage.setItem('mpm_map_v1', JSON.stringify({ lat: 50.4320, lng: 4.4850, zoom: 14 })); document.querySelector('#app').src = '/'; });
    await wait(600);
    f = page.frame({ name: 'app' });
    await f.waitForSelector('#results-list .ref, #results-list .empty, #login:not([hidden])', { state: 'attached', timeout: 20000 });
    if (await f.isVisible('#login').catch(() => false)) {
      await f.fill('input[name=email]', USER); await f.fill('input[name=password]', PASS);
      await f.click('#login-form button[type=submit]'); await f.waitForSelector('#results-list .ref', { state: 'attached', timeout: 30000 });
    }
    await noScroll();
    await wait(1800);
  };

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
  const blink = () => page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:.01;'; document.body.append(d); setInterval(() => { d.style.background = d.style.background === 'red' ? 'blue' : 'red'; }, 100); });
  const version = async (url) => { BASE = url; await page.goto(`${BASE}/studio.html`); await page.evaluate(() => setMode('mobile')); await blink(); await loadApp(); };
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
  const resetScroll = async () => {
    await f.evaluate(() => { document.scrollingElement.scrollTop = 0; document.scrollingElement.scrollLeft = 0; });
    await page.evaluate(() => { const sc = document.querySelector('#screen'); sc.scrollLeft = 0; sc.scrollTop = 0; });
  };
  const box = async (sel) => {
    const loc = f.locator(sel).first();
    await loc.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
    await resetScroll();
    await wait(200);
    const b = await loc.boundingBox();
    return { loc, x: b.x + b.width / 2, y: b.y + b.height / 2, b };
  };
  const tap = async (sel, after = 800) => {
    const { loc, x, y } = await box(sel);
    await page.evaluate(([a, b]) => cursorTo(a, b), [x, y]); await wait(650);
    await page.evaluate(([a, b]) => ripple(a, b), [x, y]);
    await loc.click();
    await resetScroll();
    await wait(after);
  };
  const type = async (sel, text, after = 500) => { await tap(sel, 250); await f.locator(sel).first().pressSequentially(text, { delay: 70 }); await wait(after); };
  const point = async (sel, ms) => { const { x, y } = await box(sel); await page.evaluate(([a, b]) => cursorTo(a, b), [x, y]); await wait(ms); };
  const sd = (a, b, c) => page.evaluate(([x, y, z]) => side(x, y, z), [a, b, c]);
  const card = (html) => page.evaluate((h) => window.card(h), html);
  const hide = () => page.evaluate(() => cursorHide());
  const chooseGilly = async () => {
    await type('#search-input', 'Gilly', 300);
    await f.waitForSelector('#suggestions .sugg:has-text("Gilly (6060)")');
    await wait(700);
    await tap('#suggestions .sugg:has-text("Gilly (6060)")', 1800);
  };
  // glisser la pancarte avec le doigt (mini-carte du formulaire)
  const drag = async (sel, dx, dy) => {
    const { b } = await box(sel);
    const x = b.x + b.width / 2, y = b.y + b.height - 6;
    await page.evaluate(([a, c]) => cursorTo(a, c), [x, y]); await wait(700);
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= 14; i++) { await page.mouse.move(x + (dx * i) / 14, y + (dy * i) / 14); await page.evaluate(([a, c]) => cursorTo(a, c), [x + (dx * i) / 14, y + (dy * i) / 14]); await wait(45); }
    await page.mouse.up(); await wait(900);
  };

  // ---------- Préparation hors caméra
  await page.goto(`${APRES}/studio.html`);
  await page.evaluate(() => localStorage.clear());
  await page.evaluate(() => setMode('mobile'));
  await loadApp();

  // ================= Ouverture
  await version(AVANT);
  await rec();
  await card(`<div><img src="/icons/icon.svg" alt=""><h1>MyPinMap · « Affiches publicitaires »</h1><div class="tag">Avant / après · iPhone</div>
    <p>Un deuxième menu pour suivre les affiches posées sur le terrain,<br>séparé des biens vendus et loués. Même application, même connexion.</p>
    <p style="font-size:17px">Version de test locale · emplacements et adresses fictifs · rien n’est en ligne</p></div>`);
  await wait(6500);
  await card('');
  await sd('Avant · V1.0', 'Un seul espace : les biens', 'En tournée à <b>Gilly</b>, la carte ne montre que mes ventes et locations. <b>Aucun suivi des affiches</b> posées.');
  await wait(1200);
  await chooseGilly();
  await point('#results-head', 2600);
  await hide();
  await segment('a10-avant');

  // ================= Après
  await version(APRES);
  await rec();
  await sd('Après · 1', 'Départ : « Biens », Gilly sélectionné', 'Deux onglets en haut : <b>Biens vendus et loués</b> et <b>Affiches publicitaires</b>.');
  await chooseGilly();
  await point('#space-affiches', 2200);
  await sd('Après · 2', 'Un seul geste : tout ce qui est encore en place', 'Toutes communes confondues, sans rien taper. Le filtre Gilly des biens n’est <b>pas repris</b>.');
  await tap('#space-affiches', 1200);
  await point('#aff-totals', 3000);
  await sd('Après · 2', 'Pancartes et bulles', 'Chaque pancarte indique le nombre d’affiches en place. Les emplacements proches forment une <b>bulle</b> : un toucher zoome.');
  await point('#map .aff-cluster', 1500);
  await tap('#map .aff-cluster', 2200);
  await tap('#fit-btn', 2200);
  await hide();
  await segment('b10-ouverture');

  await rec();
  await sd('Après · 3', 'Ajouter un emplacement', 'Adresse, <b>ma position</b> ou <b>point sur la carte</b>. Ici : une adresse, puis deux affiches au même endroit.');
  await tap('#fab-add', 1500);
  await tap('[data-how="address"]', 600);
  await type('#aff-addr', 'Rue de la Démo Affiche 5', 400);
  await f.waitForSelector('[data-aff-sugg="0"]');
  await wait(700);
  await tap('[data-aff-sugg="0"]', 1500);
  await sd('Après · 3', 'Je vise la bonne façade', 'La pancarte se déplace <b>au doigt</b> : terrain sans numéro, commerce d’angle…');
  await drag('#aff-mini-map .aff-pin', 46, 22);
  await wait(600);
  await sd('Après · 3', 'Formulaire rapide', 'Date du jour et <b>1 affiche</b> préremplies. Ici : <b>2 affiches</b>, et une note.');
  await f.locator('#aff-date').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'smooth' })); await wait(900);
  await tap('#aff-editor [data-step="1"]', 900);
  await type('#aff-note', 'Sur la clôture, côté parking', 600);
  await tap('#aff-editor [data-act="save"]', 2200);
  await sd('Après · 3', 'Enregistré', 'La fiche indique <b>2 affiches en place</b>. Les totaux sont à jour.');
  await point('#aff-count', 2600);
  await point('#aff-totals', 2400);
  await tap('#aff-sheet-close', 1200);
  await hide();
  await segment('c10-ajout');

  await rec();
  await sd('Après · 4', 'Préparer une tournée', 'Je cherche une <b>localité</b> (ou une commune) : seules ses affiches restent affichées.');
  await chooseGilly();
  await point('#aff-totals', 2800);
  await sd('Après · 4', '« Voir tous les emplacements »', 'Un toucher efface le filtre et <b>recadre</b> sur toutes les affiches en place.');
  await tap('#aff-bar [data-act="all"]', 2600);
  await point('#aff-totals', 1800);
  await hide();
  await segment('d10-filtre');

  await rec();
  await sd('Après · 5', 'Retirer une affiche', 'Depuis la fiche : j’en retire <b>une</b>. La pancarte reste, avec <b>1 affiche en place</b>.');
  const site = await f.evaluate(async () => (await (await import('/js/api.js')).api('/posters')).find((s) => s.street === 'Rue de la Démo Affiche').id);
  await f.evaluate(async (id) => { const m = window.__mpmMap(); const { api } = await import('/js/api.js'); const s = (await api('/posters')).find((x) => x.id === id); m.setView([s.lat, s.lng], 16, { animate: false }); }, site);
  await wait(1000);
  await tap(`#map .aff-pin[data-site="${site}"]`, 1600);
  await tap('#aff-sheet-body [data-act="remove"]', 1100);
  await tap('#aff-sheet-body [data-act="do-remove"]', 2200);
  await point('#aff-count', 2200);
  await point(`#map .aff-pin[data-site="${site}"]`, 1800);
  await sd('Après · 5', 'Puis la dernière', 'La pancarte <b>quitte la carte active</b>. L’emplacement, ses dates de pose et de retrait restent dans l’<b>historique</b>.');
  await tap('#aff-sheet-body [data-act="remove"]', 1100);
  await tap('#aff-sheet-body [data-act="do-remove"]', 2600);
  await tap('#fit-btn', 1800);
  await point('#aff-totals', 1800);
  await tap('#aff-results-head', 1000);
  await tap('#aff-results-list [data-act="history"]', 1200);
  await tap(`#aff-results-list .aff-card.off[data-site="${site}"]`, 1800);
  await sd('Après · 5', 'L’historique est conservé', 'Emplacement, poses et retraits, avec leurs dates. Il suffit de toucher « Reposer des affiches ici » pour le réactiver.');
  await f.locator('#aff-sheet-body .aff-history').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'smooth' })); await wait(800);
  await point('#aff-sheet-body .aff-history li >> nth=1', 3200);
  await tap('#aff-sheet-close', 800);
  await tap('#aff-results-head', 1000);
  await sd('Après · 6', 'Chaque espace garde ses données', 'Retour aux biens : <b>Gilly est toujours sélectionné</b>. Une affiche n’est jamais comptée comme vente ou location.');
  await tap('#space-biens', 2600);
  await point('#results-head', 2200);
  await tap('#space-affiches', 2600);
  await hide();
  await segment('e10-retrait');

  // ================= Fin
  await page.evaluate(() => setMode('desktop'));
  await rec();
  const BOX = 'display:block;background:#1d4550;border:2px solid #2f5f6b;border-radius:14px;padding:14px 18px;text-align:left';
  const R = JSON.parse(process.env.MPM_RESULTS || '{}');
  await card(`<div style="max-width:1150px;text-align:left"><div class="tag" style="text-align:center">Version de test · à valider</div><h1 style="font-size:36px;text-align:center">Menu « Affiches publicitaires »</h1>
    <div style="margin-top:18px;display:grid;grid-template-columns:1fr 1fr;gap:14px;font-size:19px">
      <span style="${BOX}"><b style="color:#F2B84B">À l’ouverture</b><br>Tous les emplacements actifs, toutes communes, sans rien taper. Pancartes, bulles, totaux « emplacements · affiches en place ».</span>
      <span style="${BOX}"><b style="color:#F2B84B">Ajouter</b><br>Adresse, position actuelle ou point sur la carte. Pancarte déplaçable au doigt. Date du jour, 1 affiche, photo et note facultatives.</span>
      <span style="${BOX}"><b style="color:#F2B84B">Tournée et retrait</b><br>Filtre commune ou localité, « Voir tous les emplacements ». Retrait partiel ou total ; historique conservé.</span>
      <span style="${BOX}"><b style="color:#F2B84B">Séparé et protégé</b><br>Tables à part, accès réservé à votre compte, photos privées, sauvegarde nocturne incluse. Jamais compté comme vente ou location.</span>
    </div>
    <p style="text-align:center;font-size:20px;margin-top:22px"><b style="color:#F2B84B">${R.total || ''}</b> ${R.detail || ''}</p></div>`);
  await wait(12000);
  await card(`<div><img src="/icons/icon.svg" alt=""><h1>Prêt pour votre validation</h1><div class="tag">La production n’a pas été modifiée</div>
    <p>Design, couleurs et encodage manuel inchangés. Données fictives uniquement · aucune dépense.</p></div>`);
  await wait(5500);
  await segment('z99-fin');
  await browser.close();
})();
