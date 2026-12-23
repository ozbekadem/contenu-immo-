// Tests de la phase 1 : encodage rapide, date ou année, lot existant sans doublon, caractéristiques propres
// à chaque transaction, historique de commercialisation, sauvegarde v3 et restauration des anciennes sauvegardes.
// Base de test LOCALE uniquement. Données fictives (marquées démo), supprimées à la fin.
// Usage : MPM_USER=… MPM_PASSWORD=… MPM_OTHER_USER=… MPM_OTHER_PASSWORD=… node tests/phase1.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.MPM_URL || 'http://localhost:8080';
const USER = process.env.MPM_USER, PASS = process.env.MPM_PASSWORD;
if (!USER || !PASS) { console.error('Définissez MPM_USER et MPM_PASSWORD.'); process.exit(1); }
if (!/localhost|127\.0\.0\.1/.test(BASE)) { console.error('Tests réservés à l’environnement local isolé.'); process.exit(1); }
const SHOTS = new URL('./screenshots/', import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const results = [];
const step = async (name, fn) => {
  process.stdout.write(`• ${name} … `);
  try { await fn(); results.push([name, 'OK']); console.log('OK'); }
  catch (e) { results.push([name, 'ÉCHEC']); console.log('ÉCHEC\n  ', e.message.split('\n').slice(0, 4).join('\n   ')); }
};

async function device(kind, user = USER, pass = PASS) {
  const opts = kind === 'mobile' ? { ...devices['iPhone 13'] } : { viewport: { width: 1440, height: 900 } };
  const ctx = await browser.newContext({ ...opts, locale: 'fr-BE', timezoneId: 'Europe/Brussels' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`  [${kind}] erreur JS :`, e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(BASE);
  await page.fill('input[name=email]', user);
  await page.fill('input[name=password]', pass);
  await page.click('#login-form button[type=submit]');
  await page.waitForSelector('#results-list .ref, #results-list .empty', { timeout: 20000, state: 'attached' });
  return { ctx, page };
}
const rest = (page, query, init = {}) => page.evaluate(async ([q, init]) => {
  const { default: cfg } = await import('/js/config.js');
  const s = JSON.parse(localStorage.getItem('mpm-auth'));
  const r = await fetch(`${cfg.supabaseUrl}/rest/v1/${q}`, { ...init, headers: { apikey: cfg.supabaseKey, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json', Prefer: 'return=representation' } });
  return r.json();
}, [query, init]);
const api = (page, path, opts) => page.evaluate(async ([p, o]) => (await import('/js/api.js')).api(p, o), [path, opts]);
const shot = (page, name) => page.screenshot({ path: `${SHOTS}phase1-${name}.png` });
const txsAt = (page, street, number) => rest(page, `transactions?select=id,unit_id,kind,tx_date,tx_date_precision,price,rent,property_type,bedrooms,living_area,features_review,listed_on,price_changes,closing_date,units!inner(id,property_type,bedrooms,living_area,addresses!inner(street,number))&units.addresses.street=eq.${encodeURIComponent(street)}&units.addresses.number=eq.${number}&order=tx_date`);

// Nettoyage des données d'un passage précédent (rues de test uniquement)
const TEST_STREETS = [['Rue Ferme Blanche', '30'], ['Rue Pirotia', '43'], ['Rue Pirotia', '71']];
async function cleanup() {
  const { ctx, page } = await device('desktop');
  for (const [st, n] of TEST_STREETS) {
    const ids = (await txsAt(page, st, n)).map((t) => t.id);
    const arch = await rest(page, `transactions?select=id,units!inner(addresses!inner(street,number))&archived_at=not.is.null&units.addresses.street=eq.${encodeURIComponent(st)}&units.addresses.number=eq.${n}`);
    for (const id of [...ids, ...arch.map((t) => t.id)]) await api(page, `/transactions/${id}/delete`, { method: 'POST' });
    await rest(page, `addresses?street=eq.${encodeURIComponent(st)}&number=eq.${n}`, { method: 'DELETE' });
  }
  await ctx.close();
}
await cleanup();

async function pickAddress(page, q) {
  await page.fill('#addr-search', q);
  await page.waitForSelector('#addr-sugg .sugg', { timeout: 15000 });
  await page.click('#addr-sugg .sugg');
  await page.waitForSelector('#geo-status.ok', { timeout: 15000 });
}
const factOf = (page, label) => page.locator(`#sheet .fact:has(span:text-is("${label}")) b`).first().textContent();

// ------------------------------------------------------------------
await step('Encodage rapide sur ordinateur : 5 informations obligatoires, le reste « Inconnu » (jamais 0)', async () => {
  const { ctx, page } = await device('desktop');
  await page.click('#add-btn');
  assert.equal((await page.textContent('#editor-title')).trim(), 'Encodage rapide');
  assert.equal(await page.isVisible('[data-tri="unit.garden"]'), false, 'jardin replié (facultatif)');
  await pickAddress(page, 'Rue Ferme Blanche 30 Gilly');
  // Enregistrer sans type ni date ni prix : les champs obligatoires sont signalés
  await page.click('#save-btn');
  await page.waitForSelector('#save-status.err');
  for (const k of ['unit.property_type', 'tx.tx_date', 'tx.price']) assert.ok(await page.isVisible(`[data-error="${k}"]`), `erreur ${k}`);
  await page.click('[data-ptype=maison]');
  await page.fill('[data-path="tx.tx_date"]', '12032019');
  await page.fill('[data-path="tx.price"]', '198000');
  await shot(page, '1-encodage-rapide');
  await page.click('#save-btn');
  await page.waitForSelector('.toast.ok', { timeout: 20000 });
  await page.waitForSelector('#sheet:not([hidden]) .review-banner');
  assert.match(await page.textContent('#sheet .review-banner'), /À compléter.*chambres, surface, photos/);
  assert.equal((await factOf(page, 'Chambres')).trim(), 'Inconnu');
  assert.equal((await factOf(page, 'Surface habitable')).trim(), 'Inconnu');
  const [t] = await txsAt(page, 'Rue Ferme Blanche', '30');
  assert.equal(t.bedrooms, null, 'chambres vides, pas 0');
  assert.equal(t.living_area, null);
  assert.equal(t.property_type, 'maison');
  assert.equal(t.features_review, null);
  // Indication sur la carte de la liste et filtre « À compléter ou à vérifier »
  await page.click('#sheet-close');
  assert.ok(await page.isVisible('#results-list .ref:has-text("Ferme Blanche 30") .tag-todo'));
  await page.click('#more-filters-btn');
  await page.click('[data-tocheck]');
  await page.click('[data-close]');
  assert.ok(await page.isVisible('#results-list .ref:has-text("Ferme Blanche 30")'), 'retrouvée par le filtre');
  await shot(page, '2-filtre-a-completer');
  await ctx.close();
});

await step('Smartphone : location dont seule l’année est connue (aucune date inventée)', async () => {
  const { ctx, page } = await device('mobile');
  await page.click('#fab-add');
  await pickAddress(page, 'Rue Pirotia 43 Gilly');
  await page.click('.kind-toggle [data-kind=location]');
  await page.click('[data-ptype=appartement]');
  await page.click('[data-dmode=annee]');
  await page.fill('[data-path="tx.tx_date"]', '2099');
  await page.fill('[data-path="tx.rent"]', '520');
  await page.click('#save-btn');
  await page.waitForSelector('[data-error="tx.tx_date"]:not([hidden])');
  assert.match(await page.textContent('[data-error="tx.tx_date"]'), /futur/);
  await page.fill('[data-path="tx.tx_date"]', '2014');
  await shot(page, '3-annee-seulement-smartphone');
  await page.click('#save-btn');
  await page.waitForSelector('.toast.ok', { timeout: 20000 });
  await page.waitForSelector('#sheet:not([hidden]) .detail-price');
  assert.match(await page.textContent('#sheet .detail-sub >> nth=1'), /Loué en 2014.*date exacte inconnue/);
  const [t] = await txsAt(page, 'Rue Pirotia', '43');
  assert.equal(t.tx_date, '2014-01-01');
  assert.equal(t.tx_date_precision, 'annee');
  await shot(page, '4-fiche-annee');
  await ctx.close();
});

await step('Même adresse : choix du lot existant, nouvelle vente sans doublon, caractéristiques proposées à vérifier', async () => {
  const { ctx, page } = await device('desktop');
  await page.click('#add-btn');
  await pickAddress(page, 'Rue Ferme Blanche 30 Gilly');
  await page.waitForSelector('[data-act=attach-existing]');
  await page.click('[data-act=attach-existing]');
  await page.waitForSelector('#unit-choice');
  await page.click('#unit-choice .cand[data-unit]:not([data-unit=new])');
  assert.ok(await page.isVisible('.prefill-note'), 'caractéristiques reprises, à vérifier');
  await page.fill('[data-path="tx.tx_date"]', '14102025');
  await page.fill('[data-path="tx.price"]', '289000');
  await page.fill('[data-path="unit.bedrooms"]', '3');
  await page.fill('[data-path="unit.living_area"]', '150');
  await page.click('#save-btn');
  await page.waitForSelector('.toast.ok', { timeout: 20000 });
  const txs = await txsAt(page, 'Rue Ferme Blanche', '30');
  assert.equal(txs.length, 2, 'deux transactions');
  assert.equal(new Set(txs.map((t) => t.unit_id)).size, 1, 'un seul lot (pas de doublon)');
  const addrs = await rest(page, 'addresses?select=id&street=eq.Rue%20Ferme%20Blanche&number=eq.30');
  assert.equal(addrs.length, 1, 'une seule adresse');
  await ctx.close();
});

await step('Chaque transaction garde ses caractéristiques : modifier l’une ne change jamais l’autre', async () => {
  const { ctx, page } = await device('desktop');
  let [old, recent] = await txsAt(page, 'Rue Ferme Blanche', '30');
  assert.equal(old.bedrooms, null, 'la vente de 2025 (3 ch.) n’a pas modifié celle de 2019');
  assert.equal(recent.bedrooms, 3);
  // Compléter l'ancienne vente (2019) : appartement, 2 ch., 120 m²
  await page.fill('#search-input', 'Gilly'); await page.waitForSelector('#suggestions .sugg-tag.localite');
  await page.click('#suggestions .sugg:has(.sugg-tag.localite)');
  await page.click('#results-list .ref:has-text("Ferme Blanche 30")');
  await page.waitForSelector('#sheet .history .hist >> nth=1');
  await page.click('#sheet .hist:has-text("12/03/2019")');
  await page.waitForSelector('#sheet .review-banner');
  await page.click('#sheet .review-banner [data-act=edit]');
  await page.waitForSelector('#editor:not([hidden]) #card-features');
  await page.click('[data-ptype=appartement]');
  await page.fill('[data-path="unit.bedrooms"]', '2');
  await page.fill('[data-path="unit.living_area"]', '120');
  await page.click('#save-btn');
  await page.waitForSelector('.toast.ok', { timeout: 20000 });
  [old, recent] = await txsAt(page, 'Rue Ferme Blanche', '30');
  assert.deepEqual([old.property_type, old.bedrooms, Number(old.living_area)], ['appartement', 2, 120], 'ancienne vente complétée');
  assert.deepEqual([recent.property_type, recent.bedrooms, Number(recent.living_area)], ['maison', 3, 150], 'vente récente inchangée');
  assert.deepEqual([recent.units.property_type, recent.units.bedrooms], ['maison', 3], 'le lot reflète la situation actuelle');
  // La fiche de l'ancienne vente : son type, ses caractéristiques et l'évolution jusqu'à la vente suivante
  await page.waitForSelector('#sheet .evo');
  assert.match(await page.textContent('#sheet .detail-type'), /Appartement/);
  assert.equal((await factOf(page, 'Chambres')).trim(), '2');
  const evo = (await page.innerText('#sheet .evo')).replace(/\s+/g, ' ');
  assert.match(evo, /198 000 €.*289 000 € \+46 %/);
  assert.match(evo, /Appartement → Maison/);
  assert.match(evo, /1 650 €\/m².*1 927 €\/m² \+16,8 %/);
  await shot(page, '5-evolution-deux-ventes');
  // Modifier la vente récente (4 chambres) : l'ancienne reste à 2
  await page.click('#sheet .hist:has-text("14/10/2025")');
  await page.waitForTimeout(500);
  await page.click('#sheet .detail-actions [data-act=edit]');
  await page.waitForSelector('#editor:not([hidden]) #card-features');
  await page.fill('[data-path="unit.bedrooms"]', '4');
  await page.click('#save-btn');
  await page.waitForSelector('.toast.ok', { timeout: 20000 });
  [old, recent] = await txsAt(page, 'Rue Ferme Blanche', '30');
  assert.equal(recent.bedrooms, 4);
  assert.equal(old.bedrooms, 2, 'jamais de modification rétroactive');
  await ctx.close();
});

await step('Historique de commercialisation : changements de prix, dates distinctes, délais et écarts calculés', async () => {
  const { ctx, page } = await device('desktop');
  await page.fill('#search-input', 'Gilly'); await page.waitForSelector('#suggestions .sugg-tag.localite');
  await page.click('#suggestions .sugg:has(.sugg-tag.localite)');
  await page.click('#results-list .ref:has-text("Ferme Blanche 30")');
  await page.waitForSelector('#sheet [data-act=edit]');
  await page.click('#sheet .detail-actions [data-act=edit]');
  await page.waitForSelector('#editor:not([hidden]) #fold-com');
  await page.click('#fold-com summary');
  await page.fill('[data-path="tx.asking_price"]', '318000');
  await page.fill('[data-path="tx.listed_on"]', '08072025');
  await page.click('[data-act=chg-add]');
  await page.fill('[data-chg="0"][data-k=date]', '12082025');
  await page.fill('[data-chg="0"][data-k=amount]', '309000');
  await page.click('[data-act=chg-add]');
  await page.fill('[data-chg="1"][data-k=date]', '02092025');
  await page.fill('[data-chg="1"][data-k=amount]', '299000');
  assert.equal((await page.textContent('[data-chg-pct="0"]')).trim(), '−2,8 %');
  assert.equal((await page.textContent('[data-chg-pct="1"]')).trim(), '−3,2 %');
  // Acte avant le compromis : refusé avec un message clair
  await page.fill('[data-path="tx.closing_date"]', '01102025');
  await page.click('#save-btn');
  await page.waitForSelector('[data-error="tx.closing_date"]:not([hidden])', { timeout: 15000 });
  assert.match(await page.textContent('[data-error="tx.closing_date"]'), /acte ne peut pas précéder le compromis/);
  await page.fill('[data-path="tx.closing_date"]', '16012026');
  const calc = (await page.innerText('#calc')).replace(/\s+/g, ' ');
  for (const x of ['Prix initial → obtenu −9,1 %', 'Dernier prix demandé → obtenu −3,3 %', 'Changements de prix 2 · −6 %', 'mise en vente → compromis) 98 jours', 'Compromis → acte authentique 94 jours']) assert.ok(calc.includes(x), `calcul : ${x} (${calc})`);
  await shot(page, '6-commercialisation-formulaire');
  await page.click('#save-btn');
  await page.waitForSelector('.toast.ok', { timeout: 20000 });
  await page.waitForSelector('#sheet .timeline');
  const steps = await page.$$eval('#sheet .tl-step', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
  assert.equal(steps.length, 5);
  assert.match(steps[0], /Mise en vente · 318 000 € 08\/07\/2025/);
  assert.match(steps[3], /Compromis · 289 000 € obtenus 14\/10\/2025 · −3,3 %/);
  assert.match(steps[4], /Acte authentique 16\/01\/2026 · 94 jours/);
  assert.match(await page.textContent('#sheet .pills'), /Vendu en 98 jours/);
  const [, t] = await txsAt(page, 'Rue Ferme Blanche', '30');
  assert.deepEqual(t.price_changes.map((c) => [c.date, c.amount]), [['2025-08-12', 309000], ['2025-09-02', 299000]]);
  assert.equal(t.listed_on, '2025-07-08'); assert.equal(t.closing_date, '2026-01-16');
  await shot(page, '7-commercialisation-fiche');
  await ctx.close();
});

await step('Location sur smartphone : mise en location, signature du bail, début du bail', async () => {
  const { ctx, page } = await device('mobile');
  const a = (await rest(page, 'addresses?select=*&street=eq.Rue%20Pirotia&number=eq.43'))[0];
  await api(page, '/save', { method: 'POST', body: {
    address: { ...a, is_demo: true }, unit: { id: crypto.randomUUID(), label: 'Appartement 1er', property_type: 'appartement', is_demo: true },
    transaction: { id: crypto.randomUUID(), kind: 'location', tx_date: '2025-10-22', rent: 740, charges: 90, asking_rent: 760, listed_on: '2025-10-01',
      closing_date: '2025-11-01', property_type: 'appartement', bedrooms: 2, living_area: 84, is_demo: true } } });
  await page.reload(); await page.waitForSelector('#results-list .ref', { state: 'attached' });
  await page.fill('#search-input', 'Gilly'); await page.waitForSelector('#suggestions .sugg-tag.localite');
  await page.click('#suggestions .sugg:has(.sugg-tag.localite)');
  if ((await page.getAttribute('#results', 'data-state')) === 'peek') await page.click('#results-head');
  await page.click('#results-list .ref:has-text("Appartement 1er")');
  await page.waitForSelector('#sheet .timeline');
  const steps = (await page.$$eval('#sheet .tl-step', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()))).join(' | ');
  assert.match(steps, /Mise en location · 760 €\/mois 01\/10\/2025 \| Signature du bail · 740 € HC 22\/10\/2025 · −2,6 % \/ loyer demandé · charges 90 € \| Début du bail 01\/11\/2025 · 10 jours après la signature/);
  assert.match(await page.textContent('#sheet .pills'), /Loué en 21 jours/);
  await page.locator('#sheet .timeline').scrollIntoViewIfNeeded();
  await shot(page, '8-location-smartphone');
  await ctx.close();
});

await step('Contrôles côté serveur : dates incohérentes et changements de prix refusés', async () => {
  const { ctx, page } = await device('desktop');
  const [t] = await txsAt(page, 'Rue Pirotia', '43');
  const call = (p) => page.evaluate(async (p) => {
    const { sb } = await import('/js/api.js');
    const { error } = await sb.rpc('save_reference', p);
    return error?.message || 'accepté';
  }, p);
  const a = (await rest(page, 'addresses?select=*&street=eq.Rue%20Pirotia&number=eq.43'))[0];
  const base = { p_address: a, p_unit: { id: t.unit_id }, p_tx: { id: crypto.randomUUID(), kind: 'vente', tx_date: '2025-05-10', price: 100000, property_type: 'maison' } };
  assert.match(await call({ ...base, p_tx: { ...base.p_tx, listed_on: '2025-06-01' } }), /précéder la date de la transaction/);
  assert.match(await call({ ...base, p_tx: { ...base.p_tx, closing_date: '2025-04-01' } }), /ne peut pas précéder/);
  assert.match(await call({ ...base, p_tx: { ...base.p_tx, price_changes: [{ date: '2025-07-01', amount: 90000 }] } }), /entre la mise en vente/);
  assert.match(await call({ ...base, p_tx: { ...base.p_tx, price_changes: [{ date: '2025-03-01', amount: -5 }] } }), /incomplet/);
  assert.match(await call({ ...base, p_tx: { ...base.p_tx, property_type: null } }), /type de bien/);
  await ctx.close();
});

await step('Sécurité : un autre compte ne peut ni lire ni modifier l’historique de commercialisation', async () => {
  if (!process.env.MPM_OTHER_USER) throw new Error('MPM_OTHER_USER manquant');
  const own = await device('desktop');
  const [, t] = await txsAt(own.page, 'Rue Ferme Blanche', '30');
  const other = await device('desktop', process.env.MPM_OTHER_USER, process.env.MPM_OTHER_PASSWORD);
  assert.deepEqual(await rest(other.page, `transactions?select=id,price_changes&id=eq.${t.id}`), []);
  const r = await rest(other.page, `transactions?id=eq.${t.id}`, { method: 'PATCH', body: JSON.stringify({ price_changes: [], bedrooms: 9, features_review: 'reprise' }) });
  assert.deepEqual(r, []);
  const [, again] = await txsAt(own.page, 'Rue Ferme Blanche', '30');
  assert.equal(again.price_changes.length, 2); assert.equal(again.bedrooms, 4);
  await own.ctx.close(); await other.ctx.close();
});

await step('Sauvegarde v3 complète, puis restauration d’une sauvegarde v3 et d’une ancienne sauvegarde v2', async () => {
  const { ctx, page } = await device('desktop');
  const r = await page.evaluate(async () => {
    const { createBackup, restoreBackup, unzip, zip } = await import('/js/backup.js');
    const { api } = await import('/js/api.js');
    const { blob } = await createBackup();
    const files = await unzip(await blob.arrayBuffer());
    const m = JSON.parse(new TextDecoder().decode(files.get('mypinmap.json')));
    const mine = m.data.transactions.filter((t) => m.data.units.find((u) => u.id === t.unit_id && m.data.addresses.find((a) => a.id === u.address_id && a.street === 'Rue Ferme Blanche' && a.number === '30')));
    const out = { version: m.version, n: mine.length, cols: Object.keys(mine[0]).filter((k) => ['price_changes', 'bedrooms', 'tx_date_precision', 'features_review', 'listed_on', 'closing_date', 'property_type'].includes(k)).length };
    // 1) suppression des deux ventes puis restauration v3 : tout revient à l'identique
    for (const t of mine) await api(`/transactions/${t.id}/delete`, { method: 'POST' });
    await restoreBackup(new File([blob], 'v3.zip'));
    const back = await api('/references');
    const unit = back.addresses.find((a) => a.street === 'Rue Ferme Blanche' && a.number === '30')?.units[0];
    out.v3 = unit?.transactions.map((t) => [t.tx_date, t.property_type, t.bedrooms, t.price_changes.length, t.listed_on]);
    // 2) ancienne sauvegarde v2 (caractéristiques sur le lot) : convertie selon la règle de la mise à jour
    const u = m.data.units.find((x) => x.id === mine[0].unit_id);
    const strip = ({ property_type, bedrooms, living_area, land_area, garden, terrace, parking, features_review, tx_date_precision, listed_on, price_changes, closing_date, ...t }) => t;
    const v2 = { ...m, version: 2, data: { addresses: m.data.addresses.filter((a) => a.id === u.address_id), units: [{ ...u, bedrooms: 5, living_area: 180 }], photos: [], transactions: mine.map(strip) } };
    for (const t of mine) await api(`/transactions/${t.id}/delete`, { method: 'POST' });
    await restoreBackup(new File([zip([{ name: 'mypinmap.json', data: new TextEncoder().encode(JSON.stringify(v2)) }])], 'v2.zip'));
    const back2 = await api('/references');
    const unit2 = back2.addresses.find((a) => a.street === 'Rue Ferme Blanche' && a.number === '30')?.units[0];
    out.v2 = unit2?.transactions.map((t) => [t.tx_date, t.property_type, t.bedrooms, Number(t.living_area) || null, t.features_review]);
    // 3) remise de l'état v3
    for (const t of unit2.transactions) await api(`/transactions/${t.id}/delete`, { method: 'POST' });
    await restoreBackup(new File([blob], 'v3.zip'));
    return out;
  });
  assert.equal(r.version, 3);
  assert.equal(r.n, 2);
  assert.equal(r.cols, 7, 'nouvelles colonnes sauvegardées');
  assert.deepEqual(r.v3, [['2025-10-14', 'maison', 4, 2, '2025-07-08'], ['2019-03-12', 'appartement', 2, 0, null]]);
  assert.deepEqual(r.v2, [['2025-10-14', 'maison', 5, 180, 'reprise'], ['2019-03-12', 'maison', null, null, 'inconnue']], 'v2 : la plus récente reprend le lot, l’ancienne reste inconnue');
  await ctx.close();
});

await cleanup();
await browser.close();
console.log('\nRésumé :');
for (const [n, s] of results) console.log(`  ${s === 'OK' ? '✔' : '✘'} ${n}`);
fs.writeFileSync(`${SHOTS}phase1-resultats.json`, JSON.stringify(results, null, 1));
process.exit(results.every(([, s]) => s === 'OK') ? 0 : 1);
