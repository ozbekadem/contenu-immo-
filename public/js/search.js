// Barre de recherche : communes et localités (référentiel local, instantané),
// adresses officielles ICAR (serveur) et mes propres références.
import { isClient } from './client.js';
import { api } from './api.js';
import { store } from './store.js';
import { norm, esc, haversine } from './format.js';
import { $, icons, debounce } from './ui.js';

let localites = [], communes = [];
let onPick = () => {};
let current = [];
let active = -1;
let seq = 0;

export async function loadGazetteer() {
  const r = await fetch('/data/localites.json');
  const j = await r.json();
  const start = store.config.mapStart;
  const center = (b) => ({ lat: (b[1] + b[3]) / 2, lng: (b[0] + b[2]) / 2 });
  localites = j.items.map((it) => ({ ...it, key: norm(it.l), d: haversine(start, center(it.b)) }));
  const byIns = new Map();
  for (const it of j.items) {
    let c = byIns.get(it.ins);
    if (!c) { c = { ins: it.ins, name: it.c, b: [...it.b], n: 0, locs: [] }; byIns.set(it.ins, c); }
    c.b = [Math.min(c.b[0], it.b[0]), Math.min(c.b[1], it.b[1]), Math.max(c.b[2], it.b[2]), Math.max(c.b[3], it.b[3])];
    c.n += it.n;
    if (it.n >= 30) c.locs.push(it.l); // ignore les lieux-dits marginaux dans le décompte
  }
  communes = [...byIns.values()].map((c) => ({ ...c, locs: [...new Set(c.locs)], key: norm(c.name), d: haversine(start, center(c.b)) }));
}

export function communeInfo(ins) { return communes.find((c) => c.ins === ins); }

// Espace de recherche : « biens » (références) ou « affiches » (emplacements d'affiches, sans « Mes biens »)
let space = 'biens';
export function setSearchSpace(s) { space = s; close(); }

// Localité contenant un point (la plus petite emprise) : complète une position choisie sans adresse
export function placeAt(lat, lng) {
  let best = null, area = Infinity;
  for (const l of localites) {
    const [w, so, e, n] = l.b;
    if (lng < w || lng > e || lat < so || lat > n || l.n < 5) continue;
    const a = (e - w) * (n - so);
    if (a < area) { area = a; best = l; }
  }
  return best ? { localite: best.l, postal_code: best.cp, commune: best.c, commune_ins: best.ins } : null;
}

function score(key, q) {
  if (key === q) return 0;
  if (key.startsWith(q)) return 1;
  if (key.split(' ').some((w) => w.startsWith(q))) return 2;
  return null;
}

function localMatches(qRaw) {
  const q = norm(qRaw);
  if (!q) return { coms: [], locs: [], mine: [] };
  const digits = /^\d+$/.test(q);
  const rank = (arr, keyFn) => arr
    .map((x) => ({ x, s: digits ? (keyFn(x).cp?.startsWith(q) ? 1 : null) : score(x.key, q) }))
    .filter((r) => r.s != null)
    .sort((a, b) => a.s - b.s || a.x.d - b.x.d || (b.x.n - a.x.n))
    .map((r) => r.x);
  const coms = digits ? [] : rank(communes, () => ({})).slice(0, 4);
  const locs = rank(localites, (x) => ({ cp: x.cp })).filter((l) => l.n >= 5 || norm(l.l) === q).slice(0, 6);
  const words = q.split(' ');
  const mine = [];
  for (const a of store.addresses) {
    if (!a.units.some((u) => u.transactions.length)) continue;
    // rue, numéro, code postal et lots uniquement : taper une commune propose le territoire, pas chaque fiche
    const hay = norm(`${a.street} ${a.number || ''} ${a.postal_code} ${a.units.map((u) => u.label || '').join(' ')}`);
    if (!words.some((w) => norm(a.street).includes(w) || (a.number && norm(a.number) === w))) continue;
    if (words.every((w) => hay.includes(w))) mine.push(a);
    if (mine.length >= 4) break;
  }
  return { coms, locs, mine };
}

function render(qRaw, remote, loadingRemote) {
  const { coms, locs, mine } = localMatches(qRaw);
  const box = $('#suggestions');
  current = [];
  let html = '';
  const add = (item, ico, title, sub, tag, tagCls) => {
    const i = current.push(item) - 1;
    html += `<button type="button" class="sugg" role="option" id="sugg-${i}" data-i="${i}" aria-selected="false">
      <span class="sugg-ico">${ico}</span><span class="sugg-main"><span class="sugg-title">${esc(title)}</span>${sub ? `<span class="sugg-sub">${esc(sub)}</span>` : ''}</span>
      ${tag ? `<span class="sugg-tag ${tagCls || ''}">${esc(tag)}</span>` : ''}</button>`;
  };
  if (coms.length || locs.length) {
    html += '<div class="sugg-group">Territoires</div>';
    for (const c of coms) {
      add({ type: 'commune', c }, icons.commune, c.name,
        `Commune entière · ${c.locs.length > 1 ? `${c.locs.length} localités (${c.locs.slice(0, 4).join(', ')}${c.locs.length > 4 ? '…' : ''})` : 'une localité'}`, 'Commune', 'commune');
    }
    for (const l of locs) {
      add({ type: 'localite', l }, icons.localite, `${l.l} (${l.cp})`, `Localité de la commune de ${l.c}`, 'Localité', 'localite');
    }
  }
  if (mine.length && !isClient() && space === 'biens') { // mode client : jamais les adresses exactes de mes références
    html += '<div class="sugg-group">Mes biens</div>';
    for (const a of mine) {
      const n = a.units.filter((u) => u.transactions.length).length;
      add({ type: 'mine', a }, icons.mine, `${a.street}${a.number ? ' ' + a.number : ''}`, `${a.postal_code} ${a.localite}${n > 1 ? ` · ${n} lots` : ''}`, 'Fiche');
    }
  }
  if (remote?.length || loadingRemote) {
    html += `<div class="sugg-group">${space === 'affiches' ? 'Aller à une adresse' : 'Rechercher autour d’une adresse'}</div>`;
    for (const r of remote || []) {
      add({ type: 'address', r }, r.level === 'adresse' ? icons.address : icons.street, r.label,
        `${r.level === 'rue' ? 'Rue (sans numéro) · ' : ''}${r.sub || ''}`, space === 'affiches' ? 'Carte' : 'Autour');
    }
    if (loadingRemote) html += '<div class="sugg-empty">Recherche des adresses…</div>';
  } else if (remote && !remote.length && norm(qRaw).length >= 3 && !coms.length && !locs.length && !mine.length) {
    html += '<div class="sugg-empty">Aucun résultat. Essayez « rue, numéro, localité » (ex. Rue des Nutons 22 Gilly).</div>';
  } else if (remote === 'error') {
    html += '<div class="sugg-empty">Le service d’adresses ne répond pas pour le moment.</div>';
  }
  box.innerHTML = html;
  box.hidden = !html;
  $('#search-input').setAttribute('aria-expanded', String(!box.hidden));
  active = -1;
}

const fetchRemote = debounce(async (q, mySeq) => {
  const c = store.mapCenter?.() || store.config.mapStart;
  let res;
  try { res = await api(`/geo/search?q=${encodeURIComponent(q)}&lat=${c.lat}&lng=${c.lng}`, { timeout: 9000 }); }
  catch { res = 'error'; }
  if (mySeq !== seq) return;
  render(q, res, false);
}, 250);

function onInput() {
  const q = $('#search-input').value;
  $('#search-clear').hidden = !q;
  const mySeq = ++seq;
  const wantsRemote = norm(q).length >= 3 && /[a-z]/i.test(norm(q));
  render(q, null, wantsRemote);
  if (wantsRemote) fetchRemote(q, mySeq);
}

function move(delta) {
  const opts = [...document.querySelectorAll('#suggestions .sugg')];
  if (!opts.length) return;
  active = (active + delta + opts.length) % opts.length;
  opts.forEach((o, i) => o.setAttribute('aria-selected', String(i === active)));
  opts[active].scrollIntoView({ block: 'nearest' });
  $('#search-input').setAttribute('aria-activedescendant', opts[active].id);
}

function choose(i) {
  const item = current[i];
  if (!item) return;
  close();
  onPick(item);
}

export function close() {
  seq++; // une réponse d'adresses arrivée après coup ne rouvre pas la liste
  $('#suggestions').hidden = true;
  $('#search-input').setAttribute('aria-expanded', 'false');
}

export function setSearchText(t) {
  $('#search-input').value = t || '';
  $('#search-clear').hidden = !t;
}

export function initSearch({ onSelect, onClear }) {
  onPick = onSelect;
  const input = $('#search-input');
  input.addEventListener('input', onInput);
  input.addEventListener('focus', () => { if (input.value) onInput(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(active >= 0 ? active : 0); input.blur(); }
    else if (e.key === 'Escape') close();
  });
  $('#suggestions').addEventListener('mousedown', (e) => e.preventDefault()); // garde le focus
  $('#suggestions').addEventListener('click', (e) => {
    const b = e.target.closest('.sugg');
    if (b) { choose(Number(b.dataset.i)); input.blur(); }
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('#search')) close(); });
  $('#search-clear').addEventListener('click', () => { setSearchText(''); close(); onClear(); input.focus(); });
}
