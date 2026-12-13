// Restaure une sauvegarde .tar.gz (base + photos). ARRÊTEZ LE SERVEUR AVANT.
// Usage : npm run restore -- chemin/vers/sauvegarde-....tar.gz
// Les données actuelles sont d'abord mises de côté dans data/avant-restauration-<date>/.
import fs from 'node:fs';
import path from 'node:path';
import * as tar from 'tar';
import Database from 'better-sqlite3';
import { config, paths } from '../server/config.js';

const archive = process.argv[2];
if (!archive || !fs.existsSync(archive)) {
  console.error('Indiquez le fichier de sauvegarde : npm run restore -- data/backups/sauvegarde-....tar.gz');
  process.exit(1);
}
const work = fs.mkdtempSync(path.join(config.dataDir, '.tmp-restore-'));
await tar.x({ file: archive, cwd: work });
const dbFile = path.join(work, 'mypinmap.sqlite');
if (!fs.existsSync(dbFile)) { console.error('Archive invalide : mypinmap.sqlite absent.'); process.exit(1); }
const check = new Database(dbFile, { readonly: true });
const ok = check.pragma('integrity_check', { simple: true });
const n = check.prepare('SELECT COUNT(*) n FROM transactions').get().n;
check.close();
if (ok !== 'ok') { console.error('Archive corrompue :', ok); process.exit(1); }

const aside = path.join(config.dataDir, 'avant-restauration-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-'));
fs.mkdirSync(aside, { recursive: true });
for (const f of ['mypinmap.sqlite', 'mypinmap.sqlite-wal', 'mypinmap.sqlite-shm']) {
  const p = path.join(config.dataDir, f);
  if (fs.existsSync(p)) fs.renameSync(p, path.join(aside, f));
}
if (fs.existsSync(paths.photos)) fs.renameSync(paths.photos, path.join(aside, 'photos'));
fs.copyFileSync(dbFile, paths.db);
fs.cpSync(path.join(work, 'photos'), paths.photos, { recursive: true });
fs.rmSync(work, { recursive: true, force: true });
console.log(`Restauration terminée : ${n} transactions. Anciennes données conservées dans ${aside}`);
console.log('Vous pouvez redémarrer le serveur.');
