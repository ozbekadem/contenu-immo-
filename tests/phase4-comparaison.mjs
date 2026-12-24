// Tests de la phase 4 : comparer 2 à 4 biens côte à côte.
// Sélection depuis la liste et depuis la carte, limite de 4, bandeau qui ne recouvre rien, tableau (photos, prix, distance
// à vol d'oiseau, caractéristiques, date, délai), « Ma vente » / « Référence du marché », ventes et locations jamais
// mélangées, prix demandé jamais comparé à un prix obtenu, référence modifiable, « Nouvelle comparaison », « Inconnu »,
// jamais de notes ni de source, aucune estimation, lecture seule, sélection gardée pendant la visite, smartphone.
// Base de test LOCALE uniquement. Données fictives (marquées démo), supprimées à la fin.
// Usage : DB_URL=… MPM_USER=… MPM_PASSWORD=… node tests/phase4-comparaison.mjs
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
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const results = [];
const step = async (name, fn) => {
  process.stdout.write(`• ${name} … `);
  try { await fn(); results.push([name, 'OK']); console.log('OK'); }
  catch (e) { results.push([name, 'ÉCHEC']); console.log('ÉCHEC\n  ', e.message.split('\n').slice(0, 6).join('\n   ')); }
};
const psql = (sql) => execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

async function device(kind, { ctx: given } = {}) {
  const opts = kind === 'mobile' ? { ...devices['iPhone 13'] } : { viewport: { width: 1440, height: 900 } };
  const ctx = given || await browser.newContext({ ...opts, locale: 'fr-BE', timezoneId: 'Europe/Brussels' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`  [${kind}] erreur JS :`, e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(BASE);
  if (await page.locator('input[name=email]').isVisible()) {
    await page.fill('input[name=email]', USER);
    await page.fill('input[name=password]', PASS);
    await page.click('#login-form button[type=submit]');
  }
  await page.waitForSelector('#results-list .ref, #results-list .empty', { timeout: 20000, state: 'attached' });
  return { ctx, page };
}
const shot = (page, name) => page.screenshot({ path: `${SHOTS}phase4-${name}.png` });
const openList = async (page) => {
  const st = await page.getAttribute('#results', 'data-state');
  if (st === 'peek' || st === 'half') await page.evaluate(() => document.querySelector('#results').setAttribute('data-state', 'full'));
  await page.waitForTimeout(350);
};

// ---------- Jeu de données fictif : une rue de test à Gilly
const STREET = 'Rue Fictive de la Phase Quatre';
const P = { lat: 50.4250, lng: 4.4800 };
const NOTE = 'NOTE-CONFIDENTIELLE-P4 : propriétaire pressé';
const SOURCE = 'SOURCE-CONFIDENTIELLE-P4 : confrère X';
const SET = {
  // ma vente complète
  A: { num: '2', dm: 0, origin: 'moi', kind: 'vente', price: 300000, asking_price: 320000, listed_on: '2025-01-10', tx_date: '2025-04-10', tx_date_event: 'compromis',
    living_area: 150, land_area: 400, bedrooms: 3, condition: 'renove', peb: 'B', garden: true, terrace: true, parking: true, notes: NOTE },
  // référence du marché vendue, terrasse et garage inconnus, source confidentielle
  B: { num: '4', dm: 70, origin: 'marche', kind: 'vente', price: 240000, tx_date: '2025-03-01', living_area: 120, bedrooms: 3, garden: true, source: SOURCE },
  // annonce du marché : prix demandé seulement (obtenu inconnu)
  C: { num: '6', dm: 140, origin: 'marche', kind: 'vente', asking_price: 260000, tx_date: '2025-05-01', living_area: 140, bedrooms: 3, source: SOURCE },
  // ma location
  D: { num: '8', dm: 210, origin: 'moi', kind: 'location', rent: 1100, asking_rent: 1150, tx_date: '2025-02-01', living_area: 130, bedrooms: 3, notes: NOTE },
  // référence du marché vendue sans surface
  E: { num: '10', dm: 280, origin: 'marche', kind: 'vente', price: 200000, tx_date: '2024-11-20', bedrooms: 2 },
};
const ids = {}; // lettre → { unitId, txId }
async function cleanup(page) {
  const txs = psql(`select t.id from transactions t join units u on u.id = t.unit_id join addresses a on a.id = u.address_id where a.street = '${STREET}'`).split('\n').filter(Boolean);
  for (const id of txs) await page.evaluate(async (i) => (await import('/js/api.js')).api(`/transactions/${i}/delete`, { method: 'POST' }), id);
  psql(`delete from addresses where street = '${STREET}'`);
}
async function seed(page) {
  const out = await page.evaluate(async ([SET, STREET, P]) => {
    const { api, uuid } = await import('/js/api.js');
    const res = {};
    for (const [k, d] of Object.entries(SET)) {
      const { num, dm, ...rest } = d;
      const address = { id: uuid(), street: STREET, number: num, postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011',
        lat: P.lat + dm / 111320, lng: P.lng, position_source: 'manuel', is_demo: true };
      const unit = { id: uuid(), label: null, property_type: 'maison', is_demo: true };
      const tx = { id: uuid(), property_type: 'maison', is_demo: true, ...rest };
      await api('/save', { method: 'POST', body: { address, unit, transaction: tx } });
      res[k] = { unitId: unit.id, txId: tx.id };
    }
    return res;
  }, [SET, STREET, P]);
  Object.assign(ids, out);
}
// Recherche « autour de » la maison A (adresse du client fictive)
const around = (page) => page.evaluate(async (P) => {
  const { store } = await import('/js/store.js');
  store.set({ search: { mode: 'radius', label: 'Rue Fictive de la Phase Quatre 2, 6060 Gilly', sub: 'Commune de Charleroi.', lat: P.lat, lng: P.lng, radius: 500 }, kind: 'all', origin: 'all', similar: null,
    filters: { types: [], minBedrooms: null, garden: false, period: null, toCheck: false } });
  (await import('/js/map.js')).getMap().setView([P.lat + 0.0012, P.lng], 17, { animate: false });
}, P);
const clearSearch = (page) => page.evaluate(async () => { const { store } = await import('/js/store.js'); store.set({ search: null, origin: 'all', kind: 'all' }); });
const pick = (page, ...letters) => page.evaluate(async ([L, ids]) => {
  const c = await import('/js/compare.js');
  for (const l of L) c.toggle(ids[l].unitId, ids[l].txId);
}, [letters, ids]);
const reset = (page) => page.evaluate(async () => (await import('/js/compare.js')).reset({ undo: false }));
const openCmp = async (page) => { await page.click('#cmp-tray [data-act=go]'); await page.waitForSelector('#cmp-view:not([hidden]) .cmp-table'); };
const closeCmp = (page) => page.click('#cmp-view [data-act=close]');
// Contenu d'une ligne du tableau : texte de chaque colonne
const rowText = (page, label) => page.evaluate((l) => {
  const tr = [...document.querySelectorAll('#cmp-view tr')].find((r) => r.querySelector('th')?.textContent.trim() === l);
  return tr ? [...tr.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim()) : null;
}, label);
const dbSig = () => psql("select md5(coalesce(string_agg(row_to_json(t)::text, '|' order by id), '')) from transactions t") + psql("select md5(coalesce(string_agg(row_to_json(a)::text, '|' order by id), '')) from addresses a");

{
  const { ctx, page } = await device('desktop');
  await cleanup(page);
  await seed(page);
  await reset(page);
  await ctx.close();
}

// ------------------------------------------------------------------
await step('Liste : case « Comparer » sur chaque fiche, sans ouvrir la fiche ; bandeau « Comparé 1, 2… »', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(500);
  const card = (l) => page.locator(`#results-list .ref[data-unit="${ids[l].unitId}"]`);
  assert.equal(await card('A').locator('.cmp-pick').getAttribute('aria-checked'), 'false');
  assert.ok(await page.locator('#cmp-tray').isHidden(), 'pas de bandeau sans sélection');
  await card('A').locator('.cmp-pick').click();
  assert.ok(await page.locator('#sheet').isHidden(), 'la case n’ouvre pas la fiche');
  assert.match(await card('A').locator('.cmp-pick').textContent(), /Comparé 1/);
  assert.equal(await card('A').locator('.cmp-pick').getAttribute('aria-checked'), 'true');
  assert.ok(await page.locator('#cmp-tray').isVisible());
  assert.match(await page.locator('#cmp-tray').textContent(), /Choisissez au moins 2 biens/);
  assert.ok(await page.locator('#cmp-tray [data-act=go]').isDisabled(), '« Comparer » inactif avec 1 bien');
  await card('B').locator('.cmp-pick').click();
  assert.match(await card('B').locator('.cmp-pick').textContent(), /Comparé 2/);
  assert.ok(await page.locator('#cmp-tray [data-act=go]').isEnabled());
  assert.equal(await page.locator('#cmp-tray .cmp-chip').count(), 2);
  // un appui sur la fiche elle-même ouvre toujours la fiche, comme avant
  await card('E').locator('.ref-line').first().click();
  await page.waitForSelector('#sheet:not([hidden])');
  await shot(page, '01-liste-selection');
  // décocher
  await card('B').locator('.cmp-pick').click();
  assert.equal(await page.locator('#cmp-tray .cmp-chip').count(), 1);
  await reset(page);
  await ctx.close();
});

await step('Carte : un appui sur un repère ouvre la fiche, « Ajouter à la comparaison » l’ajoute', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(700);
  await page.locator(`.leaflet-marker-icon[title="${STREET} 4"]`).click();
  await page.waitForSelector('#sheet:not([hidden]) [data-act=cmp]');
  const btn = page.locator('#sheet-body [data-act=cmp]');
  assert.match(await btn.textContent(), /Ajouter à la comparaison/);
  await btn.click();
  assert.match(await page.locator('#sheet-body [data-act=cmp]').textContent(), /Dans la comparaison \(1\/1\) · retirer/);
  assert.match(await page.locator(`#results-list .ref[data-unit="${ids.B.unitId}"] .cmp-pick`).textContent(), /Comparé 1/, 'la liste suit');
  await page.locator(`.leaflet-marker-icon[title="${STREET} 2"]`).click();
  await page.waitForTimeout(400);
  await page.click('#sheet-body [data-act=cmp]');
  assert.equal(await page.locator('#cmp-tray .cmp-chip').count(), 2);
  await shot(page, '02-carte-ajout');
  // retirer depuis la fiche
  await page.click('#sheet-body [data-act=cmp]');
  assert.equal(await page.locator('#cmp-tray .cmp-chip').count(), 1);
  await reset(page);
  await ctx.close();
});

await step('4 biens au maximum : le 5ᵉ est refusé avec un message, rien n’est perdu', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(400);
  await pick(page, 'A', 'B', 'C', 'D');
  await page.locator(`#results-list .ref[data-unit="${ids.E.unitId}"] .cmp-pick`).click();
  await page.waitForSelector('.toast:has-text("4 biens au maximum")');
  assert.equal(await page.locator('#cmp-tray .cmp-chip').count(), 4);
  assert.equal(await page.locator(`#results-list .ref[data-unit="${ids.E.unitId}"] .cmp-pick`).getAttribute('aria-checked'), 'false');
  assert.match(await page.locator('#cmp-tray').textContent(), /4\/4/);
  // retrait depuis le bandeau
  await page.locator(`#cmp-tray [data-rm="${ids.D.txId}"]`).click();
  assert.equal(await page.locator('#cmp-tray .cmp-chip').count(), 3);
  await reset(page);
  await ctx.close();
});

await step('Tableau : photo, « Ma vente » / « Référence du marché », prix, caractéristiques, date, délai, « Inconnu »', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(400);
  // un bien de démonstration avec photo, pour vérifier la photo principale
  const withPhoto = await page.evaluate(async () => {
    const { store } = await import('/js/store.js');
    for (const { unit } of store.units()) { const t = unit.transactions.find((x) => x.photo_id && x.kind === 'vente'); if (t) return { unitId: unit.id, txId: t.id, photo: t.photo_id }; }
    return null;
  });
  await pick(page, 'A', 'B', 'E');
  if (withPhoto) await page.evaluate(async (w) => (await import('/js/compare.js')).toggle(w.unitId, w.txId), withPhoto);
  await openCmp(page);
  const heads = await page.locator('#cmp-view .cmp-origin').allTextContents();
  assert.deepEqual(heads.slice(0, 3), ['Ma vente', 'Référence du marché', 'Référence du marché']);
  assert.equal(await page.locator('#cmp-view .cmp-photo .np').first().textContent(), 'Pas de photo');
  if (withPhoto) {
    await page.waitForFunction((id) => document.querySelector(`#cmp-view img[data-photo="${id}"]`)?.src?.startsWith('blob:'), withPhoto.photo, { timeout: 10000 });
  }
  assert.match(await page.locator('#cmp-view h2').textContent(), /Comparaison de [34] biens/);
  const ob = await rowText(page, 'Prix ou loyer réellement obtenu');
  assert.match(ob[0], /300 000 €/); assert.match(ob[1], /240 000 €/); assert.match(ob[2], /200 000 €/);
  assert.match((await rowText(page, 'Prix ou loyer demandé (annonce)'))[0], /320 000 €/);
  assert.match((await rowText(page, 'Prix ou loyer demandé (annonce)'))[1], /^Inconnu/);
  const m2 = await rowText(page, 'Prix au m²');
  assert.match(m2[0], /2000 €\/m²|2 000 €\/m²/); assert.match(m2[1], /2000 €\/m²|2 000 €\/m²/);
  assert.match(m2[2], /Inconnu.*surface habitable inconnue/);
  assert.deepEqual((await rowText(page, 'Type de bien')).slice(0, 3), ['Maison', 'Maison', 'Maison']);
  assert.deepEqual((await rowText(page, 'Surface habitable')).slice(0, 3), ['150 m²', '120 m²', 'Inconnu']);
  assert.deepEqual((await rowText(page, 'Terrain')).slice(0, 3), ['400 m²', 'Inconnu', 'Inconnu']);
  assert.deepEqual((await rowText(page, 'Chambres')).slice(0, 3), ['3', '3', '2']);
  assert.deepEqual((await rowText(page, 'État général')).slice(0, 3), ['Rénové', 'Inconnu', 'Inconnu']);
  assert.deepEqual((await rowText(page, 'PEB')).slice(0, 3), ['B', 'Inconnu', 'Inconnu']);
  assert.deepEqual((await rowText(page, 'Jardin')).slice(0, 3), ['Oui', 'Oui', 'Inconnu']);
  assert.deepEqual((await rowText(page, 'Terrasse')).slice(0, 3), ['Oui', 'Inconnu', 'Inconnu']);
  assert.deepEqual((await rowText(page, 'Garage / parking')).slice(0, 3), ['Oui', 'Inconnu', 'Inconnu']);
  assert.deepEqual((await rowText(page, 'Date')).slice(0, 3), ['Vendu le 10/04/2025', 'Vendu le 01/03/2025', 'Vendu le 20/11/2024']);
  const dl = await rowText(page, 'Délai de commercialisation');
  assert.match(dl[0], /^90 jours de la mise en vente au compromis/);
  assert.match(dl[1], /^Inconnu/);
  await shot(page, '03-tableau');
  await reset(page);
  await ctx.close();
});

await step('Écarts : par rapport au bien de référence, ventes et locations séparées, jamais un prix demandé', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(400);
  await pick(page, 'A', 'C', 'D', 'B');
  await openCmp(page);
  assert.match(await page.locator('#cmp-view .cmp-title').textContent(), /Ventes et locations : écarts calculés séparément, jamais entre un prix et un loyer/);
  const ob = await rowText(page, 'Prix ou loyer réellement obtenu');
  // A : référence des ventes ; C : annonce, non comparée ; D : seule location = référence des locations ; B : −20 % / A
  assert.match(ob[0], /300 000 €.*référence des écarts/);
  assert.match(ob[1], /^Inconnu.*annonce : prix obtenu inconnu, non comparé/);
  assert.doesNotMatch(ob[1], /%/, 'une annonce n’a jamais d’écart');
  assert.match(ob[2], /1100 €|1 100 €/); assert.match(ob[2], /référence des écarts/); assert.doesNotMatch(ob[2], /%/, 'un loyer n’est jamais comparé à un prix de vente');
  assert.match(ob[3], /240 000 €.*−20,0 %.*par rapport à la référence des ventes/);
  const heads = await page.locator('#cmp-view .cmp-head').allTextContents();
  assert.match(heads[0], /Référence des ventes/); assert.match(heads[2], /Référence des locations/);
  assert.doesNotMatch(heads[1], /référence/i, 'une annonce sans prix obtenu ne peut pas servir de référence');
  // prix demandés : affichés tels quels, jamais d'écart
  const asked = await rowText(page, 'Prix ou loyer demandé (annonce)');
  for (const t of asked) assert.doesNotMatch(t, /%/);
  assert.match(asked[1], /260 000 €.*demandé, jamais comparé à un prix obtenu/);
  // prix au m² : seulement depuis un montant obtenu ; vente en €/m², location en €/m²/mois
  const m2 = await rowText(page, 'Prix au m²');
  assert.match(m2[1], /^Inconnu.*prix obtenu inconnu/);
  assert.match(m2[2], /8,5 €\/m²\/mois/); assert.doesNotMatch(m2[2], /%/);
  assert.match(m2[3], /2000 €\/m²|2 000 €\/m²/); assert.match(m2[3], /\+0,0 %|0,0 %/);
  await shot(page, '04-ventes-locations-annonce');
  await reset(page);
  await ctx.close();
});

await step('Bien de référence modifiable : les écarts sont recalculés par rapport au nouveau choix', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(400);
  await pick(page, 'A', 'B', 'E');
  await openCmp(page);
  assert.match((await rowText(page, 'Prix ou loyer réellement obtenu'))[2], /−33,3 %/);
  await page.locator(`#cmp-view [data-ref="${ids.B.txId}"]`).click();
  const ob = await rowText(page, 'Prix ou loyer réellement obtenu');
  assert.match(ob[0], /\+25,0 %/); assert.match(ob[1], /référence des écarts/); assert.match(ob[2], /−16,7 %/);
  assert.match((await page.locator('#cmp-view .cmp-head').allTextContents())[1], /Référence des ventes/);
  // B sans surface ? non : B a 120 m² ; E (sans surface) n'offre pas de prix au m²
  assert.match((await rowText(page, 'Prix au m²'))[2], /Inconnu/);
  await shot(page, '05-reference-modifiee');
  // le choix est gardé en fermant puis en rouvrant le tableau
  await closeCmp(page); await openCmp(page);
  assert.match((await rowText(page, 'Prix ou loyer réellement obtenu'))[1], /référence des écarts/);
  // la référence retirée : le premier bien restant avec un prix obtenu reprend le rôle
  await page.locator(`#cmp-view [data-rm="${ids.B.txId}"]`).click();
  assert.match((await rowText(page, 'Prix ou loyer réellement obtenu'))[0], /référence des écarts/);
  await reset(page);
  await ctx.close();
});

await step('Distance à vol d’oiseau depuis l’adresse recherchée ; sans recherche, pas de distance', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(400);
  await pick(page, 'A', 'B', 'E');
  await openCmp(page);
  const d = await rowText(page, 'Distance à vol d’oiseau');
  assert.match(d[0], /^0 m depuis l’adresse recherchée|^\d+ m depuis l’adresse recherchée/);
  assert.match(d[1], /^70 m depuis l’adresse recherchée/);
  assert.match(d[2], /^280 m depuis l’adresse recherchée/);
  assert.match(await page.locator('#cmp-view .cmp-title').textContent(), /Distances à vol d’oiseau depuis l’adresse recherchée : Rue Fictive de la Phase Quatre 2, 6060 Gilly/);
  await closeCmp(page);
  await clearSearch(page); await page.waitForTimeout(300);
  await openCmp(page);
  for (const t of await rowText(page, 'Distance à vol d’oiseau')) assert.equal(t, 'Pas d’adresse recherchée');
  await reset(page);
  await ctx.close();
});

await step('« Nouvelle comparaison » vide entièrement la sélection (annulable), depuis le bandeau et le tableau', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(400);
  await pick(page, 'A', 'B', 'E');
  await page.locator(`#results-list .ref[data-unit="${ids.A.unitId}"]`).locator('.ref-line').first().click();
  await page.waitForSelector('#sheet-body [data-act=cmp].on');
  await page.click('#cmp-tray [data-act=new]');
  assert.ok(await page.locator('#cmp-tray').isHidden());
  assert.equal(await page.locator('#results-list .cmp-pick[aria-checked=true]').count(), 0);
  assert.match(await page.locator('#sheet-body [data-act=cmp]').textContent(), /Ajouter à la comparaison/);
  assert.equal(await page.evaluate(async () => (await import('/js/compare.js')).count()), 0);
  // annuler restaure la sélection
  await page.locator('.toast:has-text("Nouvelle comparaison") button').click();
  assert.equal(await page.locator('#cmp-tray .cmp-chip').count(), 3);
  // depuis le tableau : sélection vidée, tableau fermé
  await openCmp(page);
  await page.click('#cmp-view .cmp-bar [data-act=new]');
  assert.ok(await page.locator('#cmp-view').isHidden());
  assert.ok(await page.locator('#cmp-tray').isHidden());
  // la référence choisie est oubliée elle aussi
  await pick(page, 'A', 'B');
  await openCmp(page); await page.locator(`#cmp-view [data-ref="${ids.B.txId}"]`).click();
  await closeCmp(page); await page.click('#cmp-tray [data-act=new]');
  await pick(page, 'A', 'B'); await openCmp(page);
  assert.match((await rowText(page, 'Prix ou loyer réellement obtenu'))[0], /référence des écarts/);
  await reset(page);
  await ctx.close();
});

await step('Confidentialité : jamais de notes personnelles ni de source dans le tableau', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(400);
  // les notes sont bien enregistrées (et visibles dans la fiche, sur demande)
  assert.equal(psql(`select count(*) from transactions where id in ('${ids.A.txId}', '${ids.D.txId}') and notes like 'NOTE-CONFIDENTIELLE-P4%'`), '2');
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  await pick(page, 'A', 'B', 'C', 'D');
  await openCmp(page);
  const html = await page.locator('#cmp-view').innerHTML();
  assert.ok(!html.includes('NOTE-CONFIDENTIELLE'), 'notes jamais affichées');
  assert.ok(!html.includes('SOURCE-CONFIDENTIELLE'), 'source jamais affichée');
  assert.doesNotMatch(html, /Afficher mes notes|Source :|Notes personnelles<\/h3>/);
  assert.ok(!requests.some((u) => /\/units\//.test(u) || /notes/.test(u)), 'aucun chargement des notes pour comparer');
  await reset(page);
  await ctx.close();
});

await step('Aucune estimation et lecture seule : la comparaison ne modifie aucune donnée', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(400);
  const before = dbSig();
  const writes = [];
  page.on('request', (r) => { if (r.method() !== 'GET' && /rest\/v1|storage\/v1/.test(r.url()) && !/rpc\/list_references|object\/sign|object\/authenticated/.test(r.url())) writes.push(`${r.method()} ${r.url()}`); });
  await pick(page, 'A', 'B', 'C', 'D');
  await openCmp(page);
  await page.locator(`#cmp-view [data-ref="${ids.B.txId}"]`).click();
  await page.locator(`#cmp-view [data-rm="${ids.C.txId}"]`).click();
  await closeCmp(page);
  await page.click('#cmp-tray [data-act=new]');
  await page.waitForTimeout(300);
  assert.equal(dbSig(), before, 'base inchangée');
  assert.deepEqual(writes, [], 'aucune écriture envoyée');
  await pick(page, 'A', 'B', 'C', 'E'); await openCmp(page);
  const txt = (await page.locator('#cmp-view').textContent()).toLowerCase();
  for (const w of ['valeur estimée', 'prix estimé', 'estimé à', 'moyenne', 'médian']) assert.ok(!txt.includes(w), `pas de « ${w} »`);
  assert.match(txt, /aucune estimation/);
  await reset(page);
  await ctx.close();
});

await step('Sélection gardée pendant la visite (rechargement), vidée à la fermeture de l’application et à la déconnexion', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(400);
  await pick(page, 'A', 'B');
  await page.reload(); await page.waitForSelector('#cmp-tray:not([hidden])');
  assert.equal(await page.locator('#cmp-tray .cmp-chip').count(), 2, 'gardée après rechargement');
  // un bien archivé disparaît de la sélection
  const page2 = await ctx.newPage(); // nouvel onglet = nouvelle visite : rien de sélectionné
  await page2.goto(BASE); await page2.waitForSelector('#results-list .ref', { state: 'attached' });
  assert.ok(await page2.locator('#cmp-tray').isHidden(), 'nouvelle ouverture : sélection vide');
  await page2.close();
  // déconnexion
  await page.click('#settings-btn').catch(() => page.evaluate(async () => (await import('/js/settings.js')).openSettings()));
  await page.click('[data-act=logout]');
  await page.waitForSelector('input[name=email]');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('mpm_compare_v1')), null, 'vidée à la déconnexion');
  await ctx.close();
});

await step('Un bien archivé ou supprimé est retiré de la sélection, sans erreur', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(400);
  await pick(page, 'A', 'B', 'E');
  const tmp = await page.evaluate(async ([P, STREET]) => {
    const { api, uuid } = await import('/js/api.js');
    const address = { id: uuid(), street: STREET, number: '99', postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011', lat: P.lat - 0.0005, lng: P.lng, position_source: 'manuel', is_demo: true };
    const unit = { id: uuid(), label: null, property_type: 'maison', is_demo: true };
    const tx = { id: uuid(), kind: 'vente', price: 150000, tx_date: '2025-01-01', property_type: 'maison', is_demo: true, origin: 'marche' };
    await api('/save', { method: 'POST', body: { address, unit, transaction: tx } });
    return { unitId: unit.id, txId: tx.id };
  }, [P, STREET]);
  await page.reload(); await page.waitForSelector('#cmp-tray:not([hidden])');
  await page.evaluate(async (t) => (await import('/js/compare.js')).toggle(t.unitId, t.txId), tmp);
  assert.equal(await page.locator('#cmp-tray .cmp-chip').count(), 4);
  await page.evaluate(async (id) => (await import('/js/api.js')).api(`/transactions/${id}/archive`, { method: 'POST' }), tmp.txId).catch(() => {});
  psql(`update transactions set archived_at = now() where id = '${tmp.txId}'`);
  await page.reload(); await page.waitForSelector('#cmp-tray:not([hidden])');
  assert.equal(await page.locator('#cmp-tray .cmp-chip').count(), 3);
  await reset(page);
  await ctx.close();
});

await step('Smartphone : le bandeau ne recouvre ni la liste, ni la carte, ni le bouton « Ajouter » ; tableau au doigt', async () => {
  const { ctx, page } = await device('mobile');
  await around(page); await page.waitForTimeout(500);
  await pick(page, 'A', 'B', 'D');
  await page.waitForSelector('#cmp-tray:not([hidden])');
  const box = (s) => page.locator(s).boundingBox();
  const tray = await box('#cmp-tray');
  const vw = page.viewportSize().width, vh = page.viewportSize().height;
  assert.ok(tray.x >= 0 && tray.x + tray.width <= vw + 0.5, 'bandeau dans la largeur de l’écran');
  assert.ok(tray.y + tray.height <= vh + 0.5);
  for (const s of ['#results', '#fab-add', '.map-wrap']) {
    const b = await box(s);
    assert.ok(b.y + b.height <= tray.y + 0.5, `${s} au-dessus du bandeau, jamais dessous`);
  }
  for (const s of ['#cmp-tray [data-act=go]', '#cmp-tray [data-act=new]']) {
    const b = await box(s);
    assert.ok(b.x >= 0 && b.x + b.width <= vw + 0.5, `${s} visible en entier`);
    assert.ok(b.height >= 36, `${s} assez grand pour le doigt`);
  }
  assert.equal(await page.evaluate(() => document.scrollingElement.scrollWidth), vw, 'aucun débordement horizontal de la page');
  await shot(page, '06-smartphone-liste');
  // la liste en plein écran garde sa dernière fiche visible au-dessus du bandeau
  await openList(page);
  const list = await box('#results');
  assert.ok(list.y + list.height <= tray.y + 0.5);
  // fiche ouverte depuis la carte : au-dessus du bandeau elle aussi
  await page.evaluate(() => document.querySelector('#results').setAttribute('data-state', 'peek'));
  await page.evaluate(async (P) => (await import('/js/map.js')).getMap().setView([P.lat + 0.0013, P.lng], 17, { animate: false }), P);
  await page.waitForTimeout(400);
  await page.locator(`.leaflet-marker-icon[title="${STREET} 6"]`).click();
  await page.waitForSelector('#sheet:not([hidden]) [data-act=cmp]');
  await page.waitForTimeout(400); // fin de l'animation d'ouverture
  const sh = await box('#sheet');
  assert.ok(sh.y + sh.height <= tray.y + 0.5, `la fiche s’arrête au-dessus du bandeau (${sh.y + sh.height} / ${tray.y})`);
  await page.locator('#sheet-body [data-act=cmp]').scrollIntoViewIfNeeded();
  await page.click('#sheet-body [data-act=cmp]');
  assert.equal(await page.locator('#cmp-tray .cmp-chip').count(), 4);
  await page.click('#sheet-close');
  await openCmp(page);
  assert.equal(await page.evaluate(() => document.querySelector('#cmp-scroll').scrollLeft), 0, 'tableau ouvert au début');
  const lab = await page.locator('#cmp-view tr.row th').first().boundingBox();
  assert.ok(lab.x >= 0 && lab.x < 20, 'intitulés à gauche');
  // faire glisser : les intitulés restent visibles
  await page.evaluate(() => { document.querySelector('#cmp-scroll').scrollLeft = 400; });
  await page.waitForTimeout(200);
  const lab2 = await page.locator('#cmp-view tr.row th').first().boundingBox();
  assert.ok(lab2.x >= 0 && lab2.x < 20 && lab2.width > 60, `intitulés toujours visibles à gauche (${lab2.x})`);
  await page.evaluate(() => { document.querySelector('#cmp-scroll').scrollLeft = 0; });
  assert.ok(await page.locator('#cmp-view .cmp-intro [data-act=new]').isVisible(), '« Nouvelle comparaison » visible sur smartphone');
  await shot(page, '07-smartphone-tableau');
  await closeCmp(page);
  await reset(page);
  // sans sélection : plus de bandeau, l'espace est rendu à la carte
  assert.ok(await page.locator('#cmp-tray').isHidden());
  await ctx.close();
});

await step('Ordinateur : bandeau sous la carte, il ne recouvre ni la liste, ni la carte, ni la fiche', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await page.waitForTimeout(400);
  await pick(page, 'A', 'B');
  await page.locator(`#results-list .ref[data-unit="${ids.A.unitId}"]`).locator('.ref-line').first().click();
  await page.waitForSelector('#sheet:not([hidden])');
  const tray = await page.locator('#cmp-tray').boundingBox();
  for (const s of ['#results', '.map-wrap', '#sheet']) {
    const b = await page.locator(s).boundingBox();
    assert.ok(b.y + b.height <= tray.y + 0.5, `${s} au-dessus du bandeau`);
  }
  // le bouton de la fiche suit la sélection
  assert.match(await page.locator('#sheet-body [data-act=cmp]').textContent(), /Dans la comparaison \(1\/2\)/);
  await shot(page, '08-ordinateur-fiche-bandeau');
  await reset(page);
  await ctx.close();
});

{
  const { ctx, page } = await device('desktop');
  await reset(page);
  await cleanup(page);
  await ctx.close();
}
await browser.close();
console.log('\nRésumé :');
for (const [n, s] of results) console.log(`  ${s === 'OK' ? '✔' : '✘'} ${n}`);
fs.writeFileSync(`${SHOTS}phase4-resultats.json`, JSON.stringify(results, null, 1));
process.exit(results.every(([, s]) => s === 'OK') ? 0 : 1);
