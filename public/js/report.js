// Phase 6 : rapport d'estimation PDF (A4, charte IMMO VISION : jaune, noir, blanc).
// · Aperçu fidèle page par page avant génération ; choix des sections à inclure.
// · Le PDF est produit par le navigateur (« Enregistrer au format PDF ») à partir de cet aperçu : texte net,
//   aucun service extérieur, aucune donnée envoyée ailleurs.
// · Règles du mode client TOUJOURS appliquées aux références du document : adresses sans numéro, ni boîte ni
//   identifiant de logement, positions approximatives, distances arrondies, jamais de notes ni de sources,
//   jamais une photo masquée en mode client.
// · Aucune estimation calculée : la fourchette est encodée à la main. Un prix demandé n'est jamais mélangé à un
//   prix réellement obtenu, ni une vente à une location ; les statistiques ne comptent que les prix obtenus.
// · Le brouillon (y compris les photos du bien) reste sur cet appareil ; il est effacé à la déconnexion.
import { store, marketStats, computeResults, originOf } from './store.js';
import { hydratePhotos } from './api.js';
import { txDate } from './commercial.js';
import { esc, number, euro, obtainedOf, askedOf, haversine } from './format.js';
import { $, toast, icons, debounce } from './ui.js';
import { isClient, withClientRules, streetLine, unitLabel, shownPos, clientDistance, coverOf, loadHidden } from './client.js';
import { selection as compareSelection } from './compare.js';
import { makeBasemap } from './map.js';
import { radiusLabel } from './results.js';
import { similarLabel } from './market.js';
import { PROPERTY_TYPES, CONDITIONS, PEB } from './validate.js';
import * as offline from './offline.js';

const LS = 'mpm_report_v1';
const LS_AG = 'mpm_agency_v1';
const MAX_PHOTOS = 6;
// En dessous de ce nombre de montants obtenus, les statistiques sont signalées comme peu représentatives.
export const FEW_REFS = 5;
export const SECTIONS = [
  ['bien', 'Présentation du bien'], ['photos', 'Photos sélectionnées'], ['carte', 'Carte des références'],
  ['marche', 'Marché local'], ['comparaison', 'Biens comparables'], ['estimation', 'Fourchette d’estimation'],
  ['observations', 'Observations'], ['recommandations', 'Recommandations'],
];
// Identification de l'agence : valeurs de départ, modifiables dans le rapport (gardées sur l'appareil)
const AGENCY = {
  name: 'Immo Vision', title: 'Agent immobilier agréé IPI', ipi: '513.310',
  address: 'Chaussée de Charleroi 31, 6061 Montignies-sur-Sambre', phone: '071/11.53.91', email: '',
  web: 'immobiliervision.be', agent: '', city: 'Montignies-sur-Sambre', logo: null,
};
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const longDate = (iso) => (iso ? new Intl.DateTimeFormat('fr-BE', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${iso}T12:00:00`)) : '');
const nf1 = new Intl.NumberFormat('fr-BE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const blank = () => ({
  v: 1, kind: 'vente', client: '', ref: '', date: today(), address: '',
  subject: { type: 'maison', living_area: null, land_area: null, bedrooms: null, bathrooms: null, facades: null, year: null,
    peb: '', condition: '', garden: null, terrace: null, parking: null, description: '' },
  photos: [], sections: Object.fromEntries(SECTIONS.map(([k]) => [k, true])),
  estimate: { low: null, high: null, comment: '' }, observations: '', recommandations: '',
});

let d = load();
let ag = loadAgency();
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(LS));
    if (s?.v === 1) { const b = blank(); return { ...b, ...s, subject: { ...b.subject, ...s.subject }, sections: { ...b.sections, ...s.sections }, estimate: { ...b.estimate, ...s.estimate } }; }
  } catch { /* ignore */ }
  return blank();
}
function loadAgency() { try { return { ...AGENCY, ...JSON.parse(localStorage.getItem(LS_AG)) }; } catch { return { ...AGENCY }; } }
let warnedFull = false;
function save() {
  try { localStorage.setItem(LS, JSON.stringify(d)); localStorage.setItem(LS_AG, JSON.stringify(ag)); } catch {
    if (!warnedFull) { warnedFull = true; toast('Mémoire de l’appareil pleine : retirez une photo pour garder le brouillon.', { type: 'err', duration: 6000 }); }
  }
}
export function clearOnLogout() { try { localStorage.removeItem(LS); } catch { /* ignore */ } d = blank(); }

// ---------------------------------------------------------------- données du rapport
function collect() {
  const st = store.state, kind = d.kind;
  const center = st.search?.mode === 'radius' ? st.search : null;
  const state = { ...st, kind, similar: kind === 'vente' ? st.similar : null };
  let base = computeResults(state, { origin: 'all' });
  const picked0 = compareSelection().map((x) => {
    const f = store.findUnit(x.unitId);
    const tx = f?.unit.transactions.find((t) => t.id === x.txId);
    return tx ? { address: f.address, unit: f.unit, tx } : null;
  }).filter(Boolean);
  // Données fictives et réelles ne sont jamais mélangées : dès qu'une donnée réelle figure dans le rapport,
  // les fiches de démonstration sont écartées de la carte et des statistiques, et refusées dans la comparaison.
  const hasReal = base.some((r) => r.txs.some((t) => !t.is_demo)) || picked0.some((x) => !x.tx.is_demo);
  if (hasReal) base = base.map((r) => ({ ...r, txs: r.txs.filter((t) => !t.is_demo) })).filter((r) => r.txs.length);
  const market = marketStats(state, base, 'marche').find((b) => b.kind === kind) || null;
  const mine = marketStats(state, base, 'moi').find((b) => b.kind === kind) || null;
  const picked = picked0;
  const items = [...picked.filter((x) => x.tx.kind === kind && x.tx.origin !== 'marche'), ...picked.filter((x) => x.tx.kind === kind && x.tx.origin === 'marche')];
  items.forEach((x, i) => { x.n = i + 1; });
  const otherKind = picked.length - items.length;
  const ids = new Set(items.map((x) => x.address.id));
  const around = [];
  for (const r of base) if (!ids.has(r.address.id) && !around.some((a) => a.address.id === r.address.id)) around.push(r);
  const demo = !hasReal && (items.length > 0 || base.length > 0);
  const demoItems = hasReal ? items.filter((x) => x.tx.is_demo).length : 0;
  if (market) market.period = period(base, 'marche', kind);
  if (mine) mine.period = period(base, 'moi', kind);
  // Rapport préparé hors connexion : seules les références téléchargées sur l'appareil sont connues
  const off = offline.isServing() ? { n: offline.count(), at: offline.when(offline.refreshedAt()) } : null;
  return { st, kind, center, base, market, mine, items, otherKind, around: around.slice(0, 80), demo, demoItems, off };
}

// Période couverte par les montants réellement obtenus qui entrent dans les statistiques (mêmes règles que
// marketStats : une transaction par résultat, montant obtenu connu). Aucune date n'est exclue d'office.
const monthYear = (iso, prec) => (prec === 'annee' ? iso.slice(0, 4) : new Intl.DateTimeFormat('fr-BE', { month: 'long', year: 'numeric' }).format(new Date(`${iso.slice(0, 10)}T12:00:00`)));
function period(base, origin, kind) {
  const ds = [];
  for (const r of base) {
    const t = r.txs.find((x) => originOf(x) === origin && x.kind === kind);
    if (t && (kind === 'vente' ? t.price : t.rent) > 0 && t.tx_date) ds.push(t);
  }
  if (!ds.length) return '';
  ds.sort((a, b) => a.tx_date.localeCompare(b.tx_date));
  const a = monthYear(ds[0].tx_date, ds[0].tx_date_precision), b = monthYear(ds.at(-1).tx_date, ds.at(-1).tx_date_precision);
  return a === b ? a : `de ${a} à ${b}`;
}

const offNote = (c) => `<p class="rp-offline">Rapport préparé hors connexion : les statistiques et la carte portent uniquement sur les ${c.off.n} référence${c.off.n > 1 ? 's' : ''} téléchargée${c.off.n > 1 ? 's' : ''} sur l’appareil (actualisée${c.off.n > 1 ? 's' : ''} le ${esc(c.off.at)}), et non sur l’ensemble des références de l’agence.</p>`;

function scopeText(c) {
  const s = c.st.search, f = c.st.filters, bits = [];
  if (s?.mode === 'radius') bits.push(`rayon de ${radiusLabel(s.radius)} autour du bien`);
  else if (s?.mode === 'territory') bits.push(`${s.level === 'commune' ? 'commune' : 'localité'} : ${s.label}`);
  else bits.push('toutes les références encodées');
  if (c.kind === 'vente' && c.st.similar) { const l = similarLabel(c.st.similar); bits.push(`biens similaires (${l.range})`); }
  if (f.types.length) bits.push(f.types.map((t) => PROPERTY_TYPES[t]).join(', '));
  if (f.minBedrooms != null) bits.push(`${f.minBedrooms} chambre${f.minBedrooms > 1 ? 's' : ''} ou plus`);
  if (f.garden) bits.push('avec jardin');
  if (f.period) bits.push({ '12m': 'les 12 derniers mois', '3y': 'les 3 dernières années', '5y': 'les 5 dernières années' }[f.period] || '');
  return bits.filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------- contrôles avant génération
export function problems(c = collect()) {
  const out = [], S = d.sections;
  if (!d.address.trim()) out.push(['address', 'Indiquez l’adresse du bien à estimer.']);
  if (!d.date) out.push(['date', 'Indiquez la date du rapport.']);
  if (S.photos && !d.photos.length) out.push(['photos', 'Section « Photos » : ajoutez au moins une photo, ou décochez la section.']);
  if (S.comparaison && !c.items.length) out.push(['comparaison', `Section « Biens comparables » : choisissez 1 à 4 ${c.kind === 'vente' ? 'ventes' : 'locations'} avec « Comparer » dans la liste, ou décochez la section.`]);
  if (c.demoItems) out.push(['demo', `Données fictives : ${c.demoItems > 1 ? `${c.demoItems} biens comparés sont` : '1 bien comparé est'} une fiche de démonstration. Retirez-${c.demoItems > 1 ? 'les' : 'le'} de la comparaison : un rapport professionnel ne mélange jamais données fictives et réelles.`]);
  if (S.carte && !c.center && !c.items.length && !c.around.length) out.push(['carte', 'Section « Carte » : aucune référence à situer. Recherchez l’adresse du bien ou décochez la section.']);
  if (S.estimation) {
    const { low, high } = d.estimate;
    if (!(low > 0) || !(high > 0)) out.push(['estimate', 'Section « Fourchette » : encodez le montant bas et le montant haut (MyPinMap ne calcule jamais d’estimation).']);
    else if (low > high) out.push(['estimate', 'Fourchette : le montant bas doit être inférieur ou égal au montant haut.']);
  }
  if (S.observations && !d.observations.trim()) out.push(['observations', 'Section « Observations » : rédigez le texte, ou décochez la section.']);
  if (S.recommandations && !d.recommandations.trim()) out.push(['recommandations', 'Section « Recommandations » : rédigez le texte, ou décochez la section.']);
  return out;
}

// ---------------------------------------------------------------- rendu des pages
const amount = (kind, n) => (n == null ? '' : `${number(n)} €${kind === 'location' ? '/mois' : ''}`);
const tri = (v) => (v == null ? null : v ? 'Oui' : 'Non');
const UNK = '<span class="rp-unk">Inconnu</span>';
const logoHtml = (dark = false) => (ag.logo ? `<img class="rp-logo-img" src="${ag.logo}" alt="${esc(ag.name)}">`
  : `<div class="rp-logo${dark ? ' dark' : ''}" aria-label="${esc(ag.name)}">${wordmark(ag.name)}</div>`);
function wordmark(name) {
  const w = String(name || '').trim().split(/\s+/);
  if (w.length < 2) return `<b>${esc(name)}</b>`;
  return `<span>${esc(w.slice(0, -1).join(' '))}</span><b>${esc(w.at(-1))}</b>`;
}
const agencyLine = () => [ag.name, ag.ipi ? `${ag.title || 'Agent immobilier agréé IPI'} n° ${ag.ipi}` : ag.title, ag.address, ag.phone, ag.email, ag.web].filter(Boolean).map(esc).join(' · ');
function paragraphs(text) {
  const blocks = [];
  let list = [];
  const flush = () => { if (list.length) { blocks.push(`<ul class="rp-ul">${list.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`); list = []; } };
  for (const raw of String(text || '').split(/\n/)) {
    const l = raw.trim();
    if (!l) { flush(); continue; }
    const m = l.match(/^[-•*]\s+(.*)$/);
    if (m) list.push(m[1]); else { flush(); blocks.push(`<p class="rp-p">${esc(l)}</p>`); }
  }
  flush();
  return blocks;
}
const missing = (msg) => `<div class="rp-missing">${esc(msg)}</div>`;

function facts() {
  const s = d.subject, out = [];
  const add = (l, v) => { if (v != null && v !== '') out.push([l, v]); };
  add('Type de bien', PROPERTY_TYPES[s.type]);
  add('Surface habitable', s.living_area ? `${number(s.living_area)} m²` : null);
  add('Terrain', s.land_area ? `${number(s.land_area)} m²` : null);
  add('Chambres', s.bedrooms);
  add('Salles de bain', s.bathrooms);
  add('Façades', s.facades);
  add('Année de construction', s.year);
  add('État général', CONDITIONS[s.condition]);
  add('PEB', s.peb);
  add('Jardin', tri(s.garden));
  add('Terrasse', tri(s.terrace));
  add('Garage / parking', tri(s.parking));
  return out;
}

function coverHtml(c, total) {
  const ph = d.sections.photos ? d.photos[0] : null;
  const f = facts().filter(([l]) => ['Type de bien', 'Surface habitable', 'Chambres', 'PEB', 'Terrain'].includes(l)).slice(0, 4);
  return `<section class="rp-page rp-cover" data-page="1">
    <header class="rp-cover-top">${logoHtml()}<div class="rp-cover-contact">${[ag.address, ag.phone, ag.web].filter(Boolean).map(esc).join('<br>')}</div></header>
    <div class="rp-cover-band">
      <span class="rp-kicker">Rapport d’estimation · ${d.kind === 'vente' ? 'valeur de vente' : 'valeur locative'}</span>
      <h1 class="rp-cover-title">${esc(d.address || 'Adresse du bien à indiquer')}</h1>
      <div class="rp-cover-meta">${d.client ? `<span>Établi pour <b>${esc(d.client)}</b></span>` : ''}<span>Date du rapport <b>${esc(longDate(d.date))}</b></span>${d.ref ? `<span>Référence <b>${esc(d.ref)}</b></span>` : ''}</div>
    </div>
    ${ph ? `<figure class="rp-cover-photo"><img src="${esc(ph.data)}" alt=""></figure>` : '<div class="rp-cover-photo empty">' + logoHtml(true) + '</div>'}
    ${d.sections.bien && f.length ? `<div class="rp-cover-facts">${f.map(([l, v]) => `<div><span>${esc(l)}</span><b>${esc(String(v))}</b></div>`).join('')}</div>` : ''}
    ${c.demo ? '<div class="rp-demo">Exemple – données de démonstration fictives</div>' : ''}
    <footer class="rp-cover-foot"><span>${agencyLine()}</span><span class="rp-pn">1 / ${total}</span></footer>
  </section>`;
}

function frame(inner, n, total) {
  return `<section class="rp-page" data-page="${n}">
    <header class="rp-head">${logoHtml()}<span class="rp-head-title">Rapport d’estimation · ${esc(d.address)}</span></header>
    <div class="rp-body">${inner}</div>
    <footer class="rp-foot"><span>${agencyLine()}</span><span>${esc(longDate(d.date))}<b class="rp-pn">${n} / ${total}</b></span></footer>
  </section>`;
}

// Blocs de contenu, dans l'ordre ; la mise en page les répartit sur les pages A4.
function blocks(c) {
  const out = [], S = d.sections;
  let num = 0;
  const h = (title, sub = '') => out.push({ html: `<h2 class="rp-h"><span class="rp-num">${String(++num).padStart(2, '0')}</span>${esc(title)}</h2>${sub ? `<p class="rp-sub">${sub}</p>` : ''}`, keep: true });
  const b = (html) => out.push({ html });

  if (S.bien) {
    h('Le bien à estimer', esc(d.address));
    const f = facts();
    b(f.length ? `<div class="rp-facts">${f.map(([l, v]) => `<div><span>${esc(l)}</span><b>${esc(String(v))}</b></div>`).join('')}</div>` : missing('Caractéristiques à encoder.'));
    for (const p of paragraphs(d.subject.description)) b(p);
  }
  if (S.photos) {
    const list = d.photos.length > 1 ? d.photos.slice(1) : d.photos;
    h('Photos', d.photos.length > 1 ? 'La première photo figure en page de garde.' : '');
    if (!d.photos.length) b(missing('Ajoutez des photos du bien.'));
    for (let i = 0; i < list.length; i += 2) {
      b(`<div class="rp-photos">${list.slice(i, i + 2).map((p) => `<figure class="rp-ph"><img src="${esc(p.data)}" alt="">${p.room ? `<figcaption>${esc(p.room)}</figcaption>` : ''}</figure>`).join('')}</div>`);
    }
  }
  if (S.carte) {
    h('Carte des références', esc(scopeText(c)));
    if (c.off) b(offNote(c));
    b(`<div class="rp-map-slot"></div>
      <div class="rp-legend">${c.center ? '<span><i class="lg lg-subject"></i>Bien à estimer</span>' : ''}
        <span><i class="lg lg-mine">1</i>Mes transactions comparées</span><span><i class="lg lg-mk">2</i>Références du marché comparées</span>
        <span><i class="lg lg-dot-mine"></i><i class="lg lg-dot-mk"></i>Autres références de la sélection</span></div>
      <p class="rp-note">Pour la confidentialité des transactions, les références sont situées de manière approximative (environ 100 à 150 m) et leurs adresses sont données sans numéro.</p>`);
  }
  if (S.marche) {
    h('Marché local', esc(`Sélection : ${scopeText(c)}.`));
    if (c.off) b(offNote(c));
    const n = c.base.length;
    const card = (M, title, cls) => {
      if (!M) return `<div class="rp-kpis ${cls}"><h3>${title}</h3><p class="rp-note">Aucune ${c.kind === 'vente' ? 'vente' : 'location'} dans la sélection.</p></div>`;
      const V = c.kind === 'vente', w = (k) => `${k} ${V ? (k > 1 ? 'ventes' : 'vente') : (k > 1 ? 'locations' : 'location')}`;
      return `<div class="rp-kpis ${cls}"><h3>${title}</h3><div class="rp-kpi-row">
        <div><span>Références</span><b>${M.n}</b><em>${V ? 'ventes' : 'locations'}</em></div>
        <div><span>${V ? 'Prix médian obtenu' : 'Loyer médian obtenu'}</span><b>${M.med == null ? '—' : euro(Math.round(M.med))}</b><em>${M.nObt ? `sur ${w(M.nObt)}` : 'aucun montant obtenu'}</em></div>
        <div><span>Médian au m²</span><b>${M.m2 == null ? '—' : V ? `${number(Math.round(M.m2))} €/m²` : `${nf1.format(M.m2)} €/m²`}</b><em>${M.nm2 ? `sur ${w(M.nm2)} avec surface` : 'surface inconnue'}</em></div>
      </div>${M.period ? `<p class="rp-period">Période des ${V ? 'ventes' : 'locations'} comptées : <b>${esc(M.period)}</b></p>` : ''}${M.nObt && M.nObt < FEW_REFS ? `<p class="rp-few">Peu de références (${M.nObt}) : chiffres indicatifs, à interpréter avec prudence.</p>` : ''}${M.askOnly ? `<p class="rp-note">${M.askOnly} annonce${M.askOnly > 1 ? 's' : ''} sans ${V ? 'prix' : 'loyer'} obtenu : non ${M.askOnly > 1 ? 'comptées' : 'comptée'}.</p>` : ''}</div>`;
    };
    b(`<div class="rp-market">${card(c.market, 'Références du marché', 'mk')}${card(c.mine, 'Mes transactions', 'mine')}</div>
      <p class="rp-note">${n} référence${n > 1 ? 's' : ''} dans la sélection. Seuls les ${c.kind === 'vente' ? 'prix de vente' : 'loyers'} réellement obtenus sont comptés, jamais les prix d’annonce ; ${c.kind === 'vente' ? 'les locations' : 'les ventes'} ne sont pas mélangées à ces chiffres. Les références du marché et mes transactions sont présentées séparément.${c.market?.demo || c.mine?.demo ? ' Chiffres calculés sur des données de démonstration.' : ''}</p>`);
  }
  if (S.comparaison) {
    {
      const nm = c.items.filter((x) => x.tx.origin !== 'marche').length, nk = c.items.length - nm;
      const parts = [nm ? `${nm} ${nm > 1 ? 'de mes transactions' : 'de mes transactions'}` : '', nk ? `${nk} ${nk > 1 ? 'références du marché' : 'référence du marché'}` : ''].filter(Boolean);
      h('Biens comparables', c.items.length ? `${parts.join(' et ')}. Les numéros renvoient à la carte.` : '');
    }
    b(c.items.length ? compareTable(c) : missing('Choisissez des biens à comparer dans la liste.'));
    if (c.otherKind) b(`<p class="rp-note">${c.otherKind > 1 ? `${c.otherKind} biens de la comparaison sont des ${c.kind === 'vente' ? 'locations' : 'ventes'} : non repris` : `1 bien de la comparaison est une ${c.kind === 'vente' ? 'location' : 'vente'} : non repris`} ; une vente n’est jamais comparée à une location.</p>`);
  }
  if (S.estimation) {
    h('Fourchette d’estimation');
    const { low, high, comment } = d.estimate;
    b(low > 0 && high > 0 && low <= high
      ? `<div class="rp-estimate"><span>${d.kind === 'vente' ? 'Valeur de vente estimée' : 'Valeur locative estimée (hors charges)'}</span>
          <b>${amount(d.kind, low)}<i>–</i>${amount(d.kind, high)}</b></div>`
      : missing('Fourchette à encoder (montant bas et montant haut).'));
    for (const p of paragraphs(comment)) b(p);
    b(`<p class="rp-note">Fourchette établie par l’agent sur la base de sa connaissance du marché, de la visite du bien et des références présentées. Elle n’est pas calculée automatiquement.</p>`);
  }
  if (S.observations) { h('Observations'); const ps = paragraphs(d.observations); if (!ps.length) b(missing('Texte à rédiger.')); for (const p of ps) b(p); }
  if (S.recommandations) { h('Recommandations'); const ps = paragraphs(d.recommandations); if (!ps.length) b(missing('Texte à rédiger.')); for (const p of ps) b(p); }

  b(`<div class="rp-sign"><p>Fait à ${esc(ag.city || '')}${ag.city ? ', ' : ''}le ${esc(longDate(d.date))}.</p>
      <p><b>${esc(ag.agent || ag.name)}</b>${ag.agent ? `<br>${esc(ag.name)}` : ''}${ag.ipi ? `<br>${esc(ag.title || 'Agent immobilier agréé IPI')} n° ${esc(ag.ipi)}` : ''}</p></div>`);
  b(`<p class="rp-legal">Cet avis de valeur est indicatif : il ne constitue pas une expertise et n’engage pas sur un prix de vente ou de location. Il repose sur les informations disponibles à la date du rapport. Les références citées sont présentées de manière anonymisée (adresses sans numéro, positions approximatives, distances arrondies) ; les prix demandés ne sont jamais mélangés aux prix réellement obtenus.</p>`);
  return out;
}

function compareTable(c) {
  const cols = c.items, types = PROPERTY_TYPES, conds = CONDITIONS;
  const row = (l, fn, cls = '') => `<tr class="${cls}"><th>${l}</th>${cols.map((x) => `<td>${fn(x)}</td>`).join('')}</tr>`;
  const perM2 = (t) => { const o = obtainedOf(t); return o != null && t.living_area > 0 && !['terrain', 'garage'].includes(t.property_type) ? o / t.living_area : null; };
  const head = `<tr class="rp-th"><th></th>${cols.map((x) => {
    const mk = x.tx.origin === 'marche', ph = coverOf(x.tx), lab = unitLabel(x.unit.label);
    return `<td><div class="rp-col-head"><span class="rp-badge ${mk ? 'mk' : 'mine'}">${x.n}</span><span class="rp-origin ${mk ? 'mk' : 'mine'}">${mk ? 'Référence du marché' : 'Ma transaction'}</span></div>
      ${ph ? `<img class="rp-thumb" data-photo="${ph}" alt="">` : '<div class="rp-thumb none">Pas de photo</div>'}
      <b class="rp-street">${esc(streetLine(x.address))}</b>${lab ? `<small>${esc(lab)}</small>` : ''}<small>${esc(x.address.postal_code)} ${esc(x.address.localite)}</small></td>`;
  }).join('')}</tr>`;
  return `<table class="rp-table">${head}
    ${row(c.kind === 'vente' ? 'Prix réellement obtenu' : 'Loyer réellement obtenu', (x) => { const o = obtainedOf(x.tx); return o == null ? `${UNK}<small>annonce : montant obtenu inconnu</small>` : `<b class="rp-money">${amount(x.tx.kind, o)}</b>`; }, 'rp-key')}
    ${row(c.kind === 'vente' ? 'Prix demandé (annonce)' : 'Loyer demandé (annonce)', (x) => { const a = askedOf(x.tx); return a == null ? UNK : `<span class="rp-asked">${amount(x.tx.kind, a)}</span><small>prix d’annonce, non comparé</small>`; })}
    ${row('Prix obtenu au m²', (x) => { const p = perM2(x.tx); return p == null ? UNK : x.tx.kind === 'vente' ? `${number(Math.round(p))} €/m²` : `${nf1.format(p)} €/m²`; })}
    ${row('Distance du bien', (x) => (c.center ? clientDistance(haversine(c.center, x.address)) : UNK))}
    ${row('Type de bien', (x) => esc(types[x.tx.property_type] || '') || UNK)}
    ${row('Surface habitable', (x) => (x.tx.living_area ? `${number(x.tx.living_area)} m²` : UNK))}
    ${row('Terrain', (x) => (x.tx.land_area ? `${number(x.tx.land_area)} m²` : UNK))}
    ${row('Chambres', (x) => (x.tx.bedrooms != null ? String(x.tx.bedrooms) : UNK))}
    ${row('État général', (x) => (x.tx.condition ? esc(conds[x.tx.condition] || '') : UNK))}
    ${row('PEB', (x) => (x.tx.peb ? esc(x.tx.peb) : UNK))}
    ${row('Jardin', (x) => tri(x.tx.garden) ?? UNK)}
    ${row('Terrasse', (x) => tri(x.tx.terrace) ?? UNK)}
    ${row('Garage / parking', (x) => tri(x.tx.parking) ?? UNK)}
    ${row('Date', (x) => `${x.tx.kind === 'vente' ? 'Vendu' : 'Loué'} ${x.tx.tx_date_precision === 'annee' ? 'en' : 'le'} ${txDate(x.tx)}`)}
  </table>
  <p class="rp-note">« Inconnu » : information non disponible, jamais devinée. Le prix demandé n’est donné qu’à titre d’information : il n’est jamais comparé à un prix obtenu. Aucun écart ni estimation n’est calculé.</p>`;
}

// ---------------------------------------------------------------- carte (Leaflet, non interactive)
let mapEl = null, rmap = null, layer = null, pending = 0, tileErrors = 0, tilesDone = Promise.resolve(true);
function ensureMap() {
  if (rmap) return;
  mapEl = document.createElement('div');
  mapEl.className = 'rp-map';
  document.body.append(mapEl); // dimensionnée plus tard dans sa page
  rmap = L.map(mapEl, { zoomControl: false, attributionControl: true, dragging: false, scrollWheelZoom: false, doubleClickZoom: false,
    boxZoom: false, keyboard: false, touchZoom: false, zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false, inertia: false });
  rmap.attributionControl.setPrefix(false);
  const base = makeBasemap(localStorage.getItem('mpm_basemap') || store.config.basemap);
  base.addTo(rmap);
  const watch = (l) => { l.on('loading', () => { pending++; }); l.on('load', () => { pending = Math.max(0, pending - 1); }); l.on('tileerror', () => { tileErrors++; }); };
  if (base.eachLayer) base.eachLayer(watch); else watch(base);
  layer = L.layerGroup().addTo(rmap);
}
function drawMap(c) {
  ensureMap();
  layer.clearLayers();
  const pts = [];
  const icon = (cls, txt = '') => L.divIcon({ className: 'rp-mk-wrap', html: `<span class="rp-mk ${cls}">${txt}</span>`, iconSize: null });
  withClientRules(() => {
    for (const r of c.around) {
      const p = shownPos(r.address); pts.push([p.lat, p.lng]);
      L.marker([p.lat, p.lng], { icon: icon(r.txs.some((t) => t.origin !== 'marche') ? 'dot-mine' : 'dot-mk'), interactive: false }).addTo(layer);
    }
    for (const x of c.items) {
      const p = shownPos(x.address); pts.push([p.lat, p.lng]);
      L.marker([p.lat, p.lng], { icon: icon(x.tx.origin === 'marche' ? 'mk' : 'mine', x.n), interactive: false, zIndexOffset: 500 }).addTo(layer);
    }
  });
  if (c.center) {
    pts.push([c.center.lat, c.center.lng]);
    L.marker([c.center.lat, c.center.lng], { icon: icon('subject', '★'), interactive: false, zIndexOffset: 1000 }).addTo(layer);
  }
  rmap.invalidateSize({ animate: false });
  if (c.center && c.items.length) {
    // le bien et les biens comparés d'abord ; les autres références autour quand elles tiennent
    const core = [[c.center.lat, c.center.lng], ...c.items.map((x) => withClientRules(() => { const p = shownPos(x.address); return [p.lat, p.lng]; }))];
    rmap.fitBounds(L.latLngBounds(core).pad(0.35), { maxZoom: 16, animate: false });
  } else if (pts.length > 1) rmap.fitBounds(L.latLngBounds(pts).pad(0.15), { maxZoom: 16, animate: false });
  else if (pts.length) rmap.setView(pts[0], 15, { animate: false });
  tileErrors = 0;
  // vrai quand tout le fond de carte est arrivé ; faux après 15 s d'attente ou si des morceaux ont échoué
  tilesDone = new Promise((res) => {
    const t0 = Date.now();
    const tick = () => {
      const inView = mapEl.querySelectorAll('.leaflet-tile').length;
      const loaded = mapEl.querySelectorAll('.leaflet-tile-loaded').length;
      if (pending === 0 && loaded >= inView) res(tileErrors === 0 && inView > 0);
      else if (Date.now() - t0 > 15000) res(false);
      else setTimeout(tick, 150);
    };
    setTimeout(tick, 250);
  });
}

// ---------------------------------------------------------------- mise en page A4
let root, pagesEl, lastCollect = null;
function render() {
  if (!root || root.hidden) return;
  const c = collect();
  lastCollect = c;
  const bl = withClientRules(() => blocks(c));
  // mesure : une page vide sert de gabarit, puis chaque bloc est mesuré dans son corps de page
  const meas = document.createElement('div');
  meas.className = 'rp-measure';
  meas.innerHTML = frame('', 0, 0);
  pagesEl.append(meas);
  const body = meas.querySelector('.rp-body');
  const cap = body.clientHeight;
  body.classList.add('auto');
  body.innerHTML = bl.map((b) => `<div class="rp-blk">${b.html}</div>`).join('');
  const hs = [...body.children].map((e) => e.offsetHeight);
  meas.remove();
  const pages = [[]];
  let used = 0;
  bl.forEach((b, i) => {
    const need = hs[i] + (b.keep && i + 1 < bl.length ? hs[i + 1] : 0);
    if (used + need > cap && pages.at(-1).length) { pages.push([]); used = 0; }
    pages.at(-1).push(i); used += hs[i];
  });
  const total = pages.length + 1;
  pagesEl.innerHTML = coverHtml(c, total) + pages.map((idx, k) => frame(idx.map((i) => `<div class="rp-blk">${bl[i].html}</div>`).join(''), k + 2, total)).join('');
  const slot = pagesEl.querySelector('.rp-map-slot');
  if (slot) { ensureMap(); slot.append(mapEl); drawMap(c); }
  hydratePhotos(pagesEl);
  fitPreview();
  showProblems(c);
}
const renderSoon = debounce(render, 280);

function fitPreview() {
  const pv = root.querySelector('.rp-preview');
  if (!pv || !pagesEl.firstElementChild) return;
  const w = pagesEl.firstElementChild.offsetWidth;
  const s = Math.min(1, (pv.clientWidth - 24) / w);
  pagesEl.style.transform = `scale(${s})`;
  pagesEl.style.left = `${Math.max(0, (pv.clientWidth - 24 - w * s) / 2)}px`;
  pagesEl.parentElement.style.height = `${pagesEl.offsetHeight * s + 24}px`;
}

function showProblems(c) {
  const p = problems(c);
  const el = $('#rp-problems');
  el.hidden = !p.length;
  el.innerHTML = p.length ? `<b>Avant de générer le PDF :</b><ul>${p.map(([, m]) => `<li>${esc(m)}</li>`).join('')}</ul>` : '';
  const sum = $('#rp-refs-sum');
  if (sum) {
    const nm = c.items.filter((x) => x.tx.origin !== 'marche').length, nk = c.items.length - nm;
    sum.innerHTML = `<b>${c.items.length} bien${c.items.length > 1 ? 's' : ''} comparé${c.items.length > 1 ? 's' : ''}</b> : ${nm} de mes transactions, ${nk} référence${nk > 1 ? 's' : ''} du marché.${c.otherKind ? ` ${c.otherKind} ${c.kind === 'vente' ? 'location' : 'vente'}${c.otherKind > 1 ? 's' : ''} non reprise${c.otherKind > 1 ? 's' : ''}.` : ''}<br>
      ${c.off ? `<small class="rp-off-warn">Hors connexion : statistiques limitées aux ${c.off.n} références téléchargées sur l’appareil.</small><br>` : ''}<small>Sélection pour la carte et le marché : ${esc(scopeText(c))} · ${c.base.length} référence${c.base.length > 1 ? 's' : ''}. Aucune transaction n’est écartée selon son ancienneté : vous choisissez librement vos comparables.</small>`;
  }
}

// ---------------------------------------------------------------- formulaire
const opt = (v, l, cur) => `<option value="${esc(v)}"${String(cur ?? '') === String(v) ? ' selected' : ''}>${esc(l)}</option>`;
function editorHtml() {
  const s = d.subject, L = d.kind === 'location';
  const num = (k, label, unit = '', attrs = '') => `<label class="rp-f"><span>${label}</span><span class="rp-in"><input type="number" inputmode="numeric" min="0" data-k="${k}" value="${get(k) ?? ''}" ${attrs}>${unit ? `<em>${unit}</em>` : ''}</span></label>`;
  const txt = (k, label, ph = '', attrs = '') => `<label class="rp-f"><span>${label}</span><input type="text" data-k="${k}" value="${esc(get(k) ?? '')}" placeholder="${esc(ph)}" ${attrs}></label>`;
  const triSel = (k, label) => `<label class="rp-f"><span>${label}</span><select data-k="${k}" data-tri>${opt('', 'Non précisé', get(k) == null ? '' : 'x')}${opt('1', 'Oui', get(k) === true ? '1' : '')}${opt('0', 'Non', get(k) === false ? '0' : '')}</select></label>`;
  return `
  <div class="rp-problems" id="rp-problems" role="status" hidden></div>
  <fieldset class="rp-fs"><legend>Sections à inclure</legend>
    <div class="rp-checks">${SECTIONS.map(([k, l]) => `<label class="rp-check"><input type="checkbox" data-sec="${k}"${d.sections[k] ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <p class="rp-hint">La page de garde (date du rapport et identification de l’agence) et les mentions finales sont toujours incluses.</p></fieldset>
  <fieldset class="rp-fs"><legend>Rapport</legend>
    <div class="seg rp-kind" role="radiogroup" aria-label="Type d’estimation">
      <button type="button" role="radio" data-kind="vente" aria-checked="${!L}">Estimation de vente</button>
      <button type="button" role="radio" data-kind="location" aria-checked="${L}">Estimation locative</button></div>
    <div class="rp-grid">
      <label class="rp-f"><span>Date du rapport</span><input type="date" data-k="date" value="${esc(d.date)}"></label>
      ${txt('ref', 'Référence du dossier', 'facultatif')}
    </div>
    ${txt('client', 'Établi pour', 'ex. M. et Mme Dupont (facultatif)')}
  </fieldset>
  <fieldset class="rp-fs" data-for="bien"><legend>Le bien à estimer</legend>
    ${txt('address', 'Adresse du bien', 'Rue, numéro, code postal, localité', 'data-req')}
    <div class="rp-grid">
      <label class="rp-f"><span>Type de bien</span><select data-k="subject.type">${Object.entries(PROPERTY_TYPES).map(([k, l]) => opt(k, l, s.type)).join('')}</select></label>
      ${num('subject.living_area', 'Surface habitable', 'm²')}
      ${num('subject.land_area', 'Terrain', 'm²')}
      ${num('subject.bedrooms', 'Chambres')}
      ${num('subject.bathrooms', 'Salles de bain')}
      ${num('subject.facades', 'Façades')}
      ${num('subject.year', 'Année de construction', '', 'min="1500" max="2100"')}
      <label class="rp-f"><span>État général</span><select data-k="subject.condition">${opt('', 'Non précisé', s.condition)}${Object.entries(CONDITIONS).map(([k, l]) => opt(k, l, s.condition)).join('')}</select></label>
      <label class="rp-f"><span>PEB</span><select data-k="subject.peb">${opt('', 'Non précisé', s.peb)}${PEB.map((p) => opt(p, p, s.peb)).join('')}</select></label>
      ${triSel('subject.garden', 'Jardin')}${triSel('subject.terrace', 'Terrasse')}${triSel('subject.parking', 'Garage / parking')}
    </div>
    <label class="rp-f"><span>Présentation du bien</span><textarea data-k="subject.description" rows="4" maxlength="2500" placeholder="Situation, distribution, points forts…">${esc(s.description)}</textarea></label>
  </fieldset>
  <fieldset class="rp-fs" data-for="photos"><legend>Photos sélectionnées</legend>
    <div class="rp-photo-list" id="rp-photo-list">${photoListHtml()}</div>
    <label class="btn btn-secondary rp-add-photo"><input type="file" accept="image/*" multiple id="rp-photo-input" hidden>${icons.photos} Ajouter des photos</label>
    <p class="rp-hint">${MAX_PHOTOS} photos au maximum ; la première sert de page de garde. Elles restent sur cet appareil : elles ne sont pas enregistrées dans MyPinMap.</p>
  </fieldset>
  <fieldset class="rp-fs"><legend>Références présentées</legend>
    <p id="rp-refs-sum" class="rp-sum"></p>
    <p class="rp-hint">Pour changer les biens comparés, fermez le rapport et cochez « Comparer » dans la liste (1 à 4 biens). Dans le document, les règles du mode client s’appliquent toujours : adresses sans numéro, ni boîte ni identifiant de logement, positions approximatives, distances arrondies, jamais de notes, de sources ni de photos masquées.</p>
  </fieldset>
  <fieldset class="rp-fs" data-for="estimation"><legend>Fourchette d’estimation</legend>
    <div class="rp-grid">
      ${num('estimate.low', L ? 'Loyer bas' : 'Montant bas', L ? '€/mois' : '€', 'step="1000"')}
      ${num('estimate.high', L ? 'Loyer haut' : 'Montant haut', L ? '€/mois' : '€', 'step="1000"')}
    </div>
    <label class="rp-f"><span>Commentaire sur la fourchette (facultatif)</span><textarea data-k="estimate.comment" rows="2" maxlength="1200">${esc(d.estimate.comment)}</textarea></label>
    <p class="rp-hint">Encodée par vous : MyPinMap ne calcule ni ne propose jamais d’estimation.</p>
  </fieldset>
  <fieldset class="rp-fs" data-for="observations"><legend>Observations</legend>
    <textarea data-k="observations" rows="5" maxlength="3000" aria-label="Observations" placeholder="Une idée par ligne ; une ligne commençant par « - » devient une puce.">${esc(d.observations)}</textarea></fieldset>
  <fieldset class="rp-fs" data-for="recommandations"><legend>Recommandations</legend>
    <textarea data-k="recommandations" rows="5" maxlength="3000" aria-label="Recommandations" placeholder="Une idée par ligne ; une ligne commençant par « - » devient une puce.">${esc(d.recommandations)}</textarea></fieldset>
  <details class="rp-fs rp-agency"><summary>Identification de l’agence</summary>
    ${['name:Nom de l’agence', 'title:Titre professionnel', 'ipi:N° IPI', 'address:Adresse', 'phone:Téléphone', 'email:E-mail', 'web:Site internet', 'agent:Agent signataire', 'city:Ville (« Fait à »)'].map((x) => { const [k, l] = x.split(':'); return `<label class="rp-f"><span>${l}</span><input type="text" data-ag="${k}" value="${esc(ag[k] || '')}"></label>`; }).join('')}
    <div class="rp-logo-row"><label class="btn btn-secondary"><input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" id="rp-logo-input" hidden>Logo officiel (PNG, SVG, JPEG)…</label>${ag.logo ? '<button type="button" class="link-btn" data-act="logo-rm">Retirer le logo</button>' : '<small>À défaut, le nom de l’agence sert de logo.</small>'}</div>
    <p class="rp-hint">Gardée sur cet appareil pour les prochains rapports.</p>
  </details>`;
}
function photoListHtml() {
  return d.photos.map((p, i) => `<div class="rp-photo-item" data-i="${i}"><img src="${esc(p.data)}" alt="">
    <input type="text" data-room="${i}" value="${esc(p.room || '')}" placeholder="Légende (ex. Façade)" maxlength="40" aria-label="Légende de la photo ${i + 1}">
    <span class="rp-photo-acts">${i ? `<button type="button" class="link-btn" data-ph-first="${i}">En page de garde</button>` : '<small>Page de garde</small>'}
    <button type="button" class="icon-btn" data-ph-rm="${i}" aria-label="Retirer la photo ${i + 1}">${icons.x}</button></span></div>`).join('');
}
function get(path) { return path.split('.').reduce((o, k) => o?.[k], d); }
function set(path, v) { const ks = path.split('.'); const last = ks.pop(); ks.reduce((o, k) => o[k], d)[last] = v; }

// Logo officiel : la transparence d'un PNG ou d'un SVG est conservée (pas de fond ajouté).
async function readLogo(file) {
  if (file.type === 'image/svg+xml') {
    if (file.size > 300000) throw new Error('trop lourd');
    const txt = await file.text();
    if (/<script|\bon\w+\s*=|javascript:/i.test(txt)) throw new Error('svg refusé');
    return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(txt)))}`;
  }
  return resize(file, 800, file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png');
}
async function resize(file, max = 1400, type = 'image/jpeg') {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  return type === 'image/png' ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', 0.8);
}

function bindEditor() {
  const ed = root.querySelector('.rp-editor');
  ed.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.k) {
      let v = t.value;
      if (t.type === 'number') v = v === '' ? null : Math.max(0, Number(v));
      else if (t.dataset.tri !== undefined) v = v === '' ? null : v === '1';
      set(t.dataset.k, v);
    } else if (t.dataset.ag) ag[t.dataset.ag] = t.value;
    else if (t.dataset.room) d.photos[Number(t.dataset.room)].room = t.value;
    else if (t.dataset.sec) d.sections[t.dataset.sec] = t.checked;
    else return;
    save(); renderSoon();
  });
  ed.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.id === 'rp-photo-input') {
      const files = [...t.files]; t.value = '';
      for (const f of files) {
        if (d.photos.length >= MAX_PHOTOS) { toast(`${MAX_PHOTOS} photos au maximum dans le rapport.`); break; }
        try { d.photos.push({ data: await resize(f), room: '' }); } catch { toast('Une image n’a pas pu être lue (JPEG ou PNG).', { type: 'err' }); }
      }
      $('#rp-photo-list').innerHTML = photoListHtml(); save(); render();
    }
    if (t.id === 'rp-logo-input' && t.files[0]) {
      try { ag.logo = await readLogo(t.files[0]); save(); refreshEditor(); render(); } catch { toast('Logo illisible (PNG, JPEG ou SVG de moins de 300 Ko).', { type: 'err' }); }
      t.value = '';
      t.value = '';
    }
  });
  ed.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.kind) { d.kind = b.dataset.kind; d.touchedKind = true; save(); refreshEditor(); render(); }
    else if (b.dataset.phRm) { d.photos.splice(Number(b.dataset.phRm), 1); $('#rp-photo-list').innerHTML = photoListHtml(); save(); render(); }
    else if (b.dataset.phFirst) { const [p] = d.photos.splice(Number(b.dataset.phFirst), 1); d.photos.unshift(p); $('#rp-photo-list').innerHTML = photoListHtml(); save(); render(); }
    else if (b.dataset.act === 'logo-rm') { ag.logo = null; save(); refreshEditor(); render(); }
  });
}
function refreshEditor() {
  const ed = root.querySelector('.rp-editor');
  const y = ed.scrollTop;
  ed.innerHTML = editorHtml();
  ed.scrollTop = y;
}

// ---------------------------------------------------------------- ouverture, génération
function prefill() {
  const st = store.state;
  if (st.search?.mode === 'radius' && (!d.address || d.fromSearch === d.address)) { d.address = st.search.label; d.fromSearch = st.search.label; }
  if (!d.touchedKind) d.kind = st.kind === 'location' && !st.similar ? 'location' : 'vente';
  const sim = st.similar;
  if (sim && d.subject.living_area == null && d.subject.bedrooms == null) {
    d.subject.type = sim.type || d.subject.type; d.subject.bedrooms = sim.bedrooms ?? null; d.subject.living_area = sim.area ?? null;
  }
}

export async function openReport() {
  if (isClient()) return; // préparé en mode professionnel ; le document applique de toute façon les règles du mode client
  if (!store.config) return;
  await loadHidden(); // photos masquées en mode client : jamais dans le rapport
  prefill(); save();
  root.hidden = false;
  document.body.classList.add('report-open');
  root.querySelector('.rp-editor').innerHTML = editorHtml();
  root.dataset.tab = 'edit';
  await document.fonts?.load('16px "IV Anton"').catch(() => {});
  render();
  root.querySelector('[data-act=close]').focus();
}
export function closeReport() {
  if (!root || root.hidden) return;
  root.hidden = true;
  document.body.classList.remove('report-open');
}
export const reportOpen = () => Boolean(root && !root.hidden);

function fileName() {
  const a = d.address.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return `Rapport d'estimation - ${a} - ${d.date}`;
}
// Attend que tout soit prêt à imprimer : polices, photos, fond de carte
export async function ready() {
  await document.fonts?.ready;
  await Promise.all([...pagesEl.querySelectorAll('img')].map((img) => (img.complete && img.naturalWidth) || (!img.src && !img.dataset.photo) ? null
    : new Promise((res) => { img.addEventListener('load', res, { once: true }); img.addEventListener('error', res, { once: true }); setTimeout(res, 8000); })));
  return tilesDone; // vrai si la carte est complète
}
export const mapComplete = () => tilesDone;
async function generate() {
  render();
  const p = problems(lastCollect);
  if (p.length) {
    toast(p[0][1], { type: 'err', duration: 6000 });
    root.dataset.tab = 'edit';
    $('#rp-problems').scrollIntoView({ block: 'nearest' });
    return;
  }
  const btn = root.querySelector('[data-act=pdf]');
  btn.disabled = true;
  toast('Préparation du PDF…', { duration: 2500 });
  const mapOk = await ready();
  btn.disabled = false;
  if (d.sections.carte && lastCollect && !mapOk) {
    const msg = navigator.onLine === false
      ? 'Hors connexion : le fond de la carte n’a pas pu être chargé. Générer le PDF quand même ?\n\nConseil : reconnectez-vous puis relancez, ou décochez la section « Carte ».'
      : 'La carte n’est pas entièrement chargée (connexion lente). Générer le PDF quand même ?\n\nConseil : patientez quelques secondes puis relancez, ou décochez la section « Carte ».';
    if (!confirm(msg)) { toast('PDF non généré : la carte n’est pas complète.', { type: 'err' }); return; }
  }
  const old = document.title;
  document.title = fileName();
  window.addEventListener('afterprint', () => { document.title = old; }, { once: true });
  window.print();
}

export function initReport() {
  root = document.createElement('section');
  root.id = 'report'; root.className = 'report'; root.hidden = true;
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'rp-title');
  root.innerHTML = `<header class="rp-bar">
      <div class="rp-bar-title"><h2 id="rp-title">Rapport d’estimation</h2><small class="d-only">Aperçu A4 fidèle au PDF · règles du mode client appliquées aux références</small></div>
      <div class="seg rp-tabs m-only" role="tablist"><button type="button" role="tab" data-tab="edit">Contenu</button><button type="button" role="tab" data-tab="preview">Aperçu</button></div>
      <button type="button" class="btn btn-ghost d-only" data-act="new">Nouveau rapport</button>
      <button type="button" class="btn btn-primary" data-act="pdf">Générer le PDF</button>
      <button type="button" class="btn btn-secondary" data-act="close">Fermer</button></header>
    <div class="rp-main">
      <div class="rp-editor"></div>
      <div class="rp-preview"><p class="rp-print-hint">Le bouton « Générer le PDF » ouvre la fenêtre d’impression : choisissez « Enregistrer au format PDF » (sur iPhone : Partager, puis Enregistrer dans Fichiers).</p>
        <div class="rp-scale"><div id="rp-pages" class="rp-pages"></div></div>
        <button type="button" class="btn btn-ghost m-only rp-new-m" data-act="new">Nouveau rapport</button></div>
    </div>`;
  document.body.append(root);
  pagesEl = root.querySelector('#rp-pages');
  bindEditor();
  root.querySelector('.rp-bar').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'close') closeReport();
    else if (b.dataset.act === 'pdf') generate();
    else if (b.dataset.act === 'new') newReport();
    else if (b.dataset.tab) { root.dataset.tab = b.dataset.tab; if (b.dataset.tab === 'preview') { fitPreview(); rmap?.invalidateSize(); } }
  });
  root.querySelector('.rp-new-m').addEventListener('click', newReport);
  document.addEventListener('click', (e) => { if (e.target.closest('[data-act=open-report]')) openReport(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && reportOpen() && !e.target.closest?.('input, textarea, select')) { e.stopImmediatePropagation(); closeReport(); } });
  window.addEventListener('resize', debounce(() => { if (reportOpen()) fitPreview(); }, 150));
}
function newReport() {
  if (!confirm('Commencer un nouveau rapport ? Le contenu actuel (textes, photos, fourchette) sera effacé de cet appareil.')) return;
  d = blank(); prefill(); save();
  root.querySelector('.rp-editor').innerHTML = editorHtml();
  render();
}

// Contrôle automatique (tests) : repères réellement posés sur la carte du rapport
export const mapMarkers = () => (layer ? layer.getLayers().map((m) => ({ html: m.options.icon.options.html, lat: m.getLatLng().lat, lng: m.getLatLng().lng })) : []);
