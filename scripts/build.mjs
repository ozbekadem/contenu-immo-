// Construit le site statique publié par Netlify (dossier dist/).
// Variables d'environnement (Netlify › Project configuration › Environment variables) :
//   SUPABASE_URL              ex. https://abcdefghijkl.supabase.co
//   SUPABASE_PUBLISHABLE_KEY  clé publique « sb_publishable_… » (ou l'ancienne clé « anon »)
//   APP_NAME (facultatif)     nom affiché, « MyPinMap » par défaut
//   BASEMAP (facultatif)      osm (défaut) ou spw
// Aucune clé secrète n'est acceptée : la construction échoue si on en fournit une par erreur.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

// Fichier .env local facultatif (jamais publié, ignoré par git)
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const APP = {
  appName: process.env.APP_NAME || 'MyPinMap',
  tagline: process.env.APP_TAGLINE || 'Mes ventes et locations à la carte',
  supabaseUrl: (process.env.SUPABASE_URL || '').replace(/\/+$/, ''),
  supabaseKey: process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '',
  mapStart: { lat: 50.4108, lng: 4.4446, zoom: 13 },
  basemap: process.env.BASEMAP === 'spw' ? 'spw' : 'osm',
};

function fail(msg) { console.error(`\n✖ ${msg}\n`); process.exit(1); }
if (!/^https?:\/\/[^/]+$/.test(APP.supabaseUrl)) fail('SUPABASE_URL manquante ou invalide (ex. https://abcdefghijkl.supabase.co).');
if (!APP.supabaseKey) fail('SUPABASE_PUBLISHABLE_KEY manquante (Supabase › Project Settings › API Keys › Publishable key).');
if (/^sb_secret_/.test(APP.supabaseKey)) fail('La clé fournie est une clé SECRÈTE. Utilisez la clé publique « publishable ».');
if (APP.supabaseKey.split('.').length === 3) {
  try {
    const payload = JSON.parse(Buffer.from(APP.supabaseKey.split('.')[1], 'base64url').toString());
    if (payload.role !== 'anon') fail(`La clé fournie a le rôle « ${payload.role} » : seule la clé publique (anon / publishable) est autorisée.`);
  } catch { /* clé non JWT */ }
}

const copy = (from, to) => fs.cpSync(from, to, { recursive: true });
fs.rmSync(dist, { recursive: true, force: true });
copy(path.join(root, 'public'), dist);
copy(path.join(root, 'node_modules/leaflet/dist'), path.join(dist, 'vendor/leaflet'));
fs.mkdirSync(path.join(dist, 'vendor/inter'), { recursive: true });
copy(path.join(root, 'node_modules/@fontsource-variable/inter/index.css'), path.join(dist, 'vendor/inter/index.css'));
copy(path.join(root, 'node_modules/@fontsource-variable/inter/files'), path.join(dist, 'vendor/inter/files'));
// Phase 6 : polices de la charte IMMO VISION pour le rapport d'estimation (licence SIL OFL)
fs.mkdirSync(path.join(dist, 'vendor/report-fonts'), { recursive: true });
copy(path.join(root, 'node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2'), path.join(dist, 'vendor/report-fonts/anton.woff2'));
copy(path.join(root, 'node_modules/@fontsource-variable/exo-2/files/exo-2-latin-wght-normal.woff2'), path.join(dist, 'vendor/report-fonts/exo2.woff2'));
fs.mkdirSync(path.join(dist, 'vendor/supabase'), { recursive: true });
copy(path.join(root, 'node_modules/@supabase/supabase-js/dist/umd/supabase.js'), path.join(dist, 'vendor/supabase/supabase.js'));
for (const f of fs.readdirSync(path.join(dist, 'vendor/leaflet'))) if (f.endsWith('.map') || f.includes('-src')) fs.rmSync(path.join(dist, 'vendor/leaflet', f));

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const html = path.join(dist, 'index.html');
fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replaceAll('{{APP_NAME}}', esc(APP.appName)).replaceAll('{{APP_TAGLINE}}', esc(APP.tagline)));

fs.writeFileSync(path.join(dist, 'js/config.js'),
  `// Généré par scripts/build.mjs : informations PUBLIQUES uniquement (adresse du projet et clé publique).\nexport default ${JSON.stringify(APP, null, 2)};\n`);

const buildId = Date.now().toString(36);
const sw = path.join(dist, 'sw.js');
// Interface mise en cache à l'installation : tout le site sauf les photos de démonstration vidéo
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const shell = ['/', ...walk(dist).map((f) => '/' + path.relative(dist, f).split(path.sep).join('/'))
  .filter((u) => /^\/(js|css|vendor|icons|data)\//.test(u) && !/\.map$/.test(u)), '/manifest.webmanifest'];
fs.writeFileSync(sw, fs.readFileSync(sw, 'utf8').replace('{{BUILD_ID}}', buildId).replace('{{SHELL}}', JSON.stringify(shell)));

fs.writeFileSync(path.join(dist, 'manifest.webmanifest'), JSON.stringify({
  id: '/', name: APP.appName, short_name: APP.appName, description: APP.tagline, lang: 'fr-BE', dir: 'ltr',
  start_url: '/', scope: '/', display: 'standalone', display_override: ['standalone', 'minimal-ui'], background_color: '#F6F4EF', theme_color: '#14323A',
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}));

// En-têtes de sécurité Netlify : le navigateur ne peut joindre que ce site, le projet Supabase,
// le service d'adresses wallon et les fonds de carte.
const sbOrigin = new URL(APP.supabaseUrl).origin;
const csp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  `img-src 'self' data: blob: https://*.tile.openstreetmap.org https://geoservices.wallonie.be`,
  `connect-src 'self' data: ${sbOrigin} https://geoservices.wallonie.be`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join('; ');
fs.writeFileSync(path.join(dist, '_headers'), `/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: same-origin
  X-Robots-Tag: noindex, nofollow
  Permissions-Policy: camera=(), microphone=(), geolocation=(self)
  Cache-Control: no-cache
/vendor/*
  Cache-Control: public, max-age=604800
/data/*
  Cache-Control: public, max-age=86400
`);
fs.writeFileSync(path.join(dist, 'robots.txt'), 'User-agent: *\nDisallow: /\n');

console.log(`✔ ${APP.appName} construit dans dist/ (Supabase : ${sbOrigin}, version ${buildId})`);
