#!/usr/bin/env node
// MyPinMap — sauvegarde automatique chiffrée (restic), incrémentale dès la récupération des photos.
//
//   node backup/mpm-sauvegarde.mjs sauvegarder [--planifiee]   sauvegarde de nuit (--planifiee : seulement à 03 h, heure belge)
//   node backup/mpm-sauvegarde.mjs veille                       alerte si aucune sauvegarde réussie depuis 26 h
//   node backup/mpm-sauvegarde.mjs verifier [--version ID]      restaure une version dans un dossier temporaire et contrôle chaque fichier
//   node backup/mpm-sauvegarde.mjs restaurer --version ID --base URL --api URL --cle-service CLE --proprietaire EMAIL [...]
//   node backup/mpm-sauvegarde.mjs test-restauration --base URL --api URL --cle-service CLE
//                                                               restauration intégrale dans un environnement ISOLÉ et jetable
//
// Principe de l'incrémental : la liste des photos (nom, taille, empreinte, date) est lue dans Supabase. Seules les photos
// nouvelles ou modifiées depuis la version précédente sont téléchargées. Pour les autres, un fichier « fantôme » de même
// taille et de même date est créé : restic le reconnaît comme inchangé (option --parent) et réutilise le contenu déjà
// sauvegardé, sans le relire. Chaque version contient donc TOUTES les photos et se restaure entièrement. Un contrôle
// (restic diff) vérifie après chaque sauvegarde qu'aucun fantôme n'a été pris pour une photo modifiée.
//
// Accès : jeton du rôle « mpm_backup » (lecture seule) — jamais la clé maîtresse de Supabase.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync, spawn } from 'node:child_process';

// Références, puis espace « Affiches publicitaires » (tables séparées)
const TABLES = ['addresses', 'units', 'photos', 'transactions', 'poster_sites', 'poster_events', 'poster_photos'];
const HOST = 'mypinmap';
const TAG = 'mypinmap';
const KEEP = { daily: 30, monthly: 12 };
const MAX_HOURS = 26;
const TEST_MAX_DAYS = 35;
const env = (k, d) => process.env[k] ?? d;
const RESTIC = env('RESTIC_BIN', 'restic');
const DOSSIER = env('MPM_DOSSIER', '/tmp/mpm-sauvegarde');
const HERE = path.dirname(new URL(import.meta.url).pathname);
process.env.TZ = 'Europe/Brussels'; // jours et mois de conservation : calendrier belge

// ---------------------------------------------------------------- utilitaires
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
class Echec extends Error {}
const fail = (m) => { throw new Echec(m); };
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const human = (n) => n >= 1e9 ? `${(n / 1e9).toFixed(2)} Go` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} Mo` : `${Math.round(n / 1e3)} Ko`;
const SAFE_NAME = /^[0-9a-f-]{36}\/[0-9a-f-]{36}$/i;
// métriques de transfert depuis Supabase (servent aussi aux tests)
const transfer = { requests: 0, photos: 0, bytes: 0 };

function args() {
  const a = process.argv.slice(3); const o = {};
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith('--')) continue;
    const k = a[i].slice(2); const v = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true; o[k] = v;
  }
  return o;
}

function restic(argv, { json = false, input, allowFail = false, cwd } = {}) {
  const r = spawnSync(RESTIC, [...argv, ...(json ? ['--json'] : [])],
    { encoding: json ? 'utf8' : 'buffer', input, cwd, maxBuffer: 1 << 30, env: process.env });
  if (r.error) fail(`restic introuvable (${r.error.message})`);
  if (r.status !== 0 && !allowFail) fail(`restic ${argv[0]} : ${String(r.stderr).trim().split('\n').slice(-3).join(' ')}`);
  return r;
}
const resticJson = (argv) => { const out = restic(argv, { json: true }).stdout.trim(); return out ? JSON.parse(out) : null; };
const resticLines = (argv, opts = {}) => restic(argv, { ...opts, json: true }).stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l));

// ---------------------------------------------------------------- accès Supabase (lecture seule)
function source() {
  const url = env('MPM_URL'); const apikey = env('MPM_APIKEY'); const token = env('MPM_JETON');
  if (!url || !apikey || !token) fail('Configuration manquante : MPM_URL, MPM_APIKEY et MPM_JETON.');
  return { url: url.replace(/\/$/, ''), headers: { apikey, Authorization: `Bearer ${token}` }, token };
}
async function http(url, opts = {}, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      transfer.requests++;
      const r = await fetch(url, opts);
      if (r.status >= 500 && i < tries) throw new Error(`HTTP ${r.status}`);
      return r;
    } catch (e) {
      if (i >= tries) fail(`Supabase injoignable (${e.message})`);
      await sleep(1000 * 2 ** i);
    }
  }
}
async function restJson(src, p, init = {}) {
  const r = await http(`${src.url}/rest/v1/${p}`, { ...init, headers: { ...src.headers, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  const txt = await r.text();
  if (!r.ok) fail(`Lecture refusée (${p.split('?')[0]}) : HTTP ${r.status} ${txt.slice(0, 160)}`);
  return txt ? JSON.parse(txt) : null;
}
async function paginate(src, p, order) {
  const out = []; const page = 1000;
  for (let off = 0; ; off += page) {
    const rows = await restJson(src, `${p}${p.includes('?') ? '&' : '?'}order=${order}&limit=${page}&offset=${off}`);
    out.push(...rows);
    if (rows.length < page) return out;
  }
}
const rpc = (src, fn, body = {}) => restJson(src, `rpc/${fn}`, { method: 'POST', body: JSON.stringify(body) });
async function record(src, row) {
  try { await rpc(src, 'backup_record', { p: row }); } catch (e) { log('Journal non écrit :', e.message); }
}
function tokenExpiry(token) {
  try { return new Date(JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).exp * 1000); } catch { return null; }
}

// ---------------------------------------------------------------- versions (snapshots)
function snapshots() {
  return (resticJson(['snapshots', '--host', HOST, '--tag', TAG]) || []).sort((a, b) => a.time.localeCompare(b.time));
}
function snapshotFile(snap, rel) {
  const p = `/mypinmap/${rel}`; // la sauvegarde est faite depuis MPM_DOSSIER : chemins relatifs « mypinmap/… »
  return restic(['dump', snap.id, p]).stdout;
}

// ---------------------------------------------------------------- SAUVEGARDER
async function sauvegarder(o) {
  if (o.planifiee) {
    const h = new Intl.DateTimeFormat('fr-BE', { hour: '2-digit', hour12: false, timeZone: 'Europe/Brussels' }).format(new Date());
    if (Number(h) !== 3) { log(`Il est ${h} h à Bruxelles : la sauvegarde planifiée tourne à 03 h 17 (heure belge). Rien à faire.`); return; }
  }
  // MPM_TEST_DATE : date simulée d'une nuit (tests de conservation uniquement)
  const src = source(); const started = env('MPM_TEST_DATE') ? new Date(env('MPM_TEST_DATE')) : new Date(); const warnings = [];
  try {
    const root = path.join(DOSSIER, 'mypinmap');
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(path.join(root, 'donnees'), { recursive: true }); fs.mkdirSync(path.join(root, 'photos'), { recursive: true });

    // 1. Fiches, caractéristiques, historiques, notes, archives : export complet (quelques Mo au plus)
    const counts = {};
    for (const t of TABLES) {
      const rows = await paginate(src, `${t}?select=*`, 'id');
      counts[t] = rows.length;
      fs.writeFileSync(path.join(root, 'donnees', `${t}.json`), JSON.stringify(rows));
    }
    const schema = await rpc(src, 'backup_schema');
    if (!schema?.length) fail('Schéma de la base illisible.');
    fs.writeFileSync(path.join(root, 'donnees', 'schema.json'), JSON.stringify(schema));
    log(`Fiches exportées : ${TABLES.map((t) => `${t} ${counts[t]}`).join(', ')}`);

    // 2. Liste des photos (métadonnées seulement)
    const objects = await paginate(src, 'rpc/backup_photo_objects?select=*', 'name');
    for (const ob of objects) if (!SAFE_NAME.test(ob.name)) fail(`Nom de photo inattendu : ${ob.name}`);

    // 3. Version précédente et son manifeste (petit fichier) : base de l'incrémental
    const snaps = snapshots(); const prev = snaps.at(-1);
    let prevManifest = null;
    if (prev) {
      try { prevManifest = JSON.parse(snapshotFile(prev, 'manifeste.json')); } catch { warnings.push('manifeste précédent illisible : transfert complet'); }
    }
    const prevPhotos = prevManifest?.photos || {};

    // 4. Photos : seules les nouvelles ou modifiées sont téléchargées
    const manifest = { format: 1, application: 'MyPinMap', cree_le: started.toISOString(), tables: counts, photos: {} };
    const ghosts = new Set(); let reused = 0;
    const queue = [];
    for (const ob of objects) {
      const file = path.join(root, 'photos', ob.name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const mtime = new Date(ob.updated_at);
      const p = prevPhotos[ob.name];
      if (p && p.size === ob.size && p.etag === ob.etag && p.updated_at === ob.updated_at && p.sha256) {
        const fd = fs.openSync(file, 'w'); fs.ftruncateSync(fd, ob.size); fs.closeSync(fd); // fichier fantôme (creux)
        // (MPM_TEST_SABOTAGE=1 : décale la date du fantôme, uniquement pour prouver que le contrôle détecte l'erreur)
        const m2 = env('MPM_TEST_SABOTAGE') === '1' ? new Date(mtime.getTime() + 1000) : mtime;
        fs.utimesSync(file, m2, m2);
        manifest.photos[ob.name] = p; ghosts.add(`photos/${ob.name}`); reused++;
      } else queue.push({ ob, file, mtime });
    }
    const worker = async () => {
      for (let j; (j = queue.shift());) {
        const { ob, file, mtime } = j;
        const r = await http(`${src.url}/storage/v1/object/authenticated/photos/${ob.name}`, { headers: src.headers });
        if (!r.ok) fail(`Photo illisible (${ob.name}) : HTTP ${r.status}`);
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length !== ob.size) fail(`Photo incomplète (${ob.name}) : ${buf.length} octets au lieu de ${ob.size}`);
        if (/^[0-9a-f]{32}$/.test(ob.etag || '') && md5(buf) !== ob.etag) fail(`Photo altérée pendant le transfert (${ob.name})`);
        fs.writeFileSync(file, buf); fs.utimesSync(file, mtime, mtime);
        manifest.photos[ob.name] = { size: ob.size, etag: ob.etag, updated_at: ob.updated_at, mimetype: ob.mimetype, sha256: sha256(buf) };
        transfer.photos++; transfer.bytes += buf.length;
      }
    };
    await Promise.all([1, 2, 3, 4].map(worker));
    fs.writeFileSync(path.join(root, 'manifeste.json'), JSON.stringify(manifest, null, 1));
    log(`Photos : ${objects.length} au total · ${transfer.photos} nouvelles ou modifiées transférées (${human(transfer.bytes)}) · ${reused} reprises de la version précédente sans transfert`);

    // 5. Version chiffrée
    const bargs = ['backup', '--host', HOST, '--tag', TAG, '--ignore-inode', '--ignore-ctime', '--time', started.toISOString().replace('T', ' ').slice(0, 19)];
    if (prev && prevManifest) bargs.push('--parent', prev.id);
    process.env.TZ = 'UTC'; // --time ci-dessus est en UTC
    const out = resticLines([...bargs, 'mypinmap'].map(String), { cwd: DOSSIER });
    process.env.TZ = 'Europe/Brussels';
    const summary = out.find((l) => l.message_type === 'summary');
    if (!summary?.snapshot_id) fail('restic n’a pas créé de version.');
    log(`Version ${summary.snapshot_id.slice(0, 8)} : ${human(summary.data_added)} ajoutés au stockage (chiffrés, compressés)`);

    // 6. Contrôle de l'incrémental : aucun fantôme ne doit avoir été lu comme une photo modifiée
    if (prev && prevManifest && ghosts.size) {
      const diff = resticLines(['diff', prev.id, summary.snapshot_id]);
      const base = '/mypinmap/';
      const bad = diff.filter((d) => d.message_type === 'change' && d.modifier?.includes('M') && ghosts.has(d.path.replace(base, '')));
      if (bad.length) {
        restic(['forget', summary.snapshot_id]);
        fail(`Contrôle de l'incrémental : ${bad.length} photo(s) inchangée(s) relue(s) à tort ; version annulée.`);
      }
    }

    // 7. Conservation : 30 sauvegardes quotidiennes et 12 mensuelles
    restic(['forget', '--host', HOST, '--tag', TAG, '--keep-daily', String(KEEP.daily), '--keep-monthly', String(KEEP.monthly)]);
    const day = started.getDate();
    if (day === 1 || o.nettoyer) restic(['prune']);

    // 8. Intégrité : structure complète chaque nuit + 1/30 des données relues (tout le stockage relu chaque mois)
    restic(['check', ...(day <= 30 ? [`--read-data-subset=${day}/30`] : [])]);

    // 9. Verrou du stockage : vérifié chaque nuit, prolongé tous les 10 jours
    if (env('MPM_S3_PROTECTION', '1') === '1') {
      const st = spawnSync('python3', [path.join(HERE, 'stockage_s3.py'), 'etat'], { encoding: 'utf8' });
      if (st.status !== 0) fail(`Protection du stockage : ${(st.stderr || st.stdout).trim().split('\n').at(-1)}`);
      if (day % 10 === 0 || o.prolonger) {
        const pr = spawnSync('python3', [path.join(HERE, 'stockage_s3.py'), 'prolonger'], { encoding: 'utf8' });
        if (pr.status !== 0) fail(`Prolongation du verrou : ${pr.stderr.trim().split('\n').at(-1)}`);
      }
    }

    const all = snapshots();
    const stats = resticJson(['stats', '--mode', 'raw-data']);
    const exp = tokenExpiry(src.token);
    if (exp && exp - Date.now() < 30 * 86400e3) warnings.push(`le jeton d’accès de la sauvegarde expire le ${exp.toLocaleDateString('fr-BE')} : à renouveler`);
    await record(src, {
      kind: 'sauvegarde', ok: true, started_at: started.toISOString(), snapshot: summary.snapshot_id, versions: all.length,
      photos: objects.length, photos_transferred: transfer.photos, bytes_transferred: transfer.bytes,
      bytes_total: stats?.total_size ?? null, transactions: counts.transactions,
      message: warnings.length ? `Attention : ${warnings.join(' ; ')}` : null,
    });
    log(`Sauvegarde réussie · ${all.length} versions conservées · stockage ${human(stats?.total_size || 0)}`);
    fs.writeFileSync(path.join(DOSSIER, 'resultat.json'), JSON.stringify({ ok: true, snapshot: summary.snapshot_id, transfer, reused, versions: all.length, warnings }));
    if (warnings.some((w) => w.includes('expire'))) { console.error('ALERTE :', warnings.join(' ; ')); process.exitCode = 1; }
  } catch (e) {
    const msg = e instanceof Echec ? e.message : `Erreur inattendue : ${e.message}`;
    console.error('ÉCHEC DE LA SAUVEGARDE :', msg);
    await record(src, { kind: 'sauvegarde', ok: false, started_at: started.toISOString(), message: msg.slice(0, 480) });
    fs.mkdirSync(DOSSIER, { recursive: true });
    fs.writeFileSync(path.join(DOSSIER, 'resultat.json'), JSON.stringify({ ok: false, message: msg, transfer }));
    process.exitCode = 1;
  }
}

// ---------------------------------------------------------------- VEILLE (aucune sauvegarde ?)
async function veille(o) {
  const src = source(); const problems = [];
  const maxH = Number(o['max-heures'] || MAX_HOURS);
  const w = await rpc(src, 'backup_watch');
  const now = new Date(w.now);
  const age = (d) => (d ? (now - new Date(d)) / 3600e3 : Infinity);
  if (age(w.last_success) > maxH) problems.push(w.last_success
    ? `aucune sauvegarde réussie depuis ${Math.floor(age(w.last_success))} h (dernière : ${new Date(w.last_success).toLocaleString('fr-BE')})`
    : 'aucune sauvegarde réussie enregistrée');
  if (age(w.last_test_success) > TEST_MAX_DAYS * 24 && w.runs > 0 && !o['sans-test']) problems.push(`aucun test de restauration réussi depuis plus de ${TEST_MAX_DAYS} jours`);
  // Contrôle indépendant du journal : la dernière version présente dans le stockage
  let last = null;
  try { last = snapshots().at(-1); } catch (e) { problems.push(`stockage des sauvegardes illisible ou vidé (${e.message.slice(0, 160)})`); }
  if (!problems.length && (!last || (Date.now() - new Date(last.time)) / 3600e3 > maxH)) problems.push('aucune version récente dans le stockage des sauvegardes');
  if (problems.length) { console.error('ALERTE SAUVEGARDE :', problems.join(' ; ')); process.exitCode = 1; }
  else log(`Veille : dernière sauvegarde réussie il y a ${age(w.last_success).toFixed(1)} h — tout va bien.`);
  return problems;
}

// ---------------------------------------------------------------- VÉRIFIER une version (intégrité de chaque fichier)
function verifyVersion(id = 'latest', dir) {
  const snaps = snapshots();
  const snap = id === 'latest' ? snaps.at(-1) : snaps.find((s) => s.id.startsWith(id) || s.short_id === id);
  if (!snap) fail(`Version introuvable : ${id}`);
  dir = dir || fs.mkdtempSync(path.join(os.tmpdir(), 'mpm-verif-'));
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  restic(['restore', snap.id, '--target', dir]);
  const root = path.join(dir, 'mypinmap');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifeste.json')));
  const errors = []; let bytes = 0;
  for (const [name, m] of Object.entries(manifest.photos)) {
    const f = path.join(root, 'photos', name);
    if (!fs.existsSync(f)) { errors.push(`photo absente : ${name}`); continue; }
    const b = fs.readFileSync(f); bytes += b.length;
    if (b.length !== m.size || sha256(b) !== m.sha256) errors.push(`photo altérée : ${name}`);
  }
  const extra = fs.readdirSync(path.join(root, 'photos'), { recursive: true }).filter((n) => /\//.test(n) && SAFE_NAME.test(n) && !manifest.photos[n]);
  if (extra.length) errors.push(`${extra.length} photo(s) hors manifeste`);
  const data = {};
  for (const t of TABLES) {
    const f = path.join(root, 'donnees', `${t}.json`);
    // sauvegarde antérieure aux affiches : ces tables étaient simplement vides
    if (!fs.existsSync(f) && manifest.tables[t] == null) { data[t] = []; continue; }
    data[t] = JSON.parse(fs.readFileSync(f));
    if (data[t].length !== manifest.tables[t]) errors.push(`table ${t} : ${data[t].length} lignes au lieu de ${manifest.tables[t]}`);
  }
  const schema = JSON.parse(fs.readFileSync(path.join(root, 'donnees', 'schema.json')));
  return { snap, root, dir, manifest, data, schema, errors, photos: Object.keys(manifest.photos).length, bytes };
}
async function verifier(o) {
  const v = verifyVersion(o.version || 'latest');
  fs.rmSync(v.dir, { recursive: true, force: true });
  const res = { version: v.snap.short_id, date: v.snap.time, photos: v.photos, octets: v.bytes, tables: v.manifest.tables, erreurs: v.errors };
  console.log(JSON.stringify(res));
  if (v.errors.length) { console.error('ÉCHEC DE LA VÉRIFICATION :', v.errors.slice(0, 5).join(' ; ')); process.exitCode = 1; }
  return res;
}

// ---------------------------------------------------------------- RESTAURER (intégrale)
function psql(url, sql) {
  const f = path.join(os.tmpdir(), `mpm-${crypto.randomUUID()}.sql`);
  fs.writeFileSync(f, sql);
  const r = spawnSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', f], { encoding: 'utf8', maxBuffer: 1 << 28 });
  fs.rmSync(f, { force: true });
  if (r.status !== 0) fail(`Base de destination : ${(r.stderr || '').trim().split('\n').slice(-2).join(' ')}`);
  return r.stdout.trim();
}
const lit = (s) => { let tag; do tag = `$m${crypto.randomBytes(4).toString('hex')}$`; while (s.includes(tag)); return `${tag}${s}${tag}`; };

async function restaurer(o) {
  const t0 = Date.now();
  const { base, api } = o; const key = o['cle-service'];
  if (!base || !api || !key) fail('Indiquez --base (connexion administrateur), --api et --cle-service de la destination.');
  log(`Contrôle de la version ${o.version || 'latest'} avant restauration…`);
  const v = verifyVersion(o.version || 'latest');
  if (v.errors.length) fail(`Version endommagée, restauration annulée : ${v.errors.slice(0, 3).join(' ; ')}`);
  const H = { apikey: key, Authorization: `Bearer ${key}` };
  try {
    // Schéma (destination neuve)
    if (o['appliquer-schema']) {
      for (const m of v.schema) psql(base, `${m.statements.join(';\n')};`);
      log(`Schéma appliqué : ${v.schema.length} migrations (${v.schema.at(-1).version})`);
    }
    // Compte propriétaire de destination
    let owner;
    if (o['creer-compte']) {
      const r = await fetch(`${api}/auth/v1/admin/users`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: o.proprietaire || 'restauration@exemple.test', password: crypto.randomBytes(18).toString('base64url'), email_confirm: true }) });
      const j = await r.json(); if (!r.ok) fail(`Création du compte : ${JSON.stringify(j).slice(0, 160)}`); owner = j.id;
    } else {
      if (!o.proprietaire) fail('Indiquez --proprietaire (adresse e-mail du compte MyPinMap de destination).');
      owner = psql(base, `select id from auth.users where lower(email) = lower(${lit(o.proprietaire)});`);
      if (!/^[0-9a-f-]{36}$/.test(owner)) fail('Compte de destination introuvable.');
    }
    const oldOwners = new Set(TABLES.flatMap((t) => v.data[t].map((r) => r.owner_id)));
    const map = (rows) => rows.map((r) => ({ ...r, owner_id: owner }));
    const existing = Number(psql(base, `select (select count(*) from public.addresses) + (select count(*) from public.photos) + (select count(*) from public.poster_sites);`));
    if (existing && !o.remplacer) fail(`La destination contient déjà ${existing} fiches : ajoutez --remplacer pour les remplacer par la sauvegarde.`);

    // Données : une seule transaction, horodatages d'origine conservés
    let sql = 'begin;\nset local session_replication_role = replica;\n';
    if (o.remplacer) sql += 'delete from public.poster_photos; delete from public.poster_events; delete from public.poster_sites; delete from public.transactions; delete from public.photos; delete from public.units; delete from public.addresses;\n';
    for (const t of TABLES) sql += `insert into public.${t} select * from jsonb_populate_recordset(null::public.${t}, ${lit(JSON.stringify(map(v.data[t])))}::jsonb);\n`;
    // contrôle des liens (les contraintes sont suspendues pendant le chargement)
    sql += `do $$ begin
      if exists (select 1 from public.units u left join public.addresses a on a.id = u.address_id where a.id is null)
        or exists (select 1 from public.transactions t left join public.units u on u.id = t.unit_id where u.id is null)
        or exists (select 1 from public.photos p left join public.transactions t on t.id = p.transaction_id where p.transaction_id is not null and t.id is null)
        or exists (select 1 from public.poster_events e left join public.poster_sites s on s.id = e.site_id where s.id is null)
        or exists (select 1 from public.poster_photos p left join public.poster_sites s on s.id = p.site_id where s.id is null)
      then raise exception 'Liens incohérents dans la sauvegarde'; end if; end $$;\ncommit;\n`;
    psql(base, sql);
    log(`Fiches restaurées : ${TABLES.map((t) => `${t} ${v.data[t].length}`).join(', ')}`);

    // Photos : remises dans l'espace privé, au nom du compte de destination
    const names = Object.keys(v.manifest.photos); let up = 0;
    const queue = [...names];
    const worker = async () => {
      for (let n; (n = queue.shift());) {
        const dest = `${owner}/${n.split('/')[1]}`;
        const body = fs.readFileSync(path.join(v.root, 'photos', n));
        const r = await fetch(`${api}/storage/v1/object/photos/${dest}`, { method: 'POST',
          headers: { ...H, 'Content-Type': v.manifest.photos[n].mimetype || 'image/jpeg', 'x-upsert': 'true' }, body });
        if (!r.ok) fail(`Photo non restaurée (${dest}) : HTTP ${r.status} ${(await r.text()).slice(0, 120)}`);
        up++;
      }
    };
    await Promise.all([1, 2, 3, 4].map(worker));
    if (o.remplacer) {
      const keep = new Set(names.map((n) => `${owner}/${n.split('/')[1]}`));
      const extra = psql(base, `select name from storage.objects where bucket_id = 'photos';`).split('\n').filter((n) => n && !keep.has(n));
      for (const n of extra) await fetch(`${api}/storage/v1/object/photos/${n}`, { method: 'DELETE', headers: H });
    }
    log(`Photos restaurées : ${up}`);

    // Vérification après restauration : chaque ligne et chaque photo
    const errors = [];
    if (o.verifier !== 'non') {
      for (const t of TABLES) {
        const j = lit(JSON.stringify(map(v.data[t])));
        const d = psql(base, `select (select count(*) from (select * from jsonb_populate_recordset(null::public.${t}, ${j}::jsonb) except select * from public.${t}) a)
          || '/' || (select count(*) from (select * from public.${t} except select * from jsonb_populate_recordset(null::public.${t}, ${j}::jsonb)) b);`);
        if (d !== '0/0') errors.push(`table ${t} différente (${d})`);
      }
      const q2 = [...names];
      const check = async () => {
        for (let n; (n = q2.shift());) {
          const r = await fetch(`${api}/storage/v1/object/authenticated/photos/${owner}/${n.split('/')[1]}`, { headers: H });
          const b = Buffer.from(await r.arrayBuffer());
          if (!r.ok || sha256(b) !== v.manifest.photos[n].sha256) errors.push(`photo ${n.split('/')[1]} différente après restauration`);
        }
      };
      await Promise.all([1, 2, 3, 4].map(check));
    }
    const res = { version: v.snap.short_id, date: v.snap.time, owner, anciens_proprietaires: [...oldOwners], tables: v.manifest.tables,
      photos: names.length, octets: v.bytes, erreurs: errors, secondes: Math.round((Date.now() - t0) / 1000) };
    if (errors.length) fail(`Restauration incomplète : ${errors.slice(0, 3).join(' ; ')}`);
    log(`Restauration intégrale vérifiée : ${names.length} photos identiques (empreintes SHA-256), toutes les fiches identiques.`);
    return res;
  } finally { fs.rmSync(v.dir, { recursive: true, force: true }); }
}

async function testRestauration(o) {
  const src = source(); const started = new Date();
  try {
    const res = await restaurer({ ...o, 'appliquer-schema': true, 'creer-compte': true, verifier: 'oui' });
    await record(src, { kind: 'test_restauration', ok: true, started_at: started.toISOString(), snapshot: (snapshots().find((s) => s.short_id === res.version) || {}).id,
      photos: res.photos, transactions: res.tables.transactions, bytes_total: res.octets,
      message: `Restauration intégrale vérifiée en environnement isolé (${res.secondes} s)` });
    console.log(JSON.stringify(res));
    return res;
  } catch (e) {
    const msg = e.message || String(e);
    console.error('ÉCHEC DU TEST DE RESTAURATION :', msg);
    await record(src, { kind: 'test_restauration', ok: false, started_at: started.toISOString(), message: msg.slice(0, 480) });
    process.exitCode = 1;
  }
}

// ---------------------------------------------------------------- point d'entrée
const commands = { sauvegarder, veille, verifier, restaurer, 'test-restauration': testRestauration };
const cmd = process.argv[2];
if (!commands[cmd]) {
  console.error(`Commandes : ${Object.keys(commands).join(', ')}`); process.exit(2);
}
commands[cmd](args()).catch((e) => { console.error(e instanceof Echec ? e.message : e); process.exitCode = 1; });
