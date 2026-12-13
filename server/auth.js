import crypto from 'node:crypto';
import { db, getSetting, setSetting } from './db.js';
import { config } from './config.js';

const COOKIE = 'mpm_session';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password, stored) {
  if (!stored) return false;
  const [algo, saltB64, hashB64] = stored.split('$');
  if (algo !== 'scrypt') return false;
  const expected = Buffer.from(hashB64, 'base64');
  const got = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(expected, got);
}

export function setAccount(username, password) {
  setSetting('account_username', username);
  setSetting('account_password', hashPassword(password));
  db.prepare('DELETE FROM sessions').run(); // déconnecte tous les appareils
}

export function accountExists() {
  return Boolean(getSetting('account_username') && getSetting('account_password'));
}

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

// Limitation simple des tentatives de connexion (anti-force brute)
const attempts = new Map();
function tooMany(ip) {
  const now = Date.now();
  const a = (attempts.get(ip) || []).filter((t) => now - t < 15 * 60 * 1000);
  attempts.set(ip, a);
  return a.length >= 10;
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function cookieHeader(value, maxAgeSec, req) {
  const secure = config.cookieSecure || req.secure || req.headers['x-forwarded-proto'] === 'https';
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`;
}

export function login(req, res) {
  const ip = req.ip;
  if (tooMany(ip)) return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
  const { username, password } = req.body || {};
  const ok = typeof username === 'string' && typeof password === 'string'
    && username.trim().toLowerCase() === (getSetting('account_username') || '').toLowerCase()
    && verifyPassword(password, getSetting('account_password'));
  if (!ok) {
    attempts.get(ip).push(Date.now());
    return res.status(401).json({ error: 'Identifiant ou mot de passe incorrect.' });
  }
  attempts.delete(ip);
  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  const exp = new Date(now.getTime() + config.sessionDays * 864e5);
  db.prepare('INSERT INTO sessions(token_hash, created_at, expires_at, user_agent) VALUES (?,?,?,?)')
    .run(sha(token), now.toISOString(), exp.toISOString(), String(req.headers['user-agent'] || '').slice(0, 200));
  res.setHeader('Set-Cookie', cookieHeader(token, config.sessionDays * 86400, req));
  res.json({ ok: true });
}

export function logout(req, res) {
  const token = parseCookies(req)[COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
  res.setHeader('Set-Cookie', cookieHeader('', 0, req));
  res.json({ ok: true });
}

export function isAuthenticated(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token) return false;
  const row = db.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?').get(sha(token));
  if (!row) return false;
  if (new Date(row.expires_at) < new Date()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
    return false;
  }
  return true;
}

export function requireAuth(req, res, next) {
  if (isAuthenticated(req)) return next();
  res.status(401).json({ error: 'Session expirée. Veuillez vous reconnecter.' });
}
