import { api, setUnauthorizedHandler, NetworkError } from './api.js';
import './install.js'; // capte la proposition d'installation dès le chargement
import { store, computeResults, groupByAddress, RADII } from './store.js';
import { $, $$, toast, isDesktop } from './ui.js';
import * as mapMod from './map.js';
import { initSearch, loadGazetteer, setSearchText, close as closeSuggestions, setSearchSpace } from './search.js';
import * as posters from './posters.js';
import { initMarketTools } from './market.js';
import { renderList, renderContext, renderActiveFilters, renderFiltersPanel, initFilters, renderSkeletonList, markSelected, initProgressiveList, restoreListScroll, revealCard } from './results.js';
import { initSheet, setResults, renderDetail, renderUnitChooser, hideSheet, invalidateDetail } from './sheet.js';
import { initEditor, openEditor, editorOpen } from './editor.js';
import { initSettings, openSettings } from './settings.js';
import { initCompare, prune as pruneCompare, rerender as rerenderCompare } from './compare.js';
import { initClient, isClient } from './client.js';
import { initReport, closeReport } from './report.js';
import * as offline from './offline.js';
import { closeLightbox } from './lightbox.js';
import { loadBackupStatus, backupAlertText } from './autobackup.js';

let results = [];
let groups = [];
let viewBeforeSheet = null; // position de la carte avant ouverture d'une fiche
// Deux espaces dans la même application : « Biens vendus et loués » et « Affiches publicitaires »
const SPACE_KEY = 'mpm_space_v1';
let space = 'biens';

// ---------------- Connexion ----------------
async function boot() {
  // Sans réseau, une session enregistrée sur l'appareil suffit pour ouvrir l'application (les biens
  // s'afficheront au retour de la connexion) : ni écran de connexion trompeur, ni attente du
  // renouvellement de la session, qui se fera tout seul au retour du réseau.
  if (!navigator.onLine && localStorage.getItem('mpm-auth')) return startApp();
  let s;
  try { s = await api('/session'); } catch { s = { authenticated: false }; }
  if (!s.authenticated) return showLogin(s);
  startApp();
}

function showLogin(s = {}) {
  $('#app').hidden = true;
  $('#login').hidden = false;
  const form = $('#login-form');
  const err = $('#login-error');
  form.querySelector('.pw-toggle').onclick = (e) => {
    const i = form.password;
    i.type = i.type === 'password' ? 'text' : 'password';
    e.target.textContent = i.type === 'password' ? 'Afficher' : 'Masquer';
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    err.hidden = true;
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true; btn.textContent = 'Connexion…';
    try {
      await api('/login', { method: 'POST', body: { email: form.email.value, password: form.password.value } });
      location.reload();
    } catch (ex) {
      err.textContent = ex instanceof NetworkError ? 'Serveur injoignable. Vérifiez votre connexion.' : ex.message;
      err.hidden = false;
      btn.disabled = false; btn.textContent = 'Se connecter';
    }
  };
  form.email.focus();
}

setUnauthorizedHandler(() => {
  if (editorOpen()) { toast('Session expirée : votre saisie est conservée. Reconnectez-vous.', { type: 'err', duration: 8000 }); return; }
  showLogin();
});

// ---------------- Application ----------------
async function startApp() {
  $('#login').hidden = true;
  $('#app').hidden = false;
  store.load();
  renderSkeletonList();
  // Phase 3 (ouverture rapide) : la liste est demandée tout de suite, en même temps que la configuration
  // et le répertoire des communes, au lieu d'attendre qu'ils soient chargés.
  await offline.init();
  const pending = api('/references').then((value) => ({ value }), (error) => ({ error }));
  store.config = await api('/config');
  document.title = store.config.appName;
  mapMod.initMap($('#map'), { onSelect: onMarker });
  store.mapCenter = () => mapMod.getMap().getCenter();
  window.__mpmMap = () => mapMod.getMap(); // utilisé par les tests automatiques
  await loadGazetteer();
  try { await reload({ pending, silent: true }); } catch (e) { if (!(e instanceof NetworkError)) throw e; store.addresses = []; store.stats = null; store.notLoaded = true; }
  initOffline();

  initSearch({
    onSelect: (item) => (space === 'affiches' ? posters.onSearchPick(item) : onSearchPick(item)),
    onClear: () => (space === 'affiches' ? posters.clearFilter() : clearSearch()),
  });
  posters.init({ workspace: syncWorkspace });
  $$('#spaces [data-space]').forEach((b) => b.addEventListener('click', () => setSpace(b.dataset.space)));
  initFilters(() => toggleFilters(false));
  initSheet({
    close: closeSheet,
    select: (sel, opts) => select(sel, opts),
    chooser: (addressId) => { store.set({ selected: { addressId } }); renderUnitChooser(addressId); },
    edit: (unitId, txId) => canEdit() && openEditor('edit', { unitId, txId }),
    newTx: (unitId, kind) => canEdit() && openEditor('new-tx', { unitId, kind }),
    addUnit: (address) => canEdit() && openEditor('add-unit', { address }),
    archive,
  });
  initEditor({ saved: onSaved });
  initSettings({ reload, currentUnits: () => [...new Set(results.map((r) => r.unit.id))] });

  // Contrôles
  $$('#kind-seg [data-kind]').forEach((b) => b.addEventListener('click', () => store.set({ kind: b.dataset.kind })));
  $('#more-filters-btn').addEventListener('click', () => toggleFilters());
  const add = () => { if (space === 'affiches') return posters.openNew(); if (!isClient() && canEdit()) openEditor('new'); };
  $('#add-btn').addEventListener('click', add);
  $('#fab-add').addEventListener('click', add);
  $('#settings-btn').addEventListener('click', openSettings);
  $('#fit-btn').addEventListener('click', () => (space === 'affiches' ? posters.fitAll() : mapMod.fitTo(store.state.search, groups)));
  $('#locate-btn').addEventListener('click', locate);
  $('#results-head').addEventListener('click', () => {
    if (isDesktop()) return;
    const order = { peek: 'half', half: 'peek', full: 'half' };
    setPanel(order[store.state.panel] || 'half');
  });
  $('#results-list').addEventListener('click', (e) => {
    const card = e.target.closest('.ref');
    if (card) select({ addressId: card.dataset.address, unitId: card.dataset.unit }, { reveal: true });
  });
  $('#results-list').addEventListener('mouseover', (e) => { const c = e.target.closest('.ref'); if (c) mapMod.highlight(c.dataset.address, true); });
  $('#results-list').addEventListener('mouseout', (e) => { const c = e.target.closest('.ref'); if (c) mapMod.highlight(c.dataset.address, false); });
  let scrollT;
  $('#results-list').addEventListener('scroll', () => {
    clearTimeout(scrollT);
    scrollT = setTimeout(() => { store.state.listScroll = $('#results-list').scrollTop; store.save(); }, 120);
  }, { passive: true });
  swipePanel();
  initProgressiveList();
  initMarketTools();
  // Phase 6 : rapport d'estimation PDF (préparé en mode professionnel)
  initReport();
  // Phase 5 : mode présentation client (bouton dans la barre du haut)
  await initClient({ changed: () => {
    closeLightbox();
    if (isClient()) closeReport();
    if (isClient()) { $('#settings').hidden = true; closeSuggestions(); if (space === 'affiches') setSpace('biens'); }
    $('#space-affiches').hidden = isClient(); // les affiches ne se présentent pas à un client
    refresh({ keepScroll: true });
    if (store.state.selected?.addressId && !store.state.selected.unitId && !$('#sheet').hidden) renderUnitChooser(store.state.selected.addressId);
    rerenderCompare();
  } });
  // Phase 4 : comparaison. Le bandeau prend sa propre place sous la carte : la carte se réajuste.
  initCompare({ changed: () => setTimeout(() => mapMod.invalidate(), 30) });
  window.addEventListener('resize', () => mapMod.invalidate());

  // Restaure exactement l'état précédent (recherche, rayon, filtres, liste, fiche)
  let lastKey = '';
  store.on(() => {
    // « Biens similaires » ne porte que sur les ventes : choisir « Locations » ou « Tous » le retire
    if (store.state.similar && store.state.kind !== 'vente') { store.state.similar = null; store.save(); }
    const key = JSON.stringify([store.state.kind, store.state.filters, store.state.search, store.state.origin, store.state.similar]);
    if (key !== lastKey) { lastKey = key; refresh(); }
  });
  lastKey = JSON.stringify([store.state.kind, store.state.filters, store.state.search, store.state.origin, store.state.similar]);
  setSearchText(searchText(store.state.search));
  refresh({ keepScroll: true });
  setPanel(store.state.panel || 'peek', { silent: true });
  restoreListScroll(store.state.listScroll);
  if (!store.mapView()) mapMod.fitTo(store.state.search, groups, { animate: false });
  const sel = store.state.selected;
  if (sel?.unitId) select(sel, { reveal: false, restoring: true });
  else if (sel?.addressId) onMarker(sel.addressId);
  $('#space-affiches').hidden = isClient();
  try { if (sessionStorage.getItem(SPACE_KEY) === 'affiches' && !isClient()) setSpace('affiches'); } catch { /* ignore */ }
  // Sauvegarde automatique en échec ou en retard : prévenir dès l'ouverture (rien si elle n'est pas activée)
  loadBackupStatus().then((st) => {
    const msg = backupAlertText(st);
    if (msg) toast(msg, { type: 'err', action: 'Voir', onAction: openSettings, duration: 15000 });
  });
}

async function reload({ pending = null, silent = false } = {}) {
  try {
    let r;
    if (pending) { const p = await pending; if (p.error) throw p.error; r = p.value; } else r = await api('/references');
    store.addresses = r.addresses;
    store.stats = r.stats;
    store.notLoaded = false;
    if (offline.isServing()) { /* réponse déjà tirée des données locales */ } else {
      offline.setServing(false);
      offline.checkOwner();
    }
  } catch (e) {
    // Phase 8 : serveur injoignable et références gardées déverrouillées : consultation des données locales
    if (e instanceof NetworkError && offline.exists() && offline.unlocked()) {
      offline.setServing(true);
      store.addresses = await offline.addresses();
      store.stats = null;
      store.notLoaded = false;
      setOffline(true);
      if (store.config) pruneCompare();
      if (store.config && !silent) refresh({ keepScroll: true });
      return;
    }
    if (e instanceof NetworkError) {
      if (!navigator.onLine || !store.addresses?.length) setOffline(true);
      else toast('Connexion au serveur impossible. Réessayez dans un instant.', { type: 'err', action: 'Réessayer', onAction: reload, duration: 10000 });
    }
    throw e;
  }
  if (!offline.isServing()) setOffline(false);
  if (store.config) pruneCompare();
  if (store.config && !silent) refresh({ keepScroll: true }); // à l'ouverture, le premier affichage suit juste après
}

function searchText(s) {
  if (!s) return '';
  if (s.mode === 'radius') return s.label;
  return s.level === 'commune' ? `${s.name} (commune)` : `${s.name} (${s.cp})`;
}

function refresh({ keepScroll = false } = {}) {
  if (!store.config) return;
  const st = store.state;
  $$('#kind-seg [data-kind]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.kind === st.kind)));
  results = computeResults();
  groups = groupByAddress(results);
  setResults(results);
  const listEl = $('#results-list');
  const y = listEl.scrollTop;
  renderList(results, {
    radius: setRadius, wholeCommune, add: () => canEdit() && openEditor('new'),
    showNearest: (r) => { setRadius(RADII[RADII.length - 1]); mapMod.getMap().setView([r.address.lat, r.address.lng], 15); select({ addressId: r.address.id, unitId: r.unit.id }, { reveal: true }); },
  });
  if (keepScroll) restoreListScroll(y);
  renderContext({ radius: setRadius, clear: clearSearch, wholeCommune });
  renderActiveFilters();
  if (!$('#filters-panel').hidden) renderFiltersPanel();
  mapMod.renderMarkers(groups, st.selected?.addressId);
  mapMod.renderOrigin(st.search);
  // la fiche ouverte reste cohérente avec les résultats (navigation précédent / suivant)
  if (st.selected?.unitId && !$('#sheet').hidden) {
    if (results.some((r) => r.unit.id === st.selected.unitId) || store.findUnit(st.selected.unitId)) renderDetail({ ...st.selected, keepScroll: true });
    else closeSheet();
  }
}

// ---------------- Espaces : biens / affiches ----------------
function syncWorkspace() {
  const open = space === 'affiches' ? !$('#aff-sheet').hidden : !$('#sheet').hidden;
  $('#workspace').classList.toggle('with-sheet', open);
}

function setSpace(next) {
  if (next === space || (next === 'affiches' && isClient())) { if (next === 'affiches' && space === 'affiches') posters.clearFilter(); return; }
  space = next;
  try { sessionStorage.setItem(SPACE_KEY, next); } catch { /* ignore */ }
  closeSuggestions();
  document.body.classList.toggle('space-affiches', next === 'affiches');
  $$('#spaces [data-space]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.space === next)));
  const label = next === 'affiches' ? 'Ajouter un emplacement' : 'Ajouter un bien';
  $$('[data-add-label]').forEach((el) => { el.textContent = label; });
  $('#fab-add').setAttribute('aria-label', label);
  $('#search-input').placeholder = next === 'affiches' ? 'Commune ou localité de la tournée' : 'Commune, localité, adresse';
  $('#fit-btn').title = next === 'affiches' ? 'Voir tous les emplacements' : 'Voir tous les résultats';
  $('#fit-btn').setAttribute('aria-label', $('#fit-btn').title);
  $('#map').setAttribute('aria-label', next === 'affiches' ? 'Carte des affiches publicitaires' : 'Carte des références');
  setSearchSpace(next);
  mapMod.setSpace(next);
  if (next === 'affiches') {
    if (!$('#filters-panel').hidden) toggleFilters(false);
    posters.enter();
  } else {
    posters.leave();
    setSearchText(searchText(store.state.search));
    syncWorkspace();
    // retour exact à la vue des biens (recherche, filtres, fiche ouverte)
    const v = store.mapView();
    if (v) mapMod.getMap().setView([v.lat, v.lng], v.zoom, { animate: false });
    refresh({ keepScroll: true });
  }
  setTimeout(() => mapMod.invalidate(), 30);
}

// ---------------- Recherche ----------------
function onSearchPick(item) {
  closeSuggestions();
  if (item.type === 'mine') {
    const a = item.a;
    setSearchText('');
    mapMod.getMap().setView([a.lat, a.lng], Math.max(mapMod.getMap().getZoom(), 16));
    onMarker(a.id);
    return;
  }
  let search;
  if (item.type === 'commune') search = { mode: 'territory', level: 'commune', ins: item.c.ins, name: item.c.name, bbox: item.c.b };
  else if (item.type === 'localite') search = { mode: 'territory', level: 'localite', ins: item.l.ins, cp: item.l.cp, name: item.l.l, commune: item.l.c, bbox: item.l.b };
  else {
    const r = item.r;
    const prevRadius = store.state.search?.mode === 'radius' ? store.state.search.radius : 1000;
    search = { mode: 'radius', label: r.label, sub: r.sub ? `${r.sub}.` : '', lat: r.lat, lng: r.lng, radius: prevRadius };
  }
  closeSheet({ restoreView: false });
  store.set({ search, selected: null, listScroll: 0 });
  setSearchText(searchText(search));
  $('#results-list').scrollTop = 0;
  mapMod.fitTo(search, groups);
  if (!isDesktop() && store.state.panel === 'peek') setPanel('half');
}

function setRadius(radius) {
  const s = store.state.search;
  if (s?.mode !== 'radius') return;
  store.set({ search: { ...s, radius } });
  mapMod.fitTo(store.state.search, groups);
}

function wholeCommune() {
  const s = store.state.search;
  if (s?.mode !== 'territory') return;
  const ins = s.ins;
  import('./search.js').then(({ communeInfo }) => {
    const c = communeInfo(ins);
    const search = { mode: 'territory', level: 'commune', ins, name: c?.name || s.commune, bbox: c?.b || s.bbox };
    store.set({ search });
    setSearchText(searchText(search));
    mapMod.fitTo(search, groups);
  });
}

function clearSearch() {
  store.set({ search: null });
  setSearchText('');
}

function toggleFilters(force) {
  const p = $('#filters-panel');
  const open = force ?? p.hidden;
  p.hidden = !open;
  $('#more-filters-btn').setAttribute('aria-expanded', String(open));
  if (open) renderFiltersPanel();
  mapMod.invalidate();
}

// ---------------- Sélection et fiche ----------------
function onMarker(addressId) {
  const items = results.filter((r) => r.address.id === addressId);
  if (!items.length) return;
  openSheetFrame();
  if (items.length > 1) {
    store.set({ selected: { addressId } });
    mapMod.renderMarkers(groups, addressId);
    markSelected(null);
    renderUnitChooser(addressId);
    mapMod.revealAddress(items[0].address);
  } else {
    select({ addressId, unitId: items[0].unit.id, txId: items[0].tx.id }, { reveal: true });
  }
}

function openSheetFrame() {
  if ($('#sheet').hidden) {
    const m = mapMod.getMap();
    viewBeforeSheet = { center: m.getCenter(), zoom: m.getZoom() };
  }
}

function select(sel, { reveal = true, restoring = false } = {}) {
  const found = store.findUnit(sel.unitId);
  if (!found) { store.set({ selected: null }); return; }
  if (!restoring) openSheetFrame();
  const prevAddr = store.state.selected?.addressId;
  store.state.selected = { addressId: found.address.id, unitId: sel.unitId, txId: sel.txId, fromChooser: sel.fromChooser };
  store.save();
  $('#workspace').classList.add('with-sheet');
  if (prevAddr !== found.address.id || restoring) mapMod.renderMarkers(groups, found.address.id);
  revealCard(sel.unitId);
  markSelected(sel.unitId);
  const card = $(`#results-list .ref[data-unit="${sel.unitId}"]`);
  if (card && isDesktop()) card.scrollIntoView({ block: 'nearest' });
  renderDetail({ ...store.state.selected, keepScroll: sel.keepScroll });
  setTimeout(() => { mapMod.invalidate(); if (reveal) mapMod.revealAddress(found.address); }, 30);
}

function closeSheet({ restoreView = true } = {}) {
  if ($('#sheet').hidden) return;
  hideSheet();
  $('#workspace').classList.remove('with-sheet');
  store.set({ selected: null });
  markSelected(null);
  mapMod.renderMarkers(groups, null);
  setTimeout(() => {
    mapMod.invalidate();
    if (restoreView && viewBeforeSheet) {
      const m = mapMod.getMap();
      if (m.getZoom() === viewBeforeSheet.zoom) {
        // déplacement inverse au pixel près : la carte revient exactement où elle était
        const d = m.project(viewBeforeSheet.center).subtract(m.project(m.getCenter())).round();
        if (d.x || d.y) m.panBy(d, { animate: false });
      } else m.setView(viewBeforeSheet.center, viewBeforeSheet.zoom, { animate: false });
    }
    viewBeforeSheet = null;
  }, 30);
  // la liste reste à la même position de défilement
  restoreListScroll(store.state.listScroll);
}

async function archive(txId) {
  if (isClient() || !canEdit()) return;
  try {
    await api(`/transactions/${txId}/archive`, { method: 'POST' });
  } catch (e) { toast(e.message, { type: 'err' }); return; }
  closeSheet();
  invalidateDetail();
  await reload();
  toast('Référence archivée', {
    action: 'Annuler', duration: 8000,
    onAction: async () => {
      await api(`/transactions/${txId}/restore`, { method: 'POST' });
      await reload();
      toast('Archivage annulé', { type: 'ok' });
    },
  });
}

async function onSaved({ unitId, txId }) {
  invalidateDetail(unitId);
  await reload();
  const visible = results.find((r) => r.unit.id === unitId);
  if (!visible) toast('Ce bien est enregistré mais masqué par la recherche ou les filtres actuels.', { duration: 6000 });
  select({ unitId, txId }, { reveal: true });
  const a = store.findUnit(unitId)?.address;
  if (a && !visible) mapMod.getMap().setView([a.lat, a.lng], 16);
}

// ---------------- Panneau de liste (smartphone) ----------------
function setPanel(state, { silent = false } = {}) {
  const el = $('#results');
  el.dataset.state = state;
  $('#results-toggle').textContent = state === 'peek' ? 'Voir la liste' : 'Voir la carte';
  if (!silent) { store.state.panel = state; store.save(); }
  if (state !== 'peek') restoreListScroll(store.state.listScroll);
}

function swipePanel() {
  let y0 = null;
  const head = $('#results-head');
  head.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
  head.addEventListener('touchend', (e) => {
    if (y0 == null) return;
    const dy = e.changedTouches[0].clientY - y0;
    const s = store.state.panel;
    if (Math.abs(dy) > 40) e.preventDefault(); // évite le « clic » qui suivrait le glissement
    if (dy < -40) setPanel(s === 'peek' ? 'half' : 'full');
    else if (dy > 40) setPanel(s === 'full' ? 'half' : 'peek');
    y0 = null;
  });
}

function locate() {
  if (!navigator.geolocation) return toast('Localisation indisponible sur cet appareil.', { type: 'err' });
  navigator.geolocation.getCurrentPosition(
    (p) => mapMod.getMap().setView([p.coords.latitude, p.coords.longitude], 16),
    () => toast('Position introuvable. Autorisez la localisation pour ce site.', { type: 'err' }),
    { enableHighAccuracy: true, timeout: 10000 },
  );
}

// ---------------- Hors connexion ----------------
// Phase 8 : consultation des références gardées sur l'appareil (chiffrées), en lecture seule.
let offline_ = false;
function canEdit() {
  if (!offline.isServing() && navigator.onLine !== false) return true;
  toast('Hors connexion : consultation seule. Les modifications seront possibles au retour du réseau.', { type: 'err' });
  return false;
}
function setOffline(on) {
  offline_ = on;
  document.body.classList.toggle('offline-serving', on);
  const b = $('#offline-banner');
  if (!b) return;
  b.hidden = !on;
  const n = offline.count();
  const retry = $('#offline-retry');
  if (on && offline.isServing()) {
    $('#offline-title').textContent = 'Consultation hors connexion';
    $('#offline-text').textContent = `${n} référence${n > 1 ? 's' : ''} gardée${n > 1 ? 's' : ''} sur cet appareil · actualisée${n > 1 ? 's' : ''} le ${offline.when(offline.refreshedAt())} · lecture seule`;
    retry.textContent = 'Réessayer'; retry.dataset.act = 'retry';
  } else if (on && offline.exists() && n) {
    $('#offline-title').textContent = 'Hors connexion';
    $('#offline-text').textContent = `${n} référence${n > 1 ? 's' : ''} disponible${n > 1 ? 's' : ''} sur cet appareil, protégée${n > 1 ? 's' : ''} par votre mot de passe.`;
    retry.textContent = 'Déverrouiller'; retry.dataset.act = 'unlock';
  } else {
    $('#offline-title').textContent = 'Hors connexion';
    $('#offline-text').textContent = store.addresses?.length
      ? 'Les biens déjà affichés restent consultables ; les nouvelles fiches, photos et enregistrements attendront le réseau.'
      : 'Vos biens et photos s’afficheront dès le retour du réseau. Pour vos rendez-vous, gardez des références hors connexion (Réglages).';
    retry.textContent = 'Réessayer'; retry.dataset.act = 'retry';
  }
}
function initOffline() {
  $('#offline-retry').onclick = async (e) => {
    if (e.currentTarget.dataset.act === 'unlock') { if (await offline.unlock()) reload().catch(() => {}); return; }
    reload().catch(() => {});
  };
  window.addEventListener('offline', () => { if (!offline.isServing()) reload().catch(() => setOffline(true)); });
  window.addEventListener('online', async () => {
    if (!offline_) return;
    offline.setServing(false);
    try { await reload(); } catch { return; }
    // Retour du réseau : les données du serveur remplacent l'affichage local ; rien à renvoyer (lecture seule)
    if (offline.unlocked() && offline.count()) offline.refresh({ quiet: true });
  });
  offline.onChange(() => { if (offline_) setOffline(true); });
  if (!navigator.onLine) setOffline(true);
  // Références gardées depuis plus de 7 jours : proposer de les actualiser
  const t = offline.refreshedAt();
  if (navigator.onLine && offline.count() && t && Date.now() - t > 7 * 864e5) {
    toast(`Références hors connexion actualisées le ${offline.when(t)}.`, { action: 'Actualiser', onAction: () => offline.refresh() });
  }
}

// Installation comme application : le service worker exige HTTPS (ou localhost pour les essais)
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

boot();
