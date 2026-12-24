// Relais LOCAL qui compresse (gzip) les réponses de la base Supabase locale, comme le fait un hébergement en ligne.
// Sert uniquement aux mesures de performance : la pile Supabase locale ne compresse pas ses réponses,
// ce qui fausse le temps de téléchargement sur un réseau mobile simulé.
//   node tests/outils/proxy-compression.mjs [port=54331] [cible=http://127.0.0.1:54321]
import http from 'node:http';
import zlib from 'node:zlib';

const PORT = Number(process.argv[2] || 54331);
const TARGET = new URL(process.argv[3] || 'http://127.0.0.1:54321');
if (!/^(127\.0\.0\.1|localhost)$/.test(TARGET.hostname)) { console.error('Cible locale uniquement.'); process.exit(1); }

http.createServer((req, res) => {
  const headers = { ...req.headers, host: TARGET.host, 'accept-encoding': 'identity' };
  const up = http.request({ hostname: TARGET.hostname, port: TARGET.port, path: req.url, method: req.method, headers }, (r) => {
    const h = { ...r.headers };
    const type = String(h['content-type'] || '');
    const gz = /gzip/.test(req.headers['accept-encoding'] || '') && /json|text|javascript/.test(type);
    if (gz) { delete h['content-length']; h['content-encoding'] = 'gzip'; h.vary = 'Accept-Encoding'; }
    res.writeHead(r.statusCode, h);
    if (gz) r.pipe(zlib.createGzip({ level: 6 })).pipe(res); else r.pipe(res);
  });
  up.on('error', () => { res.writeHead(502); res.end(); });
  req.pipe(up);
}).listen(PORT, '127.0.0.1', () => console.log(`Relais avec compression : http://127.0.0.1:${PORT} → ${TARGET.origin}`));
