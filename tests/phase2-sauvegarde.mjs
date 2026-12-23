// Tests de la phase 2 : sauvegarde automatique chiffrée, incrémentale, protégée, et restauration intégrale.
// Environnement 100 % LOCAL et isolé : Supabase local, stockage S3 local (MinIO) réglé comme Backblaze B2
// (versions + verrou « conformité » 30 jours), second Supabase jetable pour les restaurations. Données fictives.
// Usage : DB_URL=… MPM_USER=… MPM_PASSWORD=… MPM_OTHER_USER=… MPM_OTHER_PASSWORD=… RESTIC_BIN=… node tests/phase2-sauvegarde.mjs
import { createRequire } from 'node:module';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { makeToken } from '../backup/jeton.mjs';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.MPM_URL || 'http://localhost:8080';
const SUPA = 'http://127.0.0.1:54321';
const USER = process.env.MPM_USER, PASS = process.env.MPM_PASSWORD;
const OTHER = process.env.MPM_OTHER_USER, OTHER_PASS = process.env.MPM_OTHER_PASSWORD;
const DB_URL = process.env.DB_URL;
if (!USER || !PASS || !DB_URL || !OTHER) { console.error('Définissez DB_URL, MPM_USER, MPM_PASSWORD, MPM_OTHER_USER, MPM_OTHER_PASSWORD.'); process.exit(1); }
if (!/localhost|127\.0\.0\.1/.test(BASE + DB_URL)) { console.error('Tests réservés à l’environnement local isolé.'); process.exit(1); }
const ROOT = new URL('..', import.meta.url).pathname;
const SHOTS = path.join(ROOT, 'tests/screenshots/');
const TOOL = path.join(ROOT, 'backup/mpm-sauvegarde.mjs');
const S3TOOL = path.join(ROOT, 'backup/stockage_s3.py');
const ISOLE = process.env.MPM_ISOLE_DIR || path.join(os.tmpdir(), 'mpm-isole');
const PUB = 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';
// Clés des Supabase LOCAUX, lues au moment du test (jamais écrites dans le code)
const status = (cwd) => JSON.parse(execFileSync('npx', ['--yes', 'supabase@2.122.1', 'status', '-o', 'json'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
const TOKEN = makeToken({ secret: status(ROOT).JWT_SECRET, days: 400 });
let SECRET; // clé de service du Supabase jetable, lue après son démarrage
const REPO = 's3:http://127.0.0.1:9000/mypinmap-sauvegardes/mypinmap';
const KEYS = { service: 'Cle-de-service-test-2026', secours: 'Cle-de-secours-fiche-papier-test-2026', service2: 'Nouvelle-cle-de-service-test-2026' };
const S3_SERVICE = { AWS_ACCESS_KEY_ID: 'cle-sauvegarde-test', AWS_SECRET_ACCESS_KEY: 'Cle-service-stockage-test-2026' };
const S3_OWNER = { AWS_ACCESS_KEY_ID: 'proprietaire-b2-test', AWS_SECRET_ACCESS_KEY: 'Cle-maitresse-B2-test-2026' };
const RESTIC = process.env.RESTIC_BIN || 'restic';
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'mpm-p2-'));
fs.mkdirSync(SHOTS, { recursive: true });

const ENV = { ...process.env, MPM_URL: SUPA, MPM_APIKEY: PUB, MPM_JETON: TOKEN, RESTIC_REPOSITORY: REPO, RESTIC_PASSWORD: KEYS.service,
  RESTIC_BIN: RESTIC, MPM_DOSSIER: path.join(WORK, 'travail'), ...S3_SERVICE };
const sql = (q) => execFileSync('psql', [DB_URL, '-qAtc', q], { encoding: 'utf8' }).trim();
function tool(args, extra = {}) {
  const r = spawnSync('node', [TOOL, ...args], { env: { ...ENV, ...extra }, encoding: 'utf8', maxBuffer: 1 << 26 });
  const res = fs.existsSync(path.join(ENV.MPM_DOSSIER, 'resultat.json')) ? JSON.parse(fs.readFileSync(path.join(ENV.MPM_DOSSIER, 'resultat.json'))) : null;
  return { code: r.status, out: r.stdout, err: r.stderr, res };
}
function backup(dateIso, extra = {}) {
  fs.rmSync(path.join(ENV.MPM_DOSSIER, 'resultat.json'), { force: true });
  const t0 = Date.now();
  const r = tool(['sauvegarder'], { ...(dateIso ? { MPM_TEST_DATE: dateIso } : {}), ...extra });
  r.storageGets = storageGets(t0, Date.now());
  return r;
}
const restic = (args, extra = {}, cwd) => spawnSync(RESTIC, args, { env: { ...ENV, ...extra }, encoding: 'utf8', maxBuffer: 1 << 26, cwd });
const snaps = () => JSON.parse(restic(['snapshots', '--json', '--host', 'mypinmap', '--tag', 'mypinmap']).stdout || '[]');
const s3 = (args, keys) => spawnSync('python3', [S3TOOL, ...args], { env: { ...ENV, ...keys }, encoding: 'utf8' });
// Comptage INDÉPENDANT des photos lues dans Supabase : journal du service de stockage
function storageGets(from, to) {
  const log = spawnSync('docker', ['logs', '--since', '15m', 'supabase_storage_mypinmap'], { encoding: 'utf8', maxBuffer: 1 << 27 });
  return (log.stdout + log.stderr).split('\n').filter((l) => l.includes('"type":"request"') && l.includes('"method":"GET"') && l.includes('/object/authenticated/photos/'))
    .map((l) => JSON.parse(l)).filter((j) => j.time >= from - 200 && j.time <= to + 200).length;
}

const browser = await chromium.launch();
const results = [];
const step = async (name, fn) => {
  process.stdout.write(`• ${name} … `);
  try { await fn(); results.push([name, 'OK']); console.log('OK'); }
  catch (e) { results.push([name, 'ÉCHEC']); console.log('ÉCHEC\n  ', String(e.stack || e.message).split('\n').slice(0, 8).join('\n   ')); }
};
async function device(kind, user = USER, pass = PASS, base = BASE) {
  const opts = kind === 'mobile' ? { ...devices['iPhone 13'] } : { viewport: { width: 1440, height: 900 } };
  const ctx = await browser.newContext({ ...opts, locale: 'fr-BE', timezoneId: 'Europe/Brussels', acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`  [${kind}] erreur JS :`, e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(base);
  await page.fill('input[name=email]', user);
  await page.fill('input[name=password]', pass);
  await page.click('#login-form button[type=submit]');
  await page.waitForSelector('#results-list .ref, #results-list .empty', { timeout: 20000, state: 'attached' });
  return { ctx, page };
}
const api = (page, p, opts) => page.evaluate(async ([p, o]) => (await import('/js/api.js')).api(p, o), [p, opts]);
const shot = (page, name) => page.screenshot({ path: `${SHOTS}phase2-${name}.png` });
async function openBackupCard(page) {
  await page.click('#settings-btn');
  await page.waitForSelector('#bk-card #bk-status');
  await page.locator('#bk-card').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(300);
  return page.innerText('#bk-card');
}
// Photos fictives (JPEG valides, contenu unique)
function jpeg(seed) {
  const src = fs.readdirSync(path.join(ROOT, 'scripts/video-demo/photos')).filter((f) => f.endsWith('.jpg'));
  const b = fs.readFileSync(path.join(ROOT, 'scripts/video-demo/photos', src[seed % src.length]));
  return Buffer.concat([b, Buffer.from(`\n<!-- MyPinMap test ${seed} ${crypto.randomUUID()} -->`)]);
}
const uploadPhoto = (page, id, buf) => page.evaluate(async ([id, b64]) => {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return (await import('/js/api.js')).api(`/photos/${id}`, { method: 'POST', raw: new Blob([bin], { type: 'image/jpeg' }) });
}, [id, buf.toString('base64')]);
const night = (d) => `2026-12-${String(d).padStart(2, '0')}T02:17:00Z`; // 03:17 heure belge

// ---------------------------------------------------------------- préparation
function prepare() {
  execFileSync(path.join(ROOT, 'tests/outils/s3-test.sh'), { stdio: 'ignore' }); // stockage de test neuf
  sql('delete from private.backup_runs');
  const init = restic(['init']);
  if (init.status) throw new Error(init.stderr);
  // clé de secours (fiche papier) ajoutée dès la création, comme prévu à l'activation
  const pf = path.join(WORK, 'secours'); fs.writeFileSync(pf, KEYS.secours);
  const add = restic(['key', 'add', '--new-password-file', pf]);
  if (add.status) throw new Error(add.stderr);
  fs.rmSync(pf);
}
prepare();
let ownerPage;
// Biens fictifs avec photos (adresses localisées par l'ICAR), retirés à la fin
const geocode = async (page, street, number) => (await api(page, `/geo/geocode?street=${encodeURIComponent(street)}&number=${number}&postal_code=6060&localite=Gilly`))[0];
const SETUP = [];
{
  const { ctx, page } = await device('desktop');
  const st = (await api(page, '/references')).stats;
  if (!st.transactions) await api(page, '/demo/load', { method: 'POST' });
  for (const [street, number, n, price] of [['Rue Ferme Blanche', '30', 3, 245000], ['Rue Pirotia', '43', 2, 189000]]) {
    const g = await geocode(page, street, number);
    const ids = { addr: crypto.randomUUID(), unit: crypto.randomUUID(), tx: crypto.randomUUID(), photos: [] };
    for (let i = 0; i < n; i++) { const id = crypto.randomUUID(); await uploadPhoto(page, id, jpeg(10 + SETUP.length * 5 + i)); ids.photos.push(id); }
    await api(page, '/save', { method: 'POST', body: { address: { id: ids.addr, ...g, position_source: 'icar', is_demo: true }, unit: { id: ids.unit, property_type: 'maison' },
      transaction: { id: ids.tx, kind: 'vente', tx_date: '2026-10-0' + (SETUP.length + 2), price, property_type: 'maison', bedrooms: 3, notes: `Note fictive ${street}`, is_demo: true },
      photos: ids.photos.map((id, i) => ({ id, room: i ? null : 'facade' })) } });
    SETUP.push(ids);
  }
  await ctx.close();
}

await step('Réglages : « Sauvegarde automatique : pas encore activée » clairement indiqué (ordinateur et smartphone), sauvegarde manuelle conservée', async () => {
  for (const kind of ['desktop', 'mobile']) {
    const { ctx, page } = await device(kind);
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('.toast.err').count(), 0, 'aucune alerte tant que la sauvegarde n’est pas activée');
    const txt = await openBackupCard(page);
    assert.match(txt, /Sauvegarde automatique : pas encore activée/);
    assert.match(txt, /Seule la sauvegarde manuelle ci-dessous protège/);
    assert.match(txt, /Réglages prévus à l’activation/);
    assert.match(txt, /03 h 17/);
    assert.ok(await page.isVisible('#bk-card [data-act=backup]') && await page.isVisible('#bk-card [data-act=restore-pick]'), 'boutons manuels présents');
    await shot(page, `1-non-activee-${kind}`);
    await ctx.close();
  }
});

await step('Accès de la sauvegarde en LECTURE SEULE : lit fiches et photos, ne peut rien modifier ni supprimer', async () => {
  const H = { apikey: PUB, Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
  const f = (p, init = {}) => fetch(`${SUPA}${p}`, { ...init, headers: { ...H, ...(init.headers || {}) } });
  const counts = sql('select (select count(*) from public.addresses)||\'/\'||(select count(*) from public.units)||\'/\'||(select count(*) from public.photos)||\'/\'||(select count(*) from public.transactions)');
  const got = [];
  for (const t of ['addresses', 'units', 'photos', 'transactions']) got.push((await (await f(`/rest/v1/${t}?select=id`)).json()).length);
  assert.equal(got.join('/'), counts, 'lit toutes les fiches');
  const objs = await (await f('/rest/v1/rpc/backup_photo_objects', { method: 'POST', body: '{}' })).json();
  assert.equal(objs.length, Number(sql("select count(*) from storage.objects where bucket_id='photos'")));
  const dl = await f(`/storage/v1/object/authenticated/photos/${objs[0].name}`);
  assert.equal(dl.status, 200, 'lit les photos');
  const someId = sql('select id from public.transactions limit 1');
  for (const t of ['addresses', 'units', 'photos', 'transactions']) {
    assert.equal((await f(`/rest/v1/${t}`, { method: 'POST', body: '{}' })).status, 403, `${t} : ajout refusé`);
    assert.equal((await f(`/rest/v1/${t}?id=not.is.null`, { method: 'PATCH', body: '{"is_demo":true}' })).status, 403, `${t} : modification refusée`);
    assert.equal((await f(`/rest/v1/${t}?id=not.is.null`, { method: 'DELETE' })).status, 403, `${t} : suppression refusée`);
  }
  assert.notEqual((await f(`/storage/v1/object/photos/${objs[0].name}`, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: 'x' })).status, 200, 'photo : remplacement refusé');
  assert.notEqual((await f(`/storage/v1/object/photos/x/${crypto.randomUUID()}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: 'x' })).status, 200, 'photo : ajout refusé');
  await f(`/storage/v1/object/photos/${objs[0].name}`, { method: 'DELETE' });
  await f('/storage/v1/object/photos', { method: 'DELETE', body: JSON.stringify({ prefixes: [objs[0].name] }) });
  assert.equal(Number(sql(`select count(*) from storage.objects where name = '${objs[0].name}'`)), 1, 'photo : suppression refusée');
  for (const fn of ['save_reference', 'delete_transactions', 'backup_status'])
    assert.equal((await f(`/rest/v1/rpc/${fn}`, { method: 'POST', body: fn === 'delete_transactions' ? JSON.stringify({ p_ids: [someId] }) : '{}' })).status >= 400, true, `${fn} refusé`);
  assert.equal(Number(sql(`select count(*) from public.transactions where id='${someId}'`)), 1);
  // et à l'inverse : ni le visiteur anonyme ni le compte propriétaire ne peuvent écrire dans le journal ou lister les photos de cette façon
  for (const auth of [PUB]) {
    for (const fn of ['backup_record', 'backup_photo_objects', 'backup_schema', 'backup_watch'])
      assert.ok((await fetch(`${SUPA}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: PUB, Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p: { kind: 'sauvegarde', ok: true } }) })).status >= 400, `anonyme : ${fn} refusé`);
  }
  const { ctx, page } = await device('desktop');
  const r = await page.evaluate(async () => { const { sb } = await import('/js/api.js'); const a = await sb.rpc('backup_record', { p: { kind: 'sauvegarde', ok: true } }); const b = await sb.rpc('backup_photo_objects'); return [a.error?.code, b.error?.code]; });
  assert.deepEqual(r.map(Boolean), [true, true], 'propriétaire : écriture du journal refusée');
  await ctx.close();
  const o = await device('desktop', OTHER, OTHER_PASS);
  assert.equal(await o.page.evaluate(async () => (await (await import('/js/api.js')).sb.rpc('backup_status')).data), null, 'autre compte : aucun état visible');
  await o.ctx.close();
  assert.equal(Number(sql('select count(*) from private.backup_runs')), 0);
});

let first; const N0 = () => Number(sql("select count(*) from storage.objects where bucket_id='photos'"));
await step('Première sauvegarde complète (nuit 1) : fiches et toutes les photos, chiffrées', async () => {
  const r = backup(night(10));
  assert.equal(r.code, 0, r.err);
  first = r.res;
  assert.equal(r.res.transfer.photos, N0(), 'toutes les photos transférées une fois');
  assert.equal(r.storageGets, N0(), 'journal du stockage Supabase : une lecture par photo');
  const runs = sql("select kind||'|'||ok||'|'||photos||'|'||photos_transferred from private.backup_runs");
  assert.equal(runs, `sauvegarde|true|${N0()}|${N0()}`);
  // contenu chiffré : aucune photo ni aucun nom de rue lisible dans le stockage
  const dump = spawnSync('docker', ['exec', 'mpm-s3-test', 'sh', '-c', 'grep -rl "Rue\\|JFIF" /bitnami/minio/data/mypinmap-sauvegardes 2>/dev/null | head -3'], { encoding: 'utf8' });
  assert.equal(dump.stdout.trim(), '', 'aucune donnée lisible en clair dans le stockage');
});

await step('Nuit 2 sans changement : AUCUNE photo retéléchargée depuis Supabase, version pourtant complète', async () => {
  const r = backup(night(11));
  assert.equal(r.code, 0, r.err);
  assert.deepEqual([r.res.transfer.photos, r.res.transfer.bytes, r.res.reused], [0, 0, N0()]);
  assert.equal(r.storageGets, 0, 'journal du stockage Supabase : aucune photo lue');
  const v = JSON.parse(tool(['verifier', '--version', r.res.snapshot.slice(0, 8)]).out);
  assert.deepEqual([v.photos, v.erreurs.length], [N0(), 0], 'chaque photo restaurée identique (SHA-256)');
});

const T = { tx: crypto.randomUUID(), unit: crypto.randomUUID(), addr: crypto.randomUUID(), p1: crypto.randomUUID(), p2: crypto.randomUUID() };
let modified, deleted, before3;
await step('Nuit 3 : 2 photos ajoutées, 1 remplacée, 1 supprimée → seules les 3 nouvelles ou modifiées transférées', async () => {
  const { ctx, page } = await device('desktop');
  ownerPage = { ctx, page };
  await uploadPhoto(page, T.p1, jpeg(1)); await uploadPhoto(page, T.p2, jpeg(2));
  const ADDR = { ...(await geocode(page, 'Rue de la Poudrière', '8')), position_source: 'icar', is_demo: true };
  await api(page, '/save', { method: 'POST', body: { address: { id: T.addr, ...ADDR }, unit: { id: T.unit, property_type: 'maison', label: 'Test sauvegarde' },
    transaction: { id: T.tx, kind: 'vente', tx_date: '2026-11-20', price: 199000, property_type: 'maison', notes: 'Note fictive phase 2', is_demo: true }, photos: [{ id: T.p1, room: 'facade' }, { id: T.p2 }] } });
  // une photo existante remplacée (même nom, contenu différent)
  modified = sql("select split_part(name,'/',2) from storage.objects where bucket_id='photos' and name not like '%" + T.p1 + "' and name not like '%" + T.p2 + "' order by name limit 1");
  await uploadPhoto(page, modified, jpeg(7));
  // une photo supprimée (retirée de sa galerie)
  const g = JSON.parse(sql(`select json_build_object('tx', t.id, 'unit', t.unit_id, 'photos', (select json_agg(p.id order by position) from public.photos p where p.transaction_id = t.id))
    from public.transactions t where exists (select 1 from public.photos p where p.transaction_id = t.id and p.id <> '${modified}') and t.id <> '${T.tx}' limit 1`));
  deleted = g.photos.find((p) => p !== modified);
  before3 = snaps().at(-1);
  // retrait d'une photo par le propriétaire (fiche photo + fichier), comme depuis la galerie
  await page.evaluate(async (id) => { const { sb, currentUser } = await import('/js/api.js'); const u = await currentUser();
    await sb.from('photos').delete().eq('id', id); await sb.storage.from('photos').remove([`${u.id}/${id}`]); }, deleted);
  assert.equal(Number(sql(`select count(*) from storage.objects where name like '%${deleted}'`)), 0, 'photo supprimée');
  const r = backup(night(12));
  assert.equal(r.code, 0, r.err);
  assert.equal(r.res.transfer.photos, 3, `3 photos transférées (obtenu ${r.res.transfer.photos})`);
  assert.equal(r.storageGets, 3, 'journal du stockage Supabase : 3 photos lues');
  assert.equal(r.res.reused, N0() - 3, 'les autres reprises sans transfert');
});

await step('Chaque version se restaure ENTIÈREMENT : la nuit 2 garde la photo supprimée et l’ancienne photo remplacée', async () => {
  const all = snaps();
  assert.ok(all.length >= 3);
  const vers = {};
  for (const s of all) {
    const v = JSON.parse(tool(['verifier', '--version', s.short_id]).out);
    assert.equal(v.erreurs.length, 0, `version ${s.short_id} : ${v.erreurs.join(', ')}`);
    vers[s.short_id] = v;
  }
  const dir = path.join(WORK, 'v2'); fs.rmSync(dir, { recursive: true, force: true });
  restic(['restore', before3.id, '--target', dir]);
  const m2 = JSON.parse(fs.readFileSync(path.join(dir, 'mypinmap/manifeste.json')));
  const names = Object.keys(m2.photos);
  assert.ok(names.some((n) => n.endsWith(deleted)), 'nuit 2 : photo supprimée depuis, toujours restaurable');
  const dir3 = path.join(WORK, 'v3'); fs.rmSync(dir3, { recursive: true, force: true });
  restic(['restore', 'latest', '--target', dir3]);
  const m3 = JSON.parse(fs.readFileSync(path.join(dir3, 'mypinmap/manifeste.json')));
  assert.ok(!Object.keys(m3.photos).some((n) => n.endsWith(deleted)), 'nuit 3 : photo supprimée absente');
  const k = names.find((n) => n.endsWith(modified));
  assert.notEqual(m2.photos[k].sha256, m3.photos[k].sha256, 'photo remplacée : les deux contenus conservés');
  const old = fs.readFileSync(path.join(dir, 'mypinmap/photos', k));
  assert.equal(crypto.createHash('sha256').update(old).digest('hex'), m2.photos[k].sha256);
  const tx3 = JSON.parse(fs.readFileSync(path.join(dir3, 'mypinmap/donnees/transactions.json'))).find((t) => t.id === T.tx);
  assert.equal(tx3.notes, 'Note fictive phase 2', 'notes sauvegardées');
});

await step('Contrôle de l’incrémental : une photo inchangée mal reprise est détectée, la version annulée, l’échec signalé', async () => {
  const n = snaps().length;
  const r = backup(night(13), { MPM_TEST_SABOTAGE: '1' });
  assert.equal(r.code, 1);
  assert.match(r.err, /Contrôle de l'incrémental/);
  assert.equal(snaps().length, n, 'version fautive annulée');
  assert.equal(sql("select ok from private.backup_runs order by id desc limit 1"), 'f');
  for (const kind of ['desktop', 'mobile']) {
    const { ctx, page } = await device(kind);
    await page.waitForSelector('.toast.err:has-text("a échoué")', { timeout: 10000 });
    if (kind === 'desktop') await shot(page, '3-alerte-ouverture-desktop');
    const txt = await openBackupCard(page);
    assert.match(txt, /Échec de la sauvegarde/);
    assert.match(txt, /un e-mail d’alerte vous a été envoyé/);
    await shot(page, `3-echec-${kind}`);
    await ctx.close();
  }
  const ok = backup(night(13));
  assert.equal(ok.code, 0, ok.err);
  assert.equal(ok.res.transfer.photos, 0);
});

await step('Conservation : 30 sauvegardes quotidiennes et 12 mensuelles (16 mois simulés)', async () => {
  // versions plus anciennes, simulées à leur date (contenu réel de la sauvegarde)
  const dir = ENV.MPM_DOSSIER; const parent = snaps().at(-1).id;
  const dates = [];
  for (let d = new Date('2025-08-01T02:17:00Z'); d < new Date('2026-12-10T00:00:00Z'); d = new Date(d.getTime() + 86400e3)) {
    if (d >= new Date('2026-10-20') || d.getUTCDate() % 7 === 1) dates.push(new Date(d));
  }
  for (const d of dates) {
    const r = restic(['backup', '--host', 'mypinmap', '--tag', 'mypinmap', '--ignore-inode', '--ignore-ctime', '--parent', parent, '-q', '--time', d.toISOString().replace('T', ' ').slice(0, 19), 'mypinmap'], { TZ: 'UTC' }, dir);
    if (r.status) throw new Error(r.stderr);
  }
  const r = backup(night(14));
  assert.equal(r.code, 0, r.err);
  const kept = snaps().map((s) => new Date(s.time));
  // attendu : la dernière version de chacun des 30 derniers jours + la dernière de chacun des 12 derniers mois (calendrier belge)
  const fmt = (d, o) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Brussels', ...o }).format(d);
  const day = (d) => fmt(d, { year: 'numeric', month: '2-digit', day: '2-digit' });
  const month = (d) => fmt(d, { year: 'numeric', month: '2-digit' });
  const days = [...new Set(kept.map(day))];
  const months = [...new Set(kept.map(month))];
  assert.equal(days.length, kept.length, 'une seule version par jour');
  const lastDays = days.sort().slice(-30);
  assert.ok(lastDays.length === 30, `30 jours couverts (${lastDays.length})`);
  assert.equal(months.length, 12 + 0, `12 mois couverts (${months.join(', ')})`);
  assert.ok(kept.length <= 30 + 12 && kept.length >= 30 + 12 - 2, `${kept.length} versions conservées`);
  assert.equal(Number(sql("select versions from private.backup_runs where ok order by id desc limit 1")), kept.length);
});

await step('Intégrité : un fichier altéré dans le stockage est détecté, puis rétabli depuis sa version verrouillée', async () => {
  await new Promise((r) => setTimeout(r, 1500));
  const t = new Date().toISOString();
  await new Promise((r) => setTimeout(r, 1500));
  // altération (par exemple un logiciel malveillant) avec la clé du propriétaire : le verrou garde l'original
  const py = `import boto3,os
s3=boto3.client('s3',endpoint_url='http://127.0.0.1:9000',region_name='us-east-1')
ks=[o['Key'] for o in s3.list_objects_v2(Bucket='mypinmap-sauvegardes',Prefix='mypinmap/data/')['Contents']]
k=max(ks,key=lambda k: s3.head_object(Bucket='mypinmap-sauvegardes',Key=k)['ContentLength'])
b=bytearray(s3.get_object(Bucket='mypinmap-sauvegardes',Key=k)['Body'].read()); b[100]^=0xFF; b[200]^=0xFF
import hashlib,base64
s3.put_object(Bucket='mypinmap-sauvegardes',Key=k,Body=bytes(b),ContentMD5=base64.b64encode(hashlib.md5(bytes(b)).digest()).decode())
print(k)`;
  const alt = spawnSync('python3', ['-c', py], { env: { ...process.env, ...S3_OWNER }, encoding: 'utf8' });
  assert.equal(alt.status, 0, alt.stderr);
  const chk = restic(['check', '--read-data']);
  assert.notEqual(chk.status, 0, 'altération détectée par la vérification complète');
  const back = s3(['revenir-au', t, '--confirmer'], S3_OWNER);
  assert.equal(back.status, 0, back.stderr);
  assert.equal(JSON.parse(back.stdout).fichiers_retablis, 1);
  assert.equal(restic(['check', '--read-data']).status, 0, 'stockage de nouveau intègre');
});

await step('Protection contre la suppression : même avec les clés, rien n’est effaçable 30 jours ; tout est rétabli', async () => {
  const before = snaps().length;
  await new Promise((r) => setTimeout(r, 1500));
  const t = new Date().toISOString();
  await new Promise((r) => setTimeout(r, 1500));
  // 1) attaque avec la clé de la tâche de nuit (vol des secrets GitHub) : suppression de toutes les versions puis du stockage
  const ids = snaps().map((s) => s.id);
  const f = restic(['forget', '--prune', ...ids]);
  assert.equal(f.status, 0, f.stderr);
  const py = (mode) => `import boto3
s3=boto3.client('s3',endpoint_url='http://127.0.0.1:9000',region_name='us-east-1')
B='mypinmap-sauvegardes'; refused=0; done=0
vs=s3.list_object_versions(Bucket=B,Prefix='mypinmap/')
for o in s3.list_objects_v2(Bucket=B,Prefix='mypinmap/').get('Contents',[]): s3.delete_object(Bucket=B,Key=o['Key'])
for v in vs.get('Versions',[])[:25]:
  try: s3.delete_object(Bucket=B,Key=v['Key'],VersionId=v['VersionId']); done+=1
  except Exception as e: refused+=1
${mode === 'owner' ? `try:
  s3.delete_bucket(Bucket=B); done+=1
except Exception: refused+=1` : ''}
print(refused, done)`;
  const a1 = spawnSync('python3', ['-c', py('service')], { env: { ...process.env, ...S3_SERVICE }, encoding: 'utf8' });
  assert.equal(a1.status, 0, a1.stderr);
  assert.deepEqual(a1.stdout.trim().split(' ').map(Number), [25, 0], 'clé de la tâche de nuit : effacement définitif refusé');
  // 2) même avec la clé maîtresse du propriétaire (verrou « conformité ») : refusé
  const a2 = spawnSync('python3', ['-c', py('owner')], { env: { ...process.env, ...S3_OWNER }, encoding: 'utf8' });
  assert.equal(a2.status, 0, a2.stderr);
  assert.deepEqual(a2.stdout.trim().split(' ').map(Number), [26, 0], 'clé maîtresse : effacement définitif refusé');
  assert.notEqual(restic(['snapshots', '--json']).status, 0, 'en apparence, plus aucune sauvegarde (stockage vidé)');
  // la veille le signale
  const w = tool(['veille', '--sans-test']);
  assert.equal(w.code, 1); assert.match(w.err, /stockage des sauvegardes illisible ou vidé|aucune version récente/);
  // 3) rétablissement (procédure documentée, clé du propriétaire)
  const back = s3(['revenir-au', t, '--confirmer'], S3_OWNER);
  assert.equal(back.status, 0, back.stderr);
  assert.ok(JSON.parse(back.stdout).fichiers_reapparus > 10);
  assert.equal(restic(['unlock']).status, 0, 'verrous périmés levés (étape de la procédure)');
  assert.equal(snaps().length, before, 'toutes les versions rétablies');
  assert.equal(restic(['check', '--read-data']).status, 0, 'stockage intègre');
  const v = JSON.parse(tool(['verifier']).out);
  assert.equal(v.erreurs.length, 0);
  const st = s3(['etat'], S3_SERVICE); assert.equal(st.status, 0, st.stderr);
  assert.equal(JSON.parse(st.stdout).verrou.mode, 'COMPLIANCE');
});

await step('Récupération des clés : clé de service perdue → ouverture avec la clé de secours, nouvelle clé, ancienne révoquée', async () => {
  const keys = JSON.parse(restic(['key', 'list', '--json']).stdout);
  assert.equal(keys.length, 2, 'deux clés : service et secours');
  const sec = { RESTIC_PASSWORD: KEYS.secours };
  assert.equal(restic(['snapshots', '-q'], sec).status, 0, 'la clé de secours ouvre les sauvegardes');
  const cur = keys.find((k) => k.current).id;
  const pf = path.join(WORK, 'nouvelle'); fs.writeFileSync(pf, KEYS.service2);
  assert.equal(restic(['key', 'add', '--new-password-file', pf], sec).status, 0); fs.rmSync(pf);
  assert.equal(restic(['key', 'remove', cur], sec).status, 0, 'ancienne clé de service retirée');
  assert.notEqual(restic(['snapshots', '-q']).status, 0, 'l’ancienne clé de service n’ouvre plus rien');
  const r = backup(night(15), { RESTIC_PASSWORD: KEYS.service2 });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.res.transfer.photos, 0, 'incrémental conservé avec la nouvelle clé');
  ENV.RESTIC_PASSWORD = KEYS.service2;
  assert.equal(JSON.parse(tool(['verifier']).out).erreurs.length, 0);
  assert.equal(JSON.parse(restic(['key', 'list', '--json']).stdout).length, 2);
});

let restoredOwner;
await step('Test mensuel : restauration INTÉGRALE dans un Supabase isolé et jetable, chaque fiche et chaque photo comparées', async () => {
  const sb = (a) => spawnSync('npx', ['--yes', 'supabase@2.122.1', ...a], { cwd: ISOLE, encoding: 'utf8', env: { ...process.env, SUPABASE_INTERNAL_IMAGE_REGISTRY: 'docker.io' } });
  fs.mkdirSync(path.join(ISOLE, 'supabase'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'backup/isole-config.toml'), path.join(ISOLE, 'supabase/config.toml'));
  sb(['stop', '--no-backup']); // un environnement jetable est toujours recréé à neuf
  const up = sb(['start', '-x', 'studio,imgproxy,edge-runtime,logflare,vector,supavisor,realtime,postgres-meta,mailpit']);
  assert.equal(up.status, 0, up.stderr.slice(-300));
  SECRET = status(ISOLE).SECRET_KEY;
  const before = sql("select (select count(*) from public.transactions)||'/'||(select count(*) from storage.objects where bucket_id='photos')");
  const r = tool(['test-restauration', '--base', 'postgresql://postgres:postgres@127.0.0.1:55322/postgres', '--api', 'http://127.0.0.1:55321', '--cle-service', SECRET, '--proprietaire', USER]);
  assert.equal(r.code, 0, r.err + r.out);
  const res = JSON.parse(r.out.trim().split('\n').at(-1));
  restoredOwner = res.owner;
  assert.equal(`${res.tables.transactions}/${res.photos}`, before, 'autant de transactions et de photos que MyPinMap');
  const iso = (q) => execFileSync('psql', ['postgresql://postgres:postgres@127.0.0.1:55322/postgres', '-qAtc', q], { encoding: 'utf8' }).trim();
  assert.equal(iso("select count(*) from storage.objects where bucket_id='photos'"), String(res.photos));
  assert.equal(iso(`select notes from public.transactions where id='${T.tx}'`), 'Note fictive phase 2');
  // MyPinMap d'origine jamais touché
  assert.equal(sql("select (select count(*) from public.transactions)||'/'||(select count(*) from storage.objects where bucket_id='photos')"), before);
  assert.equal(sql("select kind||'|'||ok from private.backup_runs order by id desc limit 1"), 'test_restauration|true');
  // l'application restaurée fonctionne : fiches et photos visibles
  const pw = 'Essai-Restauration-2026';
  await fetch(`http://127.0.0.1:55321/auth/v1/admin/users/${restoredOwner}`, { method: 'PUT', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }) });
  const d = path.join(WORK, 'dist-isole'); fs.cpSync(path.join(ROOT, 'dist'), d, { recursive: true });
  const cf = path.join(d, 'js/config.js'); fs.writeFileSync(cf, fs.readFileSync(cf, 'utf8').replaceAll('127.0.0.1:54321', '127.0.0.1:55321'));
  const srv = (await import('node:child_process')).spawn('python3', ['-m', 'http.server', '8093'], { cwd: d, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  try {
    const { ctx, page } = await device('desktop', USER, pw, 'http://localhost:8093/');
    await page.waitForSelector('#results-list .ref', { state: 'attached' });
    await page.click(`#results-list .ref:has-text("Poudrière")`).catch(async () => { await page.click('#results-head'); await page.click(`#results-list .ref:has-text("Poudrière")`); });
    await page.waitForFunction(() => [...document.querySelectorAll('#sheet img')].some((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 });
    await shot(page, '5-application-restauree');
    await ctx.close();
  } finally { srv.kill(); }
  const down = sb(['stop', '--no-backup']);
  assert.equal(down.status, 0, 'environnement isolé détruit');
});

await step('Veille : alerte quand la sauvegarde quotidienne ne s’est pas déclenchée (e-mail + Réglages + ouverture)', async () => {
  const r = backup(null); // nuit « réelle » (aujourd'hui)
  assert.equal(r.code, 0, r.err);
  const ok = tool(['veille']);
  assert.equal(ok.code, 0, ok.err);
  assert.match(ok.out, /tout va bien/);
  // 30 heures sans sauvegarde
  sql("update private.backup_runs set finished_at = finished_at - interval '30 hours'");
  const late = tool(['veille']);
  assert.equal(late.code, 1, 'la tâche de veille échoue → e-mail de GitHub');
  assert.match(late.err, /aucune sauvegarde réussie depuis 30 h/);
  for (const kind of ['desktop', 'mobile']) {
    const { ctx, page } = await device(kind);
    await page.waitForSelector('.toast.err:has-text("Aucune sauvegarde automatique depuis 30 heures")', { timeout: 10000 });
    const txt = await openBackupCard(page);
    assert.match(txt, /Aucune sauvegarde depuis 30 heures/);
    await shot(page, `4-retard-${kind}`);
    await ctx.close();
  }
  sql("update private.backup_runs set finished_at = finished_at + interval '30 hours'");
});

await step('Réglages : sauvegarde active, dernière réussite, versions, dernier test — et sauvegarde manuelle toujours fonctionnelle', async () => {
  for (const kind of ['desktop', 'mobile']) {
    const { ctx, page } = await device(kind);
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('.toast.err').count(), 0, 'aucune alerte quand tout va bien');
    const txt = await openBackupCard(page);
    assert.match(txt, /Dernière sauvegarde réussie : aujourd’hui à \d\d:\d\d/);
    assert.match(txt, /\d+ disponibles/);
    assert.match(txt, /\d\d\/\d\d\/\d{4} · réussi/);
    await page.click('[data-act=bk-key]');
    assert.match(await page.innerText('#bk-key'), /clé de secours/i);
    await shot(page, `2-active-${kind}`);
    if (kind === 'desktop') {
      const dl = page.waitForEvent('download', { timeout: 60000 });
      await page.click('#bk-card [data-act=backup]');
      const d = await dl;
      assert.match(d.suggestedFilename(), /^mypinmap-sauvegarde-.*\.zip$/);
      assert.ok((await fs.promises.stat(await d.path())).size > 10000, 'sauvegarde manuelle .zip téléchargée');
    }
    await ctx.close();
  }
});

// ---------------------------------------------------------------- nettoyage : données fictives retirées, journal remis à zéro
await step('Nettoyage des données de test (MyPinMap revient à son état d’avant les tests)', async () => {
  const { page } = ownerPage;
  await api(page, `/transactions/${T.tx}/delete`, { method: 'POST' });
  for (const x of SETUP) await api(page, `/transactions/${x.tx}/delete`, { method: 'POST' });
  for (const id of [T.addr, ...SETUP.map((x) => x.addr)]) await page.evaluate(async (id) => { const { sb } = await import('/js/api.js'); await sb.from('addresses').delete().eq('id', id); }, id);
  await ownerPage.ctx.close();
  sql('delete from private.backup_runs');
  assert.equal(Number(sql(`select count(*) from public.addresses where id='${T.addr}'`)), 0);
});
execFileSync(path.join(ROOT, 'tests/outils/s3-test.sh'), ['arreter']);
fs.rmSync(WORK, { recursive: true, force: true });
await browser.close();
console.log('\nRésumé :');
for (const [n, s] of results) console.log(`  ${s === 'OK' ? '✔' : '✘'} ${n}`);
process.exit(results.every(([, s]) => s === 'OK') ? 0 : 1);
