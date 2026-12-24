// Tests de la phase 3 : « Ma vente » ou « Référence du marché », repères distincts, bascule Tout / Mes transactions / Marché,
// prix du marché (jamais mes transactions, jamais un prix d'annonce, nombre de références par chiffre, ventes et
// locations séparées), vue à l'ouverture, prix demandé / obtenu et source, biens similaires, sauvegarde et migration.
// Base de test LOCALE uniquement. Données fictives (marquées démo), supprimées à la fin.
// Usage : DB_URL=… MPM_USER=… MPM_PASSWORD=… node tests/phase3-marche.mjs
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
const MIG = new URL('../supabase/migrations/', import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const results = [];
const step = async (name, fn) => {
  process.stdout.write(`• ${name} … `);
  try { await fn(); results.push([name, 'OK']); console.log('OK'); }
  catch (e) { results.push([name, 'ÉCHEC']); console.log('ÉCHEC\n  ', e.message.split('\n').slice(0, 6).join('\n   ')); }
};
const psql = (sql, url = DB_URL) => execFileSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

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
const api = (page, path, opts) => page.evaluate(async ([p, o]) => (await import('/js/api.js')).api(p, o), [path, opts]);
const shot = (page, name) => page.screenshot({ path: `${SHOTS}phase3-${name}.png` });
const openList = async (page) => {
  const st = await page.getAttribute('#results', 'data-state');
  if (st === 'peek' || st === 'half') await page.evaluate(() => document.querySelector('#results').setAttribute('data-state', 'full'));
  await page.waitForTimeout(350);
};

// ---------- Jeu de données fictif : une rue de test à Gilly (repérée par la note « Phase 3 test »)
const NOTE = 'Phase 3 test : fiche fictive';
const BASE_PT = { lat: 50.4300, lng: 4.4700 };
const SET = [
  // [numéro, origine, type, chambres, surface, prix ou loyer, genre, décalage en m]
  ['1', 'moi', 'maison', 3, 130, 240000, 'vente', 40],
  ['3', 'moi', 'maison', 4, 155, 275000, 'vente', 80],
  ['5', 'moi', 'maison', 3, null, 9000000, 'vente', 120], // ma vente sans surface, prix extrême : jamais dans les prix du marché
  ['7', 'moi', 'appartement', 2, 80, 900, 'location', 160],
  ['9', 'marche', 'maison', 3, 120, 200000, 'vente', 200],
  ['11', 'marche', 'maison', 2, 110, 210000, 'vente', 240],
  ['13', 'marche', 'maison', 5, 220, 400000, 'vente', 280], // hors tolérance : 5 ch., 220 m²
  ['15', 'marche', 'maison', 3, null, 230000, 'vente', 320], // surface inconnue
  ['17', 'marche', 'terrain', null, null, 90000, 'vente', 360],
  ['19', 'marche', 'appartement', 1, 60, 700, 'location', 400],
];
const STREET = 'Rue Fictive de la Phase Trois';
async function cleanup(page) {
  const ids = psql(`select t.id from transactions t join units u on u.id = t.unit_id join addresses a on a.id = u.address_id where a.street = '${STREET}' or t.notes = '${NOTE}'`).split('\n').filter(Boolean);
  for (const id of ids) await api(page, `/transactions/${id}/delete`, { method: 'POST' });
  psql(`delete from addresses where street = '${STREET}'`);
}
async function seed(page) {
  await page.evaluate(async ([SET, STREET, NOTE, P]) => {
    const { api, uuid } = await import('/js/api.js');
    for (const [num, origin, type, beds, area, amount, kind, dm] of SET) {
      const address = { id: uuid(), street: STREET, number: num, postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011',
        lat: P.lat + dm / 111320, lng: P.lng, position_source: 'manuel', is_demo: true };
      const unit = { id: uuid(), label: null, property_type: type, is_demo: true };
      const tx = { id: uuid(), kind, tx_date: '2025-06-1' + (num.length % 9), property_type: type, bedrooms: beds, living_area: area, is_demo: true, notes: NOTE, origin,
        ...(kind === 'vente' ? { price: amount } : { rent: amount }) };
      await api('/save', { method: 'POST', body: { address, unit, transaction: tx } });
    }
  }, [SET, STREET, NOTE, BASE_PT]);
}
// Recherche « autour de » un point précis de la rue de test, rayon 500 m
const aroundTest = (page) => page.evaluate(async (P) => {
  const { store } = await import('/js/store.js');
  store.set({ search: { mode: 'radius', label: 'Rue Fictive de la Phase Trois 1, 6060 Gilly', sub: 'Commune de Charleroi.', lat: P.lat, lng: P.lng, radius: 500 }, kind: 'all', origin: 'all', similar: null,
    filters: { types: [], minBedrooms: null, garden: false, period: null, toCheck: false } });
  (await import('/js/map.js')).getMap().setView([P.lat + 0.0015, P.lng], 17, { animate: false });
}, BASE_PT);
const state = (page) => page.evaluate(async () => {
  const { store, marketStats, originCounts } = await import('/js/store.js');
  return { counts: originCounts(), market: marketStats(), count: document.querySelector('#results-count').textContent };
});

{
  const { ctx, page } = await device('desktop');
  await cleanup(page);
  await ctx.close();
}

// ------------------------------------------------------------------
await step('Migration sur une base jetable : toutes les transactions existantes deviennent « Mes ventes », rien n’est supprimé', async () => {
  const T = 'mpm_phase3_test';
  const url = DB_URL.replace(/\/[^/?]+(\?|$)/, `/${T}$1`);
  psql(`drop database if exists ${T}`); psql(`create database ${T}`);
  try {
    psql(`create schema auth; create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create schema storage;
      create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb, created_at timestamptz, updated_at timestamptz);
      alter table storage.objects enable row level security;
      create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;
      grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;`, url);
    const files = fs.readdirSync(MIG).filter((f) => f.endsWith('.sql')).sort();
    for (const f of files.filter((f) => f < '20261226')) execFileSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-q', '-f', MIG + f], { stdio: ['ignore', 'pipe', 'pipe'] });
    psql(`insert into auth.users values ('00000000-0000-0000-0000-0000000000a1');
      insert into public.addresses (id, owner_id, street, postal_code, localite, commune, lat, lng) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'Rue Test', '6060', 'Gilly', 'Charleroi', 50.43, 4.47);
      insert into public.units (id, owner_id, address_id, property_type) values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'maison');
      insert into public.transactions (id, owner_id, unit_id, kind, tx_date, price, property_type) values
        ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1', 'vente', '2020-01-01', 150000, 'maison'),
        ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1', 'vente', '2024-05-01', 210000, 'maison');`, url);

    const sig = "select md5(string_agg((row_to_json(t)::jsonb - 'origin' - 'updated_at')::text, '|' order by id)) from public.transactions t";
    const before = psql(sig, url);
    execFileSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-q', '-f', MIG + '20261226000000_phase3_origine.sql'], { stdio: ['ignore', 'pipe', 'pipe'] });
    assert.equal(psql("select string_agg(origin, ',' order by id) from public.transactions", url), 'moi,moi', 'existantes = Mes ventes');
    assert.equal(psql(sig, url), before, 'aucune autre donnée modifiée');
    assert.equal(psql('select count(*) from public.transactions', url), '2', 'rien de supprimé');
    // enregistrement : « marché » pris en compte ; une modification qui ne précise pas l'origine ne la change pas
    const call = (tx) => psql(`set test.uid = '00000000-0000-0000-0000-0000000000a1'; select public.save_reference(
      '{"id":"00000000-0000-0000-0000-0000000000b1","street":"Rue Test","postal_code":"6060","localite":"Gilly","commune":"Charleroi","lat":50.43,"lng":4.47}',
      '{"id":"00000000-0000-0000-0000-0000000000c1"}', '${JSON.stringify(tx)}'::jsonb)`, url);
    const tx = { id: '00000000-0000-0000-0000-0000000000d2', kind: 'vente', tx_date: '2024-05-01', price: 210000, property_type: 'maison' };
    call({ ...tx, origin: 'marche' });
    assert.equal(psql("select origin from public.transactions where id = '00000000-0000-0000-0000-0000000000d2'", url), 'marche');
    call(tx);
    assert.equal(psql("select origin from public.transactions where id = '00000000-0000-0000-0000-0000000000d2'", url), 'marche', 'origine conservée');
    call({ ...tx, origin: 'moi' });
    assert.equal(psql("select origin from public.transactions where id = '00000000-0000-0000-0000-0000000000d2'", url), 'moi');
    assert.throws(() => psql("update public.transactions set origin = 'autre'", url), /check/i, 'valeur inconnue refusée');
    // Ajustements : prix demandé / obtenu et source. Les données existantes ne changent pas.
    const sig2 = "select md5(string_agg((row_to_json(t)::jsonb - 'source' - 'updated_at')::text, '|' order by id)) from public.transactions t";
    const before2 = psql(sig2, url);
    execFileSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-q', '-f', MIG + '20261227000000_phase3_prix_source.sql'], { stdio: ['ignore', 'pipe', 'pipe'] });
    assert.equal(psql(sig2, url), before2, 'ajustements : aucune donnée modifiée');
    assert.equal(psql('select count(*) from public.transactions where source is null', url), '2');
    // marché : prix demandé seul admis, avec sa source ; ma vente : prix obtenu toujours obligatoire
    call({ ...tx, origin: 'marche', price: null, asking_price: 225000, source: 'Annonce' });
    assert.equal(psql("select coalesce(price::text, 'null') || '/' || asking_price || '/' || source from public.transactions where id = '00000000-0000-0000-0000-0000000000d2'", url), 'null/225000/Annonce');
    call({ ...tx, origin: 'marche' });
    assert.equal(psql("select source from public.transactions where id = '00000000-0000-0000-0000-0000000000d2'", url), 'Annonce', 'source conservée si non précisée');
    assert.throws(() => call({ ...tx, origin: 'moi', price: null, asking_price: 225000 }), /prix réellement obtenu/, 'ma vente sans prix obtenu : refusée');
    assert.throws(() => call({ ...tx, origin: 'marche', price: null, asking_price: null }), /prix réellement obtenu ou, à défaut, le prix demandé/, 'marché sans aucun prix : refusé');
    assert.throws(() => psql("update public.transactions set price = null, asking_price = 100000, origin = 'moi' where id = '00000000-0000-0000-0000-0000000000d1'", url), /check/i, 'contrainte : ma vente garde un prix obtenu');
  } finally { psql(`drop database if exists ${T}`); }
});

await step('Encodage rapide : interrupteur « Référence du marché » enregistré ; fiche existante modifiable vers « Ma vente »', async () => {
  const { ctx, page } = await device('desktop');
  await seed(page);
  await page.click('#add-btn');
  assert.equal(await page.getAttribute('[data-origin=moi]', 'aria-checked'), 'true', 'par défaut : ma vente');
  await page.click('[data-origin=marche]');
  await shot(page, '1-encodage-marche');
  await page.fill('#addr-search', 'Rue Pirotia 71 Gilly');
  await page.waitForSelector('#addr-sugg .sugg', { timeout: 15000 });
  await page.click('#addr-sugg .sugg');
  await page.waitForSelector('#geo-status.ok', { timeout: 15000 });
  await page.click('[data-ptype=maison]');
  await page.fill('[data-path="tx.tx_date"]', '12032024');
  await page.fill('[data-path="tx.price"]', '199000');
  await page.evaluate((n) => { const el = document.querySelector('[data-path="tx.notes"]'); if (el) { el.value = n; el.dispatchEvent(new Event('input', { bubbles: true })); } }, NOTE);
  await page.click('#save-btn');
  await page.waitForSelector('.toast.ok', { timeout: 20000 });
  await page.waitForSelector('#sheet:not([hidden]) .detail-price');
  assert.ok(await page.isVisible('#sheet .detail-kicker .tag-market'), 'fiche : « Référence du marché »');
  const id = psql("select t.id from transactions t join units u on u.id = t.unit_id join addresses a on a.id = u.address_id where a.street = 'Rue Pirotia' and a.number = '71' order by t.created_at desc limit 1");
  assert.equal(psql(`select origin from transactions where id = '${id}'`), 'marche');
  psql(`update transactions set notes = '${NOTE}', is_demo = true where id = '${id}'`);
  // modification : formulaire complet, retour à « Ma vente »
  const unitId = psql(`select unit_id from transactions where id = '${id}'`);
  await page.evaluate(async ([unitId, txId]) => (await import('/js/editor.js')).openEditor('edit', { unitId, txId }), [unitId, id]);
  await page.waitForSelector('#card-tx [data-origin=marche][aria-checked=true]');
  await page.click('#card-tx [data-origin=moi]');
  await page.click('#save-btn');
  await page.waitForSelector('.toast.ok', { timeout: 20000 });
  assert.equal(psql(`select origin from transactions where id = '${id}'`), 'moi');
  await ctx.close();
});

await step('Carte et liste : mes ventes en couleur, références du marché en gris avec la mention « Marché »', async () => {
  const { ctx, page } = await device('desktop');
  await aroundTest(page);
  await page.waitForTimeout(1200);
  const pins = await page.evaluate(() => [...document.querySelectorAll('.leaflet-marker-icon.pin-icon')].map((m) => [m.getAttribute('title'), m.querySelector('.pin').classList.contains('pin-market'), Number(getComputedStyle(m).zIndex)]));
  const pin = (n) => pins.find(([t]) => t === `${STREET} ${n}`);
  assert.ok(pin('1') && !pin('1')[1], 'ma vente : repère en couleur');
  assert.ok(pin('9') && pin('9')[1], 'référence du marché : repère gris');
  assert.ok(pin('9')[2] < pin('1')[2], 'mes repères passent devant');
  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.pin-market .pin-label')).backgroundColor);
  assert.equal(bg, 'rgb(255, 255, 255)');
  assert.ok(await page.isVisible(`#results-list .ref.ref-market:has-text("${STREET} 9") .tag-market`));
  assert.equal(await page.locator(`#results-list .ref:has-text("${STREET} 1,") .tag-market`).count(), 0);
  await shot(page, '2-carte-liste');
  await ctx.close();
});

await step('Bascule « Tout · Mes transactions · Marché » : nombres exacts, carte et liste filtrées', async () => {
  const { ctx, page } = await device('desktop');
  await aroundTest(page);
  await page.waitForTimeout(800);
  const s0 = await state(page);
  const seg = await page.textContent('.origin-seg');
  assert.match(seg, new RegExp(`Tout · ${s0.counts.all}.*Mes transactions · ${s0.counts.moi}.*Marché · ${s0.counts.marche}`));
  assert.equal(s0.counts.all, s0.counts.moi + s0.counts.marche);
  assert.ok(s0.counts.moi >= 4 && s0.counts.marche >= 6);
  await page.click('[data-origin-view=moi]'); await page.waitForTimeout(500);
  assert.equal(await page.locator('#results-list .ref-market').count(), 0, 'liste : aucune référence du marché');
  assert.equal(await page.locator('.pin-market').count(), 0, 'carte : aucun repère gris');
  assert.equal(await page.locator('#market-card').count(), 0, 'prix du marché masqués en « Mes transactions »');
  await shot(page, '3-mes-ventes');
  await page.click('[data-origin-view=marche]'); await page.waitForTimeout(500);
  assert.equal(await page.locator('#results-list .ref:not(.ref-market)').count(), 0, 'que le marché');
  // l'état survit au rechargement de la page (même session)
  await page.reload(); await page.waitForSelector('.origin-seg');
  assert.equal(await page.getAttribute('[data-origin-view=marche]', 'aria-checked'), 'true');
  await page.click('[data-origin-view=all]');
  await ctx.close();
});

await step('Prix du marché : 3 chiffres, sur les seules références du marché (mes ventes jamais comptées)', async () => {
  const { ctx, page } = await device('desktop');
  await aroundTest(page);
  await page.click('#kind-seg [data-kind=vente]'); await page.waitForTimeout(600);
  const { market: blocks } = await state(page);
  assert.equal(blocks.length, 1, '« Ventes » : un seul bloc, les ventes'); const M = blocks[0]; assert.equal(M.kind, 'vente');
  // ventes du marché dans le rayon : 200 000, 210 000, 400 000, 230 000, 90 000 (+ éventuelles fiches de démo voisines)
  const exp = JSON.parse(await page.evaluate(async () => {
    const { store, computeResults } = await import('/js/store.js');
    const r = computeResults({ ...store.state, kind: 'vente' }, { origin: 'marche' }).map((x) => x.tx);
    return JSON.stringify(r.map((t) => [t.price, t.living_area, t.property_type, t.origin]));
  }));
  assert.ok(exp.every(([, , , o]) => o === 'marche'));
  assert.ok(!exp.some(([p]) => p === 9000000), 'ma vente à 9 000 000 € exclue');
  const prices = exp.map(([p]) => Number(p)).sort((a, b) => a - b);
  const med = prices.length % 2 ? prices[prices.length >> 1] : (prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2;
  assert.equal(M.n, prices.length); assert.equal(M.med, med);
  const per = exp.filter(([, a, t]) => a > 0 && !['terrain', 'garage'].includes(t)).map(([p, a]) => p / a).sort((a, b) => a - b);
  assert.equal(M.nm2, per.length, 'm² : seulement avec surface, jamais un terrain');
  const card = await page.textContent('#market-card');
  assert.match(card, /Références\s*\d+/); assert.match(card, /Prix médian/); assert.match(card, /Médian au m²/); assert.match(card, /hors mes transactions/);
  assert.equal(await page.locator('#market-card .kpi').count(), 3, 'trois chiffres, rien de plus');
  await shot(page, '4-prix-marche');
  // Locations : loyer médian
  await page.click('#kind-seg [data-kind=location]'); await page.waitForTimeout(500);
  assert.match(await page.textContent('#market-card'), /Loyer médian HC\s*700/);
  await ctx.close();
});

await step('Biens similaires : même type, ±1 chambre, surface ±25 %, ventes seulement, surface inconnue exclue', async () => {
  const { ctx, page } = await device('desktop');
  await aroundTest(page);
  await page.waitForTimeout(600);
  await page.click('[data-mk=sim]');
  await page.click('#sim-panel [data-t=maison]');
  // 3 chambres (valeur proposée), 130 m²
  assert.equal((await page.textContent('#sim-beds')).trim(), '3');
  await page.fill('#sim-area', '130');
  assert.match(await page.textContent('.sim-range'), /2 à 4 chambres · 98 à 163 m²/);
  await shot(page, '5-similaires-panneau');
  await page.click('#sim-panel [data-go]'); await page.waitForTimeout(800);
  const mine = (n) => page.locator(`#results-list .ref:has-text("${STREET} ${n},")`).count();
  assert.equal(await mine('1'), 1, '3 ch. 130 m² : retenu');
  assert.equal(await mine('3'), 1, '4 ch. 155 m² : retenu');
  assert.equal(await mine('5'), 0, 'ma vente sans surface : exclue');
  assert.equal(await mine('7'), 0, 'location : exclue');
  assert.equal(await mine('9'), 1, 'marché 3 ch. 120 m² : retenu');
  assert.equal(await mine('11'), 1, 'marché 2 ch. 110 m² : retenu');
  assert.equal(await mine('13'), 0, '5 ch. 220 m² : hors tolérance');
  assert.equal(await mine('15'), 0, 'surface inconnue : exclue');
  assert.equal(await mine('17'), 0, 'terrain : exclu');
  assert.equal(await page.getAttribute('#kind-seg [data-kind=vente]', 'aria-checked'), 'true');
  assert.match(await page.textContent('#sim-banner'), /Maison · 3 ch\. · 130 m²/);
  assert.match(await page.textContent('#market-card'), /biens similaires/);
  const { market: [M] } = await state(page);
  assert.ok(M.n >= 2 && M.kind === 'vente');
  await shot(page, '6-similaires-resultat');
  // Mes ventes similaires d'abord
  await page.click('[data-origin-view=moi]'); await page.waitForTimeout(400);
  assert.equal(await page.locator('#results-list .ref-market').count(), 0);
  // sans surface : la surface inconnue n'exclut plus
  await page.click('[data-mk=sim-edit]'); await page.fill('#sim-area', ''); await page.click('#sim-panel [data-go]'); await page.waitForTimeout(500);
  assert.equal(await mine('5'), 1, 'sans surface indiquée : ma vente sans surface revient');
  // Retirer
  await page.click('[data-mk=sim-off]'); await page.waitForTimeout(400);
  assert.equal(await page.locator('#sim-banner').count(), 0);
  // « Locations » retire les biens similaires
  await page.click('[data-mk=sim]'); await page.click('#sim-panel [data-go]'); await page.waitForTimeout(300);
  await page.click('#kind-seg [data-kind=location]'); await page.waitForTimeout(400);
  assert.equal(await page.locator('#sim-banner').count(), 0, 'les similaires ne portent que sur les ventes');
  await page.click('[data-origin-view=all]');
  await ctx.close();
});

await step('Sauvegarde .zip : l’origine est sauvegardée et restaurée ; une ancienne sauvegarde sans origine revient en « Mes ventes »', async () => {
  const { ctx, page } = await device('desktop');
  const r = await page.evaluate(async (STREET) => {
    const { createBackup, restoreBackup, unzip, zip } = await import('/js/backup.js');
    const { api } = await import('/js/api.js');
    const { blob } = await createBackup();
    const files = await unzip(await blob.arrayBuffer());
    const m = JSON.parse(new TextDecoder().decode(files.get('mypinmap.json')));
    const addr = new Map(m.data.addresses.map((a) => [a.id, a]));
    const unitAddr = new Map(m.data.units.map((u) => [u.id, addr.get(u.address_id)]));
    const mine = m.data.transactions.filter((t) => unitAddr.get(t.unit_id)?.street === STREET);
    const out = { saved: mine.map((t) => [unitAddr.get(t.unit_id).number, t.origin]).sort((a, b) => a[0] - b[0]) };
    for (const t of mine) await api(`/transactions/${t.id}/delete`, { method: 'POST' });
    await restoreBackup(new File([blob], 'v3.zip'));
    const back = await api('/references');
    out.back = back.addresses.filter((a) => a.street === STREET).flatMap((a) => a.units.flatMap((u) => u.transactions.map((t) => [a.number, t.origin]))).sort((a, b) => a[0] - b[0]);
    // ancienne sauvegarde (avant la phase 3) : colonne absente
    const old = { ...m, data: { ...m.data, transactions: mine.map(({ origin, ...t }) => t) } };
    for (const t of mine) await api(`/transactions/${t.id}/delete`, { method: 'POST' });
    await restoreBackup(new File([zip([{ name: 'mypinmap.json', data: new TextEncoder().encode(JSON.stringify(old)) }])], 'ancienne.zip'));
    const back2 = await api('/references');
    out.old = [...new Set(back2.addresses.filter((a) => a.street === STREET).flatMap((a) => a.units.flatMap((u) => u.transactions.map((t) => t.origin))))];
    for (const t of mine) await api(`/transactions/${t.id}/delete`, { method: 'POST' });
    await restoreBackup(new File([blob], 'v3.zip'));
    return out;
  }, STREET);
  assert.equal(r.saved.length, 10);
  assert.deepEqual(r.saved.filter(([, o]) => o === 'marche').map(([n]) => n), ['9', '11', '13', '15', '17', '19']);
  assert.deepEqual(r.back, r.saved, 'restauration à l’identique');
  assert.deepEqual(r.old, ['moi'], 'ancienne sauvegarde : Mes ventes');
  await ctx.close();
});

await step('Sauvegarde automatique (outil de la phase 2) : la nouvelle colonne est lue avec toutes les autres', async () => {
  const src = fs.readFileSync(new URL('../backup/mpm-sauvegarde.mjs', import.meta.url), 'utf8');
  assert.match(src, /\$\{t\}\?select=\*/, 'export de toutes les colonnes');
  // le rôle lecture seule de la sauvegarde voit la colonne
  assert.equal(psql("select has_column_privilege('mpm_backup', 'public.transactions', 'origin', 'select')"), 't');
  assert.equal(psql("select has_column_privilege('mpm_backup', 'public.transactions', 'source', 'select')"), 't');
  // l'écriture reste refusée à ce rôle
  assert.equal(psql("select has_table_privilege('mpm_backup', 'public.transactions', 'update')"), 'f');
});

await step('Sécurité : un autre compte ne voit pas les références du marché ; les règles d’accès sont inchangées', async () => {
  assert.equal(psql("select count(*) from pg_policies where tablename = 'transactions'") !== '0', true);
  assert.equal(psql("select relrowsecurity from pg_class where oid = 'public.transactions'::regclass"), 't');
  if (process.env.MPM_OTHER_USER) {
    const ctx = await browser.newContext(); const page = await ctx.newPage();
    await page.goto(BASE);
    const n = await page.evaluate(async ([u, p, STREET]) => {
      const { default: cfg } = await import('/js/config.js');
      const t = await (await fetch(`${cfg.supabaseUrl}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: cfg.supabaseKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: u, password: p }) })).json();
      const r = await fetch(`${cfg.supabaseUrl}/rest/v1/transactions?select=id&origin=eq.marche`, { headers: { apikey: cfg.supabaseKey, Authorization: `Bearer ${t.access_token}` } });
      return (await r.json()).length;
    }, [process.env.MPM_OTHER_USER, process.env.MPM_OTHER_PASSWORD, STREET]);
    assert.equal(n, 0);
    await ctx.close();
  }
});

await step('Smartphone : bascule, prix du marché et biens similaires utilisables au doigt', async () => {
  const { ctx, page } = await device('mobile');
  await aroundTest(page);
  await openList(page);
  await page.tap('[data-origin-view=moi]'); await page.waitForTimeout(400);
  assert.equal(await page.locator('#results-list .ref-market').count(), 0);
  await page.tap('[data-origin-view=all]'); await page.waitForTimeout(400);
  assert.ok(await page.isVisible('#market-card'));
  const box = await page.locator('#market-card').boundingBox();
  assert.ok(box.width <= 390 && box.x >= 0, 'prix du marché dans l’écran');
  await shot(page, '7-smartphone-liste');
  await page.tap('[data-mk=sim]');
  const pb = await page.locator('#sim-panel').boundingBox();
  assert.ok(pb.x >= 0 && pb.x + pb.width <= 390 && pb.y >= 0 && pb.y + pb.height <= 844, 'panneau entier à l’écran');
  await page.tap('#sim-panel [data-b="1"]');
  assert.equal((await page.textContent('#sim-beds')).trim(), '4');
  await page.tap('#sim-panel [data-b="-1"]');
  await page.fill('#sim-area', '130');
  await shot(page, '8-smartphone-similaires');
  await page.tap('#sim-panel [data-go]'); await page.waitForTimeout(600);
  assert.match(await page.textContent('#results-count'), /ventes? à moins de 500 m/);
  await page.tap('#results-list .ref >> nth=0');
  await page.waitForSelector('#sheet:not([hidden]) .detail-price');
  await shot(page, '9-smartphone-fiche');
  await page.evaluate(async () => (await import('/js/store.js')).store.set({ similar: null }));
  await ctx.close();
});

await step('Vue à l’ouverture : « Mes transactions » par défaut, réglable (Tout, Mes transactions, Marché)', async () => {
  const { ctx, page } = await device('desktop');
  assert.equal(await page.getAttribute('[data-origin-view=moi]', 'aria-checked'), 'true', 'par défaut : Mes transactions');
  assert.equal(await page.locator('#results-list .ref-market').count(), 0, 'aucune référence du marché affichée');
  await page.click('#settings-btn'); await page.waitForSelector('.default-view');
  assert.equal(await page.getAttribute('[data-default-view=moi]', 'aria-checked'), 'true');
  await page.click('[data-default-view=all]');
  await page.locator('.default-view').scrollIntoViewIfNeeded(); await shot(page, '10-reglage-vue');
  // nouvel onglet (nouvelle ouverture) : la vue choisie s'applique
  const p2 = await ctx.newPage(); await p2.goto(BASE); await p2.waitForSelector('.origin-seg');
  assert.equal(await p2.getAttribute('[data-origin-view=all]', 'aria-checked'), 'true', 'ouverture en « Tout »');
  await p2.evaluate(async () => (await import('/js/store.js')).setDefaultOrigin('marche'));
  const p3 = await ctx.newPage(); await p3.goto(BASE); await p3.waitForSelector('.origin-seg');
  assert.equal(await p3.getAttribute('[data-origin-view=marche]', 'aria-checked'), 'true', 'ouverture en « Marché »');
  assert.equal(await p3.locator('#results-list .ref:not(.ref-market)').count(), 0);
  await p3.evaluate(async () => (await import('/js/store.js')).setDefaultOrigin('moi'));
  const p4 = await ctx.newPage(); await p4.goto(BASE); await p4.waitForSelector('.origin-seg');
  assert.equal(await p4.getAttribute('[data-origin-view=moi]', 'aria-checked'), 'true');
  await ctx.close();
});

await step('Référence du marché : prix demandé et prix obtenu distingués, source ; un prix d’annonce n’entre jamais dans les prix du marché', async () => {
  const { ctx, page } = await device('desktop');
  await aroundTest(page);
  await page.waitForTimeout(600);
  const before = (await state(page)).market;
  const bv = before.find((b) => b.kind === 'vente'), bl = before.find((b) => b.kind === 'location');
  // encodage rapide d'une annonce : prix demandé seul, source
  await page.click('#add-btn');
  await page.click('[data-origin=marche]');
  assert.ok(await page.isVisible('[data-path="tx.asking_price"]'), 'prix demandé dans l’essentiel');
  assert.match(await page.textContent('[data-field="tx.price"] .field-label'), /réellement obtenu, si connu/);
  await page.fill('#addr-search', 'Rue Pirotia 75 Gilly');
  await page.waitForSelector('#addr-sugg .sugg', { timeout: 15000 });
  await page.click('#addr-sugg .sugg');
  await page.waitForSelector('#geo-status.ok', { timeout: 15000 });
  await page.click('[data-ptype=maison]');
  await page.fill('[data-path="tx.tx_date"]', '02062025');
  await page.fill('[data-path="unit.living_area"]', '128');
  await page.fill('[data-path="tx.source"]', 'Annonce en ligne (test)');
  // aucun montant : refusé avec un message clair
  await page.click('#save-btn');
  await page.waitForSelector('[data-error="tx.price"]:not([hidden])');
  assert.match(await page.textContent('[data-error="tx.price"]'), /prix réellement obtenu ou, à défaut, le prix demandé/);
  await page.fill('[data-path="tx.asking_price"]', '239000');
  await shot(page, '11-encodage-annonce');
  await page.click('#save-btn');
  await page.waitForSelector('.toast.ok', { timeout: 20000 });
  await page.waitForSelector('#sheet:not([hidden]) .detail-price');
  const sub = await page.textContent('#sheet .detail-sub');
  assert.match(sub, /Prix demandé \(annonce\)/); assert.match(sub, /Prix réellement obtenu : inconnu/); assert.match(sub, /Source : Annonce en ligne \(test\)/);
  assert.match(await page.textContent('#sheet .detail-price'), /239\s?000/);
  await shot(page, '12-fiche-annonce');
  const id = psql("select t.id from transactions t join units u on u.id = t.unit_id join addresses a on a.id = u.address_id where a.street = 'Rue Pirotia' and a.number = '75' order by t.created_at desc limit 1");
  assert.equal(psql(`select coalesce(price::text, 'inconnu') || '/' || asking_price || '/' || source || '/' || origin from transactions where id = '${id}'`), 'inconnu/239000/Annonce en ligne (test)/marche');
  psql(`update transactions set notes = '${NOTE}', is_demo = true where id = '${id}'`);
  // une location du marché connue par son annonce, sur la rue de test
  await page.evaluate(async ([STREET, NOTE, P]) => {
    const { api, uuid } = await import('/js/api.js');
    await api('/save', { method: 'POST', body: { address: { id: uuid(), street: STREET, number: '23', postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011', lat: P.lat + 0.0005, lng: P.lng, position_source: 'manuel', is_demo: true },
      unit: { id: uuid(), label: null, property_type: 'appartement', is_demo: true },
      transaction: { id: uuid(), kind: 'location', tx_date: '2025-07-01', asking_rent: 5000, property_type: 'appartement', living_area: 70, origin: 'marche', source: 'Annonce', is_demo: true, notes: NOTE } } });
  }, [STREET, NOTE, BASE_PT]);
  await page.reload(); await page.waitForSelector('.origin-seg');
  await aroundTest(page);
  await page.waitForTimeout(800);
  // liste : le prix d'annonce est marqué « demandé · obtenu inconnu »
  const card = page.locator(`#results-list .ref:has-text("${STREET} 23,")`);
  assert.match(await card.textContent(), /demandé · obtenu inconnu/);
  // statistiques : les annonces sont comptées comme références mais jamais dans les médianes
  const after = (await state(page)).market;
  const av = after.find((b) => b.kind === 'vente'), al = after.find((b) => b.kind === 'location');
  assert.equal(al.n, bl.n + 1, 'location annoncée : une référence de plus');
  assert.equal(al.nObt, bl.nObt, '… mais pas dans le loyer médian');
  assert.equal(al.med, bl.med, 'loyer médian inchangé (l’annonce à 5 000 € n’y entre pas)');
  assert.equal(al.askOnly, bl.askOnly + 1);
  assert.match(await page.textContent('#market-card [data-kind=location]'), /1 annonce sans loyer obtenu : non comptée/);
  if (av.n > bv.n) assert.equal(av.med, bv.med, 'prix médian inchangé');
  // ma vente : le prix obtenu reste obligatoire
  await page.click('#add-btn');
  assert.equal(await page.locator('[data-path="tx.source"]').count(), 0, 'pas de source pour ma vente');
  assert.match(await page.textContent('[data-field="tx.price"] .field-label'), /^Prix réellement obtenu$/);
  await ctx.close();
  const tid = psql(`select t.id from transactions t join units u on u.id = t.unit_id join addresses a on a.id = u.address_id where a.street = '${STREET}' and a.number = '23'`);
  const { ctx: c2, page: p2 } = await device('desktop');
  await api(p2, `/transactions/${tid}/delete`, { method: 'POST' });
  await c2.close();
  psql(`delete from addresses where street = '${STREET}' and number = '23'`);
});

await step('Prix du marché : nombre de références utilisées sous chaque chiffre, ventes et locations strictement séparées', async () => {
  const { ctx, page } = await device('desktop');
  await aroundTest(page);
  await page.waitForTimeout(700);
  const blocks = (await state(page)).market;
  assert.deepEqual(blocks.map((b) => b.kind), ['vente', 'location'], '« Tout » : un bloc ventes, un bloc locations');
  const exp = JSON.parse(await page.evaluate(async () => {
    const { store, computeResults } = await import('/js/store.js');
    const r = computeResults({ ...store.state, kind: 'all' }, { origin: 'marche' });
    const by = (k) => r.map((x) => x.txs.filter((t) => t.kind === k)[0]).filter(Boolean);
    return JSON.stringify({ v: by('vente').map((t) => [t.price, t.living_area, t.property_type]), l: by('location').map((t) => [t.rent, t.living_area, t.property_type]) });
  }));
  const V = blocks[0], L = blocks[1];
  assert.equal(V.n, exp.v.length); assert.equal(L.n, exp.l.length);
  assert.equal(V.nObt, exp.v.filter(([p]) => p > 0).length);
  assert.ok(exp.l.every(([r]) => r < 10000), 'aucun prix de vente dans les locations');
  assert.ok(L.med < 10000 && V.med > 10000, 'loyers et prix jamais mélangés');
  const html = await page.textContent('#market-card');
  assert.match(html, new RegExp(`Prix médian\\s*[\\d\\s  ]+€\\s*sur ${V.nObt} ventes?`));
  assert.match(html, new RegExp(`Médian au m²\\s*[\\d\\s  ]+€/m²\\s*sur ${V.nm2} ventes? avec surface`));
  assert.match(html, new RegExp(`Loyer médian HC\\s*[\\d\\s  ]+€\\s*sur ${L.nObt} locations?`));
  assert.match(html, /Seuls les prix réellement obtenus sont comptés/);
  assert.equal(await page.locator('#market-card .market-block').count(), 2);
  await shot(page, '13-prix-marche-tout');
  // « Ventes » : seulement le bloc ventes ; « Locations » : seulement le bloc locations
  await page.click('#kind-seg [data-kind=vente]'); await page.waitForTimeout(400);
  assert.deepEqual(await page.locator('#market-card .market-block').evaluateAll((e) => e.map((x) => x.dataset.kind)), ['vente']);
  await page.click('#kind-seg [data-kind=location]'); await page.waitForTimeout(400);
  assert.deepEqual(await page.locator('#market-card .market-block').evaluateAll((e) => e.map((x) => x.dataset.kind)), ['location']);
  await ctx.close();
});

await step('Sans aucune référence du marché, l’écran reste exactement celui d’aujourd’hui', async () => {
  const { ctx, page } = await device('desktop');
  const ids = psql("select string_agg(id::text, ',') from transactions where origin = 'marche'");
  // une annonce du marché sans prix obtenu ne peut pas devenir « ma vente » telle quelle : prix provisoire le temps du test
  const askV = psql("select string_agg(id::text, ',') from transactions where origin = 'marche' and kind = 'vente' and price is null");
  const askL = psql("select string_agg(id::text, ',') from transactions where origin = 'marche' and kind = 'location' and rent is null");
  psql("update transactions set origin = 'moi', price = case when kind = 'vente' then coalesce(price, asking_price) end, rent = case when kind = 'location' then coalesce(rent, asking_rent) end where origin = 'marche'");
  try {
    await page.reload(); await page.waitForSelector('#results-list .ref', { state: 'attached' });
    assert.equal(await page.locator('.origin-seg').count(), 0, 'pas de bascule');
    assert.equal(await page.locator('#market-card').count(), 0, 'pas de prix du marché');
    assert.equal(await page.locator('.pin-market').count(), 0);
  } finally {
    const inList = (x) => `('${x.split(',').join("','")}')`;
    if (ids) psql(`update transactions set origin = 'marche' where id in ${inList(ids)}`);
    if (askV) psql(`update transactions set price = null where id in ${inList(askV)}`);
    if (askL) psql(`update transactions set rent = null where id in ${inList(askL)}`);
  }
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
fs.writeFileSync(`${SHOTS}phase3-resultats.json`, JSON.stringify(results, null, 1));
process.exit(results.every(([, s]) => s === 'OK') ? 0 : 1);
