import Database from 'better-sqlite3';
import fs from 'node:fs';
import { config, paths } from './config.js';

fs.mkdirSync(config.dataDir, { recursive: true });
fs.mkdirSync(paths.photos, { recursive: true });
fs.mkdirSync(paths.backups, { recursive: true });

export function openDb(file = paths.db) {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  migrate(db);
  return db;
}

// Modèle : une ADRESSE (un repère sur la carte) contient une ou plusieurs UNITÉS
// (maison entière, rez commercial, appartement 011…), et chaque unité a une ou plusieurs
// TRANSACTIONS (vente ou location, datées). Une relocation = une nouvelle transaction.
// Les caractéristiques inconnues restent NULL (jamais « Non » ni 0 par défaut).
function migrate(db) {
  const v = db.pragma('user_version', { simple: true });
  if (v < 1) {
    db.exec(`
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        user_agent TEXT
      );
      CREATE TABLE addresses (
        id TEXT PRIMARY KEY,
        street TEXT NOT NULL,
        number TEXT,
        postal_code TEXT NOT NULL,
        localite TEXT NOT NULL,
        commune TEXT NOT NULL,
        commune_ins TEXT,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        position_source TEXT NOT NULL DEFAULT 'icar',
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE units (
        id TEXT PRIMARY KEY,
        address_id TEXT NOT NULL REFERENCES addresses(id),
        label TEXT,
        property_type TEXT NOT NULL,
        bedrooms INTEGER,
        living_area REAL,
        land_area REAL,
        garden INTEGER,
        terrace INTEGER,
        parking INTEGER,
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX units_address ON units(address_id);
      CREATE TABLE transactions (
        id TEXT PRIMARY KEY,
        unit_id TEXT NOT NULL REFERENCES units(id),
        kind TEXT NOT NULL CHECK (kind IN ('vente','location')),
        tx_date TEXT NOT NULL,
        price REAL,
        asking_price REAL,
        rent REAL,
        charges REAL,
        asking_rent REAL,
        condition TEXT,
        peb TEXT,
        notes TEXT,
        photo_id TEXT,
        is_demo INTEGER NOT NULL DEFAULT 0,
        archived_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX tx_unit ON transactions(unit_id);
      CREATE TABLE photos (
        id TEXT PRIMARY KEY,
        mime TEXT NOT NULL,
        bytes INTEGER NOT NULL,
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      PRAGMA user_version = 1;
    `);
  }
}

export const db = openDb();

export function getSetting(key) {
  return db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? null;
}
export function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}
