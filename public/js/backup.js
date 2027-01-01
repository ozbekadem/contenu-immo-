// Sauvegarde et restauration complètes, depuis l'application (ordinateur ou iPhone).
// Le fichier .zip contient toutes les fiches (adresses, unités, transactions, y compris archivées
// et notes) dans mypinmap.json, et toutes les photos dans le dossier photos/.
import { sb, run, selectAll, photoBlob, currentUser, NetworkError, ApiError } from './api.js';

const FORMAT = 'mypinmap-sauvegarde';
const VERSION = 4; // v4 : affiches publicitaires (tables séparées). v3 : caractéristiques et commercialisation par transaction. v2 : galerie. Les sauvegardes v1 et v2 restent lisibles.
const TABLES = ['addresses', 'units', 'photos', 'transactions', 'poster_sites', 'poster_events', 'poster_photos']; // ordre imposé par les liens entre tables
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

// ---------------------------------------------------------------- ZIP (sans compression)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export function zip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  const { time, date } = dosTime(new Date());
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = f.data;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true); local.setUint16(10, time, true); local.setUint16(12, date, true);
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
    parts.push(local.buffer, name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true); c.setUint16(12, time, true); c.setUint16(14, date, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(c.buffer, name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

export async function unzip(buf) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Ce fichier n’est pas une sauvegarde .zip valide.');
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out = new Map();
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Sauvegarde endommagée.');
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
    const start = localOff + 30 + dv.getUint16(localOff + 26, true) + dv.getUint16(localOff + 28, true);
    let data = u8.subarray(start, start + size);
    if (method === 8) {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      data = new Uint8Array(await new Response(stream).arrayBuffer());
    } else if (method !== 0) throw new Error('Format de compression non pris en charge.');
    if (!name.endsWith('/')) out.set(name, data);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

// ---------------------------------------------------------------- Sauvegarde
export async function createBackup(onProgress = () => {}) {
  const user = await currentUser();
  if (!user) throw new ApiError('Session expirée : reconnectez-vous.', 401);
  onProgress('Lecture des fiches…');
  const data = {};
  for (const t of TABLES) data[t] = (await selectAll(t, '*')).map(({ owner_id, ...row }) => row);
  const files = [];
  let i = 0;
  const allPhotos = [...data.photos, ...data.poster_photos];
  for (const ph of allPhotos) {
    onProgress(`Photos ${++i}/${allPhotos.length}…`);
    const blob = await photoBlob(ph.id);
    files.push({ name: `photos/${ph.id}.${EXT[ph.mime] || 'jpg'}`, data: new Uint8Array(await blob.arrayBuffer()) });
  }
  const manifest = {
    format: FORMAT, version: VERSION, created_at: new Date().toISOString(),
    counts: Object.fromEntries(TABLES.map((t) => [t, data[t].length])), data,
  };
  files.unshift({ name: 'mypinmap.json', data: new TextEncoder().encode(JSON.stringify(manifest, null, 1)) });
  const day = new Date().toLocaleDateString('fr-BE', { timeZone: 'Europe/Brussels' }).split('/').reverse().join('-');
  return { blob: zip(files), filename: `mypinmap-sauvegarde-${day}.zip`, counts: manifest.counts };
}

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---------------------------------------------------------------- Restauration
// Fusion : les fiches de la sauvegarde sont recréées ou remises dans leur état sauvegardé ;
// les fiches encodées depuis ne sont pas touchées. Relancer la restauration ne crée pas de doublon.
export async function restoreBackup(file, onProgress = () => {}) {
  const user = await currentUser();
  if (!user) throw new ApiError('Session expirée : reconnectez-vous.', 401);
  onProgress('Lecture du fichier…');
  const entries = await unzip(await file.arrayBuffer());
  const json = entries.get('mypinmap.json');
  if (!json) throw new Error('Ce fichier ne contient pas de sauvegarde MyPinMap (mypinmap.json manquant).');
  const m = JSON.parse(new TextDecoder().decode(json));
  if (m.format !== FORMAT || m.version > VERSION) throw new Error('Format de sauvegarde non reconnu.');
  const clean = (rows) => rows.map(({ owner_id, has_notes, units, transactions, address, ...r }) => r);

  const upsert = async (table, rows) => {
    for (let k = 0; k < rows.length; k += 500) {
      await run(() => sb.from(table).upsert(rows.slice(k, k + 500), { onConflict: 'id' }));
    }
  };
  onProgress('Adresses…');
  await upsert('addresses', clean(m.data.addresses || []));
  onProgress('Unités…');
  await upsert('units', clean(m.data.units || []));
  // Galerie : chaque photo est d'abord enregistrée sans transaction (la transaction n'existe peut-être pas encore),
  // puis rattachée à sa transaction avec son ordre et sa légende une fois les transactions restaurées.
  const txs = upgradeTransactions(clean(m.data.transactions || []), clean(m.data.units || []), m.version || 1);
  const coverOf = new Map(txs.filter((t) => t.photo_id).map((t) => [t.photo_id, t.id]));
  const photos = clean(m.data.photos || []).map((ph) => ({
    ...ph, transaction_id: ph.transaction_id ?? coverOf.get(ph.id) ?? null, position: ph.position ?? 0, room: ph.room ?? null,
  }));
  const fileOf = (ph) => `photos/${ph.id}.${EXT[ph.mime] || 'jpg'}`;
  const restored = photos.filter((ph) => entries.has(fileOf(ph)));
  const missing = photos.length - restored.length;
  let i = 0;
  for (const ph of restored) {
    onProgress(`Photos ${++i}/${restored.length}…`);
    await run(() => sb.storage.from('photos').upload(`${user.id}/${ph.id}`, new Blob([entries.get(fileOf(ph))], { type: ph.mime }),
      { contentType: ph.mime, upsert: true, cacheControl: '0' }));
  }
  const txIds = new Set(txs.map((t) => t.id));
  await upsert('photos', restored.map((ph) => ({ ...ph, transaction_id: null })));
  onProgress('Transactions…');
  const ok = new Set(restored.map((ph) => ph.id));
  await upsert('transactions', txs.map((t) => (t.photo_id && !ok.has(t.photo_id) ? { ...t, photo_id: null } : t)));
  onProgress('Galeries…');
  await upsert('photos', restored.filter((ph) => ph.transaction_id && txIds.has(ph.transaction_id)));
  // Affiches publicitaires (sauvegardes v4) : emplacements, poses et retraits, photos
  let posterPhotos = 0, posterMissing = 0;
  if (m.data.poster_sites?.length) {
    onProgress('Affiches…');
    await upsert('poster_sites', clean(m.data.poster_sites));
    const sites = new Set(m.data.poster_sites.map((x) => x.id));
    const { data: known } = await run(() => sb.from('poster_events').select('id').in('site_id', [...sites]));
    const have = new Set(known.map((x) => x.id));
    // les poses et retraits déjà présents ne sont pas renvoyés : le contrôle du nombre d'affiches en place reste juste
    const evs = clean(m.data.poster_events || []).filter((e) => !have.has(e.id))
      .sort((a, b) => a.event_date.localeCompare(b.event_date) || (a.kind === 'pose' ? -1 : 1));
    for (const e of evs) await run(() => sb.from('poster_events').insert(e));
    for (const ph of clean(m.data.poster_photos || [])) {
      const name = fileOf(ph);
      if (!entries.has(name)) { posterMissing++; continue; }
      await run(() => sb.storage.from('photos').upload(`${user.id}/${ph.id}`, new Blob([entries.get(name)], { type: ph.mime }),
        { contentType: ph.mime, upsert: true, cacheControl: '0' }));
      await upsert('poster_photos', [ph]);
      posterPhotos++;
    }
  }
  return { counts: m.counts, created_at: m.created_at, missingPhotos: missing + posterMissing, photos: restored.length + posterPhotos };
}

// Sauvegarde v1/v2 (avant la phase 1) : les caractéristiques étaient sur le lot. Même règle que la mise à jour
// de la base : le type est repris partout ; les autres caractéristiques seulement sur la transaction la plus récente
// du lot ; tout est marqué « à vérifier ». Les plus anciennes restent « Inconnu » (rien n'est inventé).
export function upgradeTransactions(txs, units, version) {
  if (version >= 3) return txs;
  const U = new Map(units.map((u) => [u.id, u]));
  const latest = new Map();
  for (const t of txs) {
    const cur = latest.get(t.unit_id);
    const rank = (x) => [x.archived_at ? 0 : 1, x.tx_date, x.created_at || ''].join('|');
    if (!cur || rank(t) > rank(cur)) latest.set(t.unit_id, t);
  }
  return txs.map((t) => {
    const u = U.get(t.unit_id) || {};
    const isLatest = latest.get(t.unit_id) === t;
    return {
      ...t, property_type: t.property_type || u.property_type,
      bedrooms: isLatest ? u.bedrooms ?? null : null, living_area: isLatest ? u.living_area ?? null : null,
      land_area: isLatest ? u.land_area ?? null : null, garden: isLatest ? u.garden ?? null : null,
      terrace: isLatest ? u.terrace ?? null : null, parking: isLatest ? u.parking ?? null : null,
      features_review: isLatest ? 'reprise' : 'inconnue', tx_date_precision: 'jour', listed_on: null, price_changes: [], closing_date: null, tx_date_event: null,
    };
  });
}

export { NetworkError };
