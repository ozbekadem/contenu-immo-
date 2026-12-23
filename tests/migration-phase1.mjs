// Test de la migration de la phase 1 sur une base JETABLE (créée puis supprimée), avec des cas difficiles :
// lot à une transaction, lot à trois transactions, transaction la plus récente archivée, valeurs inconnues, terrain.
// Vérifie : rien n'est supprimé, rien n'est inventé, reprises marquées « à vérifier », copie de sécurité des lots,
// puis qu'un enregistrement ultérieur ne modifie jamais une ancienne transaction ; enfin la migration de clôture
// (compromis ou acte) : rien n'est modifié ni inventé, contrôles côté serveur.
// Usage : DB_URL=postgresql://…@127.0.0.1:54322/postgres node tests/migration-phase1.mjs   (base locale uniquement)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const DB_URL = process.env.DB_URL;
if (!DB_URL || !/127\.0\.0\.1|localhost/.test(DB_URL)) { console.error('DB_URL locale requise.'); process.exit(1); }
const TEST_DB = 'mpm_migration_test';
const testUrl = DB_URL.replace(/\/[^/?]+(\?|$)/, `/${TEST_DB}$1`);
const MIG = new URL('../supabase/migrations/', import.meta.url).pathname;
const psql = (url, sql) => execFileSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', sql], { encoding: 'utf8' }).trim();
const psqlFile = (url, file) => execFileSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-q', '-f', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const rows = (sql) => JSON.parse(psql(testUrl, `select coalesce(json_agg(x), '[]') from (${sql}) x`));

const results = [];
const step = (name, fn) => {
  process.stdout.write(`• ${name} … `);
  try { fn(); results.push([name, 'OK']); console.log('OK'); } catch (e) { results.push([name, 'ÉCHEC']); console.log('ÉCHEC\n  ', e.message.split('\n').slice(0, 6).join('\n   ')); }
};

psql(DB_URL, `drop database if exists ${TEST_DB}`);
psql(DB_URL, `create database ${TEST_DB}`);
try {
  // Environnement minimal équivalent à Supabase (compte, espace photos) pour appliquer les migrations
  psql(testUrl, `
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;
    grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;`);
  const files = fs.readdirSync(MIG).filter((f) => f.endsWith('.sql')).sort();
  const phase1 = files.find((f) => f.includes('phase1'));
  for (const f of files.filter((x) => x < phase1)) psqlFile(testUrl, MIG + f);

  // Données v1/v2 avec cas difficiles
  const O = '11111111-0000-4000-8000-000000000001';
  psql(testUrl, `
    insert into auth.users values ('${O}');
    insert into public.addresses (id, owner_id, street, number, postal_code, localite, commune, lat, lng) values
      ('a0000000-0000-4000-8000-000000000001', '${O}', 'Rue Fictive', '1', '6060', 'Gilly', 'Charleroi', 50.42, 4.49);
    insert into public.units (id, owner_id, address_id, label, property_type, bedrooms, living_area, land_area, garden, terrace, parking) values
      ('b0000000-0000-4000-8000-000000000001', '${O}', 'a0000000-0000-4000-8000-000000000001', null, 'maison', 3, 140, 300, 1, 0, null),
      ('b0000000-0000-4000-8000-000000000002', '${O}', 'a0000000-0000-4000-8000-000000000001', 'Rez', 'appartement', 2, 85, null, 0, 1, 0),
      ('b0000000-0000-4000-8000-000000000003', '${O}', 'a0000000-0000-4000-8000-000000000001', 'Bte 3', 'studio', 0, 32, null, null, null, null),
      ('b0000000-0000-4000-8000-000000000004', '${O}', 'a0000000-0000-4000-8000-000000000001', 'Parcelle', 'terrain', null, null, 820, null, null, null);
    insert into public.transactions (id, owner_id, unit_id, kind, tx_date, price, asking_price, rent, charges, condition, peb, created_at) values
      ('c0000000-0000-4000-8000-000000000001', '${O}', 'b0000000-0000-4000-8000-000000000001', 'vente', '2024-05-02', 250000, 265000, null, null, 'bon', 'C', now()),
      ('c0000000-0000-4000-8000-000000000002', '${O}', 'b0000000-0000-4000-8000-000000000002', 'vente', '2015-03-01', 120000, null, null, null, 'a_renover', 'F', now()),
      ('c0000000-0000-4000-8000-000000000003', '${O}', 'b0000000-0000-4000-8000-000000000002', 'location', '2019-06-01', null, null, 610, 40, 'bon', 'D', now()),
      ('c0000000-0000-4000-8000-000000000004', '${O}', 'b0000000-0000-4000-8000-000000000002', 'location', '2023-09-01', null, null, 690, 50, 'renove', 'B', now()),
      ('c0000000-0000-4000-8000-000000000005', '${O}', 'b0000000-0000-4000-8000-000000000003', 'location', '2020-01-15', null, null, 480, null, null, null, now()),
      ('c0000000-0000-4000-8000-000000000006', '${O}', 'b0000000-0000-4000-8000-000000000003', 'location', '2024-02-01', null, null, 520, null, null, null, now()),
      ('c0000000-0000-4000-8000-000000000007', '${O}', 'b0000000-0000-4000-8000-000000000004', 'vente', '2022-11-10', 61000, null, null, null, null, null, now());
    update public.transactions set archived_at = now() where id = 'c0000000-0000-4000-8000-000000000006';`);
  const before = rows('select * from public.transactions order by id');
  const unitsBefore = rows('select id, property_type, bedrooms, living_area, land_area, garden, terrace, parking from public.units order by id');

  step('Migration appliquée sans erreur', () => { psqlFile(testUrl, MIG + phase1); });

  const tx = Object.fromEntries(rows('select * from public.transactions order by id').map((t) => [t.id.slice(-1), t]));
  step('Aucune donnée supprimée ni modifiée (prix, dates, notes, archives)', () => {
    const after = rows('select * from public.transactions order by id');
    assert.equal(after.length, before.length);
    for (const b of before) {
      const a = after.find((x) => x.id === b.id);
      for (const k of ['kind', 'tx_date', 'price', 'asking_price', 'rent', 'charges', 'condition', 'peb', 'notes', 'archived_at', 'unit_id']) assert.deepEqual(a[k], b[k], `${b.id} ${k}`);
    }
    assert.deepEqual(rows('select id, property_type, bedrooms, living_area, land_area, garden, terrace, parking from public.units order by id'), unitsBefore, 'lots inchangés');
    assert.deepEqual(rows('select id, property_type, bedrooms, living_area, land_area, garden, terrace, parking from private.units_avant_phase1 order by id'), unitsBefore, 'copie de sécurité des lots');
  });
  step('Lot à une seule transaction : caractéristiques recopiées et marquées « à vérifier »', () => {
    const t = tx['1'];
    assert.deepEqual([t.property_type, t.bedrooms, Number(t.living_area), Number(t.land_area), t.garden, t.terrace, t.parking, t.features_review], ['maison', 3, 140, 300, 1, 0, null, 'reprise']);
  });
  step('Lot à trois transactions : seule la plus récente reprend le lot, les anciennes restent « Inconnu »', () => {
    assert.deepEqual([tx['4'].bedrooms, Number(tx['4'].living_area), tx['4'].terrace, tx['4'].features_review], [2, 85, 1, 'reprise']);
    for (const k of ['2', '3']) {
      const t = tx[k];
      assert.deepEqual([t.property_type, t.bedrooms, t.living_area, t.land_area, t.garden, t.terrace, t.parking, t.features_review], ['appartement', null, null, null, null, null, null, 'inconnue'], `transaction ${k}`);
    }
  });
  step('Transaction la plus récente archivée : la reprise va à la transaction active', () => {
    assert.equal(tx['5'].features_review, 'reprise'); assert.equal(Number(tx['5'].living_area), 32); assert.equal(tx['5'].bedrooms, 0);
    assert.equal(tx['6'].features_review, 'inconnue'); assert.equal(tx['6'].living_area, null);
  });
  step('Valeurs inconnues et terrain : inconnu reste vide (jamais 0) ; dates exactes ; aucune commercialisation inventée', () => {
    assert.deepEqual([tx['7'].property_type, tx['7'].bedrooms, tx['7'].living_area, Number(tx['7'].land_area), tx['7'].garden], ['terrain', null, null, 820, null]);
    assert.equal(tx['1'].parking, null);
    for (const t of Object.values(tx)) {
      assert.equal(t.tx_date_precision, 'jour');
      assert.deepEqual([t.listed_on, t.closing_date, t.price_changes], [null, null, []]);
    }
  });
  step('Après migration : une nouvelle vente ne modifie jamais l’ancienne ; le lot suit la plus récente', () => {
    psql(testUrl, `set role authenticated; set test.uid = '${O}';
      select public.save_reference(
        '{"id":"a0000000-0000-4000-8000-000000000001","street":"Rue Fictive","number":"1","postal_code":"6060","localite":"Gilly","commune":"Charleroi","lat":50.42,"lng":4.49}',
        '{"id":"b0000000-0000-4000-8000-000000000001"}',
        '{"id":"c0000000-0000-4000-8000-000000000009","kind":"vente","tx_date":"2025-06-01","price":310000,"property_type":"maison","bedrooms":4,"living_area":175,"listed_on":"2025-02-01","price_changes":[{"date":"2025-04-01","amount":325000}]}')`);
    const [old] = rows(`select * from public.transactions where id = 'c0000000-0000-4000-8000-000000000001'`);
    assert.deepEqual([old.bedrooms, Number(old.living_area), old.features_review], [3, 140, 'reprise'], 'ancienne vente intacte');
    const [u] = rows(`select * from public.units where id = 'b0000000-0000-4000-8000-000000000001'`);
    assert.deepEqual([u.bedrooms, Number(u.living_area)], [4, 175], 'situation actuelle du lot');
    const [n] = rows(`select * from public.transactions where id = 'c0000000-0000-4000-8000-000000000009'`);
    assert.deepEqual(n.price_changes, [{ date: '2025-04-01', amount: 325000 }]);
  });
  step('Commerce transformé en appartement : chaque transaction garde son type', () => {
    psql(testUrl, `set role authenticated; set test.uid = '${O}';
      select public.save_reference(
        '{"id":"a0000000-0000-4000-8000-000000000001","street":"Rue Fictive","number":"1","postal_code":"6060","localite":"Gilly","commune":"Charleroi","lat":50.42,"lng":4.49}',
        '{"id":"b0000000-0000-4000-8000-000000000002","label":"Rez"}',
        '{"id":"c0000000-0000-4000-8000-000000000002","kind":"vente","tx_date":"2015-03-01","price":120000,"property_type":"commerce","living_area":95}')`);
    const r = rows(`select id, property_type from public.transactions where unit_id = 'b0000000-0000-4000-8000-000000000002' order by tx_date`);
    assert.deepEqual(r.map((x) => x.property_type), ['commerce', 'appartement', 'appartement']);
    const [u] = rows(`select property_type from public.units where id = 'b0000000-0000-4000-8000-000000000002'`);
    assert.equal(u.property_type, 'appartement');
  });
  // ---- Clôture de la phase 1 : nature de la date d'une vente (compromis ou acte)
  const dateActe = files.find((f) => f.includes('date_acte'));
  psql(testUrl, `update public.transactions set closing_date = '2024-07-15' where id = 'c0000000-0000-4000-8000-000000000001'`);
  const beforeActe = rows('select * from public.transactions order by id');
  step('Compromis ou acte : migration de clôture sans rien inventer', () => {
    psqlFile(testUrl, MIG + dateActe);
    const after = rows('select * from public.transactions order by id');
    assert.equal(after.length, beforeActe.length);
    after.forEach((t, i) => {
      // updated_at : date technique de modification, mise à jour automatiquement sur la seule vente complétée
      const { tx_date_event, updated_at, ...rest } = t;
      const { updated_at: _u, ...prev } = beforeActe[i];
      assert.deepEqual(rest, prev, `transaction ${t.id} inchangée`);
      // seule déduction certaine : une vente qui a une date d'acte distincte a une date de compromis
      assert.equal(tx_date_event, t.id.endsWith('001') ? 'compromis' : null, `nature de la date ${t.id}`);
    });
  });
  step('Compromis ou acte : contrôles côté serveur', () => {
    const save = (tx) => psql(testUrl, `set role authenticated; set test.uid = '${O}';
      select public.save_reference(
        '{"id":"a0000000-0000-4000-8000-000000000001","street":"Rue Fictive","number":"1","postal_code":"6060","localite":"Gilly","commune":"Charleroi","lat":50.42,"lng":4.49}',
        '{"id":"b0000000-0000-4000-8000-000000000001"}', '${JSON.stringify(tx)}')`);
    const base = { id: 'c0000000-0000-4000-8000-00000000000a', kind: 'vente', tx_date: '2025-09-01', price: 300000, property_type: 'maison', listed_on: '2025-05-01' };
    assert.throws(() => save({ ...base, tx_date_event: 'acte', closing_date: '2025-11-01' }), /déjà celle de l’acte/);
    save({ ...base, tx_date_event: 'acte' });
    let [t] = rows(`select tx_date_event, closing_date from public.transactions where id = '${base.id}'`);
    assert.deepEqual(t, { tx_date_event: 'acte', closing_date: null });
    save({ ...base, tx_date_event: null, closing_date: '2025-11-01' });
    [t] = rows(`select tx_date_event from public.transactions where id = '${base.id}'`);
    assert.equal(t.tx_date_event, 'compromis', 'date d’acte distincte : la date de la vente est celle du compromis');
    save({ ...base, kind: 'location', price: null, rent: 800, tx_date_event: 'acte', closing_date: null });
    [t] = rows(`select tx_date_event from public.transactions where id = '${base.id}'`);
    assert.equal(t.tx_date_event, null, 'location : sans objet');
    assert.throws(() => psql(testUrl, `update public.transactions set tx_date_event = 'acte', closing_date = '2025-12-01' where id = 'c0000000-0000-4000-8000-000000000007'`), /date_event_check/);
  });
} finally {
  psql(DB_URL, `drop database if exists ${TEST_DB}`);
}
console.log('\nRésumé :');
for (const [n, s] of results) console.log(`  ${s === 'OK' ? '✔' : '✘'} ${n}`);
process.exit(results.every(([, s]) => s === 'OK') ? 0 : 1);
