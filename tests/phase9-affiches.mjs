// Tests de l'espace « Affiches publicitaires ».
// Base de test LOCALE uniquement. Données fictives (marquées « Démo » ou rues « Fictive Test »), supprimées à la fin.
// Le service d'adresses ICAR est simulé (réponses fictives) : le test ne dépend pas d'un service extérieur.
// Usage : DB_URL=… MPM_USER=… MPM_PASSWORD=… [MPM_OTHER_USER=… MPM_OTHER_PASSWORD=…] node tests/phase9-affiches.mjs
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
const PHOTO = new URL('../public/icons/icon-512.png', import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const results = [];
const step = async (name, fn) => {
  process.stdout.write(`• ${name} … `);
  try { await fn(); results.push([name, 'OK']); console.log('OK'); }
  catch (e) { results.push([name, 'ÉCHEC']); console.log('ÉCHEC\n  ', e.message.split('\n').slice(0, 8).join('\n   ')); }
};
const psql = (sql) => execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const psqlErr = (sql) => { try { psql(sql); return null; } catch (e) { return String(e.stderr || e.message); } };
const settle = (page, ms = 500) => page.waitForTimeout(ms);
const shot = (page, name) => page.screenshot({ path: `${SHOTS}phase9-${name}.png` });

// ---------- Service d'adresses simulé (adresses fictives)
const FAKE = {
  'rue fictive test': { name: '5 Rue Fictive Test 6060 Gilly', lat: 50.4301, lng: 4.4905 },
};
const REV = { name: 'Rue Fictive du Rond-Point', number: '8', cp: '6061', loc: 'Montignies-sur-Sambre', city: 'Charleroi', ins: '52011' };
async function fakeIcar(ctx) {
  await ctx.route('https://geoservices.wallonie.be/geocodeWS/**', (route) => {
    const u = new URL(route.request().url());
    const ep = u.pathname.split('/').pop();
    let body = { candidates: [] };
    if (ep === 'searchAll') {
      const q = (u.searchParams.get('address') || '').toLowerCase();
      const hit = Object.entries(FAKE).find(([k]) => q.includes(k));
      if (hit) body.candidates = [{ geotag: { level: 4, ident: 987654, name: hit[1].name, geometry: { coordinates: [hit[1].lng, hit[1].lat] } } }];
    } else if (ep === 'revgeocode') {
      const x = Number(u.searchParams.get('x'));
      if (x > 4.455 && x < 4.47) body.candidates = [{ score: 1, street: { name: REV.name }, house: { name: REV.number }, zone: { ident: REV.cp, name: REV.loc }, city: { name: REV.city, ident: REV.ins } }];
    }
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  // fond de plan : images vides (pas de dépendance au service cartographique pendant le test)
  await ctx.route('https://geoservices.wallonie.be/arcgis/**', (route) => route.fulfill({ status: 204, body: '' }));
}

async function device(kind, extra = {}) {
  const opts = kind === 'desktop' ? { viewport: { width: 1440, height: 900 } } : { ...devices[kind] };
  const ctx = await browser.newContext({ ...opts, locale: 'fr-BE', timezoneId: 'Europe/Brussels', ...extra });
  await fakeIcar(ctx);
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
const totals = (page) => page.locator('#aff-totals').evaluate((e) => e.textContent.replace(/\s+/g, ' ').trim());
const waitTotals = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector('#aff-totals')?.textContent.replace(/\s+/g, ' ') || ''), re.source, { timeout: 10000 });
// Nombre d'emplacements représentés sur la carte (repères isolés + bulles)
const onMap = (page) => page.evaluate(() => [...document.querySelectorAll('#map .aff-pin, #map .aff-cluster')]
  .reduce((n, el) => n + (el.classList.contains('aff-cluster') ? Number(el.querySelector('b').textContent) : 1), 0));
const allInView = (page) => page.evaluate(async () => {
  const { api } = await import('/js/api.js');
  const sites = (await api('/posters')).filter((s) => s.in_place > 0);
  const b = window.__mpmMap().getBounds();
  return sites.length > 0 && sites.every((s) => b.contains([s.lat, s.lng]));
});
const ownerId = () => psql(`select id from auth.users where email = '${USER}'`);
const cleanupSql = () => psql(`delete from poster_sites where is_demo or street like 'Rue Fictive%Test%' or street like 'Rue Fictive du Rond-Point%'`);

// Départ : aucune affiche fictive restante d'un essai précédent (seules les données fictives sont retirées)
cleanupSql();
const before = Number(psql('select count(*) from poster_sites'));
const txBefore = Number(psql('select count(*) from transactions where archived_at is null'));

await step('Base : tables séparées des références, accès limité au compte, lecture seule pour la sauvegarde', async () => {
  const tabs = psql(`select string_agg(tablename, ',' order by tablename) from pg_tables where schemaname = 'public' and tablename like 'poster%'`);
  assert.equal(tabs, 'poster_events,poster_photos,poster_sites');
  assert.equal(psql(`select bool_and(rowsecurity) from pg_tables where schemaname = 'public' and tablename like 'poster%'`), 't', 'RLS activée');
  assert.match(psqlErr('set role anon; select count(*) from poster_sites') || '', /permission denied/, 'visiteur anonyme refusé');
  assert.match(psqlErr('set role mpm_backup; insert into poster_sites (id, lat, lng) values (gen_random_uuid(), 50.4, 4.4)') || '', /permission denied|row-level security/, 'sauvegarde en lecture seule');
  assert.match(psqlErr(`set role mpm_backup; select public.save_poster('{}'::jsonb)`) || '', /permission denied/, 'la sauvegarde ne peut pas enregistrer');
  // aucune statistique des références ne lit ces tables
  const fns = psql(`select string_agg(proname, ',') from pg_proc where pronamespace = 'public'::regnamespace and prosrc ilike '%poster%' and proname <> 'save_poster'`);
  assert.equal(fns, '', `fonctions des références indépendantes des affiches (${fns})`);
});

await step('Espace vide : la carte s’ouvre avec le bouton « Ajouter un emplacement »', async () => {
  if (before > 0) { console.log('(des emplacements existent déjà : vérification de l’état vide ignorée)'); return; }
  const { ctx, page } = await device('iPhone 13');
  await page.click('#space-affiches');
  await page.waitForSelector('#aff-results-list .empty', { state: 'attached' });
  assert.match(await totals(page), /0 emplacement · 0 affiche en place/);
  assert.equal((await page.locator('#fab-add').textContent()).trim(), 'Ajouter un emplacement');
  assert.ok(await page.locator('#fab-add').isVisible(), 'bouton visible sur la carte');
  await shot(page, '00-vide');
  await ctx.close();
});

// Jeu fictif : 9 emplacements dans 7 communes, dont 8 actifs (12 affiches) et 1 dans l'historique
{
  const { ctx, page } = await device('desktop');
  await page.evaluate(async () => (await import('/js/api.js')).loadDemoPosters());
  await ctx.close();
}

await step('Cohérence : impossible de retirer plus d’affiches qu’il n’y en a en place, ni d’encoder une date future', async () => {
  const uid = ownerId();
  const site = psql(`select id from poster_sites where street = 'Rue Imaginaire' and is_demo`);
  const claims = `select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true);`;
  const err = psqlErr(`begin; set local role authenticated; ${claims} select public.save_poster('{"id":"${site}"}'::jsonb, '{"id":"${crypto.randomUUID()}","kind":"retrait","qty":2,"event_date":"${new Date().toISOString().slice(0, 10)}"}'::jsonb); commit;`);
  assert.match(err || '', /retirer plus d.affiches/, 'retrait de 2 sur 1 refusé');
  const fut = psqlErr(`begin; set local role authenticated; ${claims} select public.save_poster('{"id":"${site}"}'::jsonb, '{"id":"${crypto.randomUUID()}","kind":"pose","qty":1,"event_date":"2099-01-01"}'::jsonb); commit;`);
  assert.match(fut || '', /futur/, 'date future refusée');
  assert.equal(psql(`select sum(case when kind='pose' then qty else -qty end) from poster_events where site_id = '${site}'`), '1');
});

if (process.env.MPM_OTHER_USER) {
  await step('Autre compte : ne voit ni ne modifie aucun emplacement', async () => {
    const other = psql(`select id from auth.users where email = '${process.env.MPM_OTHER_USER}'`);
    const claims = `select set_config('request.jwt.claims', '{"sub":"${other}","role":"authenticated"}', true);`;
    assert.equal(psql(`begin; set local role authenticated; ${claims} select count(*) from poster_sites; rollback;`).split('\n').pop(), '0');
    const site = psql(`select id from poster_sites where is_demo limit 1`);
    const r = psql(`begin; set local role authenticated; ${claims} update poster_sites set note = 'x' where id = '${site}'; select count(*) from poster_sites where note = 'x'; rollback;`);
    assert.equal(r.split('\n').pop(), '0');
    assert.match(psqlErr(`begin; set local role authenticated; ${claims} select public.save_poster('{"id":"${site}"}'::jsonb, '{"id":"${crypto.randomUUID()}","kind":"retrait","qty":1,"event_date":"2026-12-01"}'::jsonb); commit;`) || '', /introuvable/);
  });
}

const { ctx: mctx, page: m } = await device('iPhone 13', { permissions: ['geolocation'], geolocation: { latitude: 50.4121, longitude: 4.4610, accuracy: 8 } });

await step('Ouverture depuis « Biens » avec Gilly sélectionné : tous les emplacements actifs, toutes communes, tout de suite', async () => {
  await m.fill('#search-input', 'Gilly');
  await m.waitForSelector('#suggestions .sugg[data-i]');
  await m.click('#suggestions .sugg:has-text("Gilly (6060)")');
  await m.waitForFunction(() => document.querySelector('#context')?.textContent.includes('Gilly'));
  await settle(m, 700);
  await shot(m, '01-biens-gilly');
  const t0 = Date.now();
  await m.click('#space-affiches');
  await waitTotals(m, /8 emplacements · 12 affiches en place/);
  await settle(m, 600);
  console.log(`(affichage en ${Date.now() - t0} ms)`);
  assert.equal(await m.inputValue('#search-input'), '', 'aucun filtre repris des biens');
  assert.equal(await onMap(m), 8, 'les 8 emplacements actifs sont représentés sur la carte');
  assert.ok(await allInView(m), 'la carte est cadrée sur tous les emplacements actifs');
  assert.equal(await m.locator('#results').isVisible(), false, 'liste des biens masquée');
  assert.equal((await m.locator('#fab-add').textContent()).trim(), 'Ajouter un emplacement');
  await shot(m, '02-affiches-ouverture');
});

await step('Bulle de regroupement : un toucher zoome sur les emplacements proches', async () => {
  const map = await m.evaluate(() => window.__mpmMap().getZoom());
  await m.evaluate(() => window.__mpmMap().setZoom(9, { animate: false }));
  await settle(m, 400);
  const bubble = m.locator('#map .aff-cluster').first();
  assert.ok(await bubble.count(), 'au moins une bulle au zoom large');
  const z0 = await m.evaluate(() => window.__mpmMap().getZoom());
  await bubble.click();
  await settle(m, 700);
  assert.ok(await m.evaluate(() => window.__mpmMap().getZoom()) > z0, 'zoom après le toucher');
  await m.click('#fit-btn'); await settle(m, 600);
  assert.ok(await allInView(m), 'bouton de cadrage : tous les emplacements');
  assert.ok(map > 0);
});

await step('Filtre de tournée (localité) puis « Voir tous les emplacements »', async () => {
  await m.fill('#search-input', 'Gilly');
  await m.waitForSelector('#suggestions .sugg[data-i]');
  assert.equal(await m.locator('#suggestions .sugg-group:has-text("Mes biens")').count(), 0, 'aucune fiche de bien proposée');
  await m.click('#suggestions .sugg:has-text("Gilly (6060)")');
  await waitTotals(m, /Gilly \(6060\).*2 emplacements · 3 affiches en place/);
  await settle(m, 600);
  assert.equal(await m.locator('#aff-results-list .aff-card').count(), 2);
  await shot(m, '03-filtre-gilly');
  await m.click('#aff-bar [data-act="all"]');
  await waitTotals(m, /^8 emplacements · 12 affiches en place/);
  await settle(m, 600);
  assert.equal(await m.inputValue('#search-input'), '');
  assert.ok(await allInView(m), 'recadrage sur tous les emplacements actifs');
  // filtre par commune : Charleroi regroupe Gilly, Jumet, Marcinelle
  await m.fill('#search-input', 'Charleroi');
  await m.waitForSelector('#suggestions .sugg[data-i]');
  await m.click('#suggestions .sugg:has-text("Commune entière") >> nth=0');
  await waitTotals(m, /Charleroi.*4 emplacements · 6 affiches en place/);
  await m.click('#aff-bar [data-act="all"]');
  await waitTotals(m, /^8 emplacements/);
});

await step('Retour à « Biens » : la recherche Gilly est intacte ; nouvelle ouverture des affiches sans filtre', async () => {
  await m.fill('#search-input', 'Fleurus');
  await m.waitForSelector('#suggestions .sugg[data-i]');
  await m.click('#suggestions .sugg:has-text("Fleurus (6220)")');
  await waitTotals(m, /Fleurus/);
  await m.click('#space-biens');
  await settle(m, 500);
  assert.match(await m.inputValue('#search-input'), /Gilly/, 'recherche des biens conservée');
  assert.ok(await m.locator('#results').isVisible());
  assert.equal(await m.locator('#aff-results').isVisible(), false);
  await m.click('#space-affiches');
  await waitTotals(m, /^8 emplacements · 12 affiches en place/);
  assert.equal(await m.inputValue('#search-input'), '', 'filtre de la visite précédente oublié');
  assert.ok(await allInView(m));
});

let newSite = null;
await step('Ajout par adresse : pancarte déplaçable, 2 affiches, photo et note', async () => {
  await m.click('#fab-add');
  await m.waitForSelector('#aff-editor:not([hidden]) .aff-how');
  await shot(m, '04-formulaire');
  await m.click('[data-how="address"]');
  await m.fill('#aff-addr', 'Rue Fictive Test 5 Gilly');
  await m.waitForSelector('[data-aff-sugg="0"]');
  await m.click('[data-aff-sugg="0"]');
  await settle(m, 800);
  const p0 = await m.evaluate(() => document.querySelector('#aff-mini-map .aff-pin').getBoundingClientRect().toJSON());
  // glisser la pancarte vers la façade voisine
  const x = p0.x + p0.width / 2, y = p0.y + p0.height - 8;
  await m.mouse.move(x, y); await m.mouse.down(); await m.mouse.move(x + 20, y + 10, { steps: 6 }); await m.mouse.move(x + 40, y + 18, { steps: 6 }); await m.mouse.up();
  await settle(m, 500);
  assert.match(await m.textContent('#aff-geo'), /déplacée/);
  assert.match(await m.textContent('#aff-addr-summary'), /Rue Fictive Test 5, 6060 Gilly/, 'adresse tapée conservée après le déplacement');
  assert.equal(await m.inputValue('#aff-date'), await m.evaluate(() => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Brussels' })), 'date du jour préremplie');
  assert.equal(await m.inputValue('#aff-editor input[name=qty]'), '1', '1 affiche par défaut');
  await m.click('#aff-editor [data-step="1"]');
  assert.equal(await m.inputValue('#aff-editor input[name=qty]'), '2');
  await m.setInputFiles('#aff-photo-input', PHOTO);
  await m.waitForSelector('.aff-photo-prev img');
  await m.fill('#aff-note', 'Sur la clôture, côté parking (test)');
  await shot(m, '05-formulaire-rempli');
  await m.click('#aff-editor [data-act="save"]');
  await m.waitForSelector('#aff-sheet:not([hidden]) #aff-count');
  await waitTotals(m, /^9 emplacements · 14 affiches en place/);
  assert.equal(await m.textContent('#aff-count'), '2 affiches en place');
  newSite = psql(`select id from poster_sites where street = 'Rue Fictive Test'`);
  const row = psql(`select position_source || '|' || commune_ins || '|' || note || '|' || (select count(*) from poster_photos where site_id = '${newSite}') from poster_sites where id = '${newSite}'`);
  assert.equal(row, 'manuel|52011|Sur la clôture, côté parking (test)|1');
  const moved = Number(psql(`select round((abs(lng - 4.4905) * 1e5)::numeric) from poster_sites where id = '${newSite}'`));
  assert.ok(moved > 0, 'position ajustée par le glissement');
  assert.equal(psql(`select count(*) from storage.objects where bucket_id = 'photos' and name like '%/' || (select id from poster_photos where site_id = '${newSite}')`), '1', 'photo dans l’espace privé');
  await settle(m, 400);
  await shot(m, '06-fiche-apres-ajout');
});

await step('Même adresse : l’application propose d’ajouter les affiches à l’emplacement existant', async () => {
  await m.click('#aff-sheet-close');
  await m.click('#fab-add');
  await m.click('[data-how="address"]');
  await m.fill('#aff-addr', 'Rue Fictive Test 5 Gilly');
  await m.waitForSelector('[data-aff-sugg="0"]');
  await m.click('[data-aff-sugg="0"]');
  await m.waitForSelector('#aff-existing [data-act="attach"]');
  await m.click('#aff-existing [data-act="attach"]');
  await m.click('#aff-editor [data-act="save"]');
  await m.waitForSelector('#aff-sheet:not([hidden]) #aff-count');
  await waitTotals(m, /^9 emplacements · 15 affiches en place/);
  assert.equal(await m.textContent('#aff-count'), '3 affiches en place');
  assert.equal(psql(`select count(*) from poster_sites where street = 'Rue Fictive Test'`), '1', 'un seul emplacement');
});

await step('Retrait partiel : 3 posées, 1 retirée → le repère reste avec « 2 affiches en place »', async () => {
  await m.click('#aff-sheet-body [data-act="remove"]');
  await m.waitForSelector('#aff-panel form[data-form="remove"]');
  await m.click('#aff-sheet-body [data-act="do-remove"]');
  await m.waitForFunction(() => document.querySelector('#aff-count')?.textContent === '2 affiches en place');
  await waitTotals(m, /^9 emplacements · 14 affiches en place/);
  assert.equal(await m.locator(`#map .aff-pin[data-site="${newSite}"] b`).textContent(), '2', 'le repère affiche 2');
  await shot(m, '07-retrait-partiel');
});

await step('Dernier retrait : le repère quitte la carte active, l’emplacement et ses dates restent dans l’historique', async () => {
  await m.click('#aff-sheet-body [data-act="remove"]');
  await m.click('#aff-sheet-body [data-act="do-remove-all"]');
  await m.waitForSelector('#aff-sheet', { state: 'hidden' });
  await waitTotals(m, /^8 emplacements · 12 affiches en place/);
  assert.equal(await m.locator(`#map .aff-pin[data-site="${newSite}"]`).count(), 0, 'repère retiré de la carte active');
  assert.equal(psql(`select count(*) || '|' || sum(case when kind='pose' then qty else -qty end) from poster_events where site_id = '${newSite}'`), '4|0', 'poses et retraits conservés');
  await m.click('#aff-results-head'); await settle(m, 400);
  await m.click('#aff-results-list [data-act="history"]');
  await m.waitForSelector(`#aff-results-list .aff-card.off[data-site="${newSite}"]`);
  await m.click(`#aff-results-list .aff-card.off[data-site="${newSite}"]`);
  await m.waitForSelector('#aff-sheet:not([hidden]) .aff-history li');
  assert.equal(await m.textContent('#aff-count'), 'Aucune affiche en place');
  assert.equal(await m.locator('#aff-sheet-body .aff-history li').count(), 4);
  await shot(m, '08-historique');
  await m.click('#aff-sheet-close');
  await m.click('#aff-results-head'); await settle(m, 400); // liste repliée : retour à la carte
});

await step('Ajout par « Ma position » : adresse la plus proche complétée, pancarte déplaçable', async () => {
  await m.click('#fab-add');
  await m.click('[data-how="gps"]');
  await m.waitForFunction(() => /Position trouvée/.test(document.querySelector('#aff-geo')?.textContent || ''));
  await m.waitForFunction(() => /Rond-Point 8/.test(document.querySelector('#aff-addr-summary')?.textContent || ''));
  await m.click('#aff-editor [data-act="save"]');
  await m.waitForSelector('#aff-sheet:not([hidden]) #aff-count');
  await waitTotals(m, /^9 emplacements · 13 affiches en place/);
  assert.equal(psql(`select position_source || '|' || localite || '|' || commune_ins from poster_sites where street = 'Rue Fictive du Rond-Point'`), 'gps|Montignies-sur-Sambre|52011');
  await m.click('#aff-sheet-close');
});

await step('Ajout par « Choisir sur la carte » sans adresse officielle : localité retrouvée, annulation sans rien enregistrer', async () => {
  const n0 = psql('select count(*) from poster_sites');
  await m.click('#fab-add');
  await m.click('[data-how="map"]');
  const box = await m.locator('#aff-mini-map').boundingBox();
  await m.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await m.waitForFunction(() => /Emplacement placé/.test(document.querySelector('#aff-geo')?.textContent || ''));
  await m.waitForFunction(() => !/facultatif/.test(document.querySelector('#aff-addr-summary')?.textContent || ''), null, { timeout: 5000 });
  assert.ok(await m.locator('#aff-mini-map .aff-pin').count(), 'pancarte posée');
  await m.click('#aff-editor [data-act="close"]');
  assert.equal(psql('select count(*) from poster_sites'), n0, 'rien enregistré après annulation');
});

await step('Séparation : aucune affiche comptée comme vente ou location ; mode client sans l’espace affiches', async () => {
  assert.equal(Number(psql('select count(*) from transactions where archived_at is null')), txBefore, 'nombre de transactions inchangé');
  const stats = await m.evaluate(async () => (await (await import('/js/api.js')).api('/references')).stats);
  assert.equal(stats.transactions, txBefore);
  await m.click('#space-biens');
  await settle(m, 300);
  const txt = await m.textContent('#results-count');
  assert.doesNotMatch(txt, /affiche/i);
  await m.click('#client-btn');
  await settle(m, 500);
  assert.equal(await m.locator('#space-affiches').isVisible(), false, 'onglet masqué en mode client');
  await m.evaluate(async () => { const c = await import('/js/client.js'); localStorage.removeItem('mpm_client_v1'); });
  await m.reload();
  await m.waitForSelector('#results-list .ref, #results-list .empty', { state: 'attached' });
  assert.ok(await m.locator('#space-affiches').isVisible());
});

await step('Sauvegarde téléchargeable : emplacements, poses, retraits et photo inclus', async () => {
  const r = await m.evaluate(async () => (await (await import('/js/backup.js')).createBackup()).counts);
  assert.equal(r.poster_sites, Number(psql('select count(*) from poster_sites')));
  assert.equal(r.poster_events, Number(psql('select count(*) from poster_events')));
  assert.equal(r.poster_photos, Number(psql('select count(*) from poster_photos')));
});
await mctx.close();

await step('Ordinateur : liste | carte | fiche côte à côte, même espace séparé', async () => {
  const { ctx, page } = await device('desktop');
  await page.click('#space-affiches');
  await waitTotals(page, /emplacements · \d+ affiches en place/);
  await settle(page, 600);
  assert.ok(await allInView(page));
  await page.click('#aff-results-list .aff-card >> nth=0');
  await page.waitForSelector('#aff-sheet:not([hidden]) #aff-count');
  const l = await page.locator('#aff-results').boundingBox(), s = await page.locator('#aff-sheet').boundingBox(), mp = await page.locator('.map-wrap').boundingBox();
  assert.ok(l.x < mp.x && mp.x + mp.width <= s.x + 1, 'trois colonnes');
  await shot(page, '09-ordinateur');
  // rechargement de la page dans l'espace affiches : on y reste, vue complète
  await page.reload();
  await page.waitForFunction(() => document.body.classList.contains('space-affiches'));
  await waitTotals(page, /^\d+ emplacements/);
  await ctx.close();
});

// Nettoyage : uniquement les emplacements fictifs de ce test (et leurs photos)
{
  const { ctx, page } = await device('desktop');
  const ids = psql(`select id from poster_sites where is_demo or street like 'Rue Fictive%Test%' or street like 'Rue Fictive du Rond-Point%'`).split('\n').filter(Boolean);
  for (const id of ids) await page.evaluate(async (i) => (await import('/js/api.js')).api(`/posters/delete/${i}`, { method: 'POST' }), id);
  await page.evaluate(() => sessionStorage.removeItem('mpm_space_v1'));
  await ctx.close();
  cleanupSql();
}
await browser.close();
fs.writeFileSync(`${SHOTS}phase9-resultats.json`, JSON.stringify(results, null, 2));
const ko = results.filter((r) => r[1] !== 'OK');
console.log(`\n${results.length - ko.length}/${results.length} réussis`);
for (const [n, r] of results) console.log(`  ${r === 'OK' ? '✔' : '✘'} ${n}`);
process.exit(ko.length ? 1 : 0);
