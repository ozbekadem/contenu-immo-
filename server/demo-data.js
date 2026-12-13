// Données de démonstration ENTIÈREMENT FICTIVES (rues, prix, dates inventés).
// Elles sont marquées is_demo = 1 et se retirent en un clic (Réglages) ou via « npm run demo:remove ».
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db } from './db.js';
import { paths } from './config.js';

const id = () => crypto.randomUUID();

const DEMO = [
  {
    address: { street: 'Rue Fictive des Tilleuls', number: '14', postal_code: '6200', localite: 'Châtelineau', commune: 'Châtelet', commune_ins: '52012', lat: 50.4255, lng: 4.5060 },
    units: [{ label: null, property_type: 'maison', bedrooms: 3, living_area: 145, land_area: 410, garden: 1, terrace: 1, parking: 1,
      transactions: [{ kind: 'vente', tx_date: '2025-03-14', price: 245000, asking_price: 259000, condition: 'bon', peb: 'D', notes: 'Démo : vendu après 3 visites, acheteur primo-acquérant.' }] }],
  },
  {
    address: { street: 'Rue de l’Exemple', number: '27', postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011', lat: 50.4275, lng: 4.4960 },
    units: [{ label: null, property_type: 'maison', bedrooms: 3, living_area: 128, land_area: 300, garden: 1, terrace: null, parking: 0,
      transactions: [{ kind: 'vente', tx_date: '2024-10-02', price: 198000, asking_price: 215000, condition: 'a_rafraichir', peb: 'E', notes: null }] }],
  },
  {
    address: { street: 'Place de la Démo', number: '3', postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011', lat: 50.4330, lng: 4.4790 },
    units: [
      { label: 'Rez commercial', property_type: 'commerce', bedrooms: null, living_area: 85, land_area: null, garden: null, terrace: null, parking: null,
        transactions: [{ kind: 'location', tx_date: '2024-05-01', rent: 950, charges: 40, asking_rent: 1000, condition: 'bon', notes: null }] },
      { label: 'Appartement 011', property_type: 'appartement', bedrooms: 2, living_area: 78, land_area: null, garden: 0, terrace: 1, parking: null,
        transactions: [
          { kind: 'location', tx_date: '2022-02-01', rent: 620, charges: 50, asking_rent: 650, condition: 'bon', peb: 'C', notes: 'Démo : premier locataire, bail 3 ans.' },
          { kind: 'location', tx_date: '2025-04-01', rent: 690, charges: 55, asking_rent: 700, condition: 'renove', peb: 'C', notes: 'Démo : relocation après rafraîchissement.' },
        ] },
      { label: 'Appartement 021', property_type: 'appartement', bedrooms: 1, living_area: 62, land_area: null, garden: 0, terrace: 0, parking: null,
        transactions: [{ kind: 'location', tx_date: '2024-09-15', rent: 650, charges: 50, condition: 'bon', peb: 'C', notes: null }] },
    ],
  },
  {
    address: { street: 'Boulevard du Modèle', number: '8', postal_code: '6000', localite: 'Charleroi', commune: 'Charleroi', commune_ins: '52011', lat: 50.4120, lng: 4.4470 },
    units: [{ label: 'Boîte 2', property_type: 'appartement', bedrooms: 2, living_area: 85, land_area: null, garden: 0, terrace: 1, parking: 1,
      transactions: [{ kind: 'location', tx_date: '2025-09-01', rent: 780, charges: 60, asking_rent: 800, condition: 'renove', peb: 'B', notes: null }] }],
  },
  {
    address: { street: 'Rue du Spécimen', number: null, postal_code: '6040', localite: 'Jumet', commune: 'Charleroi', commune_ins: '52011', lat: 50.4430, lng: 4.4400 },
    units: [{ label: null, property_type: 'terrain', bedrooms: null, living_area: null, land_area: 620, garden: null, terrace: null, parking: null,
      transactions: [{ kind: 'vente', tx_date: '2023-06-20', price: 85000, condition: null, notes: null }] }],
  },
];

export function loadDemo() {
  const ts = new Date().toISOString();
  let n = 0;
  db.transaction(() => {
    for (const d of DEMO) {
      const aid = id();
      db.prepare(`INSERT INTO addresses (id, street, number, postal_code, localite, commune, commune_ins, lat, lng, position_source, is_demo, created_at, updated_at)
        VALUES (@id, @street, @number, @postal_code, @localite, @commune, @commune_ins, @lat, @lng, 'manuel', 1, @ts, @ts)`).run({ ...d.address, id: aid, ts });
      for (const u of d.units) {
        const uid = id();
        db.prepare(`INSERT INTO units (id, address_id, label, property_type, bedrooms, living_area, land_area, garden, terrace, parking, is_demo, created_at, updated_at)
          VALUES (@id, @aid, @label, @property_type, @bedrooms, @living_area, @land_area, @garden, @terrace, @parking, 1, @ts, @ts)`).run({ ...u, id: uid, aid, ts });
        for (const t of u.transactions) {
          db.prepare(`INSERT INTO transactions (id, unit_id, kind, tx_date, price, asking_price, rent, charges, asking_rent, condition, peb, notes, is_demo, created_at, updated_at)
            VALUES (@id, @uid, @kind, @tx_date, @price, @asking_price, @rent, @charges, @asking_rent, @condition, @peb, @notes, 1, @ts, @ts)`)
            .run({ price: null, asking_price: null, rent: null, charges: null, asking_rent: null, condition: null, peb: null, notes: null, ...t, id: id(), uid, ts });
          n++;
        }
      }
    }
  })();
  return n;
}

export function removeDemo() {
  let removed = 0;
  db.transaction(() => {
    const photos = db.prepare('SELECT photo_id FROM transactions WHERE is_demo = 1 AND photo_id IS NOT NULL').all().map((r) => r.photo_id);
    removed = db.prepare('DELETE FROM transactions WHERE is_demo = 1').run().changes;
    db.prepare('DELETE FROM units WHERE is_demo = 1 AND id NOT IN (SELECT unit_id FROM transactions)').run();
    db.prepare('DELETE FROM addresses WHERE is_demo = 1 AND id NOT IN (SELECT address_id FROM units)').run();
    for (const p of photos) {
      if (!db.prepare('SELECT 1 FROM transactions WHERE photo_id = ?').get(p)) {
        db.prepare('DELETE FROM photos WHERE id = ?').run(p);
        fs.rmSync(path.join(paths.photos, p), { force: true });
      }
    }
  })();
  return removed;
}

export function hasDemo() {
  return Boolean(db.prepare('SELECT 1 FROM transactions WHERE is_demo = 1 LIMIT 1').get());
}
