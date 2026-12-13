import { db } from './db.js';
import { validateAddress, validateUnit, validateTransaction, isId } from './validate.js';

const now = () => new Date().toISOString();

// Liste complète des références actives (sans les notes personnelles).
export function listAll() {
  const addresses = db.prepare('SELECT * FROM addresses').all();
  const units = db.prepare('SELECT * FROM units').all();
  const txs = db.prepare(`SELECT id, unit_id, kind, tx_date, price, asking_price, rent, charges, asking_rent,
      condition, peb, photo_id, is_demo, (notes IS NOT NULL) AS has_notes, created_at, updated_at
    FROM transactions WHERE archived_at IS NULL ORDER BY tx_date DESC`).all();
  const byUnit = new Map();
  for (const t of txs) {
    t.has_notes = Boolean(t.has_notes);
    if (!byUnit.has(t.unit_id)) byUnit.set(t.unit_id, []);
    byUnit.get(t.unit_id).push(t);
  }
  const byAddr = new Map();
  for (const u of units) {
    u.transactions = byUnit.get(u.id) || [];
    if (!byAddr.has(u.address_id)) byAddr.set(u.address_id, []);
    byAddr.get(u.address_id).push(u);
  }
  return addresses.map((a) => ({ ...a, units: byAddr.get(a.id) || [] }));
}

export function getUnit(id) {
  const unit = db.prepare('SELECT * FROM units WHERE id = ?').get(id);
  if (!unit) return null;
  unit.address = db.prepare('SELECT * FROM addresses WHERE id = ?').get(unit.address_id);
  unit.transactions = db.prepare('SELECT * FROM transactions WHERE unit_id = ? AND archived_at IS NULL ORDER BY tx_date DESC').all(id);
  return unit;
}

// Enregistrement idempotent : les identifiants sont générés par l'appareil.
// Renvoyer deux fois la même requête (réseau coupé puis « Réessayer ») ne crée pas de doublon.
export function save(body = {}) {
  const errors = {};
  const { address: a = {}, unit: u = {}, transaction: t } = body;
  if (!isId(a.id) || !isId(u.id) || (t && !isId(t.id))) {
    return { status: 400, body: { error: 'Identifiants invalides.' } };
  }
  const va = validateAddress(a); Object.assign(errors, va.errors);
  const vu = validateUnit(u); Object.assign(errors, vu.errors);
  const vt = t ? validateTransaction(t) : null; if (vt) Object.assign(errors, vt.errors);
  if (vt?.value.photo_id && !db.prepare('SELECT 1 FROM photos WHERE id = ?').get(vt.value.photo_id)) {
    errors['tx.photo'] = 'La photo n’a pas encore été envoyée. Réessayez.';
  }
  const existingUnit = db.prepare('SELECT address_id FROM units WHERE id = ?').get(u.id);
  if (existingUnit && existingUnit.address_id !== a.id) errors._ = 'Cette unité appartient à une autre adresse.';
  const existingTx = t && db.prepare('SELECT unit_id FROM transactions WHERE id = ?').get(t.id);
  if (existingTx && existingTx.unit_id !== u.id) errors._ = 'Cette transaction appartient à une autre unité.';
  if (Object.keys(errors).length) return { status: 422, body: { error: 'Certains champs sont à corriger.', fields: errors } };

  const ts = now();
  db.transaction(() => {
    const A = va.value, U = vu.value;
    db.prepare(`INSERT INTO addresses (id, street, number, postal_code, localite, commune, commune_ins, lat, lng, position_source, created_at, updated_at)
      VALUES (@id, @street, @number, @postal_code, @localite, @commune, @commune_ins, @lat, @lng, @position_source, @ts, @ts)
      ON CONFLICT(id) DO UPDATE SET street=excluded.street, number=excluded.number, postal_code=excluded.postal_code,
        localite=excluded.localite, commune=excluded.commune, commune_ins=excluded.commune_ins, lat=excluded.lat, lng=excluded.lng,
        position_source=excluded.position_source, updated_at=excluded.updated_at`).run({ ...A, id: a.id, ts });
    db.prepare(`INSERT INTO units (id, address_id, label, property_type, bedrooms, living_area, land_area, garden, terrace, parking, created_at, updated_at)
      VALUES (@id, @address_id, @label, @property_type, @bedrooms, @living_area, @land_area, @garden, @terrace, @parking, @ts, @ts)
      ON CONFLICT(id) DO UPDATE SET label=excluded.label, property_type=excluded.property_type, bedrooms=excluded.bedrooms,
        living_area=excluded.living_area, land_area=excluded.land_area, garden=excluded.garden, terrace=excluded.terrace,
        parking=excluded.parking, updated_at=excluded.updated_at`).run({ ...U, id: u.id, address_id: a.id, ts });
    if (vt) {
      db.prepare(`INSERT INTO transactions (id, unit_id, kind, tx_date, price, asking_price, rent, charges, asking_rent, condition, peb, notes, photo_id, created_at, updated_at)
        VALUES (@id, @unit_id, @kind, @tx_date, @price, @asking_price, @rent, @charges, @asking_rent, @condition, @peb, @notes, @photo_id, @ts, @ts)
        ON CONFLICT(id) DO UPDATE SET kind=excluded.kind, tx_date=excluded.tx_date, price=excluded.price, asking_price=excluded.asking_price,
          rent=excluded.rent, charges=excluded.charges, asking_rent=excluded.asking_rent, condition=excluded.condition, peb=excluded.peb,
          notes=excluded.notes, photo_id=excluded.photo_id, updated_at=excluded.updated_at`).run({ ...vt.value, id: t.id, unit_id: u.id, ts });
    }
  })();
  return { status: 200, body: { ok: true, unit: getUnit(u.id) } };
}

export function setArchived(txId, archived) {
  const r = db.prepare('UPDATE transactions SET archived_at = ?, updated_at = ? WHERE id = ?')
    .run(archived ? now() : null, now(), txId);
  return r.changes > 0;
}

export function listArchived() {
  return db.prepare(`SELECT t.id, t.kind, t.tx_date, t.price, t.rent, t.archived_at, u.label, u.property_type,
      a.street, a.number, a.postal_code, a.localite
    FROM transactions t JOIN units u ON u.id = t.unit_id JOIN addresses a ON a.id = u.address_id
    WHERE t.archived_at IS NOT NULL ORDER BY t.archived_at DESC`).all();
}

export function stats() {
  const q = (sql) => db.prepare(sql).get().n;
  return {
    transactions: q('SELECT COUNT(*) n FROM transactions WHERE archived_at IS NULL'),
    archived: q('SELECT COUNT(*) n FROM transactions WHERE archived_at IS NOT NULL'),
    demo: q('SELECT COUNT(*) n FROM transactions WHERE is_demo = 1'),
    photos: q('SELECT COUNT(*) n FROM photos'),
  };
}
