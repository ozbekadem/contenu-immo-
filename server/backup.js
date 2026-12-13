// Sauvegardes : une archive .tar.gz contenant la base SQLite (copie cohérente) et les photos.
import fs from 'node:fs';
import path from 'node:path';
import * as tar from 'tar';
import { db } from './db.js';
import { config, paths } from './config.js';

const stamp = () => new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', 'h');

export async function createBackup(dir = paths.backups, label = 'sauvegarde') {
  fs.mkdirSync(dir, { recursive: true });
  const work = fs.mkdtempSync(path.join(config.dataDir, '.tmp-backup-'));
  try {
    await db.backup(path.join(work, 'mypinmap.sqlite'));
    fs.writeFileSync(path.join(work, 'LISEZMOI.txt'),
      `Sauvegarde ${config.appName} du ${new Date().toLocaleString('fr-BE')}\n` +
      'Contenu : mypinmap.sqlite (base de données) et photos/.\n' +
      'Restauration : npm run restore -- <chemin de cette archive>\n');
    fs.cpSync(paths.photos, path.join(work, 'photos'), { recursive: true });
    const file = path.join(dir, `${label}-${stamp()}.tar.gz`);
    await tar.c({ gzip: true, file, cwd: work }, ['mypinmap.sqlite', 'LISEZMOI.txt', 'photos']);
    return file;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

export function pruneBackups(dir = paths.backups, prefix = 'auto', keep = config.autoBackupKeep) {
  const files = fs.readdirSync(dir).filter((f) => f.startsWith(prefix + '-') && f.endsWith('.tar.gz')).sort();
  for (const f of files.slice(0, Math.max(0, files.length - keep))) fs.rmSync(path.join(dir, f));
}

// Copie de la sauvegarde hors de la machine : BACKUP_COPY_DIR peut pointer vers un dossier
// synchronisé (OneDrive, Google Drive, iCloud…), un disque externe ou un partage réseau.
export function copyOffMachine(file) {
  const dir = process.env.BACKUP_COPY_DIR;
  if (!dir) return;
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(file, path.join(dir, path.basename(file)));
    pruneBackups(dir, 'auto');
    console.log('Copie de la sauvegarde vers', dir);
  } catch (e) {
    console.error('Copie de la sauvegarde impossible vers', dir, ':', e.message);
  }
}

// Sauvegarde automatique quotidienne (au démarrage puis toutes les 24 h)
export function scheduleAutoBackup() {
  const run = async () => {
    try {
      const last = fs.readdirSync(paths.backups).filter((f) => f.startsWith('auto-')).sort().pop();
      const lastTime = last ? fs.statSync(path.join(paths.backups, last)).mtimeMs : 0;
      if (Date.now() - lastTime > 20 * 3600e3) {
        const f = await createBackup(paths.backups, 'auto');
        pruneBackups();
        console.log('Sauvegarde automatique :', f);
        copyOffMachine(f);
      }
    } catch (e) { console.error('Sauvegarde automatique échouée :', e.message); }
  };
  setTimeout(run, 10_000).unref();
  setInterval(run, 3600e3).unref();
}
