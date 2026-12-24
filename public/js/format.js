// Formats belges francophones : euros, m², jj/mm/aaaa, €/mois hors charges
const eur = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const nf = new Intl.NumberFormat('fr-BE', { maximumFractionDigits: 1 });

export const euro = (n) => (n == null ? '—' : eur.format(n));
export const number = (n) => (n == null ? '—' : nf.format(n));
export const m2 = (n) => (n == null ? null : `${nf.format(n)} m²`);
export const rentLabel = (n) => `${euro(n)}/mois HC`;

// Montant réellement obtenu (prix ou loyer HC) et montant demandé. Une référence du marché peut n'avoir que le
// montant demandé (annonce) : il est alors toujours affiché comme « demandé », jamais comme un prix obtenu.
export const obtainedOf = (t) => (t.kind === 'vente' ? t.price : t.rent) ?? null;
export const askedOf = (t) => (t.kind === 'vente' ? t.asking_price : t.asking_rent) ?? null;
export const askOnly = (t) => obtainedOf(t) == null && askedOf(t) != null;

export function shortPrice(t) {
  const ask = askOnly(t);
  const pre = ask ? 'dem. ' : '';
  if (t.kind === 'vente') {
    const v = ask ? t.asking_price : t.price;
    if (v >= 1e6) return `${pre}${nf.format(Math.round(v / 1e4) / 100)} M€`;
    if (v >= 1e4) return `${pre}${Math.round(v / 1000)} k€`;
    return pre + eur.format(v);
  }
  return `${pre}${eur.format(ask ? t.asking_rent : t.rent)}/m`;
}

export function date(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}
// jj/mm/aaaa → aaaa-mm-jj (ou null si invalide)
export function parseDate(s) {
  const m = /^\s*(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})\s*$/.exec(s || '');
  if (!m) return null;
  const [, d, mo, y] = m;
  const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const dt = new Date(iso + 'T00:00:00Z');
  if (Number.isNaN(dt.getTime()) || dt.getUTCDate() !== Number(d) || dt.getUTCMonth() + 1 !== Number(mo)) return null;
  return iso;
}

export function distance(m) {
  if (m == null) return '';
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  return `${nf.format(Math.round(m / 100) / 10)} km`;
}

export function haversine(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`\-]/g, ' ').replace(/\s+/g, ' ').trim();

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

export function addressLine(a, unitLabel) {
  const num = a.number ? ` ${a.number}` : '';
  return `${a.street}${num}${unitLabel ? ` · ${unitLabel}` : ''}, ${a.postal_code} ${a.localite}`;
}
