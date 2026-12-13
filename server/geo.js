// Géocodage via le service ICAR du Service public de Wallonie (geoservices.wallonie.be/geocodeWS).
// Gratuit, sans clé, données d'adresses officielles. Le serveur sert d'intermédiaire (cache + mise en forme).
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const BASE = 'https://geoservices.wallonie.be/geocodeWS';
const cache = new Map();

let gazetteer = null;
function gaz() {
  if (gazetteer) return gazetteer;
  try {
    const items = JSON.parse(fs.readFileSync(path.join(config.root, 'public/data/localites.json'), 'utf8')).items;
    const byCpPlace = new Map(), byCpCommune = new Map();
    for (const it of items) {
      byCpPlace.set(`${it.cp}|${it.l.toLowerCase()}`, it);
      const k = `${it.cp}|${it.c.toLowerCase()}`;
      if (!byCpCommune.has(k)) byCpCommune.set(k, []);
      byCpCommune.get(k).push(it);
    }
    gazetteer = { byCpPlace, byCpCommune };
  } catch {
    gazetteer = { byCpPlace: new Map(), byCpCommune: new Map() };
  }
  return gazetteer;
}

async function icar(endpoint, params) {
  const qs = new URLSearchParams({ ...params, crs: 'EPSG:4326' });
  for (const s of config.geocodeScopes) qs.append('scopes', s);
  const url = `${BASE}/${endpoint}?${qs}`;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < 6 * 3600e3) return hit.v;
  const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } });
  if (!r.ok && r.status !== 400) throw new Error(`ICAR ${r.status}`);
  const v = await r.json();
  if (cache.size > 2000) cache.clear();
  cache.set(url, { t: Date.now(), v });
  return v;
}

// ICAR ajoute parfois un suffixe de section (« Chaussée de Fleurus (GY) ») : retiré pour l'affichage
const cleanStreet = (s) => (s ? String(s).replace(/\s\([A-Z]{2,3}\)$/, '') : s);

const dist = (a, b) => {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

// Analyse un libellé ICAR (« 22 Rue des Nutons 6060 Gilly » ou « Rue des Nutons 22 6060 Charleroi »)
function parseName(name, level) {
  const m = /^(.*) (\d{4}) (.+)$/.exec(name || '');
  if (!m) return null;
  let [, rest, cp, place] = m;
  let street = rest, number = null;
  if (level === 4) {
    let n = /^(\d+[A-Za-z0-9/-]*) (.+)$/.exec(rest);
    if (n) { number = n[1]; street = n[2]; } else if ((n = /^(.+) (\d+[A-Za-z0-9/-]*)$/.exec(rest))) { street = n[1]; number = n[2]; }
  }
  const g = gaz();
  const asLoc = g.byCpPlace.get(`${cp}|${place.toLowerCase()}`);
  const asCom = g.byCpCommune.get(`${cp}|${place.toLowerCase()}`);
  let localite = null, commune = null, ins = null;
  if (asLoc) { localite = asLoc.l; commune = asLoc.c; ins = asLoc.ins; }
  else if (asCom) { commune = asCom[0].c; ins = asCom[0].ins; if (asCom.length === 1) localite = asCom[0].l; }
  return { street: cleanStreet(street), number, postal_code: cp, localite, commune, commune_ins: ins, place, isLocalite: Boolean(asLoc) };
}

export async function searchAddresses(q, bias) {
  const j = await icar('searchAll', { address: q, levels: '3,4', geom: 'true' });
  const seen = new Map();
  for (const c of j.candidates || []) {
    const g = c.geotag || {};
    const coords = g.geometry?.coordinates;
    if (!coords) continue;
    const p = parseName(g.name, g.level);
    if (!p) continue;
    const item = { ident: `${g.level}-${g.ident}`, level: g.level === 4 ? 'adresse' : 'rue', ...p, lat: coords[1], lng: coords[0] };
    const prev = seen.get(item.ident);
    if (!prev) seen.set(item.ident, item);
    else {
      // fusionne les deux variantes (localité / commune)
      if (!prev.localite && item.localite) prev.localite = item.localite;
      if (!prev.commune && item.commune) { prev.commune = item.commune; prev.commune_ins = item.commune_ins; }
    }
  }
  let out = [...seen.values()];
  if (bias) out.forEach((o) => { o.d = dist(bias, o); });
  out.sort((a, b) => (a.d ?? 0) - (b.d ?? 0));
  return out.slice(0, 8).map(({ d, place, isLocalite, ...o }) => ({
    ...o,
    label: `${o.street}${o.number ? ' ' + o.number : ''}, ${o.postal_code} ${o.localite || place}`,
    sub: o.commune && o.localite && o.commune !== o.localite ? `Commune de ${o.commune}` : (o.commune ? `Commune de ${o.commune}` : ''),
  }));
}

export async function geocode({ street, number, postal_code, localite }) {
  const params = { street, zone: postal_code };
  if (number) params.house = String(number).replace(/\s+/g, '');
  if (localite && /\D{2,}/.test(localite)) params.city = localite;
  let j = await icar('geocode', params);
  let cands = j.candidates || [];
  if (!cands.length && params.city) { delete params.city; j = await icar('geocode', params); cands = j.candidates || []; }
  if (!cands.length) {
    j = await icar('geocode', { address: `${street} ${number || ''} ${postal_code} ${localite || ''}`.replace(/\s+/g, ' ') });
    cands = j.candidates || [];
  }
  return cands.slice(0, 6).map((c) => {
    const geom = c.house?.geometry || c.street?.geometry || c.zone?.geometry || c.city?.geometry;
    const precision = c.house?.geometry ? 'adresse' : c.street?.geometry ? 'rue' : 'commune';
    const zoneIdent = c.zone?.ident || postal_code;
    const g = gaz();
    let loc = c.zone?.name;
    if (!loc) {
      const list = g.byCpCommune.get(`${zoneIdent}|${(c.city?.name || '').toLowerCase()}`);
      loc = list?.length === 1 ? list[0].l : localite;
    }
    return {
      street: cleanStreet(c.street?.name) || street, number: c.house?.name || number || null,
      postal_code: zoneIdent, localite: loc, commune: c.city?.name || null, commune_ins: c.city?.ident || null,
      lat: geom?.coordinates?.[1], lng: geom?.coordinates?.[0], precision,
    };
  }).filter((c) => Number.isFinite(c.lat)).filter((c, _, all) => !all.some((x) => x.precision === 'adresse') || c.precision === 'adresse');
}

export async function reverse(lat, lng) {
  const j = await icar('revgeocode', { x: lng, y: lat, distance: '80' });
  const c = (j.candidates || []).sort((a, b) => a.score - b.score)[0];
  if (!c) return null;
  return {
    street: cleanStreet(c.street?.name), number: c.house?.name || null, postal_code: c.zone?.ident, localite: c.zone?.name,
    commune: c.city?.name, commune_ins: c.city?.ident,
  };
}
