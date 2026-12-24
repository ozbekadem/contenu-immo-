// Tests de la phase 6 : rapport d'estimation PDF (+ complément phase 5 : boîtes et identifiants des logements).
// Base de test LOCALE uniquement. Données fictives (marquées démo), supprimées à la fin.
// Usage : DB_URL=… MPM_USER=… MPM_PASSWORD=… node tests/phase6-rapport.mjs
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.MPM_URL || 'http://localhost:8080';
const USER = process.env.MPM_USER, PASS = process.env.MPM_PASSWORD, DB_URL = process.env.DB_URL;
if (!USER || !PASS || !DB_URL) { console.error('Définissez DB_URL, MPM_USER et MPM_PASSWORD.'); process.exit(1); }
if (!/localhost|127\.0\.0\.1/.test(BASE + DB_URL)) { console.error('Tests réservés à l’environnement local isolé.'); process.exit(1); }
const SHOTS = new URL('./screenshots/', import.meta.url).pathname;
const PHOTOS = new URL('../scripts/video-demo/photos/', import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const results = [];
const step = async (name, fn) => {
  process.stdout.write(`• ${name} … `);
  try { await fn(); results.push([name, 'OK']); console.log('OK'); }
  catch (e) { results.push([name, 'ÉCHEC']); console.log('ÉCHEC\n  ', e.message.split('\n').slice(0, 6).join('\n   ')); }
};
const psql = (sql) => execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const pdfText = (file) => execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
const pdfPages = (file) => Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [file], { encoding: 'utf8' }))[1]);
const pdfSize = (file) => /Page size:\s+([\d.]+) x ([\d.]+)/.exec(execFileSync('pdfinfo', [file], { encoding: 'utf8' })).slice(1).map(Number);

async function device(kind) {
  const opts = kind === 'mobile' ? { ...devices['iPhone 13'] } : { viewport: { width: 1440, height: 900 } };
  const ctx = await browser.newContext({ ...opts, locale: 'fr-BE', timezoneId: 'Europe/Brussels' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`  [${kind}] erreur JS :`, e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(BASE);
  await page.fill('input[name=email]', USER);
  await page.fill('input[name=password]', PASS);
  await page.click('#login-form button[type=submit]');
  await page.waitForSelector('#results-list .ref, #results-list .empty', { timeout: 20000, state: 'attached' });
  return { ctx, page };
}
const shot = (page, name) => page.screenshot({ path: `${SHOTS}phase6-${name}.png` });

// ---------- Jeu de données fictif (loin des données de démonstration)
const STREET = 'Rue Fictive de la Phase Six';
const P = { lat: 50.5000, lng: 4.6000 };
const NOTE = 'NOTE-PRIVEE-P6 : succession difficile';
const SOURCE = 'SOURCE-CONFIDENTIELLE-P6 : notaire Z';
const ids = {};
async function cleanup(page) {
  const txs = psql(`select t.id from transactions t join units u on u.id = t.unit_id join addresses a on a.id = u.address_id where a.street = '${STREET}'`).split('\n').filter(Boolean);
  for (const id of txs) await page.evaluate(async (i) => (await import('/js/api.js')).api(`/transactions/${i}/delete`, { method: 'POST' }), id);
  psql(`delete from addresses where street = '${STREET}'`);
}
async function seed(page) {
  const b64 = fs.readFileSync(`${PHOTOS}pirotia.jpg`).toString('base64');
  Object.assign(ids, await page.evaluate(async ([STREET, P, NOTE, SOURCE, b64]) => {
    const { api, uuid } = await import('/js/api.js');
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const photos = [uuid(), uuid()];
    for (const id of photos) await api(`/photos/${id}`, { method: 'POST', raw: new Blob([bin], { type: 'image/jpeg' }) });
    const mk = async (num, dm, label, type, tx, ph) => {
      const address = { id: uuid(), street: STREET, number: num, postal_code: '6220', localite: 'Fleurus', commune: 'Fleurus', commune_ins: '52021', lat: P.lat + dm / 111320, lng: P.lng, position_source: 'manuel', is_demo: true };
      const unit = { id: uuid(), label, property_type: type, is_demo: true };
      const t = { id: uuid(), property_type: type, is_demo: true, bedrooms: 2, living_area: 90, tx_date: '2025-06-10', ...tx };
      await api('/save', { method: 'POST', body: { address, unit, transaction: t, ...(ph ? { photos: ph.map((id, i) => ({ id, room: ['Séjour', 'Cuisine'][i] })) } : {}) } });
      return { addressId: address.id, unitId: unit.id, txId: t.id, lat: address.lat, lng: address.lng };
    };
    // A : ma vente (appartement, boîte et identifiant précis), notes, photo principale masquée en mode client
    const A = await mk('12', 0, 'Appartement 011 – 2e étage, bte 21', 'appartement', { kind: 'vente', price: 200000, asking_price: 215000, origin: 'moi', notes: NOTE, photo_id: photos[0] }, photos);
    // B : référence du marché (prix obtenu + prix demandé, source) ; C : annonce sans prix obtenu ; D : ma location
    const B = await mk('48', 420, 'App. 3B', 'appartement', { kind: 'vente', price: 250000, asking_price: 265000, living_area: 100, origin: 'marche', source: SOURCE });
    const C = await mk('77', 800, null, 'appartement', { kind: 'vente', asking_price: 999000, origin: 'marche', source: SOURCE });
    const D = await mk('5', 250, 'Bte 4', 'appartement', { kind: 'location', rent: 850, origin: 'moi', notes: NOTE });
    await api('/photos/client-hidden', { method: 'POST', body: { id: photos[0], hidden: true } });
    return { A, B, C, D, photos };
  }, [STREET, P, NOTE, SOURCE, b64]));
}
const SEARCH = { mode: 'radius', label: 'Rue Fictive du Client 9, 6220 Fleurus', sub: 'Commune de Fleurus.', lat: P.lat, lng: P.lng, radius: 1000 };
const around = (page, kind = 'vente') => page.evaluate(async ([S, kind]) => {
  const { store } = await import('/js/store.js');
  store.set({ search: S, kind, origin: 'all', similar: null, filters: { types: [], minBedrooms: null, garden: false, period: null, toCheck: false } });
}, [SEARCH, kind]);
const pick = (page, keys) => page.evaluate(async ([i, keys]) => {
  const c = await import('/js/compare.js'); c.reset({ undo: false });
  for (const k of keys) c.toggle(i[k].unitId, i[k].txId);
}, [ids, keys]);
const openReport = async (page) => {
  await page.locator('[data-act=open-report]').first().click();
  await page.waitForSelector('#report:not([hidden]) .rp-page', { state: 'attached' });
  await page.waitForTimeout(500);
};
const fill = async (page, k, v) => {
  const el = page.locator(`#report [data-k="${k}"]`);
  if ((await el.evaluate((e) => e.tagName)) === 'SELECT') await el.selectOption(String(v)); else await el.fill(String(v));
};
const preview = (page) => page.locator('#rp-pages').innerText();
const settle = (page) => page.waitForTimeout(600);
async function fullReport(page) {
  await fill(page, 'date', '2026-12-24');
  await fill(page, 'client', 'Famille Exemple (fictif)');
  await fill(page, 'subject.living_area', 95); await fill(page, 'subject.bedrooms', 2); await fill(page, 'subject.peb', 'C');
  await page.setInputFiles('#rp-photo-input', [`${PHOTOS}cuisine-renovee.jpg`, `${PHOTOS}chambre-ancienne.jpg`]);
  await page.waitForFunction(() => document.querySelectorAll('.rp-photo-item').length === 2);
  await fill(page, 'estimate.low', 210000); await fill(page, 'estimate.high', 230000);
  await fill(page, 'observations', 'Appartement lumineux.\n- Copropriété saine');
  await fill(page, 'recommandations', '- Mettre à jour le PEB');
  await settle(page);
}
async function makePdf(page, file) {
  await page.evaluate(async () => (await import('/js/report.js')).ready());
  await page.emulateMedia({ media: 'print' });
  await page.pdf({ path: file, format: 'A4', printBackground: true, preferCSSPageSize: true });
  await page.emulateMedia({ media: 'screen' });
}

{
  const { ctx, page } = await device('desktop');
  await cleanup(page); await seed(page);
  await page.evaluate(() => localStorage.removeItem('mpm_report_v1'));
  await ctx.close();
}

// ------------------------------------------------------------------ complément phase 5
await step('Mode client (complément phase 5) : ni numéro de boîte ni identifiant du logement ; l’étage reste', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await settle(page);
  const card = page.locator(`#results-list .ref[data-unit="${ids.A.unitId}"]`);
  assert.match(await card.innerText(), /Appartement 011 – 2e étage, bte 21/, 'mode professionnel : libellé complet');
  await page.click('#client-btn'); await page.waitForSelector('body.client-mode'); await settle(page);
  const all = await page.locator('#results-list').innerText();
  assert.ok(!/\bbte\b|011|3B/i.test(all), 'liste sans boîte ni identifiant');
  assert.match(await card.innerText(), /Appartement · 2e étage/);
  await card.locator('.ref-line').first().click();
  await page.waitForSelector('#sheet:not([hidden]) .detail-head');
  assert.ok(!/\bbte\b|011/i.test(await page.locator('#sheet').innerText()), 'fiche sans boîte ni identifiant');
  await pick(page, ['A', 'B']);
  await page.click('#cmp-tray [data-act=go]'); await page.waitForSelector('#cmp-view:not([hidden])');
  const cmp = await page.locator('#cmp-view').innerText();
  assert.ok(!/\bbte\b|011|3B/i.test(cmp), 'comparaison sans boîte ni identifiant');
  assert.equal(await page.locator('#cmp-view [data-act=open-report]').count(), 0, 'pas de rapport en mode client');
  await page.click('#cmp-view [data-act=close]');
  await shot(page, '01-client-sans-boite');
  // en mode client, le rapport n'est pas proposé et ne s'ouvre pas
  assert.equal(await page.locator('#results-list [data-act=open-report]').count(), 0);
  await page.evaluate(async () => (await import('/js/report.js')).openReport());
  assert.ok(await page.locator('#report').isHidden());
  await page.click('#client-btn'); await page.click('#client-exit [data-act=exit]');
  await page.evaluate(async () => (await import('/js/compare.js')).reset({ undo: false }));
  await ctx.close();
});

// ------------------------------------------------------------------ phase 6
await step('Accès : bouton dans la liste (adresse recherchée) et dans la comparaison ; adresse du bien reprise', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await settle(page);
  assert.ok(await page.locator('#results-list [data-act=open-report]').isVisible());
  await pick(page, ['A', 'B']);
  await page.click('#cmp-tray [data-act=go]'); await page.waitForSelector('#cmp-view:not([hidden])');
  await page.click('#cmp-view [data-act=open-report]');
  await page.waitForSelector('#report:not([hidden]) .rp-page');
  assert.equal(await page.locator('#report [data-k=address]').inputValue(), SEARCH.label);
  assert.match(await page.locator('.rp-cover').innerText(), /RUE FICTIVE DU CLIENT 9, 6220 FLEURUS/i);
  // Échap ferme le rapport et laisse la comparaison ouverte
  await page.locator('#report .rp-bar-title').click();
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#report').isHidden());
  assert.ok(await page.locator('#cmp-view').isVisible(), 'la comparaison reste ouverte');
  await ctx.close();
});

await step('Aucune estimation calculée : fourchette vide au départ, génération bloquée tant qu’elle n’est pas encodée', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await settle(page); await pick(page, ['A', 'B']);
  await openReport(page);
  assert.equal(await page.locator('[data-k="estimate.low"]').inputValue(), '');
  assert.equal(await page.locator('[data-k="estimate.high"]').inputValue(), '');
  const est = await page.locator('.rp-page:has(.rp-h:text("Fourchette"))').innerText();
  assert.match(est, /Fourchette à encoder/);
  assert.ok(!/\d{3} \d{3} €|\d{3}\s?\d{3}\s?€\s*[–-]/.test(est.split('FOURCHETTE')[1]?.split('OBSERVATIONS')[0] || ''), 'aucun montant proposé');
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await page.click('#report [data-act=pdf]');
  await settle(page);
  assert.equal(await page.evaluate(() => window.__printed), 0, 'pas de PDF sans fourchette');
  assert.match(await page.locator('#rp-problems').innerText(), /ne calcule jamais d’estimation/);
  await fill(page, 'estimate.low', 240000); await fill(page, 'estimate.high', 220000); await settle(page);
  assert.match(await page.locator('#rp-problems').innerText(), /bas doit être inférieur/);
  await fill(page, 'estimate.low', 210000); await fill(page, 'estimate.high', 230000); await settle(page);
  assert.match(await page.locator('.rp-estimate').innerText(), /210\s000\s€\s*–\s*230\s000\s€/);
  await ctx.close();
});

await step('Choix des sections : décocher retire la section de l’aperçu ; page de garde et mentions toujours présentes', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await settle(page); await pick(page, ['A', 'B']);
  await openReport(page);
  const titles = async () => (await page.locator('#rp-pages .rp-h').allInnerTexts()).map((t) => t.replace(/^\d+\s*/, '').trim().toUpperCase());
  assert.deepEqual(await titles(), ['LE BIEN À ESTIMER', 'PHOTOS', 'CARTE DES RÉFÉRENCES', 'MARCHÉ LOCAL', 'BIENS COMPARABLES', 'FOURCHETTE D’ESTIMATION', 'OBSERVATIONS', 'RECOMMANDATIONS']);
  for (const k of ['photos', 'carte', 'observations', 'recommandations']) await page.locator(`[data-sec=${k}]`).uncheck();
  await settle(page);
  assert.deepEqual(await titles(), ['LE BIEN À ESTIMER', 'MARCHÉ LOCAL', 'BIENS COMPARABLES', 'FOURCHETTE D’ESTIMATION']);
  assert.equal(await page.locator('#rp-pages .rp-cover').count(), 1, 'page de garde');
  assert.match(await preview(page), /avis de valeur est indicatif/i, 'mentions finales');
  assert.equal(await page.locator('#rp-pages .rp-map-slot').count(), 0);
  // gardé au rechargement (brouillon sur l'appareil)
  await page.reload(); await page.waitForSelector('#results-list .ref', { state: 'attached' });
  await openReport(page);
  assert.equal(await page.locator('[data-sec=carte]').isChecked(), false);
  for (const k of ['photos', 'carte', 'observations', 'recommandations']) await page.locator(`[data-sec=${k}]`).check();
  await ctx.close();
});

await step('Confidentialité (aperçu) : règles du mode client appliquées aux références, même en mode professionnel', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await settle(page); await pick(page, ['A', 'B', 'D']);
  await openReport(page); await fullReport(page);
  assert.ok(!(await page.evaluate(() => document.body.classList.contains('client-mode'))), 'on est bien en mode professionnel');
  const txt = await preview(page);
  for (const bad of [/Phase Six (12|48|77|5)\b/, /\bbte\b/i, /\b011\b/, /3B/, /NOTE-PRIVEE/, /SOURCE-CONFIDENTIELLE/, /Source :/]) assert.ok(!bad.test(txt), `rien de confidentiel (${bad})`);
  assert.match(txt, /Rue Fictive de la Phase Six/, 'rue sans numéro');
  assert.match(txt, /2e étage/, 'étage conservé');
  const html = await page.locator('#rp-pages').innerHTML();
  assert.ok(!html.includes(ids.photos[0]), 'photo masquée en mode client absente');
  // distances arrondies
  const dist = await page.evaluate(() => [...[...document.querySelectorAll('.rp-table tr')].find((r) => /Distance/.test(r.querySelector('th')?.textContent)).querySelectorAll('td')].map((t) => t.innerText.trim()));
  assert.deepEqual(dist, ['moins de 200 m', '≈ 400 m']);
  // repères décalés de 85 à 165 m, toujours la même position
  const pins = await page.evaluate(async () => (await import('/js/report.js')).mapMarkers());
  const dm = (a, b) => Math.hypot((a.lat - b.lat) * 111320, (a.lng - b.lng) * 111320 * Math.cos(a.lat * Math.PI / 180));
  for (const k of ['A', 'B']) {
    const near = Math.min(...pins.filter((p) => !p.html.includes('subject')).map((p) => dm(p, ids[k])));
    assert.ok(near >= 85 && near <= 165, `repère ${k} décalé (${near.toFixed(0)} m)`);
  }
  const subj = pins.find((p) => p.html.includes('subject'));
  assert.ok(dm(subj, P) < 1, 'le bien à estimer est à sa vraie place');
  await ctx.close();
});

await step('Prix : demandé et obtenu jamais mélangés ; statistiques sur les seuls prix obtenus ; mes transactions et marché séparés', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await settle(page); await pick(page, ['B', 'A', 'D']);
  await openReport(page); await fullReport(page);
  // ordre : mes transactions d'abord ; la location D n'est pas reprise dans une estimation de vente
  const heads = await page.locator('.rp-table .rp-th td').allInnerTexts();
  assert.equal(heads.length, 2);
  assert.match(heads[0], /^1\s*MA TRANSACTION/i); assert.match(heads[1], /^2\s*RÉFÉRENCE DU MARCHÉ/i);
  assert.match(await preview(page), /1 bien de la comparaison est une location : non repris/);
  const row = (l) => page.evaluate((l) => [...[...document.querySelectorAll('.rp-table tr')].find((r) => r.querySelector('th')?.textContent === l).querySelectorAll('td')].map((t) => t.innerText.replace(/\s+/g, ' ').trim()), l);
  assert.deepEqual(await row('Prix réellement obtenu'), ['200 000 €', '250 000 €']);
  assert.deepEqual(await row('Prix demandé (annonce)'), ['215 000 € prix d’annonce, non comparé', '265 000 € prix d’annonce, non comparé']);
  assert.deepEqual(await row('Prix obtenu au m²'), ['2 222 €/m²', '2 500 €/m²']);
  assert.ok(!/%/.test((await page.locator('.rp-table').innerText())), 'aucun écart calculé');
  // marché : 2 références (B obtenu, C annonce seule à 999 000 € jamais comptée) ; mes transactions à part
  const mk = await page.locator('.rp-kpis.mk').innerText(), mine = await page.locator('.rp-kpis.mine').innerText();
  assert.match(mk, /RÉFÉRENCES DU MARCHÉ/i); assert.match(mk, /250\s000\s€/); assert.match(mk, /1 annonce sans prix obtenu : non comptée/);
  assert.ok(!/999/.test(mk), 'le prix d’annonce n’entre jamais dans les statistiques');
  assert.match(mine, /MES TRANSACTIONS/i); assert.match(mine, /200\s000\s€/); assert.ok(!/850/.test(mine), 'aucune location mélangée');
  await shot(page, '02-apercu-ordinateur');
  await ctx.close();
});

await step('Génération : « Générer le PDF » ouvre l’impression (nom de fichier) ; PDF A4 conforme, sans rien de confidentiel', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await settle(page); await pick(page, ['A', 'B']);
  const posts = [];
  page.on('request', (r) => { if (r.method() !== 'GET' && /storage\/v1|rest\/v1/.test(r.url()) && !/rpc\/list_references|object\/sign/.test(r.url())) posts.push(r.url()); });
  await openReport(page); await fullReport(page);
  assert.equal(await page.locator('#rp-problems').isHidden(), true, 'aucun point bloquant');
  await page.evaluate(() => { window.__title = null; window.print = () => { window.__title = document.title; }; });
  await page.click('#report [data-act=pdf]');
  await page.waitForFunction(() => window.__title, null, { timeout: 20000 });
  assert.equal(await page.evaluate(() => window.__title), 'Rapport d\'estimation - Rue Fictive du Client 9, 6220 Fleurus - 2026-12-24');
  assert.deepEqual(posts, [], 'ni photo ni donnée envoyée au serveur');
  const file = `${SHOTS}phase6-test.pdf`;
  await makePdf(page, file);
  const [w, h] = pdfSize(file);
  assert.ok(Math.abs(w - 595) < 2 && Math.abs(h - 842) < 2, `format A4 (${w} x ${h})`);
  const n = pdfPages(file);
  assert.equal(n, await page.locator('#rp-pages .rp-page').count(), 'autant de pages que l’aperçu');
  const t = pdfText(file);
  for (const bad of [/Phase Six (12|48|77)\b/, /\bbte\b/i, /\b011\b/, /NOTE-PRIVEE/, /SOURCE-CONFIDENTIELLE/, /999 000/]) assert.ok(!bad.test(t), `PDF : rien de confidentiel (${bad})`);
  for (const ok of [/IPI n° 513\.310/, /24 décembre 2026/, /MARCHÉ LOCAL/, /BIENS COMPARABLES/, /210 000 € – 230 000 €/, /Famille Exemple/, new RegExp(`${n} ?/ ?${n}`)]) assert.match(t, ok);
  await ctx.close();
});

await step('Photos du bien : ajoutées depuis l’appareil, la première en page de garde, réordonnables, 6 au maximum', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await settle(page); await pick(page, ['A', 'B']);
  await openReport(page);
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('mpm_report_v1')); s.photos = []; localStorage.setItem('mpm_report_v1', JSON.stringify(s)); });
  await page.reload(); await page.waitForSelector('#results-list .ref', { state: 'attached' }); await openReport(page);
  const files = ['ferme-blanche.jpg', 'cuisine-renovee.jpg', 'chambre-ancienne.jpg', 'fayt.jpg', 'cuisine-a-renover.jpg', 'pirotia.jpg', 'fayt.jpg'].map((f) => PHOTOS + f);
  await page.setInputFiles('#rp-photo-input', files);
  await page.waitForFunction(() => document.querySelectorAll('.rp-photo-item').length === 6);
  await settle(page);
  const coverSrc = () => page.locator('.rp-cover-photo img').getAttribute('src');
  const first = await page.locator('.rp-photo-item img').first().getAttribute('src');
  assert.equal(await coverSrc(), first, 'la première photo fait la page de garde');
  await page.fill('[data-room="2"]', 'Chambre parentale');
  await page.click('[data-ph-first="2"]'); await settle(page);
  assert.equal(await page.locator('[data-room="0"]').inputValue(), 'Chambre parentale');
  assert.equal(await page.locator('.rp-photos figure').count(), 5, 'les 5 autres photos dans la section');
  await page.click('[data-ph-rm="5"]'); await settle(page);
  assert.equal(await page.locator('.rp-photo-item').count(), 5);
  await ctx.close();
});

await step('Smartphone : onglets Contenu / Aperçu, page A4 entière à l’écran, génération accessible', async () => {
  const { ctx, page } = await device('mobile');
  await around(page); await settle(page); await pick(page, ['A', 'B']);
  await page.evaluate(() => document.querySelector('#results')?.setAttribute('data-state', 'full'));
  await page.locator('#results-list [data-act=open-report]').scrollIntoViewIfNeeded();
  await openReport(page);
  const vw = page.viewportSize().width;
  assert.ok(await page.locator('#report [data-act=pdf]').isVisible(), 'bouton Générer visible');
  assert.ok(await page.locator('.rp-editor').isVisible());
  await shot(page, '03-smartphone-contenu');
  await page.click('.rp-tabs [data-tab=preview]'); await settle(page);
  const box = await page.locator('.rp-page').first().boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= vw + 1, `page entière à l’écran (${box.width.toFixed(0)} px)`);
  assert.equal(await page.evaluate(() => document.scrollingElement.scrollWidth), vw, 'aucun débordement');
  await shot(page, '04-smartphone-apercu');
  await ctx.close();
});

await step('Déconnexion : le brouillon du rapport (textes, photos du bien) est effacé de l’appareil ; l’agence est gardée', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await settle(page);
  await openReport(page); await fill(page, 'observations', 'Texte du brouillon'); await settle(page);
  await page.click('#report [data-act=close]');
  assert.ok(await page.evaluate(() => Boolean(localStorage.getItem('mpm_report_v1'))));
  await page.click('#settings-btn'); await page.waitForSelector('#settings [data-act=logout]');
  await Promise.all([page.waitForNavigation(), page.click('#settings [data-act=logout]')]);
  await page.waitForSelector('#login:not([hidden])');
  assert.equal(await page.evaluate(() => localStorage.getItem('mpm_report_v1')), null);
  assert.ok(await page.evaluate(() => Boolean(localStorage.getItem('mpm_agency_v1'))));
  await ctx.close();
});

{
  const { ctx, page } = await device('desktop');
  await page.evaluate(async () => (await import('/js/compare.js')).reset({ undo: false }));
  await cleanup(page);
  await page.evaluate(() => localStorage.removeItem('mpm_report_v1'));
  await ctx.close();
}
await browser.close();
console.log('\nRésumé :');
for (const [n, s] of results) console.log(`  ${s === 'OK' ? '✔' : '✘'} ${n}`);
fs.writeFileSync(`${SHOTS}phase6-resultats.json`, JSON.stringify(results, null, 1));
process.exit(results.every(([, s]) => s === 'OK') ? 0 : 1);
