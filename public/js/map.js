// Carte 2D (Leaflet). Un repère par adresse ; plusieurs unités → un repère commun.
import { store } from './store.js';
import { shortPrice, esc } from './format.js';
import { shownPos, streetLine } from './client.js';
// Position affichée d'une adresse (approximative en mode client)
const ll = (a) => { const p = shownPos(a); return [p.lat, p.lng]; };

let map, markersLayer, originLayer, baseLayers = {}, currentBase;
const markers = new Map(); // addressId → marker
let onSelectAddress = () => {};
let space = 'biens';

// Deux espaces sur la même carte : les repères des biens ne s'affichent pas dans l'espace « Affiches »
export function setSpace(s) {
  space = s;
  if (!map) return;
  for (const l of [markersLayer, originLayer]) {
    if (s === 'biens') { if (!map.hasLayer(l)) l.addTo(map); } else map.removeLayer(l);
  }
}

// Fond de plan du Service public de Wallonie (rendu dynamique, Web Mercator)
const SpwLayer = L.TileLayer.extend({
  getTileUrl(coords) {
    const size = this.getTileSize();
    const nw = this._map.unproject(coords.scaleBy(size), coords.z);
    const se = this._map.unproject(coords.add([1, 1]).scaleBy(size), coords.z);
    const a = L.CRS.EPSG3857.project(nw), b = L.CRS.EPSG3857.project(se);
    const bbox = [a.x, b.y, b.x, a.y].map((v) => v.toFixed(2)).join(',');
    return `${this._url}?bbox=${bbox}&bboxSR=3857&imageSR=3857&size=${size.x},${size.y}&format=${this.options.fmt}&transparent=${this.options.transparent}&f=image`;
  },
});

export function initMap(el, { onSelect }) {
  onSelectAddress = onSelect;
  const saved = store.mapView();
  const start = saved || store.config.mapStart;
  map = L.map(el, { zoomControl: false, attributionControl: true, preferCanvas: false, tap: true })
    .setView([start.lat, start.lng], start.zoom);
  L.control.zoom({ position: 'bottomleft', zoomInTitle: 'Zoomer', zoomOutTitle: 'Dézoomer' }).addTo(map);
  map.attributionControl.setPrefix(false);

  baseLayers.osm = makeBasemap('osm');
  baseLayers.spw = makeBasemap('spw');
  setBasemap(localStorage.getItem('mpm_basemap') || store.config.basemap);

  markersLayer = L.layerGroup().addTo(map);
  originLayer = L.layerGroup().addTo(map);
  map.on('zoomend', () => renderMarkers(lastGroups, lastSelected));
  map.on('moveend', () => {
    if (space !== 'biens') return; // la vue des affiches ne remplace pas celle des biens
    const c = map.getCenter();
    store.saveMapView({ lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6), zoom: map.getZoom() });
  });
  return map;
}

export function makeBasemap(name) {
  if (name === 'spw') {
    return L.layerGroup([
      new SpwLayer('https://geoservices.wallonie.be/arcgis/rest/services/DONNEES_BASE/FDC_SPW/MapServer/export',
        { tileSize: 512, zoomOffset: 0, maxZoom: 19, fmt: 'png', transparent: false, attribution: 'Fond de plan © SPW, IGN' }),
      new SpwLayer('https://geoservices.wallonie.be/arcgis/rest/services/DONNEES_BASE/FDC_SPW_ANNOTATIONS/MapServer/export',
        { tileSize: 512, zoomOffset: 0, maxZoom: 19, fmt: 'png32', transparent: true, minZoom: 14 }),
    ]);
  }
  return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  });
}

export function setBasemap(name) {
  if (!baseLayers[name]) name = 'osm';
  if (currentBase) map.removeLayer(baseLayers[currentBase]);
  baseLayers[name].addTo(map);
  currentBase = name;
  localStorage.setItem('mpm_basemap', name);
}
export const getBasemap = () => currentBase;
export const getMap = () => map;

// Phase 3 : une adresse dont toutes les transactions affichées sont des références du marché a un repère gris
const isMarketGroup = (items) => items.every((i) => i.tx.origin === 'marche');
function pinHtml(group, selected) {
  const kinds = new Set(group.items.map((i) => i.tx.kind));
  const cls = kinds.size > 1 ? 'mixte' : [...kinds][0];
  let letter, label;
  if (group.items.length > 1) {
    letter = kinds.size > 1 ? '+' : (cls === 'vente' ? 'V' : 'L');
    label = `${group.items.length} lots`;
  } else {
    letter = cls === 'vente' ? 'V' : 'L';
    label = shortPrice(group.items[0].tx);
  }
  const title = (group.items.length > 1 ? `${group.items.length} unités` : (cls === 'vente' ? 'Vendu' : 'Loué')) + (isMarketGroup(group.items) ? ' · référence du marché' : '');
  const mk = isMarketGroup(group.items);
  return { cls, mk, html: `<div class="pin pin-${cls}${mk ? ' pin-market' : ''}${selected ? ' selected' : ''}" title="${esc(title)}"><span class="pin-label"><i>${letter}</i>${esc(label)}</span><span class="pin-tail"></span></div>` };
}

let lastGroups = [], lastSelected = null;

// Regroupe les repères dont les étiquettes se chevaucheraient à l'écran (zoom ville)
function cluster(groups, selectedAddressId) {
  const zoom = map.getZoom();
  const out = [];
  for (const g of groups) {
    const p = map.project(ll(g.address), zoom);
    if (g.address.id === selectedAddressId || zoom >= 18) { out.push({ groups: [g], p }); continue; }
    const c = out.find((k) => k.groups[0].address.id !== selectedAddressId && Math.abs(k.p.x - p.x) < 74 && Math.abs(k.p.y - p.y) < 30);
    if (c) c.groups.push(g); else out.push({ groups: [g], p });
  }
  return out;
}

export function renderMarkers(groups, selectedAddressId) {
  lastGroups = groups; lastSelected = selectedAddressId;
  markersLayer.clearLayers();
  markers.clear();
  for (const c of cluster(groups, selectedAddressId)) {
    if (c.groups.length > 1) {
      const n = c.groups.reduce((s, g) => s + g.items.length, 0);
      const kinds = new Set(c.groups.flatMap((g) => g.items.map((i) => i.tx.kind)));
      const cls = kinds.size > 1 ? 'mixte' : [...kinds][0];
      const mk = isMarketGroup(c.groups.flatMap((g) => g.items));
      const bounds = L.latLngBounds(c.groups.map((g) => ll(g.address)));
      const m = L.marker(bounds.getCenter(), {
        icon: L.divIcon({ className: 'pin-icon', iconSize: null,
          html: `<div class="pin pin-${cls}${mk ? ' pin-market' : ''} pin-cluster" title="${n} biens : touchez pour zoomer"><span class="pin-label"><i>${n}</i>biens</span><span class="pin-tail"></span></div>` }),
        keyboard: true, title: `${n} biens regroupés`, zIndexOffset: mk ? -1000 : 0,
      });
      m.on('click', () => {
        const same = bounds.getNorthEast().equals(bounds.getSouthWest(), 1e-6);
        if (same) map.setView(bounds.getCenter(), 19);
        else map.fitBounds(bounds.pad(0.6), { maxZoom: 19 });
      });
      m.addTo(markersLayer);
      for (const g of c.groups) markers.set(g.address.id, m);
      continue;
    }
    const g = c.groups[0];
    const sel = g.address.id === selectedAddressId;
    const { html, mk } = pinHtml(g, sel);
    const m = L.marker(ll(g.address), {
      icon: L.divIcon({ className: `pin-icon${sel ? ' selected' : ''}`, html, iconSize: null }),
      riseOnHover: true, keyboard: true,
      title: streetLine(g.address),
      zIndexOffset: sel ? 10000 : mk ? -1000 : 0, // mes ventes passent devant les références du marché
    });
    m.on('click', () => onSelectAddress(g.address.id));
    m.addTo(markersLayer);
    markers.set(g.address.id, m);
  }
}

export function highlight(addressId, on) {
  const el = markers.get(addressId)?.getElement()?.querySelector('.pin');
  el?.classList.toggle('hover', on);
}

export function renderOrigin(search) {
  originLayer.clearLayers();
  if (search?.mode !== 'radius') return;
  L.circle([search.lat, search.lng], {
    radius: search.radius, color: '#14323A', weight: 2, dashArray: '6 6', fillColor: '#F2B84B', fillOpacity: 0.10, interactive: false,
  }).addTo(originLayer);
  L.marker([search.lat, search.lng], {
    icon: L.divIcon({ className: '', html: '<div class="origin-pin"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }),
    interactive: true, zIndexOffset: 5000, keyboard: false,
  }).bindTooltip(`Point de départ : ${esc(search.label)}`, { direction: 'top', offset: [0, -10], className: 'origin-tip' }).addTo(originLayer);
}

// Cadre la carte : rayon → cercle ; territoire → emprise ; sinon les résultats
export function fitTo(search, groups, { animate = true } = {}) {
  const pad = paddingFor();
  if (search?.mode === 'radius') {
    const b = L.latLng(search.lat, search.lng).toBounds(search.radius * 2.2);
    map.fitBounds(b, { ...pad, animate });
  } else if (search?.mode === 'territory' && search.bbox) {
    const [w, s, e, n] = search.bbox;
    map.fitBounds([[s, w], [n, e]], { ...pad, animate, maxZoom: 16 });
  } else if (groups.length) {
    map.fitBounds(L.latLngBounds(groups.map((g) => ll(g.address))), { ...pad, animate, maxZoom: 16 });
  }
}

export function paddingFor() {
  const desktop = window.matchMedia('(min-width: 900px)').matches;
  return desktop ? { padding: [40, 40] } : { paddingTopLeft: [20, 20], paddingBottomRight: [20, 90] };
}

// Garde le repère sélectionné visible au-dessus de la fiche (smartphone)
export function revealAddress(address) {
  if (!address) return;
  const desktop = window.matchMedia('(min-width: 900px)').matches;
  const size = map.getSize();
  const p = map.latLngToContainerPoint(ll(address));
  const visibleBottom = desktop ? size.y : size.y * 0.28;
  // marge suffisante pour que l’étiquette de prix ne passe pas sous les boutons de la carte
  if (p.x < 70 || p.x > size.x - 80 || p.y < 70 || p.y > visibleBottom - 30) {
    const target = desktop ? L.point(size.x / 2, size.y / 2) : L.point(size.x / 2, visibleBottom * 0.55);
    const delta = p.subtract(target);
    map.panBy(delta, { animate: true });
  }
}

export function invalidate() { map?.invalidateSize({ pan: false }); }
