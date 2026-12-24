// Tests de la phase 5 : mode présentation client.
// Bascule professionnel / client, notes, sources et mentions internes masquées, adresses sans numéro, repères
// décalés, distances arrondies, photos masquables, carte / recherches / statistiques / comparaison conservées,
// lecture seule, réglages inaccessibles, sortie avec confirmation, mêmes règles dans la comparaison, smartphone.
// Base de test LOCALE uniquement. Données fictives (marquées démo), supprimées à la fin.
// Usage : DB_URL=… MPM_USER=… MPM_PASSWORD=… node tests/phase5-mode-client.mjs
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
const PHOTO = fs.readFileSync(new URL('../scripts/video-demo/photos/pirotia.jpg', import.meta.url));
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const results = [];
const step = async (name, fn) => {
  process.stdout.write(`• ${name} … `);
  try { await fn(); results.push([name, 'OK']); console.log('OK'); }
  catch (e) { results.push([name, 'ÉCHEC']); console.log('ÉCHEC\n  ', e.message.split('\n').slice(0, 6).join('\n   ')); }
};
const psql = (sql) => execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

async function device(kind) {
  const opts = kind === 'mobile' ? { ...devices['iPhone 13'] } : { viewport: { width: 1440, height: 900 } };
  const ctx = await browser.newContext({ ...opts, locale: 'fr-BE', timezoneId: 'Europe/Brussels' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`  [${kind}] erreur JS :`, e.message));
  await page.goto(BASE);
  await page.fill('input[name=email]', USER);
  await page.fill('input[name=password]', PASS);
  await page.click('#login-form button[type=submit]');
  await page.waitForSelector('#results-list .ref, #results-list .empty', { timeout: 20000, state: 'attached' });
  return { ctx, page };
}
const shot = (page, name) => page.screenshot({ path: `${SHOTS}phase5-${name}.png` });

// ---------- Jeu de données fictif
const STREET = 'Rue Fictive de la Phase Cinq';
const P = { lat: 50.4200, lng: 4.4600 };
const NOTE = 'NOTE-PRIVEE-P5 : vendeur en instance de divorce';
const SOURCE = 'SOURCE-CONFIDENTIELLE-P5 : notaire Y';
const ids = {};
async function cleanup(page) {
  const txs = psql(`select t.id from transactions t join units u on u.id = t.unit_id join addresses a on a.id = u.address_id where a.street = '${STREET}'`).split('\n').filter(Boolean);
  for (const id of txs) await page.evaluate(async (i) => (await import('/js/api.js')).api(`/transactions/${i}/delete`, { method: 'POST' }), id);
  psql(`delete from addresses where street = '${STREET}'`);
}
async function seed(page) {
  Object.assign(ids, await page.evaluate(async ([STREET, P, NOTE, SOURCE, b64]) => {
    const { api, uuid } = await import('/js/api.js');
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const photos = [uuid(), uuid(), uuid()];
    for (const id of photos) await api(`/photos/${id}`, { method: 'POST', raw: new Blob([bin], { type: 'image/jpeg' }) });
    const mk = async (num, dm, tx, ph) => {
      const address = { id: uuid(), street: STREET, number: num, postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011', lat: P.lat + dm / 111320, lng: P.lng, position_source: 'manuel', is_demo: true };
      const unit = { id: uuid(), label: null, property_type: 'maison', is_demo: true };
      const t = { id: uuid(), property_type: 'maison', is_demo: true, bedrooms: 3, living_area: 140, tx_date: '2025-05-10', ...tx };
      await api('/save', { method: 'POST', body: { address, unit, transaction: t, ...(ph ? { photos: ph.map((id, i) => ({ id, room: ['Façade', 'Cuisine', 'Chambre'][i] })) } : {}) } });
      return { addressId: address.id, unitId: unit.id, txId: t.id, lat: address.lat, lng: address.lng };
    };
    // A : ma vente, 3 photos, notes privées ; B : référence du marché avec source ; C : ma vente à compléter (sans chambres)
    const A = await mk('12', 0, { kind: 'vente', price: 280000, asking_price: 295000, origin: 'moi', notes: NOTE, photo_id: photos[0], garden: true }, photos);
    const B = await mk('48', 480, { kind: 'vente', price: 250000, origin: 'marche', source: SOURCE });
    const C = await mk('7', 1300, { kind: 'vente', price: 199000, origin: 'moi', bedrooms: null, living_area: null });
    return { A, B, C, photos };
  }, [STREET, P, NOTE, SOURCE, PHOTO.toString('base64')]));
}
const around = (page) => page.evaluate(async (P) => {
  const { store } = await import('/js/store.js');
  store.set({ search: { mode: 'radius', label: 'Rue du Client 1, 6060 Gilly', sub: 'Commune de Charleroi.', lat: P.lat, lng: P.lng, radius: 3000 }, kind: 'all', origin: 'all', similar: null,
    filters: { types: [], minBedrooms: null, garden: false, period: null, toCheck: false } });
  (await import('/js/map.js')).getMap().setView([P.lat + 0.004, P.lng], 15, { animate: false });
}, P);
const enter = async (page) => { await page.click('#client-btn'); await page.waitForSelector('body.client-mode'); await page.waitForTimeout(300); };
const leave = async (page) => {
  await page.click('#client-btn'); await page.click('#client-exit [data-act=exit]');
  await page.waitForFunction(() => !document.body.classList.contains('client-mode'));
};
const card = (page, k) => page.locator(`#results-list .ref[data-unit="${ids[k].unitId}"]`);
const openSheet = async (page, k) => {
  await page.evaluate(() => document.querySelector('#results')?.setAttribute('data-state', 'full'));
  await card(page, k).locator('.ref-line').first().click();
  await page.waitForSelector('#sheet:not([hidden]) .detail-head');
  await page.waitForSelector('#detail-extra .history .hist', { timeout: 10000 });
};
const resetCompare = (page) => page.evaluate(async () => (await import('/js/compare.js')).reset({ undo: false }));

{
  const { ctx, page } = await device('desktop');
  await cleanup(page); await seed(page);
  await ctx.close();
}

// ------------------------------------------------------------------
await step('Migration : colonne « masquée en mode client », visible par défaut, lue par la sauvegarde, rien d’autre modifié', async () => {
  assert.equal(psql("select data_type || ':' || column_default || ':' || is_nullable from information_schema.columns where table_name = 'photos' and column_name = 'client_hidden'"), 'boolean:false:NO');
  assert.equal(psql('select count(*) from photos where client_hidden'), '0', 'aucune photo masquée par la migration');
  assert.equal(psql("select has_column_privilege('mpm_backup', 'public.photos', 'client_hidden', 'select')"), 't', 'incluse dans la sauvegarde automatique');
  assert.equal(psql("select count(*) from pg_policies where tablename = 'photos'") !== '0', true, 'règles d’accès inchangées');
});

await step('Bouton « Mode client » dans la barre du haut ; le mode est gardé au rechargement', async () => {
  const { ctx, page } = await device('desktop');
  const b = page.locator('#client-btn');
  assert.ok(await b.isVisible()); assert.equal(await b.getAttribute('aria-pressed'), 'false');
  assert.match(await b.textContent(), /Mode client/);
  await enter(page);
  assert.equal(await b.getAttribute('aria-pressed'), 'true'); assert.match(await b.textContent(), /Quitter/);
  await page.reload(); await page.waitForSelector('#results-list .ref', { state: 'attached' });
  assert.ok(await page.evaluate(() => document.body.classList.contains('client-mode')), 'toujours en mode client après rechargement');
  await leave(page);
  await ctx.close();
});

await step('Fiche en mode client : ni notes, ni source, ni mentions internes, ni boutons de modification ; adresse sans numéro', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(400);
  // contrôle en mode professionnel : tout est là
  await openSheet(page, 'A');
  assert.ok(await page.locator('#sheet [data-act=notes]').isVisible(), 'mes notes accessibles en mode professionnel');
  assert.match(await page.locator('#sheet .detail-address').textContent(), new RegExp(`${STREET} 12,`));
  assert.ok(await page.locator('#sheet [data-act=edit]').first().isVisible());
  await enter(page);
  await openSheet(page, 'A');
  const html = await page.locator('#sheet').innerHTML();
  assert.ok(!html.includes('NOTE-PRIVEE') && !/Afficher mes notes|Notes personnelles/.test(html), 'aucune note');
  for (const act of ['edit', 'new-tx', 'add-unit', 'archive', 'notes']) assert.equal(await page.locator(`#sheet [data-act=${act}]`).count(), 0, `pas de « ${act} »`);
  assert.match(await page.locator('#sheet .detail-address').textContent(), new RegExp(`^${STREET}, 6060 Gilly`));
  assert.ok(await page.locator('#sheet [data-act=cmp]').isVisible(), 'la comparaison reste disponible');
  await openSheet(page, 'B');
  const hb = await page.locator('#sheet').innerHTML();
  assert.ok(!hb.includes('SOURCE-CONFIDENTIELLE') && !/Source :/.test(hb), 'aucune source');
  assert.match(hb, /Référence du marché/, 'l’origine reste indiquée');
  await openSheet(page, 'C');
  assert.equal(await page.locator('#sheet .info-banner, #sheet .tag-todo').count(), 0, 'pas de « À compléter / À vérifier »');
  await shot(page, '01-fiche-client');
  await leave(page);
  await ctx.close();
});

await step('Liste et carte : adresses sans numéro, distances arrondies, repères décalés de 90 à 160 m', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(500);
  // repère le plus proche de la vraie position de la maison A, parmi ceux de la rue de test
  const pinPos = () => page.evaluate(async ([a, STREET]) => {
    const L = window.L; const map = (await import('/js/map.js')).getMap();
    let best = null;
    map.eachLayer((l) => { if (l instanceof L.Marker && l.options.title?.startsWith(STREET)) { const d = map.distance(l.getLatLng(), [a.lat, a.lng]); if (!best || d < best.d) best = { d }; } });
    return best;
  }, [ids.A, STREET]);
  assert.match(await card(page, 'A').textContent(), new RegExp(`${STREET} 12, 6060`));
  assert.ok((await pinPos()).d < 1, 'mode professionnel : position exacte');
  await enter(page);
  await page.evaluate(async () => { (await import('/js/map.js')).getMap().setZoom(17, { animate: false }); }); await page.waitForTimeout(300);
  await page.evaluate(async (P) => (await import('/js/map.js')).getMap().setView([P.lat, P.lng], 17, { animate: false }), P); await page.waitForTimeout(400);
  const txt = await card(page, 'A').textContent();
  assert.ok(!txt.includes(`${STREET} 12`), 'numéro masqué dans la liste'); assert.match(txt, new RegExp(`${STREET}, 6060`));
  assert.match(await card(page, 'A').locator('.ref-dist').textContent(), /^moins de 200 m$/);
  assert.match(await card(page, 'B').locator('.ref-dist').textContent(), /^≈ 500 m$/);
  assert.match(await card(page, 'C').locator('.ref-dist').textContent(), /^≈ 1,3 km$/);
  const titles = await page.evaluate(() => [...document.querySelectorAll('.leaflet-marker-icon')].map((m) => m.getAttribute('title') || ''));
  assert.ok(!titles.some((t) => t.startsWith(`${STREET} `)), 'aucun numéro dans les repères');
  const pa = await pinPos();
  assert.ok(pa && pa.d >= 85 && pa.d <= 165, `repère décalé (${pa?.d?.toFixed(0)} m)`);
  // toujours le même décalage (pas un repère qui « saute » à chaque affichage)
  await page.evaluate(async () => (await import('/js/store.js')).store.set({ kind: 'vente' })); await page.waitForTimeout(300);
  assert.ok(Math.abs((await pinPos()).d - pa.d) < 0.5);
  await shot(page, '02-liste-carte-client');
  await leave(page);
  assert.ok((await pinPos()).d < 1, 'retour au mode professionnel : position exacte');
  await ctx.close();
});

await step('Photos : masquer une photo en mode professionnel ; elle n’apparaît jamais en mode client (fiche, galerie, comparaison)', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(400);
  await openSheet(page, 'A');
  await page.waitForSelector('#detail-gallery .gal-thumb');
  assert.equal(await page.locator('#detail-gallery .gal-thumb').count(), 3);
  // la photo principale (Façade) est masquée depuis la visionneuse
  await page.locator('#detail-gallery .gal-cover').click();
  await page.waitForSelector('.lb .lb-client');
  assert.match(await page.locator('.lb-client').textContent(), /^Masquer en mode client$/);
  await page.click('.lb-client');
  await page.waitForFunction(() => document.querySelector('.lb-client')?.getAttribute('aria-pressed') === 'true');
  assert.equal(psql(`select client_hidden from photos where id = '${ids.photos[0]}'`), 't', 'enregistré dans la base');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#detail-gallery .gal-hidden');
  assert.equal(await page.locator('#detail-gallery .gal-thumb').count(), 3, 'toujours visible en mode professionnel, avec un repère');
  await shot(page, '03-photo-masquee-pro');
  await page.evaluate(async (i) => (await import('/js/compare.js')).toggle(i.A.unitId, i.A.txId), ids);
  await page.evaluate(async (i) => (await import('/js/compare.js')).toggle(i.B.unitId, i.B.txId), ids);
  await enter(page);
  await openSheet(page, 'A');
  await page.waitForTimeout(800);
  const shown = await page.locator('#detail-gallery img[data-photo]').evaluateAll((e) => [...new Set(e.map((x) => x.dataset.photo))]);
  assert.ok(!shown.includes(ids.photos[0]), 'photo masquée absente de la fiche');
  assert.equal(shown.length, 2, 'les deux autres photos restent');
  assert.equal(await page.locator('.gal-hidden').count(), 0);
  await page.locator('#detail-gallery .gal-cover').click();
  await page.waitForSelector('.lb');
  assert.equal(await page.locator('.lb img').count(), 2, 'visionneuse : 2 photos');
  assert.equal(await page.locator('.lb .lb-client').count(), 0, 'pas de réglage des photos en mode client');
  await page.keyboard.press('Escape');
  const all = await page.evaluate(() => [...document.querySelectorAll('img[data-photo]')].map((x) => x.dataset.photo));
  assert.ok(!all.includes(ids.photos[0]), 'nulle part à l’écran (bandeau de comparaison compris)');
  await page.click('#cmp-tray [data-act=go]'); await page.waitForSelector('#cmp-view:not([hidden])');
  assert.ok(!(await page.locator('#cmp-view').innerHTML()).includes(ids.photos[0]), 'pas dans la comparaison');
  await page.click('#cmp-view [data-act=close]');
  await leave(page);
  // la remettre visible
  await openSheet(page, 'A');
  await page.locator('#detail-gallery .gal-cover').click(); await page.waitForSelector('.lb-client[aria-pressed=true]');
  await page.click('.lb-client');
  await page.waitForFunction(() => document.querySelector('.lb-client')?.getAttribute('aria-pressed') === 'false');
  assert.equal(psql(`select client_hidden from photos where id = '${ids.photos[0]}'`), 'f');
  await resetCompare(page);
  await ctx.close();
});

await step('Comparaison en mode client : mêmes règles (ni numéro, ni note, ni source, distances arrondies)', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(400);
  await enter(page);
  await page.evaluate(async (i) => { const c = await import('/js/compare.js'); c.toggle(i.A.unitId, i.A.txId); c.toggle(i.B.unitId, i.B.txId); c.toggle(i.C.unitId, i.C.txId); }, ids);
  const tray = await page.locator('#cmp-tray').textContent();
  assert.ok(!/Phase Cinq (12|48|7)\b/.test(tray), 'bandeau sans numéro');
  await page.click('#cmp-tray [data-act=go]'); await page.waitForSelector('#cmp-view:not([hidden])');
  const html = await page.locator('#cmp-view').innerHTML();
  assert.ok(!/Phase Cinq (12|48|7)\b/.test(html), 'tableau sans numéro');
  assert.ok(!html.includes('NOTE-PRIVEE') && !html.includes('SOURCE-CONFIDENTIELLE'));
  const d = await page.evaluate(() => [...[...document.querySelectorAll('#cmp-view tr')].find((r) => /Distance/.test(r.querySelector('th')?.textContent)).querySelectorAll('td')].map((t) => t.innerText.split('\n')[0].trim()));
  assert.deepEqual(d, ['moins de 200 m', '≈ 500 m', '≈ 1,3 km']);
  assert.match(await page.locator('#cmp-view .cmp-note').textContent(), /Mode client : adresses sans numéro, distances arrondies/);
  assert.match(await page.locator('#cmp-view').textContent(), /Ma vente.*Référence du marché/s, 'origine toujours indiquée');
  await shot(page, '04-comparaison-client');
  await page.click('#cmp-view [data-act=close]');
  await resetCompare(page);
  await leave(page);
  await ctx.close();
});

await step('Conservé en mode client : carte, recherches, prix du marché, biens similaires, filtres, comparaison', async () => {
  const { ctx, page } = await device('desktop');
  await enter(page);
  // recherche d'une commune
  await page.fill('#search-input', 'Gilly'); await page.waitForSelector('#suggestions .sugg-tag.localite');
  // mes propres références ne sont pas proposées (elles révéleraient l'adresse exacte)
  await page.fill('#search-input', 'Fictive de la Phase Cinq'); await page.waitForTimeout(900);
  assert.equal(await page.locator('#suggestions .sugg:has-text("Fiche")').count(), 0, 'pas de suggestion « Fiche » en mode client');
  await page.fill('#search-input', ''); await page.keyboard.press('Escape');
  await around(page); await page.waitForTimeout(500);
  assert.ok(await page.locator('.leaflet-marker-icon').count() > 0, 'carte et repères');
  assert.ok(await page.locator('#market-card .market-block').count() > 0, 'prix du marché');
  assert.ok(await page.locator('.origin-seg').isVisible(), 'bascule Tout / Mes transactions / Marché');
  await page.click('#filters-btn').catch(() => {});
  assert.ok(await page.locator('[data-mk=sim]').count() > 0, 'biens similaires');
  assert.ok(await page.locator('#results-list .cmp-pick').count() > 0, 'comparaison');
  await leave(page);
  await ctx.close();
});

await step('Lecture seule : aucun ajout, modification, archivage ni accès aux réglages ; aucune écriture envoyée', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(400);
  await enter(page);
  const writes = [];
  page.on('request', (r) => { if (r.method() !== 'GET' && /rest\/v1|storage\/v1/.test(r.url()) && !/rpc\/list_references|object\/sign|object\/authenticated/.test(r.url())) writes.push(`${r.method()} ${r.url()}`); });
  for (const s of ['#add-btn', '#settings-btn', '#fab-add']) assert.ok(await page.locator(s).isHidden(), `${s} masqué`);
  await page.evaluate(async () => { (await import('/js/editor.js')).openEditor('new'); (await import('/js/settings.js')).openSettings(); });
  await page.waitForTimeout(400);
  assert.ok(await page.locator('#editor').isHidden(), 'formulaire jamais ouvert');
  assert.ok(await page.locator('#settings').isHidden(), 'réglages jamais ouverts');
  await openSheet(page, 'A');
  await page.locator('#sheet .detail-head').click();
  assert.deepEqual(writes, [], 'aucune écriture');
  await leave(page);
  await ctx.close();
});

await step('Sortie volontaire avec confirmation : « Rester » ou Échap gardent le mode client', async () => {
  const { ctx, page } = await device('desktop');
  await enter(page);
  await page.click('#client-btn');
  await page.waitForSelector('#client-exit');
  assert.match(await page.locator('#client-exit').textContent(), /Revenir au mode professionnel \?.*notes privées/s);
  await page.click('#client-exit [data-act=stay]');
  assert.equal(await page.locator('#client-exit').count(), 0);
  assert.ok(await page.evaluate(() => document.body.classList.contains('client-mode')));
  await page.click('#client-btn'); await page.keyboard.press('Escape');
  assert.ok(await page.evaluate(() => document.body.classList.contains('client-mode')), 'Échap : reste en mode client');
  await page.click('#client-btn'); await page.locator('.client-exit-veil').click({ position: { x: 5, y: 5 } });
  assert.ok(await page.evaluate(() => document.body.classList.contains('client-mode')), 'appui à côté : reste en mode client');
  await page.click('#client-btn'); await shot(page, '05-confirmation-sortie');
  await page.click('#client-exit [data-act=exit]');
  await page.waitForFunction(() => !document.body.classList.contains('client-mode'));
  for (const s of ['#add-btn', '#settings-btn']) assert.ok(await page.locator(s).isVisible(), `${s} de retour`);
  assert.equal(await page.evaluate(() => localStorage.getItem('mpm_client_v1')), null);
  await ctx.close();
});

await step('Smartphone : bouton à portée de pouce, mode client complet, confirmation lisible', async () => {
  const { ctx, page } = await device('mobile');
  await around(page); await page.waitForTimeout(400);
  const b = await page.locator('#client-btn').boundingBox();
  const vw = page.viewportSize().width;
  assert.ok(b.height >= 40 && b.x + b.width <= vw, 'bouton visible et assez grand');
  await shot(page, '06-smartphone-pro');
  await enter(page);
  assert.ok(await page.locator('#fab-add').isHidden() && await page.locator('#settings-btn').isHidden());
  await openSheet(page, 'A');
  assert.match(await page.locator('#sheet .detail-address').textContent(), new RegExp(`^${STREET}, 6060`));
  assert.equal(await page.locator('#sheet [data-act=edit], #sheet [data-act=notes]').count(), 0);
  assert.equal(await page.evaluate(() => document.scrollingElement.scrollWidth), vw, 'aucun débordement');
  await shot(page, '07-smartphone-fiche-client');
  await page.click('#sheet-close');
  await page.click('#client-btn');
  const m = await page.locator('#client-exit').boundingBox();
  assert.ok(m.x >= 0 && m.x + m.width <= vw, 'confirmation dans l’écran');
  await shot(page, '08-smartphone-confirmation');
  await page.click('#client-exit [data-act=exit]');
  await page.waitForFunction(() => !document.body.classList.contains('client-mode'));
  await ctx.close();
});

await step('Une modification de la fiche en mode professionnel garde le choix « photo masquée »', async () => {
  const { ctx, page } = await device('desktop');
  await page.evaluate(async (id) => (await import('/js/api.js')).api('/photos/client-hidden', { method: 'POST', body: { id, hidden: true } }), ids.photos[1]);
  // enregistrement de la transaction avec ses photos (comme le formulaire « Modifier »)
  await page.evaluate(async ([i, STREET]) => {
    const { api } = await import('/js/api.js');
    const full = await api(`/units/${i.A.unitId}`);
    const t = full.transactions.find((x) => x.id === i.A.txId);
    const { photos, created_at, updated_at, archived_at, owner_id, unit_id, has_notes, ...tx } = t;
    const all = await api('/references'); const a = all.addresses.find((x) => x.id === i.A.addressId);
    await api('/save', { method: 'POST', body: { address: { ...a, units: undefined }, unit: { id: i.A.unitId, label: null, is_demo: true }, transaction: { ...tx, price: 281000 }, photos: photos.map((p) => ({ id: p.id, room: p.room })) } });
  }, [ids, STREET]);
  assert.equal(psql(`select price from transactions where id = '${ids.A.txId}'`), '281000');
  assert.equal(psql(`select client_hidden from photos where id = '${ids.photos[1]}'`), 't', 'choix conservé');
  assert.equal(psql(`select client_hidden from photos where id = '${ids.photos[2]}'`), 'f');
  await page.evaluate(async (id) => (await import('/js/api.js')).api('/photos/client-hidden', { method: 'POST', body: { id, hidden: false } }), ids.photos[1]);
  await ctx.close();
});

{
  const { ctx, page } = await device('desktop');
  await cleanup(page);
  await ctx.close();
}
await browser.close();
console.log('\nRésumé :');
for (const [n, s] of results) console.log(`  ${s === 'OK' ? '✔' : '✘'} ${n}`);
fs.writeFileSync(`${SHOTS}phase5-resultats.json`, JSON.stringify(results, null, 1));
process.exit(results.every(([, s]) => s === 'OK') ? 0 : 1);
