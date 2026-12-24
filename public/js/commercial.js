// Historique de commercialisation : délais et écarts calculés à partir de ce qui est encodé.
// Un calcul n'est fait que si les deux informations nécessaires sont connues (jamais d'hypothèse).
import { euro, date, number } from './format.js';

const DAY = 864e5;
const days = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
export const pct = (from, to) => (from && to ? ((to - from) / from) * 100 : null);
export const pctLabel = (p) => (p == null ? '' : `${p > 0 ? '+' : p < 0 ? '−' : ''}${number(Math.abs(Math.round(p * 10) / 10))} %`);
const money = (kind, n) => (kind === 'vente' ? euro(n) : `${euro(n)}/mois`);

// Date d'une transaction selon sa précision : « 14/10/2025 » ou « 2014 »
export const txDate = (t) => (t.tx_date_precision === 'annee' ? t.tx_date?.slice(0, 4) : date(t.tx_date));
export const txDateLong = (t, verb) => (t.tx_date_precision === 'annee' ? `${verb} en ${t.tx_date?.slice(0, 4)}` : `${verb} le ${date(t.tx_date)}`);

// Analyse d'une transaction → étapes de la frise et indicateurs
// Vente : la date de la transaction est celle du compromis ('compromis'), de l'acte quand le compromis est inconnu
// ('acte'), ou non précisée (null : ventes encodées avant la clôture de la phase 1). Les délais ne sont jamais
// calculés sur une date dont la nature est inconnue : un délai jusqu'à l'acte n'est pas un délai de vente.
export function analyse(t) {
  const vente = t.kind === 'vente';
  const exact = t.tx_date_precision !== 'annee';
  const ev = vente ? (t.tx_date_event || null) : null;
  const initial = vente ? t.asking_price : t.asking_rent;
  const obtained = vente ? t.price : t.rent;
  const changes = (t.price_changes || []).filter((c) => c?.date && c?.amount).slice().sort((a, b) => a.date.localeCompare(b.date));
  const steps = [];
  if (t.listed_on || initial) {
    steps.push({ label: `${vente ? 'Mise en vente' : 'Mise en location'}${initial ? ` · ${money(t.kind, initial)}` : ''}`, when: t.listed_on ? date(t.listed_on) : 'date inconnue' });
  }
  let prev = initial;
  for (const c of changes) {
    steps.push({ label: `Nouveau ${vente ? 'prix' : 'loyer'} · ${money(t.kind, c.amount)}`, when: `${date(c.date)}${prev ? ` · ${pctLabel(pct(prev, c.amount))}` : ''}` });
    prev = c.amount;
  }
  const last = prev;
  const k = {};
  if (initial && obtained) k.initialGap = pct(initial, obtained);
  if (changes.length && last && obtained) k.lastGap = pct(last, obtained);
  if (changes.length && initial) k.reductions = { n: changes.length, pct: pct(initial, last) };
  if (t.listed_on && exact) {
    if (!vente || ev === 'compromis') k.marketing = days(t.listed_on, t.tx_date);
    else if (ev === 'acte') k.toDeed = days(t.listed_on, t.tx_date);
    else k.unknownEvent = true;
  }
  if (t.closing_date && exact && ev !== 'acte') k.closing = days(t.tx_date, t.closing_date);
  steps.push({
    key: true,
    label: !vente ? `Signature du bail · ${obtained ? `${euro(obtained)} HC` : 'loyer obtenu inconnu'}`
      : `${ev === 'acte' ? 'Acte authentique' : ev === 'compromis' ? 'Compromis' : 'Vente'} · ${obtained ? `${euro(obtained)} obtenus` : 'prix obtenu inconnu'}`,
    when: [exact ? date(t.tx_date) : `en ${t.tx_date.slice(0, 4)} (date exacte inconnue)`,
      k.lastGap != null ? `${pctLabel(k.lastGap)} / dernier ${vente ? 'prix' : 'loyer'} demandé` : (k.initialGap != null ? `${pctLabel(k.initialGap)} / ${vente ? 'prix' : 'loyer'} demandé` : ''),
      !vente && t.charges != null ? `charges ${euro(t.charges)}` : '',
      ev === 'acte' ? 'date du compromis inconnue' : vente && !ev ? 'compromis ou acte : non précisé' : '',
      k.toDeed != null ? `${k.toDeed} jours après la mise en vente` : ''].filter(Boolean).join(' · '),
  });
  if (t.closing_date && ev !== 'acte') {
    steps.push({ label: vente ? 'Acte authentique' : 'Début du bail', when: `${date(t.closing_date)}${k.closing != null ? ` · ${k.closing} jours après ${vente ? 'le compromis' : 'la signature'}` : ''}` });
  }
  const pills = [];
  if (k.marketing != null) pills.push({ acc: true, text: `${vente ? 'Vendu' : 'Loué'} en ${k.marketing} jour${k.marketing > 1 ? 's' : ''}` });
  if (k.toDeed != null) pills.push({ text: `Acte ${k.toDeed} jours après la mise en vente (compromis inconnu)` });
  if (k.reductions) pills.push({ text: `${k.reductions.n} ${k.reductions.n > 1 ? 'changements' : 'changement'} de prix · ${pctLabel(k.reductions.pct)}` });
  if (k.initialGap != null) pills.push({ text: `obtenu ${pctLabel(k.initialGap)} / ${vente ? 'prix' : 'loyer'} initial` });
  // Rien à montrer au-delà de la seule transaction : pas de section
  const useful = Boolean(t.listed_on || changes.length || t.closing_date);
  return { steps, pills, k, useful };
}

// Lignes de calcul pour le formulaire (aperçu en direct)
export function calcLines(t) {
  const { k } = analyse(t);
  const vente = t.kind === 'vente';
  const L = [];
  if (k.initialGap != null) L.push([`${vente ? 'Prix' : 'Loyer'} initial → obtenu`, pctLabel(k.initialGap)]);
  if (k.lastGap != null) L.push([`Dernier ${vente ? 'prix' : 'loyer'} demandé → obtenu`, pctLabel(k.lastGap)]);
  if (k.reductions) L.push(['Changements de prix', `${k.reductions.n} · ${pctLabel(k.reductions.pct)}`]);
  if (k.marketing != null) L.push([vente ? 'Délai de vente (mise en vente → compromis)' : 'Délai de location (mise en location → bail)', `${k.marketing} jours`]);
  if (k.toDeed != null) L.push(['Mise en vente → acte (compromis inconnu)', `${k.toDeed} jours`]);
  if (k.unknownEvent) L.push(['Délai de vente', 'non calculé : compromis ou acte ?']);
  if (k.closing != null) L.push([vente ? 'Compromis → acte authentique' : 'Signature du bail → début du bail', `${k.closing} jours`]);
  return L;
}
