import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { config, paths } from './config.js';
import { db } from './db.js';
import { login, logout, requireAuth, isAuthenticated, accountExists } from './auth.js';
import * as repo from './repo.js';
import * as geo from './geo.js';
import { isId, PROPERTY_TYPES, CONDITIONS, PEB } from './validate.js';
import { createBackup, scheduleAutoBackup } from './backup.js';
import { removeDemo } from './demo-data.js';

const app = express();
app.set('trust proxy', 'loopback, linklocal, uniquelocal');
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
});
app.use(express.json({ limit: '200kb' }));

const publicDir = path.join(config.root, 'public');

// Pages HTML : le nom de l'application est injecté depuis la configuration
const htmlCache = new Map();
function renderHtml(file) {
  if (!htmlCache.has(file) || process.env.NODE_ENV !== 'production') {
    htmlCache.set(file, fs.readFileSync(path.join(publicDir, file), 'utf8'));
  }
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  return htmlCache.get(file).replaceAll('{{APP_NAME}}', esc(config.appName)).replaceAll('{{APP_TAGLINE}}', esc(config.tagline));
}
app.get(['/', '/index.html'], (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(renderHtml('index.html'));
});
app.get('/manifest.webmanifest', (req, res) => {
  res.type('application/manifest+json').send(JSON.stringify({
    name: config.appName, short_name: config.appName, description: config.tagline, lang: 'fr-BE',
    start_url: '/', display: 'standalone', background_color: '#F6F4EF', theme_color: '#14323A',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }));
});
app.use('/vendor/leaflet', express.static(path.join(config.root, 'node_modules/leaflet/dist'), { maxAge: '7d' }));
app.use('/vendor/inter', express.static(path.join(config.root, 'node_modules/@fontsource-variable/inter'), { maxAge: '30d' }));
app.use(express.static(publicDir, { index: false, maxAge: 0, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));

// ---- API publique (avant connexion) ----
const api = express.Router();
api.get('/session', (req, res) => {
  res.json({
    authenticated: isAuthenticated(req), accountConfigured: accountExists(),
    appName: config.appName, tagline: config.tagline,
  });
});
api.post('/login', login);
api.post('/logout', logout);

// ---- API privée ----
api.use(requireAuth);
api.use((req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

api.get('/config', (req, res) => res.json({
  appName: config.appName, tagline: config.tagline, mapStart: config.mapStart, basemap: config.defaultBasemap,
  propertyTypes: PROPERTY_TYPES, conditions: CONDITIONS, peb: PEB,
}));
api.get('/references', (req, res) => res.json({ addresses: repo.listAll(), stats: repo.stats() }));
api.get('/units/:id', (req, res) => {
  const u = repo.getUnit(req.params.id);
  if (!u) return res.status(404).json({ error: 'Référence introuvable.' });
  res.json(u);
});
api.post('/save', (req, res) => {
  const r = repo.save(req.body);
  res.status(r.status).json(r.body);
});
api.post('/transactions/:id/archive', (req, res) => {
  if (!repo.setArchived(req.params.id, true)) return res.status(404).json({ error: 'Référence introuvable.' });
  res.json({ ok: true });
});
api.post('/transactions/:id/restore', (req, res) => {
  if (!repo.setArchived(req.params.id, false)) return res.status(404).json({ error: 'Référence introuvable.' });
  res.json({ ok: true });
});
api.get('/archives', (req, res) => res.json(repo.listArchived()));

// Photos (stockées sur disque, servies uniquement après connexion)
api.post('/photos/:id', express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '12mb' }), (req, res) => {
  const id = req.params.id;
  if (!isId(id)) return res.status(400).json({ error: 'Identifiant invalide.' });
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Format de photo non pris en charge (JPEG, PNG ou WebP).' });
  const exists = db.prepare('SELECT 1 FROM photos WHERE id = ?').get(id);
  if (!exists) {
    const file = path.join(paths.photos, id);
    fs.writeFileSync(file + '.part', req.body);
    fs.renameSync(file + '.part', file);
    db.prepare('INSERT INTO photos(id, mime, bytes, created_at) VALUES (?,?,?,?)')
      .run(id, req.headers['content-type'], req.body.length, new Date().toISOString());
  }
  res.json({ ok: true, id });
});
api.get('/photos/:id', (req, res) => {
  const row = isId(req.params.id) && db.prepare('SELECT mime FROM photos WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).end();
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.type(row.mime).sendFile(path.join(paths.photos, req.params.id));
});

// Géocodage
const geoErr = (res, e) => res.status(502).json({ error: 'Le service d’adresses ne répond pas. Vous pouvez placer le repère manuellement.', detail: e.message });
api.get('/geo/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 3) return res.json([]);
  const lat = Number(req.query.lat), lng = Number(req.query.lng);
  try { res.json(await geo.searchAddresses(q, Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : config.mapStart)); }
  catch (e) { geoErr(res, e); }
});
api.get('/geo/geocode', async (req, res) => {
  const { street, number, postal_code, localite } = req.query;
  if (!street || !/^\d{4}$/.test(postal_code || '')) return res.status(400).json({ error: 'Indiquez au moins la rue et le code postal.' });
  try { res.json(await geo.geocode({ street, number, postal_code, localite })); } catch (e) { geoErr(res, e); }
});
api.get('/geo/reverse', async (req, res) => {
  try { res.json(await geo.reverse(Number(req.query.lat), Number(req.query.lng))); } catch (e) { geoErr(res, e); }
});

// Sauvegarde téléchargeable et données de démonstration
api.get('/backup', async (req, res) => {
  try {
    const file = await createBackup(paths.backups, 'telechargement');
    res.download(file, path.basename(file), () => fs.rm(file, () => {}));
  } catch (e) { res.status(500).json({ error: 'La sauvegarde a échoué : ' + e.message }); }
});
api.post('/demo/remove', (req, res) => res.json({ ok: true, removed: removeDemo() }));

app.use('/api', api);
app.use('/api', (req, res) => res.status(404).json({ error: 'Adresse inconnue.' }));
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ error: err.type === 'entity.too.large' ? 'Fichier trop volumineux.' : 'Erreur interne du serveur.' });
});

if (!accountExists()) {
  console.warn('\n⚠  Aucun compte configuré. Lancez « npm run setup » pour créer votre identifiant et votre mot de passe.\n');
}
scheduleAutoBackup();
app.listen(config.port, config.host, () => {
  console.log(`${config.appName} démarré sur http://localhost:${config.port}`);
});
