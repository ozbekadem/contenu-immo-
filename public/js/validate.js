// Validation des données envoyées par le formulaire. Les messages sont affichés à côté du champ.
export const PROPERTY_TYPES = {
  maison: 'Maison', appartement: 'Appartement', studio: 'Studio', immeuble: 'Immeuble de rapport',
  commerce: 'Commerce', entrepot: 'Entrepôt', terrain: 'Terrain', garage: 'Garage', autre: 'Autre',
};
export const CONDITIONS = {
  neuf: 'Neuf', renove: 'Rénové', bon: 'Bon état', a_rafraichir: 'À rafraîchir', a_renover: 'À rénover', a_demolir: 'À démolir',
};
export const PEB = ['A++', 'A+', 'A', 'B', 'C', 'D', 'E', 'F', 'G'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (v) => typeof v === 'string' && UUID.test(v);

const blank = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
const str = (v, max = 200) => (blank(v) ? null : String(v).trim().slice(0, max));

function num(v, errors, field, { min = 0, max = 1e9, int = false, label = 'Valeur', required = false } = {}) {
  if (blank(v)) {
    if (required) errors[field] = `Indiquez ${label}.`;
    return null;
  }
  const n = typeof v === 'number' ? v : Number(String(v).replace(/\s| | /g, '').replace(',', '.'));
  if (!Number.isFinite(n)) { errors[field] = 'Saisissez uniquement des chiffres.'; return null; }
  if (int && !Number.isInteger(n)) { errors[field] = 'Saisissez un nombre entier.'; return null; }
  if (n < min) { errors[field] = min === 0 ? 'La valeur ne peut pas être négative.' : `La valeur doit être d'au moins ${min}.`; return null; }
  if (n > max) { errors[field] = `La valeur semble trop élevée (maximum ${max.toLocaleString('fr-BE')}).`; return null; }
  return n;
}

function tri(v, errors, field) {
  if (blank(v)) return null; // inconnu
  if (v === true || v === 1 || v === '1' || v === 'oui') return 1;
  if (v === false || v === 0 || v === '0' || v === 'non') return 0;
  errors[field] = 'Choisissez Oui, Non ou Inconnu.';
  return null;
}

export function validateAddress(a = {}) {
  const errors = {};
  const out = {
    street: str(a.street, 150), number: str(a.number, 20),
    postal_code: str(a.postal_code, 4), localite: str(a.localite, 80), commune: str(a.commune, 80),
    commune_ins: str(a.commune_ins, 10),
    position_source: a.position_source === 'manuel' ? 'manuel' : 'icar',
  };
  if (!out.street) errors['address.street'] = 'Indiquez la rue.';
  if (!out.postal_code || !/^\d{4}$/.test(out.postal_code)) errors['address.postal_code'] = 'Le code postal belge comporte 4 chiffres (ex. 6060).';
  if (!out.localite) errors['address.localite'] = 'Indiquez la localité (ex. Gilly).';
  if (!out.commune) errors['address.commune'] = 'Indiquez la commune (ex. Charleroi).';
  const lat = Number(a.lat), lng = Number(a.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 49.4 || lat > 51.6 || lng < 2.4 || lng > 6.5) {
    errors['address.position'] = 'Localisez l’adresse sur la carte avant d’enregistrer.';
  }
  out.lat = lat; out.lng = lng;
  return { value: out, errors };
}

// Lot : identité (libellé) et situation actuelle. Le type sert à la création du lot ; ensuite il suit
// automatiquement la transaction la plus récente (côté base).
export function validateUnit(u = {}) {
  const errors = {};
  const out = { label: str(u.label, 60) };
  out.property_type = PROPERTY_TYPES[u.property_type] ? u.property_type : null;
  return { value: out, errors };
}

const isoDay = (v) => {
  const d = str(v, 10);
  return d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z')) ? d : null;
};
const today = () => new Date(Date.now() + 864e5).toISOString().slice(0, 10);

// Transaction : photographie du bien à sa date (caractéristiques comprises) et commercialisation.
export function validateTransaction(t = {}) {
  const errors = {};
  const out = { kind: t.kind === 'vente' || t.kind === 'location' ? t.kind : null };
  if (!out.kind) errors['tx.kind'] = 'Choisissez Vente ou Location.';
  out.tx_date_precision = t.tx_date_precision === 'annee' ? 'annee' : 'jour';
  const d = str(t.tx_date, 10);
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d + 'T00:00:00Z'))) {
    errors['tx.tx_date'] = out.tx_date_precision === 'annee' ? 'Indiquez l’année (ex. 2014).' : 'Indiquez la date au format jj/mm/aaaa.';
  } else if (out.tx_date_precision === 'annee' && Number(d.slice(0, 4)) > new Date().getFullYear()) {
    errors['tx.tx_date'] = 'L’année ne peut pas être dans le futur.';
  } else if (out.tx_date_precision === 'jour' && d > today()) {
    errors['tx.tx_date'] = 'La date de transaction ne peut pas être dans le futur.';
  } else if (d < '1950-01-01') {
    errors['tx.tx_date'] = 'La date semble trop ancienne.';
  }
  out.tx_date = d && out.tx_date_precision === 'annee' ? `${d.slice(0, 4)}-01-01` : d;
  if (out.kind === 'vente') {
    out.asking_price = num(t.asking_price, errors, 'tx.asking_price', { min: 1, max: 100000000 });
    const askOnly = t.origin === 'marche' && out.asking_price != null; // marché : prix obtenu inconnu admis
    out.price = num(t.price, errors, 'tx.price', { min: 1, max: 100000000, required: !askOnly, label: 'le prix réellement obtenu' });
    out.rent = out.charges = out.asking_rent = null;
  } else if (out.kind === 'location') {
    out.asking_rent = num(t.asking_rent, errors, 'tx.asking_rent', { min: 1, max: 1000000 });
    const askOnly = t.origin === 'marche' && out.asking_rent != null;
    out.rent = num(t.rent, errors, 'tx.rent', { min: 1, max: 1000000, required: !askOnly, label: 'le loyer mensuel hors charges' });
    out.charges = num(t.charges, errors, 'tx.charges', { max: 100000 });
    out.price = out.asking_price = null;
  }
  // Caractéristiques au moment de la transaction (inconnu = vide, jamais 0)
  out.property_type = PROPERTY_TYPES[t.property_type] ? t.property_type : null;
  if (!out.property_type) errors['unit.property_type'] = 'Choisissez le type de bien.';
  const isLand = out.property_type === 'terrain';
  out.bedrooms = isLand ? null : num(t.bedrooms, errors, 'unit.bedrooms', { max: 50, int: true });
  out.living_area = isLand ? null : num(t.living_area, errors, 'unit.living_area', { min: 1, max: 100000 });
  out.land_area = num(t.land_area, errors, 'unit.land_area', { min: 1, max: 10000000 });
  out.garden = isLand ? null : tri(t.garden, errors, 'unit.garden');
  out.terrace = isLand ? null : tri(t.terrace, errors, 'unit.terrace');
  out.parking = tri(t.parking, errors, 'unit.parking');
  out.features_review = t.features_review === 'reprise' || t.features_review === 'inconnue' ? t.features_review : null;
  out.condition = CONDITIONS[t.condition] ? t.condition : null;
  out.peb = PEB.includes(t.peb) ? t.peb : null;
  out.notes = str(t.notes, 5000);
  out.photo_id = isId(t.photo_id) ? t.photo_id : null;
  // Commercialisation (facultative)
  out.listed_on = blank(t.listed_on) ? null : isoDay(t.listed_on);
  if (!blank(t.listed_on) && !out.listed_on) errors['tx.listed_on'] = 'Date invalide : utilisez le format jj/mm/aaaa.';
  out.closing_date = blank(t.closing_date) ? null : isoDay(t.closing_date);
  if (!blank(t.closing_date) && !out.closing_date) errors['tx.closing_date'] = 'Date invalide : utilisez le format jj/mm/aaaa.';
  const exact = out.tx_date_precision === 'jour' && !errors['tx.tx_date'];
  if (out.listed_on) {
    if (out.listed_on > today()) errors['tx.listed_on'] = 'La date ne peut pas être dans le futur.';
    else if (out.tx_date && (exact ? out.listed_on > out.tx_date : out.listed_on.slice(0, 4) > out.tx_date.slice(0, 4))) {
      errors['tx.listed_on'] = `La mise en ${out.kind === 'location' ? 'location' : 'vente'} doit précéder la date de la transaction.`;
    }
  }
  if (t.source !== undefined) out.source = t.origin === 'marche' ? str(t.source, 120) : null;
  if (t.origin !== undefined) out.origin = t.origin === 'marche' ? 'marche' : 'moi'; // absent : l'origine enregistrée ne change pas
  out.tx_date_event = out.kind === 'vente' && ['compromis', 'acte'].includes(t.tx_date_event) ? t.tx_date_event : null;
  if (out.closing_date && out.tx_date_event === 'acte') errors['tx.closing_date'] = 'La date de la vente est déjà celle de l’acte : laissez ce champ vide.';
  if (out.closing_date && exact && out.closing_date < out.tx_date) {
    errors['tx.closing_date'] = out.kind === 'location' ? 'Le début du bail ne peut pas précéder sa signature.' : 'L’acte ne peut pas précéder le compromis.';
  }
  const changes = Array.isArray(t.price_changes) ? t.price_changes : [];
  if (changes.length > 30) errors['tx.price_changes'] = 'Au maximum 30 changements de prix.';
  out.price_changes = [];
  for (const c of changes.slice(0, 30)) {
    const cd = isoDay(c?.date);
    const amount = num(c?.amount, errors, 'tx.price_changes', { min: 1, max: 100000000 });
    if (!cd || amount == null) { errors['tx.price_changes'] ||= 'Chaque changement de prix doit avoir une date (jj/mm/aaaa) et un montant.'; continue; }
    if ((out.listed_on && cd < out.listed_on) || (exact && cd > out.tx_date)) {
      errors['tx.price_changes'] = 'Les changements de prix doivent se situer entre la mise en vente ou en location et la transaction.';
    }
    out.price_changes.push({ date: cd, amount });
  }
  out.price_changes.sort((x, y) => x.date.localeCompare(y.date));
  return { value: out, errors };
}
