// Vérifications de clôture de la phase 1 :
//  1. le type de bien repris automatiquement sur une ancienne transaction est signalé « à vérifier » ;
//  2. une vente dont la date est celle de l'acte (compromis inconnu) ne fausse aucun délai ;
//  3. restauration d'une VRAIE sauvegarde v1 : produite à partir d'une base jetable au schéma d'origine
//     (première migration seulement), exactement comme le faisait la version 1 (toutes les colonnes, photos en .jpg),
//     puis restaurée depuis l'écran Réglages.
// Base de test LOCALE uniquement. Données fictives, supprimées à la fin.
// Usage : DB_URL=… MPM_USER=… MPM_PASSWORD=… MPM_OTHER_USER=… MPM_OTHER_PASSWORD=… node tests/phase1-cloture.mjs
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.MPM_URL || 'http://localhost:8080';
const USER = process.env.MPM_USER, PASS = process.env.MPM_PASSWORD;
const DB_URL = process.env.DB_URL;
if (!USER || !PASS || !DB_URL) { console.error('Définissez DB_URL, MPM_USER et MPM_PASSWORD.'); process.exit(1); }
if (!/localhost|127\.0\.0\.1/.test(BASE + DB_URL)) { console.error('Tests réservés à l’environnement local isolé.'); process.exit(1); }
const SHOTS = new URL('./screenshots/', import.meta.url).pathname;
const MIG = new URL('../supabase/migrations/', import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const results = [];
const step = async (name, fn) => {
  process.stdout.write(`• ${name} … `);
  try { await fn(); results.push([name, 'OK']); console.log('OK'); }
  catch (e) { results.push([name, 'ÉCHEC']); console.log('ÉCHEC\n  ', e.message.split('\n').slice(0, 6).join('\n   ')); }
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
const api = (page, p, opts) => page.evaluate(async ([p, o]) => (await import('/js/api.js')).api(p, o), [p, opts]);
const shot = (page, name) => page.screenshot({ path: `${SHOTS}cloture-${name}.png` });
const G = { postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011', position_source: 'icar', is_demo: true };
const txsAt = (page, street, number) => rest(page, `transactions?select=*,units!inner(id,label,property_type,bedrooms,addresses!inner(street,number))&units.addresses.street=eq.${encodeURIComponent(street)}&units.addresses.number=eq.${number}&order=tx_date`);
// Enregistre une référence fictive par l'API de l'application (mêmes contrôles que le formulaire)
const saveRef = (page, a, u, t) => page.evaluate(async ([a, u, t]) => {
  const { api } = await import('/js/api.js');
  return api('/save', { method: 'POST', body: { address: a, unit: u, transaction: t, photos: [] } });
}, [a, u, t]);
const uuid = () => crypto.randomUUID();
async function openRef(page, street) {
  await page.fill('#search-input', 'Gilly');
  await page.waitForSelector('#suggestions .sugg-tag.localite');
  await page.click('#suggestions .sugg:has(.sugg-tag.localite)');
  await page.waitForTimeout(600);
  if (await page.getAttribute('#results', 'data-state') === 'peek') await page.click('#results-head');
  await page.click(`#results-list .ref:has-text("${street}")`);
  await page.waitForSelector('#sheet:not([hidden]) .detail-price');
}

const TEST = [['Rue Pirotia', '69'], ['Rue Pirotia', '72'], ['Rue Pirotia', '7']];
async function cleanup() {
  const { ctx, page } = await device('desktop');
  for (const [st, n] of TEST) {
    for (const t of await txsAt(page, st, n)) await api(page, `/transactions/${t.id}/delete`, { method: 'POST' });
    await rest(page, `addresses?street=eq.${encodeURIComponent(st)}&number=eq.${n}`, { method: 'DELETE' });
  }
  await ctx.close();
}
await cleanup();

// ------------------------------------------------------------------ 1. Type repris : à vérifier
await step('Type de bien repris automatiquement sur une ancienne transaction : signalé « à vérifier », vérification explicite', async () => {
  const { ctx, page } = await device('desktop');
  const a = { ...G, id: uuid(), street: 'Rue Pirotia', number: '69', lat: 50.42651, lng: 4.49853 };
  const u = { id: uuid(), label: null };
  const old = uuid();
  await saveRef(page, a, u, { id: old, kind: 'vente', tx_date: '2012-04-20', price: 131000, property_type: 'maison', is_demo: true });
  await saveRef(page, a, u, { id: uuid(), kind: 'vente', tx_date: '2024-06-03', price: 228000, property_type: 'maison', bedrooms: 3, living_area: 135, is_demo: true });
  // état laissé par la mise à jour sur une ancienne transaction : type repris, le reste inconnu
  await rest(page, `transactions?id=eq.${old}`, { method: 'PATCH', body: JSON.stringify({ features_review: 'inconnue' }) });
  await page.reload(); await page.waitForSelector('#results-list .ref', { state: 'attached' });
  await openRef(page, 'Pirotia 69');
  await page.click('#sheet .hist:not(.current)');
  await page.waitForSelector('#sheet .detail-kicker .tag-todo');
  assert.match(await page.textContent('#sheet .detail-kicker .tag-todo'), /Type à vérifier/);
  assert.match(await page.innerText('#sheet .review-banner'), /type de bien repris automatiquement.*inconnues/s);
  await shot(page, '1-type-a-verifier');
  // filtre « À compléter ou à vérifier »
  const inFilter = await page.evaluate(async (id) => {
    const { store, toComplete } = await import('/js/store.js');
    const t = store.addresses.flatMap((x) => x.units).flatMap((x) => x.transactions).find((x) => x.id === id);
    return t ? toComplete(t).any : null;
  }, old);
  assert.equal(inFilter, true, 'compté dans le filtre');
  // modifier une caractéristique ne vaut PAS vérification : la case reste à cocher
  await page.click('#sheet .review-banner [data-act=edit]');
  await page.waitForSelector('#review-ok');
  assert.match(await page.innerText('.prefill-note'), /type de bien repris automatiquement/);
  await page.fill('[data-path="unit.bedrooms"]', '2');
  assert.equal(await page.isChecked('#review-ok'), false, 'pas de case cochée automatiquement');
  await page.click('#save-btn');
  await page.waitForSelector('#editor', { state: 'hidden' });
  let [t] = await rest(page, `transactions?id=eq.${old}&select=features_review,bedrooms,property_type`);
  assert.deepEqual(t, { features_review: 'inconnue', bedrooms: 2, property_type: 'maison' });
  // vérification explicite
  await page.click('#sheet .review-banner [data-act=edit]');
  await page.check('#review-ok');
  await page.click('#save-btn');
  await page.waitForSelector('#editor', { state: 'hidden' });
  [t] = await rest(page, `transactions?id=eq.${old}&select=features_review`);
  assert.equal(t.features_review, null);
  assert.equal(await page.isVisible('#sheet .detail-kicker .tag-todo'), false);
  await ctx.close();
});

// ------------------------------------------------------------------ 2. Compromis ou acte
await step('Vente encodée avec la date de l’acte (compromis inconnu) : aucun délai faussé', async () => {
  const { ctx, page } = await device('desktop');
  await page.click('#add-btn');
  await page.fill('#addr-search', 'Rue Pirotia 72 Gilly');
  await page.waitForSelector('#addr-sugg .sugg', { timeout: 15000 });
  await page.click('#addr-sugg .sugg');
  await page.waitForSelector('#geo-status.ok', { timeout: 15000 });
  assert.equal(await page.getAttribute('[data-devent=compromis]', 'aria-checked'), 'true', 'compromis par défaut');
  await page.click('[data-ptype=maison]');
  await page.click('[data-devent=acte]');
  assert.match(await page.textContent('[data-field="tx.tx_date"] .field-label'), /Date de l’acte authentique/);
  await page.fill('[data-path="tx.tx_date"]', '14102025');
  await page.fill('[data-path="tx.price"]', '205000');
  await page.click('#fold-com summary');
  await page.fill('[data-path="tx.listed_on"]', '08072025');
  assert.equal(await page.isVisible('[data-path="tx.closing_date"]'), false, 'pas de seconde date d’acte');
  assert.ok(await page.isVisible('#closing-na'));
  const calc = await page.innerText('#calc');
  assert.match(calc, /Mise en vente → acte \(compromis inconnu\)\s*98 jours/);
  assert.doesNotMatch(calc, /Délai de vente \(mise en vente → compromis\)/);
  await shot(page, '2-acte-formulaire');
  await page.click('#save-btn');
  await page.waitForSelector('#sheet:not([hidden]) .timeline', { timeout: 20000 });
  const pills = await page.innerText('#sheet .pills');
  assert.match(pills, /Acte 98 jours après la mise en vente \(compromis inconnu\)/);
  assert.doesNotMatch(pills, /Vendu en/);
  assert.match(await page.innerText('#sheet .detail-sub >> nth=1'), /date de l’acte, compromis inconnu/);
  assert.match(await page.innerText('#sheet .timeline'), /Acte authentique · 205\s000\s€ obtenus[\s\S]*date du compromis inconnue/);
  assert.doesNotMatch(await page.innerText('#sheet .timeline'), /Compromis|jours après le compromis/);
  await shot(page, '2-acte-fiche');
  const [t] = await txsAt(page, 'Rue Pirotia', '72');
  assert.deepEqual([t.tx_date_event, t.closing_date, t.listed_on], ['acte', null, '2025-07-08']);
  await ctx.close();
});

await step('Vente ancienne dont la nature de la date n’est pas précisée : délai non calculé, puis précisé', async () => {
  const { ctx, page } = await device('desktop');
  const [t0] = await txsAt(page, 'Rue Pirotia', '72');
  await rest(page, `transactions?id=eq.${t0.id}`, { method: 'PATCH', body: JSON.stringify({ tx_date_event: null }) });
  await page.reload(); await page.waitForSelector('#results-list .ref', { state: 'attached' });
  await openRef(page, 'Pirotia 72');
  await page.waitForSelector('#sheet .timeline');
  assert.match(await page.innerText('#sheet .timeline'), /compromis ou acte : non précisé/);
  const pillsTxt = (await page.locator('#sheet .pills').count()) ? await page.innerText('#sheet .pills') : '';
  assert.doesNotMatch(pillsTxt, /Vendu en|jours après/);
  await page.click('#sheet .detail-actions [data-act=edit]');
  await page.waitForSelector('[data-devent]');
  assert.match(await page.textContent('[data-field="tx.tx_date"] .field-label'), /Date de la vente/);
  assert.match(await page.innerText('#calc'), /Délai de vente\s*non calculé : compromis ou acte \?/);
  // une date d'acte distincte est saisie : la date de la vente est donc celle du compromis
  await page.fill('[data-path="tx.closing_date"]', '20012026');
  assert.equal(await page.getAttribute('[data-devent=compromis]', 'aria-checked'), 'true');
  assert.match(await page.innerText('#calc'), /Délai de vente \(mise en vente → compromis\)\s*98 jours[\s\S]*Compromis → acte authentique\s*98 jours/);
  await page.click('#save-btn');
  await page.waitForSelector('#editor', { state: 'hidden' });
  await page.waitForSelector('#sheet .pills');
  assert.match(await page.innerText('#sheet .pills'), /Vendu en 98 jours/);
  const [t] = await txsAt(page, 'Rue Pirotia', '72');
  assert.deepEqual([t.tx_date_event, t.closing_date], ['compromis', '2026-01-20']);
  await ctx.close();
});

await step('Smartphone : choix « Compromis / Acte » lisible et utilisable', async () => {
  const { ctx, page } = await device('mobile');
  await page.click('#fab-add');
  await page.waitForSelector('[data-devent=acte]');
  await page.locator('[data-devent=acte]').scrollIntoViewIfNeeded();
  const b = await page.locator('[data-devent=acte]').boundingBox();
  const vw = page.viewportSize().width;
  assert.ok(b.x >= 0 && b.x + b.width <= vw, `bouton dans l’écran (${Math.round(b.x)}+${Math.round(b.width)} / ${vw})`);
  await page.click('[data-devent=acte]');
  assert.match(await page.textContent('[data-field="tx.tx_date"] .field-label'), /Date de l’acte authentique/);
  await shot(page, '3-acte-smartphone');
  await page.click('.editor [data-act=cancel]');
  await ctx.close();
});

await step('Sécurité : un autre compte ne peut pas modifier la nature de la date', async () => {
  if (!process.env.MPM_OTHER_USER) throw new Error('MPM_OTHER_USER requis');
  const own = await device('desktop');
  const [t] = await txsAt(own.page, 'Rue Pirotia', '72');
  const other = await device('desktop', process.env.MPM_OTHER_USER, process.env.MPM_OTHER_PASSWORD);
  const seen = await rest(other.page, `transactions?id=eq.${t.id}&select=id,tx_date_event`);
  assert.deepEqual(seen, [], 'invisible pour l’autre compte');
  const r = await rest(other.page, `transactions?id=eq.${t.id}`, { method: 'PATCH', body: JSON.stringify({ tx_date_event: 'acte', closing_date: null }) });
  assert.deepEqual(r, []);
  const [after] = await txsAt(own.page, 'Rue Pirotia', '72');
  assert.equal(after.tx_date_event, 'compromis');
  await own.ctx.close(); await other.ctx.close();
});

// ------------------------------------------------------------------ 3. Sauvegarde v1 réelle
await step('Restauration d’une ancienne sauvegarde v1 (schéma d’origine, photos) depuis les Réglages', async () => {
  const V1DB = 'mpm_v1_sauvegarde_test';
  const url = DB_URL.replace(/\/[^/?]+(\?|$)/, `/${V1DB}$1`);
  const psql = (u, sql) => execFileSync('psql', [u, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', sql], { encoding: 'utf8' }).trim();
  const photoFile = new URL('../scripts/video-demo/photos/pirotia.jpg', import.meta.url).pathname;
  const bytes = fs.statSync(photoFile).size;
  const ID = { a: 'a1000000-0000-4000-8000-0000000000a1', u1: 'b1000000-0000-4000-8000-0000000000b1', u2: 'b1000000-0000-4000-8000-0000000000b2',
    p: 'e1000000-0000-4000-8000-0000000000e1', t1: 'c1000000-0000-4000-8000-0000000000c1', t2: 'c1000000-0000-4000-8000-0000000000c2', t3: 'c1000000-0000-4000-8000-0000000000c3' };
  let manifest;
  psql(DB_URL, `drop database if exists ${V1DB}`);
  psql(DB_URL, `create database ${V1DB}`);
  try {
    psql(url, `create schema auth; create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      create schema storage;
      create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
      alter table storage.objects enable row level security;
      create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;`);
    // schéma de la version 1 : uniquement la première migration
    const first = fs.readdirSync(MIG).filter((f) => f.endsWith('.sql')).sort()[0];
    execFileSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-q', '-f', MIG + first], { stdio: ['ignore', 'pipe', 'pipe'] });
    const O = '11111111-0000-4000-8000-000000000009';
    psql(url, `insert into auth.users values ('${O}');
      insert into public.addresses (id, owner_id, street, number, postal_code, localite, commune, commune_ins, lat, lng, is_demo)
        values ('${ID.a}', '${O}', 'Rue Pirotia', '7', '6060', 'Gilly', 'Charleroi', '52011', 50.42598, 4.49975, true);
      insert into public.units (id, owner_id, address_id, label, property_type, bedrooms, living_area, land_area, garden, terrace, parking, is_demo) values
        ('${ID.u1}', '${O}', '${ID.a}', null, 'maison', 3, 140, 280, 1, null, 0, true),
        ('${ID.u2}', '${O}', '${ID.a}', 'Bte 1', 'appartement', 1, 55, null, 0, 1, null, true);
      insert into public.photos (id, owner_id, mime, bytes, is_demo) values ('${ID.p}', '${O}', 'image/jpeg', ${bytes}, true);
      insert into public.transactions (id, owner_id, unit_id, kind, tx_date, price, asking_price, rent, charges, condition, peb, notes, photo_id, is_demo) values
        ('${ID.t1}', '${O}', '${ID.u1}', 'vente', '2016-02-12', 160000, 172000, null, null, 'a_rafraichir', 'E', null, null, true),
        ('${ID.t2}', '${O}', '${ID.u1}', 'vente', '2023-09-29', 245000, 259000, null, null, 'renove', 'C', 'Note v1 fictive', '${ID.p}', true),
        ('${ID.t3}', '${O}', '${ID.u2}', 'location', '2019-05-01', null, null, 560, 45, 'bon', 'D', null, null, true);
      update public.transactions set archived_at = '2021-01-04' where id = '${ID.t3}';`);
    // export identique à la version 1 : select * de chaque table, sans owner_id
    const data = {};
    for (const t of ['addresses', 'units', 'photos', 'transactions']) data[t] = JSON.parse(psql(url, `select coalesce(json_agg(to_jsonb(x) - 'owner_id'), '[]') from public.${t} x`));
    manifest = { format: 'mypinmap-sauvegarde', version: 1, created_at: '2026-12-14T09:00:00.000Z',
      counts: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.length])), data };
    assert.equal(Object.hasOwn(data.transactions[0], 'property_type'), false, 'vraie sauvegarde v1 : pas de type sur les transactions');
    assert.equal(Object.hasOwn(data.photos[0], 'transaction_id'), false, 'vraie sauvegarde v1 : pas de galerie');
  } finally { psql(DB_URL, `drop database if exists ${V1DB}`); }

  const { ctx, page } = await device('desktop');
  // fichier .zip au format de la version 1 (même fonction zip que la v1, inchangée depuis) ; photo fournie par le test
  const photoB64 = fs.readFileSync(photoFile).toString('base64');
  const b64 = await page.evaluate(async ([m, name, p64]) => {
    const { zip } = await import('/js/backup.js');
    const photo = Uint8Array.from(atob(p64), (c) => c.charCodeAt(0));
    const blob = zip([{ name: 'mypinmap.json', data: new TextEncoder().encode(JSON.stringify(m, null, 1)) }, { name, data: photo }]);
    const b = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s);
  }, [manifest, `photos/${ID.p}.jpg`, photoB64]);
  const zipPath = path.join(os.tmpdir(), 'mypinmap-sauvegarde-v1.zip');
  fs.writeFileSync(zipPath, Buffer.from(b64, 'base64'));
  const restoreViaSettings = async () => {
    await page.click('#settings-btn');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-act=restore-pick]')]);
    await chooser.setFiles(zipPath);
    await page.waitForSelector('.toast:has-text("Restauration terminée")', { timeout: 60000 });
    await page.keyboard.press('Escape').catch(() => {});
  };
  await restoreViaSettings();
  const check = async () => {
    const txs = await rest(page, `transactions?select=*&id=in.(${ID.t1},${ID.t2},${ID.t3})&order=tx_date`);
    const units = await rest(page, `units?select=*&id=in.(${ID.u1},${ID.u2})&order=label.nullsfirst`);
    const photos = await rest(page, `photos?select=*&id=eq.${ID.p}`);
    const nAddr = (await rest(page, `addresses?select=id&street=eq.Rue%20Pirotia&number=eq.7`)).length;
    return { txs, units, photos, nAddr };
  };
  const r = await check();
  assert.equal(r.nAddr, 1);
  assert.equal(r.txs.length, 3);
  const [t1, t3, t2] = r.txs; // 2016, 2019, 2023
  assert.deepEqual([t1.property_type, t1.bedrooms, t1.living_area, t1.features_review, t1.price, t1.peb], ['maison', null, null, 'inconnue', 160000, 'E'], 'ancienne vente : type repris (à vérifier), le reste inconnu');
  assert.deepEqual([t2.property_type, t2.bedrooms, Number(t2.living_area), Number(t2.land_area), t2.garden, t2.parking, t2.features_review], ['maison', 3, 140, 280, 1, 0, 'reprise'], 'vente la plus récente : caractéristiques du lot, à vérifier');
  assert.deepEqual([t2.notes, t2.photo_id, t2.tx_date_event, t2.tx_date_precision], ['Note v1 fictive', ID.p, null, 'jour'], 'notes, photo principale ; rien d’inventé');
  assert.deepEqual([t3.property_type, t3.rent, t3.charges, t3.archived_at?.slice(0, 10), t3.features_review], ['appartement', 560, 45, '2021-01-04', 'reprise'], 'location archivée conservée');
  for (const t of r.txs) assert.deepEqual([t.listed_on, t.closing_date, t.price_changes], [null, null, []], 'aucune commercialisation inventée');
  assert.equal(r.photos.length, 1);
  assert.deepEqual([r.photos[0].transaction_id, r.photos[0].position, r.photos[0].bytes], [ID.t2, 0, bytes], 'photo rattachée à sa vente (galerie)');
  // la photo elle-même est revenue dans l'espace privé et s'affiche dans la fiche
  const size = await page.evaluate(async (id) => (await (await import('/js/api.js')).photoBlob(id)).size, ID.p);
  assert.equal(size, bytes, 'fichier photo identique');
  await page.reload(); await page.waitForSelector('#results-list .ref', { state: 'attached' });
  await openRef(page, 'Pirotia 7,');
  await page.waitForFunction(() => [...document.querySelectorAll('#sheet img')].some((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 });
  assert.match(await page.innerText('#sheet .review-banner'), /À vérifier/);
  await shot(page, '4-restauration-v1');
  // restaurer une seconde fois ne crée aucun doublon
  await page.click('#sheet-close').catch(() => {});
  await restoreViaSettings();
  const r2 = await check();
  assert.deepEqual([r2.nAddr, r2.txs.length, r2.units.length, r2.photos.length], [1, 3, 2, 1], 'aucun doublon');
  fs.rmSync(zipPath, { force: true });
  await ctx.close();
});

await cleanup();
await browser.close();
console.log('\nRésumé :');
for (const [n, s] of results) console.log(`  ${s === 'OK' ? '✔' : '✘'} ${n}`);
process.exit(results.every(([, s]) => s === 'OK') ? 0 : 1);
