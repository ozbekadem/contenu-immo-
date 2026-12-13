// Service worker minimal : met en cache l'interface (jamais les données ni les photos, qui restent
// chez Supabase derrière la connexion). Rôle : ouvrir MyPinMap depuis son icône, même sans réseau,
// et afficher un message clair au lieu d'une page d'erreur du navigateur.
const CACHE = 'mpm-shell-{{BUILD_ID}}';
const SHELL = {{SHELL}};
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // réseau d'abord (toujours la dernière version), cache si hors ligne
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(async () => {
    const hit = await caches.match(e.request, { ignoreSearch: e.request.mode === 'navigate' });
    if (hit) return hit;
    if (e.request.mode === 'navigate') return caches.match('/');
    return Response.error();
  }));
});
