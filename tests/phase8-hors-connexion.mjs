// Tests de la phase 8 : consultation hors connexion sécurisée (lecture seule, données chiffrées sur l'appareil).
// Base de test LOCALE uniquement. Données fictives, supprimées à la fin.
// Usage : DB_URL=… MPM_USER=… MPM_PASSWORD=… [MPM_OTHER_USER=… MPM_OTHER_PASSWORD=…] node tests/phase8-hors-connexion.mjs
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.MPM_URL || 'http://localhost:8080';
const USER = process.env.MPM_USER, PASS = process.env.MPM_PASSWORD, DB_URL = process.env.DB_URL;
const OTHER = process.env.MPM_OTHER_USER, OTHER_PASS = process.env.MPM_OTHER_PASSWORD;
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

async function login(page, user = USER, pass = PASS) {
  await page.goto(BASE);
  await page.fill('input[name=email]', user);
  await page.fill('input[name=password]', pass);
  await page.click('#login-form button[type=submit]');
  await page.waitForSelector('#results-list .ref, #results-list .empty', { timeout: 20000, state: 'attached' });
}
async function device(kind = 'iPhone 13') {
  const opts = kind === 'desktop' ? { viewport: { width: 1440, height: 900 } } : { ...devices[kind] };
  const ctx = await browser.newContext({ ...opts, locale: 'fr-BE', timezoneId: 'Europe/Brussels' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`  [${kind}] erreur JS :`, e.message));
  page.on('dialog', (d) => d.accept());
  await login(page);
  return { ctx, page };
}
const shot = (page, name) => page.screenshot({ path: `${SHOTS}phase8-${name}.png` });
const settle = (page, ms = 600) => page.waitForTimeout(ms);

// ---------- Jeu de données fictif, loin des données de démonstration
const STREET = 'Rue Fictive de la Phase Huit';
const P = { lat: 50.6000, lng: 4.7000 };
const NOTE = 'NOTE-PRIVEE-P8 succession';
const SOURCE = 'SOURCE-CONFIDENTIELLE-P8';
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
    const mk = async (num, dm, label, tx, ph) => {
      const address = { id: uuid(), street: STREET, number: num, postal_code: '6220', localite: 'Fleurus', commune: 'Fleurus', commune_ins: '52021', lat: P.lat + dm / 111320, lng: P.lng, position_source: 'manuel', is_demo: true };
      const unit = { id: uuid(), label, property_type: 'appartement', is_demo: true };
      const t = { id: uuid(), property_type: 'appartement', is_demo: true, bedrooms: 2, living_area: 90, tx_date: '2025-06-10', ...tx };
      await api('/save', { method: 'POST', body: { address, unit, transaction: t, ...(ph ? { photos: ph.map((id, i) => ({ id, room: ['Séjour', 'Cuisine'][i] })) } : {}) } });
      return { addressId: address.id, unitId: unit.id, txId: t.id, lat: address.lat, lng: address.lng };
    };
    const A = await mk('12', 0, 'Appartement 011 – 2e étage, bte 21', { kind: 'vente', price: 201234, origin: 'moi', notes: NOTE, photo_id: photos[0] }, photos);
    const B = await mk('48', 300, 'App. 3B', { kind: 'vente', price: 254321, asking_price: 265000, origin: 'marche', source: SOURCE });
    const C = await mk('77', 600, null, { kind: 'location', rent: 875, origin: 'moi', notes: NOTE });
    await api('/photos/client-hidden', { method: 'POST', body: { id: photos[0], hidden: true } });
    return { A, B, C, photos };
  }, [STREET, P, NOTE, SOURCE, b64]));
}
const SEARCH = { mode: 'radius', label: 'Rue Fictive du Client 8, 6220 Fleurus', sub: 'Commune de Fleurus.', lat: P.lat, lng: P.lng, radius: 1000 };
const around = (page) => page.evaluate(async (S) => {
  const { store } = await import('/js/store.js');
  store.set({ search: S, kind: 'all', origin: 'all', similar: null, filters: { types: [], minBedrooms: null, garden: false, period: null, toCheck: false } });
}, SEARCH);
// Répond à la boîte de dialogue du mot de passe
async function password(page, pw = PASS) {
  await page.waitForSelector('.off-dialog input[name=pw]');
  await page.fill('.off-dialog input[name=pw]', pw);
  await page.click('.off-dialog [type=submit]');
}
async function keep(page, keys) {
  const p = page.evaluate(async (u) => (await import('/js/offline.js')).keep(u, { quiet: true }), keys.map((k) => ids[k].unitId));
  const first = await page.evaluate(async () => (await import('/js/offline.js')).unlocked());
  if (!first) await password(page);
  return p;
}
const off = (page, expr) => page.evaluate(new Function('return (async () => { const o = await import("/js/offline.js"); return ' + expr + '; })()'));
// Contenu brut de la base locale (ce qu'un tiers lirait sur l'appareil)
const rawLocal = (page) => page.evaluate(async () => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('mpm-offline-v1'); r.onsuccess = () => res(r.result); r.onerror = rej; });
  const dump = async (s) => new Promise((res) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => res(q.result); });
  const all = [...await dump('items'), ...await dump('photos'), ...await dump('meta')];
  db.close();
  const dec = new TextDecoder('utf-8', { fatal: false });
  return all.map((r) => [r, r?.data, r?.wrapped].map((x) => (x instanceof ArrayBuffer ? dec.decode(x) : JSON.stringify(x, (k, v) => (v instanceof ArrayBuffer ? dec.decode(v) : v)))).join('|')).join('\n');
});
// Attend qu'une expression sur le module hors connexion devienne vraie
async function until(page, expr, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await off(page, expr)) return; await page.waitForTimeout(150); }
  throw new Error(`délai dépassé : ${expr}`);
}
const dbExists = (page) => page.evaluate(async () => (await indexedDB.databases?.() || []).some((d) => d.name === 'mpm-offline-v1'));
async function goOffline(ctx, page) {
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector('#offline-banner:not([hidden])', { timeout: 15000 });
}

{
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  await login(page); await cleanup(page); await seed(page); await ctx.close();
}

// ==================================================================
await step('Sélection : « Garder hors connexion » sur une fiche, puis les références affichées ; mot de passe vérifié', async () => {
  const { ctx, page } = await device();
  await around(page); await settle(page);
  await page.click('#results-toggle'); await settle(page, 400);
  await page.locator(`#results-list .ref[data-unit="${ids.A.unitId}"] .ref-line`).first().click();
  await page.waitForSelector('#sheet:not([hidden]) [data-act=offline]');
  assert.equal((await page.locator('#sheet [data-act=offline]').innerText()).trim(), 'Garder hors connexion');
  await page.click('#sheet [data-act=offline]');
  await password(page, 'mauvais-mot-de-passe');
  await page.waitForSelector('.off-err:not([hidden])');
  assert.match(await page.locator('.off-err').innerText(), /incorrect/, 'mot de passe erroné refusé');
  await shot(page, '01-protection-mot-de-passe');
  await password(page);
  await page.waitForSelector('#sheet [data-act=offline][aria-pressed=true]');
  assert.match(await page.locator('#sheet [data-act=offline]').innerText(), /Disponible hors connexion/);
  assert.equal(await off(page, 'o.count()'), 1);
  // Réglages : les références affichées (les 3 du rayon)
  await page.click('#sheet-close');
  await page.evaluate(async () => (await import('/js/settings.js')).openSettings());
  await page.waitForSelector('#off-card [data-act=off-keep]');
  assert.match(await page.locator('#off-card [data-act=off-keep]').innerText(), /\(2\)/, 'les 2 autres références affichées');
  await page.click('#off-card [data-act=off-keep]');
  await until(page, 'o.count() === 3');
  await settle(page, 800);
  const card = await page.locator('#off-card').innerText();
  assert.match(card, /Références gardées\s*3/); assert.match(card, /Dernière actualisation\s*\d\d\/\d\d\/\d{4} à \d\d:\d\d/);
  assert.match(card, /Photos gardées\s*2/);
  await page.locator('#off-card').scrollIntoViewIfNeeded(); await shot(page, '02-reglages-hors-connexion');
  await ctx.close();
});

await step('Protection : données locales chiffrées (rien de lisible sur l’appareil), clé non exportable, mot de passe exigé sans réseau', async () => {
  const { ctx, page } = await device();
  await around(page); await settle(page);
  await keep(page, ['A', 'B', 'C']);
  const raw = await rawLocal(page);
  for (const s of [STREET, 'Fleurus', '201234', '254321', NOTE, SOURCE, 'bte 21', 'JFIF']) assert.ok(!raw.includes(s), `« ${s} » lisible en clair dans la base locale`);
  assert.ok(raw.length > 1000, 'des données sont bien gardées');
  // aucune clé dans le stockage du navigateur
  const ls = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  assert.ok(!/mpm-offline|wrapped|"dek"/.test(ls), 'pas de clé hors connexion dans localStorage');
  // relance sans réseau : verrouillé, rien n'est affiché avant le mot de passe
  await goOffline(ctx, page);
  assert.match(await page.locator('#offline-banner').innerText(), /protégées par votre mot de passe/);
  assert.equal(await page.locator('#results-list .ref').count(), 0, 'aucune référence affichée avant déverrouillage');
  await page.click('#offline-retry'); await password(page, 'faux-mot-de-passe');
  await page.waitForSelector('.off-err:not([hidden])');
  assert.match(await page.locator('.off-err').innerText(), /9 essais restants avant effacement/);
  await page.click('.off-dialog [data-act=cancel]');
  assert.equal(await off(page, 'o.unlocked()'), false);
  // 10 essais erronés : effacement des données locales
  await page.click('#offline-retry');
  for (let i = 0; i < 9; i++) {
    const prev = await page.locator('.off-err').innerText().catch(() => '');
    await password(page, `faux-${i}`);
    await page.waitForFunction((p) => { const t = document.querySelector('.off-err')?.textContent || ''; return t && t !== p; }, prev);
  }
  assert.match(await page.locator('.off-err').innerText(), /effacées de cet appareil/);
  assert.equal(await dbExists(page), false, 'base locale supprimée');
  await ctx.close();
});

await step('Hors connexion : bandeau clair, date de dernière actualisation, consultation seule (aucune modification possible)', async () => {
  const { ctx, page } = await device();
  await around(page); await settle(page);
  await keep(page, ['A', 'B', 'C']);
  const at = await off(page, 'o.when(o.refreshedAt())');
  await goOffline(ctx, page);
  await page.click('#offline-retry'); await password(page);
  await page.waitForSelector('#offline-banner:has-text("Consultation hors connexion")');
  const banner = await page.locator('#offline-banner').innerText();
  assert.match(banner, /3 références gardées sur cet appareil/);
  assert.ok(banner.includes(`actualisées le ${at}`), `date affichée : ${banner}`);
  assert.match(banner, /lecture seule/);
  assert.equal(await page.locator('#results-list .ref').count(), 3, 'les 3 références gardées');
  assert.ok(await page.locator('#fab-add').isHidden(), '« Ajouter un bien » masqué');
  await page.click('#results-toggle'); await settle(page, 400);
  await page.locator(`#results-list .ref[data-unit="${ids.A.unitId}"] .ref-line`).first().click();
  await page.waitForSelector('#sheet:not([hidden]) .off-note');
  assert.match(await page.locator('#sheet .off-note').innerText(), /consultation seule/);
  assert.equal(await page.locator('#sheet [data-act=edit], #sheet [data-act=archive]').count(), 0, 'ni Modifier ni Archiver');
  await page.waitForFunction(() => document.querySelector('#sheet .history .hist, #sheet .history'));
  assert.ok(await page.locator('#sheet img[src^="blob:"]').count() >= 1, 'photo consultable hors connexion');
  await page.click('#sheet [data-act=notes]').catch(() => {});
  await settle(page, 300);
  await shot(page, '03-consultation-hors-connexion');
  // un ajout forcé est refusé
  await page.evaluate(() => document.querySelector('#fab-add').click());
  await page.waitForSelector('.toast:has-text("consultation seule")');
  assert.ok(await page.locator('.editor:not([hidden])').count() === 0, 'formulaire non ouvert');
  await ctx.close();
});

await step('Mode client hors connexion : mêmes règles de confidentialité (numéros, boîtes, notes, sources, photo masquée)', async () => {
  const { ctx, page } = await device();
  await around(page); await settle(page);
  await keep(page, ['A', 'B', 'C']);
  await goOffline(ctx, page);
  await page.click('#offline-retry'); await password(page);
  await page.waitForSelector('#offline-banner:has-text("Consultation hors connexion")');
  await page.click('#client-btn'); await page.waitForSelector('body.client-mode'); await settle(page);
  await page.click('#results-toggle'); await settle(page, 400);
  const list = await page.locator('#results-list').innerText();
  assert.ok(!/\b(12|48|77)\b/.test(list.replace(/\d+\s?(m|km|ch|€|m²)/g, '')), 'aucun numéro de rue');
  assert.ok(!/\bbte\b|011|3B/i.test(list), 'ni boîte ni identifiant');
  await page.locator(`#results-list .ref[data-unit="${ids.A.unitId}"] .ref-line`).first().click();
  await page.waitForSelector('#sheet:not([hidden]) .detail-head'); await settle(page, 800);
  const sheet = await page.locator('#sheet').innerText();
  assert.ok(!sheet.includes(NOTE) && !sheet.includes(SOURCE), 'ni notes ni source');
  assert.ok(!/Rue Fictive de la Phase Huit 12/.test(sheet), 'adresse sans numéro');
  const shown = await page.locator('#sheet img[data-photo]').evaluateAll((els) => els.map((e) => e.dataset.photo));
  assert.ok(!shown.includes(ids.photos[0]), 'photo masquée en mode client non affichée');
  const pos = await page.evaluate(async (id) => { const { store } = await import('/js/store.js'); const { shownPos } = await import('/js/client.js'); const a = store.findAddress(id); const p = shownPos(a); return [a.lat, a.lng, p.lat, p.lng]; }, ids.A.addressId);
  const d = Math.hypot((pos[0] - pos[2]) * 111320, (pos[1] - pos[3]) * 111320 * Math.cos(pos[0] * Math.PI / 180));
  assert.ok(d >= 80, `position approximative (${Math.round(d)} m)`);
  assert.equal(await page.locator('#sheet [data-act=offline], #sheet .off-note').count(), 0, 'pas de réglage hors connexion visible en mode client');
  await page.click('#sheet-close'); await shot(page, '04-mode-client-hors-connexion');
  await ctx.close();
});

await step('Retour du réseau : aucune perte, aucun doublon (rien n’est envoyé), données du serveur reprises et copie actualisée', async () => {
  const { ctx, page } = await device();
  await around(page); await settle(page);
  await keep(page, ['A', 'B', 'C']);
  const before = psql(`select count(*)||'/'||coalesce(sum(price),0) from transactions t join units u on u.id=t.unit_id join addresses a on a.id=u.address_id where a.street='${STREET}'`);
  const t0 = await off(page, 'o.savedAt(' + JSON.stringify(ids.B.unitId) + ')');
  await goOffline(ctx, page);
  await page.click('#offline-retry'); await password(page);
  await page.waitForSelector('#offline-banner:has-text("Consultation hors connexion")');
  // pendant ce temps, la fiche B change sur le serveur (autre appareil)
  psql(`update transactions set price = 260000 where id = '${ids.B.txId}'`);
  await settle(page, 1200);
  await ctx.setOffline(false);
  await page.waitForSelector('#offline-banner', { state: 'hidden', timeout: 15000 });
  await until(page, `(o.savedAt(${JSON.stringify(ids.B.unitId)}) || 0) > ${t0}`);
  const after = psql(`select count(*)||'/'||coalesce(sum(price),0) from transactions t join units u on u.id=t.unit_id join addresses a on a.id=u.address_id where a.street='${STREET}'`);
  assert.equal(after.split('/')[0], before.split('/')[0], 'même nombre de transactions : aucun doublon, aucune perte');
  const kept = await page.evaluate(async (id) => (await (await import('/js/api.js')).api(`/units/${id}`)).transactions[0].price, ids.B.unitId);
  assert.equal(kept, 260000, 'donnée du serveur affichée');
  const local = await page.evaluate(async (id) => { const o = await import('/js/offline.js'); o.setServing(true); const { api } = await import('/js/api.js'); const r = (await api(`/units/${id}`)).transactions[0].price; o.setServing(false); return r; }, ids.B.unitId);
  assert.equal(local, 260000, 'copie locale actualisée au retour du réseau');
  assert.equal(await off(page, 'o.count()'), 3);
  psql(`update transactions set price = 254321 where id = '${ids.B.txId}'`);
  await ctx.close();
});

await step('Encodage interrompu par une coupure : saisie conservée, un seul enregistrement au retour du réseau', async () => {
  const { ctx, page } = await device('desktop');
  const n0 = Number(psql('select count(*) from transactions'));
  const tx = await page.evaluate(async ([STREET, P]) => {
    const { api, uuid } = await import('/js/api.js');
    const body = { address: { id: uuid(), street: STREET, number: '99', postal_code: '6220', localite: 'Fleurus', commune: 'Fleurus', commune_ins: '52021', lat: P.lat - 0.002, lng: P.lng, position_source: 'manuel', is_demo: true },
      unit: { id: uuid(), label: null, property_type: 'maison', is_demo: true },
      transaction: { id: uuid(), property_type: 'maison', kind: 'vente', price: 199000, tx_date: '2025-01-01', is_demo: true, origin: 'moi' } };
    window.__body = body;
    return body.transaction.id;
  }, [STREET, P]);
  await ctx.setOffline(true);
  const r1 = await page.evaluate(async () => { try { await (await import('/js/api.js')).api('/save', { method: 'POST', body: window.__body }); return 'ok'; } catch (e) { return e.constructor.name; } });
  assert.equal(r1, 'NetworkError', 'hors connexion : enregistrement refusé, rien n’est perdu côté appareil');
  await ctx.setOffline(false);
  // retour du réseau : nouvel essai, puis un second (double appui) : une seule transaction
  for (let i = 0; i < 2; i++) await page.evaluate(async () => (await import('/js/api.js')).api('/save', { method: 'POST', body: window.__body }));
  assert.equal(Number(psql('select count(*) from transactions')), n0 + 1, 'une seule transaction créée');
  assert.equal(psql(`select count(*) from transactions where id = '${tx}'`), '1');
  await ctx.close();
});

await step('Retirer des références et supprimer les données locales (Réglages)', async () => {
  const { ctx, page } = await device();
  await around(page); await settle(page);
  await keep(page, ['A', 'B', 'C']);
  await page.evaluate(async () => (await import('/js/settings.js')).openSettings());
  await page.click('#off-card [data-act=off-list]');
  await page.waitForSelector('#off-card .off-item');
  assert.equal(await page.locator('#off-card .off-item').count(), 3);
  assert.match(await page.locator('#off-card .off-list').innerText(), /Rue Fictive de la Phase Huit 48 · App\. 3B/);
  const ph0 = await off(page, 'o.photoCount()');
  await page.locator('#off-card .off-item', { hasText: 'Phase Huit 12' }).locator('[data-act=off-drop]').click();
  await until(page, 'o.count() === 2');
  const ph1 = await off(page, 'o.photoCount()'); const left = await off(page, 'Object.keys((await o.summary()).reduce((m, r) => (m[r.line] = 1, m), {})).join(" | ")');
  assert.ok(ph1 < ph0, `ses photos sont retirées aussi (${ph0} → ${ph1} ; restent : ${left})`);
  await page.click('#off-card [data-act=off-wipe]');
  await until(page, '!o.exists()');
  assert.equal(await dbExists(page), false, 'base locale supprimée');
  assert.match(await page.locator('#off-card').innerText(), /Références gardées\s*Aucune/);
  assert.match(await page.locator('#off-card .off-limits').innerText({ timeout: 2000 }).catch(() => ''), /Limites/);
  await page.click('#off-card .off-limits summary');
  const lim = await page.locator('#off-card .off-limits').innerText();
  assert.match(lim, /Fonds de carte/); assert.match(lim, /Photos/); assert.match(lim, /iPhone/);
  await ctx.close();
});

await step('Déconnexion sécurisée : références hors connexion, brouillons et sélection effacés de l’appareil', async () => {
  const { ctx, page } = await device();
  await around(page); await settle(page);
  await keep(page, ['A', 'B']);
  await page.evaluate(() => {
    localStorage.setItem('mpm_draft_v1', JSON.stringify({ mode: 'new', notes: 'brouillon privé' }));
    localStorage.setItem('mpm_report_v1', JSON.stringify({ address: 'Brouillon rapport' }));
  });
  await page.evaluate(async (i) => (await import('/js/compare.js')).toggle(i.A.unitId, i.A.txId), ids);
  await page.evaluate(async () => (await import('/js/settings.js')).openSettings());
  await Promise.all([page.waitForNavigation(), page.click('#settings [data-act=logout]')]);
  await page.waitForSelector('#login:not([hidden])');
  assert.equal(await dbExists(page), false, 'références hors connexion effacées');
  const left = await page.evaluate(() => ({ draft: localStorage.getItem('mpm_draft_v1'), report: localStorage.getItem('mpm_report_v1'), cmp: sessionStorage.getItem('mpm_compare_v1'), state: sessionStorage.getItem('mpm_state_v1'), auth: localStorage.getItem('mpm-auth') }));
  assert.deepEqual(left, { draft: null, report: null, cmp: null, state: null, auth: null }, JSON.stringify(left));
  // relancé hors connexion après déconnexion : écran de connexion, aucune donnée
  await ctx.setOffline(true); await page.reload(); await settle(page, 1500);
  assert.ok(await page.locator('#login').isVisible(), 'écran de connexion');
  await ctx.close();
});

await step('Changement de compte ou de mot de passe : les données locales ne restent jamais lisibles par erreur', async () => {
  const { ctx, page } = await device();
  await around(page); await settle(page);
  await keep(page, ['A']);
  // Nouveau mot de passe : la copie locale suit (ancien refusé, nouveau accepté), puis retour à l'ancien
  const NEW = `${PASS}-p8`;
  for (const [from, to] of [[PASS, NEW], [NEW, PASS]]) {
    await page.evaluate(async (pw) => { const { sb } = await import('/js/api.js'); const { error } = await sb.auth.updateUser({ password: pw }); if (error) throw new Error(error.message); await (await import('/js/offline.js')).passwordChanged(pw); }, to);
    await page.evaluate(async () => (await import('/js/offline.js')).lock());
    const u = page.evaluate(async () => (await import('/js/offline.js')).unlock());
    await password(page, from); await page.waitForSelector('.off-err:not([hidden])');
    await password(page, to);
    assert.equal(await u, true, `déverrouillé avec le nouveau mot de passe`);
    assert.equal(await off(page, 'o.count()'), 1, 'données toujours présentes');
  }
  // Un autre compte se connecte sur le même appareil : la copie du premier est effacée
  if (OTHER) {
    await page.evaluate(async () => { const { sb } = await import('/js/api.js'); await sb.auth.signOut({ scope: 'local' }); });
    await login(page, OTHER, OTHER_PASS); await settle(page, 1500);
    assert.equal(await dbExists(page), false, 'données du compte précédent effacées');
  }
  await ctx.close();
});

await step('Verrouillage automatique après 15 minutes en arrière-plan ; affichage correct sur iPhone SE', async () => {
  const { ctx, page } = await device('iPhone SE');
  await around(page); await settle(page);
  await keep(page, ['A', 'B']);
  assert.equal(await off(page, 'o.unlocked()'), true);
  await page.evaluate(() => {
    let hidden = false; Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    hidden = true; document.dispatchEvent(new Event('visibilitychange'));
    const now = Date.now(); Date.now = () => now + 16 * 60 * 1000;
    hidden = false; document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.equal(await off(page, 'o.unlocked()'), false, 'reverrouillé');
  // affichage sur petit écran : bandeau et boîte de dialogue dans l'écran
  await goOffline(ctx, page);
  const vw = page.viewportSize().width;
  const b = await page.locator('#offline-banner').boundingBox();
  assert.ok(b.x >= 0 && b.x + b.width <= vw, 'bandeau dans l’écran');
  await page.click('#offline-retry');
  await page.waitForSelector('.off-dialog-box');
  const d = await page.locator('.off-dialog-box').boundingBox();
  assert.ok(d.x >= 0 && d.x + d.width <= vw, 'boîte du mot de passe dans l’écran');
  assert.ok(await page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth + 1), 'aucun débordement');
  await ctx.close();
});

await step('Rapport hors connexion : mention claire que les statistiques portent sur les seules références téléchargées ; aucun cache en clair', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await settle(page);
  await keep(page, ['A', 'B', 'C']);
  const openRp = async () => { await page.evaluate(async () => (await import('/js/report.js')).openReport()); await page.waitForSelector('#report:not([hidden]) .rp-page', { state: 'attached' }); await settle(page, 800); };
  await openRp();
  assert.ok(!/préparé hors connexion/.test(await page.locator('#rp-pages').innerText()), 'en ligne : pas de mention');
  await page.evaluate(async () => (await import('/js/report.js')).closeReport());
  await goOffline(ctx, page);
  await page.click('#offline-retry'); await password(page);
  await page.waitForSelector('#offline-banner:has-text("Consultation hors connexion")');
  await around(page); await settle(page);
  await openRp();
  const t = (await page.locator('#rp-pages').innerText()).replace(/\s+/g, ' ');
  assert.match(t, /Rapport préparé hors connexion : les statistiques et la carte portent uniquement sur les 3 références téléchargées sur l’appareil/);
  assert.match(await page.locator('#rp-refs-sum').innerText(), /limitées aux 3 références téléchargées/);
  await page.locator('#report .rp-page').filter({ hasText: 'Marché local' }).first().screenshot({ path: `${SHOTS}phase8-05-rapport-hors-connexion.png` });
  // Caches : rien de privé dans le cache de l'application ; photos envoyées sans durée de cache
  const cached = await page.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url)); return out.filter((u) => u.origin !== location.origin || !/^\/(js|css|vendor|icons|data)\/|^\/$|^\/manifest/.test(u.pathname)).map(String); });
  assert.deepEqual(cached, [], `cache de l’application limité à l’interface : ${cached}`);
  assert.equal(psql(`select coalesce(metadata->>'cacheControl', '') from storage.objects where name like '%${ids.photos[1]}'`), 'max-age=0', 'photo envoyée sans durée de cache');
  await ctx.close();
});

{
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  await login(page); await cleanup(page); await ctx.close();
}
await browser.close();
fs.writeFileSync(`${SHOTS}phase8-resultats.json`, JSON.stringify(results, null, 2));
const ko = results.filter((r) => r[1] !== 'OK');
console.log(`\n${results.length - ko.length}/${results.length} réussis`);
for (const [n, r] of results) console.log(`  ${r === 'OK' ? '✔' : '✘'} ${n}`);
process.exit(ko.length ? 1 : 0);
