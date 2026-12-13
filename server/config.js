// Paramètres centraux de l'application.
// Le nom de l'application est provisoire : il se change ici (ou via la variable APP_NAME)
// sans toucher aux fiches ni aux données.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const config = {
  appName: process.env.APP_NAME || 'MyPinMap',
  tagline: process.env.APP_TAGLINE || 'Mes ventes et locations à la carte',
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  root,
  dataDir: path.resolve(process.env.DATA_DIR || path.join(root, 'data')),
  // Cookie « Secure » : activé automatiquement derrière HTTPS (voir README)
  cookieSecure: process.env.COOKIE_SECURE === '1',
  sessionDays: Number(process.env.SESSION_DAYS || 90),
  // Point de départ de la carte au premier lancement : région de Charleroi
  mapStart: { lat: 50.4108, lng: 4.4446, zoom: 13 },
  // Fond de carte par défaut : 'osm' (OpenStreetMap) ou 'spw' (fond de plan du Service public de Wallonie)
  defaultBasemap: process.env.BASEMAP === 'spw' ? 'spw' : 'osm',
  // Géocodage : service ICAR du SPW (gratuit, sans clé). Régions interrogées.
  geocodeScopes: (process.env.GEOCODE_SCOPES || 'WAL').split(',').map((s) => s.trim()).filter(Boolean),
  autoBackupKeep: Number(process.env.AUTO_BACKUP_KEEP || 14),
};

export const paths = {
  db: path.join(config.dataDir, 'mypinmap.sqlite'),
  photos: path.join(config.dataDir, 'photos'),
  backups: path.join(config.dataDir, 'backups'),
};
