// Appels au serveur. Distingue clairement « réseau indisponible » d'une erreur de saisie.
export class NetworkError extends Error {}
export class ApiError extends Error {
  constructor(message, status, body) { super(message); this.status = status; this.body = body; }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

export async function api(path, { method = 'GET', body, raw, contentType, timeout = 20000 } = {}) {
  let res;
  try {
    res = await fetch('/api' + path, {
      method, credentials: 'same-origin',
      headers: raw ? { 'Content-Type': contentType } : body ? { 'Content-Type': 'application/json' } : {},
      body: raw || (body ? JSON.stringify(body) : undefined),
      signal: AbortSignal.timeout(timeout),
    });
  } catch {
    throw new NetworkError('Connexion impossible avec le serveur.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* corps vide */ }
  if (res.status === 401 && path !== '/login') { onUnauthorized(); }
  if (!res.ok) {
    if (res.status >= 502 && res.status <= 504 && !data?.error) throw new NetworkError('Le serveur ne répond pas.');
    throw new ApiError(data?.error || `Erreur ${res.status}`, res.status, data);
  }
  return data;
}

export const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
