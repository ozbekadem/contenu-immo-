// Crée une sauvegarde complète (base + photos) dans data/backups, ou dans le dossier indiqué.
// Usage : npm run backup            → data/backups/sauvegarde-AAAA-MM-JJ_HHhMM.tar.gz
//         npm run backup -- /chemin/vers/dossier
import { createBackup } from '../server/backup.js';
const file = await createBackup(process.argv[2] || undefined, 'sauvegarde');
console.log('Sauvegarde créée :', file);
