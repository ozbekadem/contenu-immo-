// Courte démonstration verticale de la galerie (iPhone simulé en grand) → MP4 1080 × 1920.
// Prérequis : Supabase local démarré, site construit (BASEMAP=spw), studio-galerie.html copié dans dist/,
// photos copiées dans dist/demo-photos, dist/ servi sur http://localhost:8090.
// Usage : node scripts/video-demo/record-galerie.cjs sortie.mp4
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = __dirname;
const FRAMES = path.join(DIR, 'frames');
const BASE = 'http://localhost:8090';
const USER = 'proprio@exemple.test', PASS = 'Essai-MyPinMap-2026';
const OUT = process.argv[2] || path.join(DIR, 'mypinmap-galerie.mp4');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Deux maisons fictives de trois chambres à Gilly, dans deux rues différentes, et une location (pour le filtre « Ventes »)
const REFS = [
  { a: { street: 'Rue Pirotia', number: '10', postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011', lat: 50.42612, lng: 4.49918 },
    u: { property_type: 'maison', bedrooms: 3, living_area: 150, land_area: 310, garden: 1, terrace: 1, parking: 1 },
    t: { kind: 'vente', tx_date: '2025-10-14', price: 289000, asking_price: 299000, condition: 'renove', peb: 'B' },
    photos: [['pirotia', 'Façade'], ['cuisine-renovee', 'Cuisine'], ['sejour-clair', 'Séjour'], ['sdb-renovee', 'Salle de bains'], ['jardin', 'Jardin']] },
  { a: { street: 'Rue Ferme Blanche', number: '51', postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011', lat: 50.42455, lng: 4.49454 },
    u: { property_type: 'maison', bedrooms: 3, living_area: 128, land_area: 260, garden: 1, terrace: 0, parking: 0 },
    t: { kind: 'vente', tx_date: '2025-09-18', price: 189000, asking_price: 205000, condition: 'a_renover', peb: 'F' },
    photos: [['ferme-blanche', 'Façade'], ['cuisine-a-renover', 'Cuisine'], ['sejour-ancien', 'Séjour'], ['chambre-ancienne', 'Chambre']] },
  { a: { street: 'Rue de la Poudrière', number: '30', postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011', lat: 50.42373, lng: 4.49871 },
    u: { label: 'Appartement 1er étage', property_type: 'appartement', bedrooms: 2, living_area: 84, garden: 0, terrace: 1, parking: null },
    t: { kind: 'location', tx_date: '2025-11-01', rent: 740, charges: 90, condition: 'bon', peb: 'C' },
    photos: [['fayt', 'Façade']] },
];

(async () => {
  fs.rmSync(FRAMES, { recursive: true, force: true });
  fs.mkdirSync(FRAMES);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1, hasTouch: true, locale: 'fr-BE', timezoneId: 'Europe/Brussels' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`${BASE}/studio-galerie.html`);
  const appFrame = () => page.frame({ name: 'app' });
  const START = { lat: 50.4108, lng: 4.4446, zoom: 13 }; // Charleroi
  const loadApp = async () => {
    await page.evaluate((s) => { sessionStorage.clear(); localStorage.setItem('mpm_map_v1', JSON.stringify(s)); document.querySelector('#app').src = '/'; }, START);
    await wait(500);
    await appFrame().waitForSelector('#results-list .ref, #results-list .empty, #login:not([hidden])', { state: 'attached', timeout: 20000 });
  };

  // ---------- Préparation (hors caméra) ----------
  await page.evaluate(() => localStorage.clear());
  await loadApp();
  let f = appFrame();
  if (await f.isVisible('#login')) {
    await f.fill('input[name=email]', USER);
    await f.fill('input[name=password]', PASS);
    await f.click('#login-form button[type=submit]');
    await f.waitForSelector('#app:not([hidden])');
  }
  const prep = await f.evaluate(async (REFS) => {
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
      await api('/save', { method: 'POST', body: {
        address: { ...r.a, id: uuid(), position_source: 'icar', is_demo: true },
        unit: { ...r.u, id: uuid(), is_demo: true },
        transaction: { ...r.t, id: uuid(), is_demo: true, photo_id: photos[0].id },
        photos } });
    }
    return (await api('/references')).stats;
  }, REFS);
  console.log('préparé :', prep);
  await loadApp();
  f = appFrame();
  await f.evaluate(() => {
    document.documentElement.style.overflow = 'hidden'; document.body.style.overflow = 'hidden';
    // iPhone : pas de flèches dans la visionneuse (elles n'apparaissent qu'avec une souris)
    document.head.append(Object.assign(document.createElement('style'), { textContent: '.lb-nav{display:none!important}' }));
  });
  await wait(3000); // tuiles

  // ---------- Capture ----------
  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
    const file = path.join(FRAMES, `f${String(frames.length).padStart(5, '0')}.jpg`);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    frames.push({ file, t: metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:.01;'; document.body.append(d); setInterval(() => { d.style.background = d.style.background === 'red' ? 'blue' : 'red'; }, 100); });

  const box = async (sel) => {
    const loc = f.locator(sel).first();
    await loc.evaluate((el) => { el.scrollIntoView({ block: 'nearest' }); document.scrollingElement.scrollTop = 0; });
    await wait(200);
    const b = await loc.boundingBox();
    return { loc, x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const tap = async (sel, after = 900) => {
    const { loc, x, y } = await box(sel);
    await page.evaluate(([a, b]) => fingerTo(a, b), [x, y]);
    await wait(750);
    await page.evaluate(([a, b]) => ripple(a, b), [x, y]);
    await loc.tap();
    await f.evaluate(() => { document.scrollingElement.scrollTop = 0; });
    await wait(after);
  };
  const point = async (sel, ms) => { const { x, y } = await box(sel); await page.evaluate(([a, b]) => fingerTo(a, b), [x, y]); await wait(ms); };
  // Glissement du doigt (vrais événements tactiles) avec le doigt affiché qui suit
  const swipe = async (dx) => {
    const b = await f.locator('.lb-track').boundingBox();
    const y = Math.round(b.y + b.height / 2), x0 = Math.round(b.x + b.width / 2 - dx / 2);
    await page.evaluate(([a, c]) => fingerTo(a, c), [x0, y]);
    await wait(700);
    await page.evaluate(([a, c]) => fingerTo(a, c, true), [x0 + dx, y]);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
    for (let k = 1; k <= 14; k++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: Math.round(x0 + (dx * k) / 14), y }] });
      await wait(28);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(500);
    await page.evaluate(() => fingerHide());
  };
  const openList = async () => { if ((await f.getAttribute('#results', 'data-state')) === 'peek') await tap('#results-head', 900); };
  // Fait apparaître la galerie dans la fiche (photo principale + vignettes)
  const showGallery = async () => {
    await f.waitForSelector('#sheet .gal-strip .gal-thumb >> nth=1', { timeout: 15000 });
    await f.waitForFunction(() => [...document.querySelectorAll('#sheet .gal img')].every((i) => i.naturalWidth > 0), null, { timeout: 15000 });
    await f.locator('#sheet-body').evaluate((el) => {
      const strip = el.querySelector('.gal-strip');
      el.scrollTo({ top: strip.offsetTop - el.clientHeight + strip.offsetHeight + 24, behavior: 'smooth' });
    });
    await wait(1200);
  };
  const openKitchen = async () => {
    await tap('#sheet .gal-thumb:has-text("Cuisine")', 300);
    await f.waitForFunction(() => [...document.querySelectorAll('.lb img')].every((i) => i.naturalWidth > 0), null, { timeout: 15000 });
    await page.evaluate(() => fingerHide());
    await wait(600);
  };

  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 1080, maxHeight: 1920, everyNthFrame: 1 });

  // ---------- Intro ----------
  await page.evaluate(() => card(`<div><img class="logo" src="/icons/icon.svg" alt=""><h1>MyPinMap</h1><div class="tag">La galerie intérieure de chaque bien</div>
    <p>Deux maisons <b>fictives</b> de trois chambres à Gilly,<br>dans deux rues différentes :<br>une cuisine rénovée, une cuisine à rénover.<br><br>Intérieurs dessinés : « Illustration fictive · démo ».</p></div>`));
  await wait(4200);
  await page.evaluate(() => { caption('1', 'Je tape seulement « Gilly »<small>Les suggestions distinguent communes, localités et adresses.</small>'); card(''); });
  await wait(1800);

  // ---------- 1. Recherche « Gilly » ----------
  await tap('#search-input', 300);
  await f.locator('#search-input').pressSequentially('Gilly', { delay: 140 });
  await f.waitForSelector('#suggestions .sugg:has-text("Gilly (6060)")');
  await wait(900);
  await point('#suggestions .sugg:has-text("Gilly (6060)")', 1800);
  await tap('#suggestions .sugg:has-text("Gilly (6060)")', 1800);

  // ---------- 2. Ventes ----------
  await page.evaluate(() => caption('2', 'Je sélectionne « Ventes »<small>La location de Gilly disparaît : il reste les deux maisons vendues.</small>'));
  await tap('#kind-seg [data-kind=vente]', 1200);
  await openList();
  await point('#results-count', 2600);

  // ---------- 3. Première maison ----------
  await page.evaluate(() => caption('3', 'Première maison : Rue Pirotia 10<small>Vendue 289 000 € · 3 chambres · état « Rénové ».</small>'));
  await tap('#results-list .ref:has-text("Pirotia")', 1200);
  await f.waitForSelector('#sheet:not([hidden]) .detail-price');
  await point('#sheet .detail-price', 2200);
  await page.evaluate(() => { fingerHide(); caption('3', 'Sa galerie : 5 photos légendées<small>Photo principale en grand, puis les pièces : je touche « Cuisine ».</small>'); });
  await showGallery();
  await point('#sheet .gal-thumb:has-text("Cuisine")', 2000);
  await openKitchen();
  await page.evaluate(() => caption('3', 'Cuisine rénovée, en plein écran<small>Rue Pirotia 10 · « Illustration fictive · démo ».</small>'));
  await wait(4200);
  await page.evaluate(() => caption('3', 'Je fais défiler au doigt<small>Photo suivante : le séjour… puis retour à la cuisine.</small>'));
  await swipe(-420);
  await wait(1800);
  await swipe(420);
  await wait(1500);
  await tap('.lb-close', 900);
  await page.evaluate(() => fingerHide());

  // ---------- 4. Deuxième maison, recherche conservée ----------
  await page.evaluate(() => caption('4', 'Je ferme la fiche<small>Ma recherche est conservée : Gilly · Ventes · 2 références.</small>'));
  await tap('#sheet-close', 1000);
  await openList();
  await point('#results-count', 2600);
  await page.evaluate(() => caption('4', 'Deuxième maison : Rue Ferme Blanche 51<small>Vendue 189 000 € · 3 chambres · état « À rénover ».</small>'));
  await tap('#results-list .ref:has-text("Ferme Blanche")', 1200);
  await f.waitForSelector('#sheet:not([hidden]) .detail-price');
  await point('#sheet .detail-price', 2000);
  await page.evaluate(() => fingerHide());
  await showGallery();
  await point('#sheet .gal-thumb:has-text("Cuisine")', 1600);
  await openKitchen();
  await page.evaluate(() => caption('4', 'Cuisine à rénover, en plein écran<small>Rue Ferme Blanche 51 · « Illustration fictive · démo ».</small>'));
  await wait(5200);
  await tap('.lb-close', 800);
  await page.evaluate(() => fingerHide());

  // ---------- Comparaison ----------
  await page.evaluate(() => card(`<div><div class="tag">Les deux cuisines, côte à côte</div><div class="cmp">
    <figure><img src="/demo-photos/cuisine-renovee.jpg" alt=""><figcaption><b>Rue Pirotia 10</b> · vendue 289 000 € · rénovée</figcaption></figure>
    <figure><img src="/demo-photos/cuisine-a-renover.jpg" alt=""><figcaption><b>Rue Ferme Blanche 51</b> · vendue 189 000 € · à rénover</figcaption></figure></div>
    <p style="font-size:26px;margin-top:30px">Maisons, prix et intérieurs fictifs · démonstration MyPinMap (base locale)</p></div>`));
  await wait(6000);
  await cdp.send('Page.stopScreencast');
  await wait(300);
  frames.push({ file: frames[frames.length - 1].file, t: frames[frames.length - 1].t + 0.5 });
  await browser.close();

  // ---------- Assemblage ----------
  let list = 'ffconcat version 1.0\n';
  for (let i = 0; i < frames.length - 1; i++) {
    const d = Math.min(Math.max(frames[i + 1].t - frames[i].t, 0.001), 6);
    list += `file '${frames[i].file}'\nduration ${d.toFixed(4)}\n`;
  }
  list += `file '${frames[frames.length - 1].file}'\n`;
  fs.writeFileSync(path.join(DIR, 'frames.txt'), list);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(DIR, 'frames.txt'),
    '-vf', 'scale=1080:1920:flags=lanczos,fps=30,format=yuv420p', '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.2',
    '-preset', 'slow', '-crf', '19', '-movflags', '+faststart', '-metadata', 'title=MyPinMap — galerie (données fictives)', OUT], { stdio: 'inherit' });
  console.log('images :', frames.length, '→', OUT);
})();
