// Crée le jeton d'accès LECTURE SEULE de la sauvegarde (rôle Postgres « mpm_backup »).
// À exécuter par vous, sur votre ordinateur, lors de l'activation : seul le jeton produit est placé dans
// les secrets GitHub ; la clé de signature ne quitte jamais votre ordinateur / Supabase.
//   Clé partagée (secret JWT) :   node backup/jeton.mjs --secret <secret> [--jours 400]
//   Clé privée importée (ES256) : node backup/jeton.mjs --cle-privee cle.pem --kid <id de la clé> [--jours 400]
import crypto from 'node:crypto';
import fs from 'node:fs';

const b64u = (b) => Buffer.from(b).toString('base64url');
export function makeToken({ secret, privateKeyPem, kid, days = 400, ref = 'mypinmap-sauvegarde' }) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { role: 'mpm_backup', iss: ref, sub: 'mpm_backup', aud: 'authenticated', iat: now, exp: now + Math.round(days * 86400) };
  const header = privateKeyPem ? { alg: 'ES256', typ: 'JWT', ...(kid ? { kid } : {}) } : { alg: 'HS256', typ: 'JWT' };
  const data = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
  const sig = privateKeyPem
    ? crypto.sign('sha256', Buffer.from(data), { key: privateKeyPem, dsaEncoding: 'ieee-p1363' })
    : crypto.createHmac('sha256', secret).update(data).digest();
  return `${data}.${b64u(sig)}`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2); const opt = (n) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : undefined; };
  const days = Number(opt('--jours') || 400);
  const pem = opt('--cle-privee') ? fs.readFileSync(opt('--cle-privee'), 'utf8') : undefined;
  if (!pem && !opt('--secret')) { console.error('Indiquez --secret ou --cle-privee.'); process.exit(2); }
  process.stdout.write(makeToken({ secret: opt('--secret'), privateKeyPem: pem, kid: opt('--kid'), days }) + '\n');
}
