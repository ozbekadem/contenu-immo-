// Enregistre la démonstration MyPinMap (Supabase local) → images horodatées → MP4 (ffmpeg)
// Usage (Supabase local démarré, site construit avec BASEMAP=spw, studio.html copié dans dist/,
// dist/ servi sur http://localhost:8090) : node scripts/video-demo/record.cjs sortie.mp4
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = __dirname;
const FRAMES = path.join(DIR, 'frames');
const BASE = 'http://localhost:8090';
const USER = 'proprio@exemple.test', PASS = 'Essai-MyPinMap-2026';
const OUT = process.argv[2] || path.join(DIR, 'mypinmap-demo.mp4');
let mobile = false;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.rmSync(FRAMES, { recursive: true, force: true });
  fs.mkdirSync(FRAMES);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: 'fr-BE', timezoneId: 'Europe/Brussels' });
  // Biens encodés pendant la démo : marqués « Démo – données fictives »
  await ctx.route('**/rest/v1/rpc/save_reference', (route) => {
    const body = JSON.parse(route.request().postData());
    for (const k of ['p_address', 'p_unit', 'p_tx']) if (body[k]) body[k].is_demo = true;
    route.continue({ postData: JSON.stringify(body) });
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`${BASE}/studio.html`);
  const appFrame = () => page.frame({ name: 'app' });
  const loadApp = async () => {
    await page.evaluate(() => { document.querySelector('#app').src = '/'; });
    await wait(500);
    await appFrame().waitForSelector('#results-list .ref, #results-list .empty, #login:not([hidden])', { state: 'attached', timeout: 20000 });
  };

  // ---------- Préparation (hors caméra) ----------
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('mpm_map_v1', JSON.stringify({ lat: 50.4235, lng: 4.4995, zoom: 16 })); });
  await loadApp();
  let f = appFrame();
  if (await f.isVisible('#login')) {
    await f.fill('input[name=email]', USER);
    await f.fill('input[name=password]', PASS);
    await f.click('#login-form button[type=submit]');
    await f.waitForSelector('#app:not([hidden])');
  }
  const prep = await f.evaluate(async () => {
    const { api, uuid } = await import('/js/api.js');
    // repart d'un compte vide
    const all = (await api('/references')).addresses.flatMap((a) => a.units).flatMap((u) => u.transactions).map((t) => t.id);
    for (const id of all) await api(`/transactions/${id}/delete`, { method: 'POST' });
    for (const t of (await api('/archives'))) await api(`/transactions/${t.id}/delete`, { method: 'POST' });
    const refs = [
      { a: { street: 'Rue Ferme Blanche', number: '51', postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011', lat: 50.42455, lng: 4.49454 },
        u: { property_type: 'maison', bedrooms: 3, living_area: 128, land_area: 290, garden: 1, terrace: 1, parking: 0 },
        t: { kind: 'vente', tx_date: '2025-09-18', price: 212000, asking_price: 225000, condition: 'bon', peb: 'D' }, photo: 'ferme-blanche' },
      { a: { street: 'Rue de l’Oseraie', number: '2', postal_code: '6200', localite: 'Châtelineau', commune: 'Châtelet', commune_ins: '52012', lat: 50.42011, lng: 4.50509 },
        u: { property_type: 'maison', bedrooms: 4, living_area: 165, land_area: 520, garden: 1, terrace: null, parking: 1 },
        t: { kind: 'vente', tx_date: '2025-05-06', price: 268500, asking_price: 279000, condition: 'renove', peb: 'C' }, photo: 'oseraie' },
      { a: { street: 'Rue du Fayt', number: '146', postal_code: '6200', localite: 'Châtelineau', commune: 'Châtelet', commune_ins: '52012', lat: 50.42387, lng: 4.50231 },
        u: { label: 'Appartement 1er étage', property_type: 'appartement', bedrooms: 2, living_area: 82, garden: 0, terrace: 1, parking: null },
        t: { kind: 'location', tx_date: '2025-10-01', rent: 720, charges: 85, asking_rent: 750, condition: 'bon', peb: 'C' }, photo: 'fayt' },
    ];
    for (const r of refs) {
      // photo d'illustration fictive (façade dessinée)
      const photoId = uuid();
      const blob = await (await fetch(`/demo-photos/${r.photo}.jpg`)).blob();
      await api(`/photos/${photoId}`, { method: 'POST', raw: new Blob([blob], { type: 'image/jpeg' }) });
      r.t.photo_id = photoId;
      await api('/save', { method: 'POST', body: {
        address: { ...r.a, id: uuid(), position_source: 'icar', is_demo: true },
        unit: { ...r.u, id: uuid(), is_demo: true },
        transaction: { ...r.t, id: uuid(), is_demo: true } } });
    }
    return (await api('/references')).stats;
  });
  console.log('préparé :', prep);
  await page.evaluate(() => { localStorage.setItem('mpm_map_v1', JSON.stringify({ lat: 50.4232, lng: 4.4995, zoom: 16 })); sessionStorage.clear(); });
  await loadApp();
  f = appFrame();
  await wait(2500); // tuiles

  // ---------- Capture ----------
  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
    const file = path.join(FRAMES, `f${String(frames.length).padStart(5, '0')}.jpg`);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    frames.push({ file, t: metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  // repère : une petite animation invisible force des images régulières
  await page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:.01;'; document.body.append(d); setInterval(() => { d.style.background = d.style.background === 'red' ? 'blue' : 'red'; }, 100); });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });

  const box = async (sel) => {
    const loc = f.locator(sel).first();
    if (!mobile) await loc.scrollIntoViewIfNeeded();
    else await loc.evaluate((el) => { el.scrollIntoView({ block: 'nearest' }); document.scrollingElement.scrollTop = 0; });
    await wait(200);
    const b = await loc.boundingBox();
    return { loc, x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const tap = async (sel, after = 900) => {
    const { loc, x, y } = await box(sel);
    await page.evaluate(([a, b]) => cursorTo(a, b), [x, y]);
    await wait(750);
    await page.evaluate(([a, b]) => ripple(a, b), [x, y]);
    await loc.click();
    if (mobile) await f.evaluate(() => { document.scrollingElement.scrollTop = 0; });
    await wait(after);
  };
  const type = async (sel, text, after = 700) => {
    await tap(sel, 250);
    await f.locator(sel).first().pressSequentially(text, { delay: 75 });
    await wait(after);
  };
  const point = async (sel, ms) => { const { x, y } = await box(sel); await page.evaluate(([a, b]) => cursorTo(a, b), [x, y]); await wait(ms); };

  // ---------- Intro ----------
  await page.evaluate(() => card(`<div><img src="/icons/icon.svg" alt=""><h1>MyPinMap</h1><div class="tag">Mes ventes et locations à la carte</div>
    <p>Démonstration de l’application en fonctionnement.<br>Toutes les transactions présentées sont <b>fictives</b> (« Démo – données fictives »).</p></div>`));
  await wait(4500);
  await page.evaluate(() => { caption('1', 'Sur ordinateur · trois références fictives déjà encodées autour de Gilly et Châtelineau<small>La carte et la liste sont côte à côte ; chaque repère indique le prix, V = vendu, L = loué.</small>'); card(''); });
  await wait(5000);
  await point('#results-list .ref', 2500);

  // ---------- 1. Encodage d'une vente ----------
  await page.evaluate(() => caption('1', 'Encoder une nouvelle vente<small>Bouton « Ajouter un bien », puis l’adresse : le registre officiel wallon la localise.</small>'));
  await tap('#add-btn', 1500);
  await type('#addr-search', 'Rue Pirotia 10 Gilly', 400);
  await f.waitForSelector('#addr-sugg .sugg', { timeout: 15000 });
  await wait(1500);
  await tap('#addr-sugg .sugg', 400);
  await f.waitForSelector('#geo-status.ok', { timeout: 15000 });
  await page.evaluate(() => caption('1', 'Adresse localisée : le repère s’affiche avant l’enregistrement<small>Il peut être déplacé à la main si besoin.</small>'));
  await point('#geo-status', 3500);
  await page.evaluate(() => caption('1', 'Caractéristiques du bien<small>Une maison, 3 chambres, 140 m², avec jardin. Ce qui n’est pas connu reste vide.</small>'));
  await tap('[data-ptype=maison]', 700);
  await type('[data-path="unit.bedrooms"]', '3', 400);
  await type('[data-path="unit.living_area"]', '140', 400);
  await tap('[data-tri="unit.garden"][data-v="1"]', 1200);
  await page.evaluate(() => caption('1', 'La transaction : vente, date et prix réellement obtenu'));
  await tap('.kind-toggle [data-kind=vente]', 700);
  await type('[data-path="tx.tx_date"]', '14112025', 500);
  await type('[data-path="tx.price"]', '239000', 600);
  await type('[data-path="tx.asking_price"]', '249000', 1200);
  await page.evaluate(() => caption('1', 'La photo de l’annonce<small>Prise avec le téléphone ou choisie sur l’ordinateur ; elle est réduite automatiquement et stockée dans l’espace privé.</small>'));
  {
    const { x, y } = await box('[data-act=photo]');
    await page.evaluate(([a, b]) => cursorTo(a, b), [x, y]);
    await wait(800);
    await page.evaluate(([a, b]) => ripple(a, b), [x, y]);
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), f.click('[data-act=photo]')]);
    await chooser.setFiles(path.join(DIR, 'photos', 'pirotia.jpg'));
    await f.waitForSelector('#photo-zone .photo-preview');
    await wait(400);
    await point('#photo-zone .photo-preview', 3000);
  }
  await page.evaluate(() => caption('1', 'Enregistrer<small>« Enregistrement en cours… » puis « Bien enregistré » une fois confirmé par la base.</small>'));
  await tap('#save-btn', 200);
  await f.waitForSelector('.toast.ok', { timeout: 20000 });
  await f.waitForSelector('#sheet:not([hidden]) .detail-price');
  await page.evaluate(() => { cursorHide(); caption('1', 'Bien enregistré : son repère est sur la carte et sa fiche est ouverte<small>Maison vendue 239 000 € le 14/11/2025 · Rue Pirotia 10, 6060 Gilly.</small>'); });
  await wait(1500);
  await point('.pin.selected', 3500);
  await point('#sheet .detail-price', 4000);
  await f.waitForFunction(() => document.querySelector('#sheet .detail-photo')?.naturalWidth > 0, null, { timeout: 15000 });
  await f.locator('#sheet-body').evaluate((el) => el.scrollBy({ top: 150, behavior: 'smooth' }));
  await page.evaluate(() => caption('1', 'La fiche avec la photo de l’annonce<small>Puis les caractéristiques : 3 chambres, 140 m², jardin. Ce qui n’a pas été encodé reste « Inconnu ».</small>'));
  await point('#sheet .detail-photo', 4500);
  await f.locator('#sheet-body').evaluate((el) => el.scrollBy({ top: 300, behavior: 'smooth' }));
  await wait(2500);
  await page.evaluate(() => cursorHide());

  // ---------- 2. Rendez-vous sur smartphone ----------
  await page.evaluate(() => card(`<div><div class="tag">2</div><h1>Sur smartphone</h1>
    <p><b>iPhone simulé</b> · recherche par commune,<br>puis rendez-vous chez un propriétaire, Rue de la Poudrière 30 à Gilly.</p></div>`));
  await wait(1000);
  await cdp.send('Page.stopScreencast');
  await page.evaluate(() => { setMode('mobile'); localStorage.setItem('mpm_map_v1', JSON.stringify({ lat: 50.4232, lng: 4.4995, zoom: 15 })); sessionStorage.clear(); });
  await loadApp();
  f = appFrame();
  mobile = true;
  await f.evaluate(() => { document.documentElement.style.overflow = 'hidden'; document.body.style.overflow = 'hidden'; });
  await wait(2500);
  await page.evaluate(() => side('Étape 2 · recherche par commune', 'Tout ce que j’ai fait dans une commune', 'Je tape le nom : les suggestions distinguent la <b>commune entière</b> et ses <b>localités</b>.'));
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  await wait(3500);
  await page.evaluate(() => card(''));
  await wait(1200);
  await type('#search-input', 'Châtelet', 300);
  await f.waitForSelector('#suggestions .sugg-tag.commune');
  await point('#suggestions .sugg:has(.sugg-tag.commune)', 4500);
  await tap('#suggestions .sugg:has(.sugg-tag.commune)', 1500);
  await page.evaluate(() => side('Étape 2 · recherche par commune', 'Commune de Châtelet', 'La carte se cadre sur la commune ; la liste montre mes <b>ventes et locations</b> dans toutes ses localités (ici Châtelineau).'));
  if ((await f.getAttribute('#results', 'data-state')) === 'peek') await tap('#results-head', 1000);
  await point('#results-count', 3000);
  await point('#results-list .ref', 4000);
  await page.evaluate(() => side('Étape 2 · recherche par commune', 'Les filtres s’appliquent aussi', '<b>Tous / Ventes / Locations</b> et <b>Plus de filtres</b> (type, chambres, jardin, période) fonctionnent aussi sur une commune ou une localité.'));
  await page.evaluate(() => cursorHide());
  await wait(3000);
  await tap('#search-clear', 1000);
  await page.evaluate(() => side('Étape 2 · rendez-vous', 'Recherche autour d’une adresse', 'Chez le propriétaire : je tape son adresse et choisis <b>« Autour de cette adresse »</b>.'));
  await type('#search-input', 'Rue de la Poudrière 30', 300);
  await f.waitForSelector('#suggestions .sugg:has-text("Autour")', { timeout: 15000 });
  await wait(2200);
  await tap('#suggestions .sugg:has-text("Autour")', 1200);
  await f.waitForSelector('#context:not([hidden]) [data-radius]');
  await page.evaluate(() => side('Étape 2 · rendez-vous', 'Mes ventes à moins de 500 m', 'Je garde uniquement les <b>Ventes</b>, rayon <b>500 m</b>.<br>Le cercle et le point de départ sont sur la carte.'));
  await tap('#kind-seg [data-kind=vente]', 600);
  await tap('#context [data-radius="500"]', 1500);
  await point('#results-count', 4500);
  await tap('#results-head', 1200);
  await page.evaluate(() => side('Étape 2 · rendez-vous', '2 ventes à moins de 500 m', 'Triées <b>de la plus proche à la plus éloignée</b>, avec la distance à vol d’oiseau.'));
  await point('#results-list .ref-dist', 5500);
  await page.evaluate(() => side('Étape 2 · rendez-vous', 'J’élargis à 1 km', 'Une <b>vente supplémentaire</b> apparaît, à Châtelineau : une autre commune (Châtelet), mais bien dans le rayon.'));
  await tap('#context [data-radius="1000"]', 1200);
  if ((await f.getAttribute('#results', 'data-state')) === 'peek') await tap('#results-head', 1000);
  await point('#results-list .ref:has-text("Oseraie")', 5500);
  await page.evaluate(() => side('Étape 2 · rendez-vous', 'La fiche de cette vente', 'Prix réellement obtenu, date de la vente et <b>distance</b> depuis chez le propriétaire.<br>La carte reste visible au-dessus.'));
  await tap('#results-list .ref:has-text("Oseraie")', 1500);
  await f.waitForSelector('#sheet:not([hidden]) .detail-price');
  await point('#sheet .detail-price', 4500);
  await point('#sheet .detail-sub', 4500);
  await page.evaluate(() => { cursorHide(); side('Étape 2 · rendez-vous', 'La photo de l’annonce', 'Juste sous le prix : je reconnais le bien d’un coup d’œil, puis ses caractéristiques.'); });
  await f.waitForFunction(() => document.querySelector('#sheet .detail-photo')?.naturalWidth > 0, null, { timeout: 15000 });
  await f.locator('#sheet-body').evaluate((el) => el.scrollBy({ top: 150, behavior: 'smooth' }));
  await wait(4500);
  await f.locator('#sheet-body').evaluate((el) => el.scrollTo({ top: 0, behavior: 'smooth' }));
  await wait(1200);
  await page.evaluate(() => side('Étape 2 · rendez-vous', 'Je referme la fiche', 'Retour à la carte : <b>recherche, rayon, filtres et liste</b> sont conservés.'));
  await tap('#sheet-close', 4000);
  await page.evaluate(() => cursorHide());
  await wait(1500);

  // ---------- 3. Locations ----------
  await page.evaluate(() => side('Étape 3 · locations', 'Mes locations autour', 'Je passe sur <b>Locations</b> : même adresse, même rayon de 1 km.'));
  await tap('#kind-seg [data-kind=location]', 1500);
  if ((await f.getAttribute('#results', 'data-state')) === 'peek') await tap('#results-head', 1000);
  await wait(2000);
  await page.evaluate(() => side('Étape 3 · locations', 'Loyer et charges', 'Le <b>loyer mensuel hors charges</b> est affiché en grand ; les <b>charges</b> sont indiquées à part.'));
  await tap('#results-list .ref:has-text("Fayt")', 1500);
  await f.waitForSelector('#sheet:not([hidden]) .detail-price');
  await point('#sheet .detail-price', 6000);
  await page.evaluate(() => cursorHide());
  await f.locator('#sheet-body').evaluate((el) => el.scrollBy({ top: 170, behavior: 'smooth' }));
  await wait(4500);
  await tap('#sheet-close', 2500);
  await page.evaluate(() => cursorHide());

  // ---------- Fin ----------
  await page.evaluate(() => card(`<div><img src="/icons/icon.svg" alt=""><h1>MyPinMap</h1><div class="tag">Mes ventes et locations à la carte</div>
    <p>Version de démonstration (base Supabase locale).<br>Adresses réelles localisées par le registre wallon ICAR ; <b>transactions fictives</b>.</p></div>`));
  await wait(5000);
  await cdp.send('Page.stopScreencast');
  await wait(300);
  frames.push({ file: frames[frames.length - 1].file, t: frames[frames.length - 1].t + 0.5 });
  await browser.close();

  // ---------- Assemblage ----------
  // Les coupures (changement de mode hors caméra) sont retirées : durée maximale d'une image = 6 s
  let list = 'ffconcat version 1.0\n';
  for (let i = 0; i < frames.length - 1; i++) {
    const d = Math.min(Math.max(frames[i + 1].t - frames[i].t, 0.001), 6);
    list += `file '${frames[i].file}'\nduration ${d.toFixed(4)}\n`;
  }
  list += `file '${frames[frames.length - 1].file}'\n`;
  fs.writeFileSync(path.join(DIR, 'frames.txt'), list);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(DIR, 'frames.txt'),
    '-vf', 'scale=1920:1080:flags=lanczos,fps=30,format=yuv420p', '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.1',
    '-preset', 'slow', '-crf', '19', '-movflags', '+faststart', '-metadata', 'title=MyPinMap — démonstration (données fictives)', OUT], { stdio: 'inherit' });
  console.log('images :', frames.length, '→', OUT);
})();
