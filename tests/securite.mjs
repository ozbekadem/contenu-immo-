// Vérifie qu'une personne déconnectée (ou un autre compte) ne peut accéder ni aux fiches ni aux photos,
// même avec leur lien direct. N'utilise que la clé PUBLIQUE, comme n'importe quel visiteur.
//   MPM_URL=https://….netlify.app MPM_USER=e-mail MPM_PASSWORD=… npm run test:securite
//   (facultatif : MPM_OTHER_USER / MPM_OTHER_PASSWORD pour un second compte de test)
import assert from 'node:assert/strict';

const BASE = process.env.MPM_URL || 'http://localhost:8080';
const cfgSrc = await (await fetch(`${BASE}/js/config.js`)).text();
const cfg = JSON.parse(cfgSrc.slice(cfgSrc.indexOf('{'), cfgSrc.lastIndexOf('}') + 1));
const SB = cfg.supabaseUrl, KEY = cfg.supabaseKey;
const pub = { apikey: KEY };

const results = [];
const check = async (name, fn) => {
  try { await fn(); results.push(['✔', name]); } catch (e) { results.push(['✖', `${name}\n     ${e.message}`]); }
};

async function login(email, password) {
  const r = await fetch(`${SB}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { ...pub, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  const j = await r.json();
  assert.ok(j.access_token, `connexion de ${email} impossible : ${j.msg || j.error_description || r.status}`);
  return { headers: { ...pub, Authorization: `Bearer ${j.access_token}` }, uid: j.user.id };
}

// Données du propriétaire : une transaction avec photo, pour tester les liens directs
const owner = await login(process.env.MPM_USER, process.env.MPM_PASSWORD);
const ownerTx = await (await fetch(`${SB}/rest/v1/transactions?select=id,unit_id,photo_id,notes&photo_id=not.is.null&limit=1`, { headers: owner.headers })).json();
assert.ok(ownerTx.length, 'Le compte doit contenir au moins une fiche avec photo (lancez d’abord npm run test:e2e).');
const tx = ownerTx[0];
const photoPath = `${owner.uid}/${tx.photo_id}`;

await check('Le propriétaire connecté lit bien sa fiche et sa photo', async () => {
  const r = await fetch(`${SB}/storage/v1/object/authenticated/photos/${photoPath}`, { headers: owner.headers });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^image\//);
});

for (const table of ['addresses', 'units', 'transactions', 'photos']) {
  await check(`Visiteur déconnecté : table « ${table} » inaccessible`, async () => {
    const r = await fetch(`${SB}/rest/v1/${table}?select=*`, { headers: pub });
    const body = await r.json().catch(() => null);
    assert.ok(r.status === 401 || r.status === 403 || (Array.isArray(body) && body.length === 0), `statut ${r.status}, ${JSON.stringify(body).slice(0, 120)}`);
  });
}

await check('Visiteur déconnecté : lien direct vers une fiche (id connu) refusé', async () => {
  const r = await fetch(`${SB}/rest/v1/transactions?id=eq.${tx.id}&select=*`, { headers: pub });
  const body = await r.json().catch(() => null);
  assert.ok(r.status === 401 || (Array.isArray(body) && body.length === 0), `statut ${r.status}`);
});

await check('Visiteur déconnecté : enregistrement impossible', async () => {
  const r = await fetch(`${SB}/rest/v1/rpc/save_reference`, {
    method: 'POST', headers: { ...pub, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_address: {}, p_unit: {} }),
  });
  assert.ok(r.status === 401 || r.status === 403 || r.status === 404, `statut ${r.status}`);
});

await check('Visiteur déconnecté : lien public de la photo refusé (espace privé)', async () => {
  const r = await fetch(`${SB}/storage/v1/object/public/photos/${photoPath}`);
  assert.ok(r.status >= 400, `statut ${r.status}`);
});

await check('Visiteur déconnecté : lien direct de la photo refusé', async () => {
  for (const url of [`${SB}/storage/v1/object/photos/${photoPath}`, `${SB}/storage/v1/object/authenticated/photos/${photoPath}`]) {
    const r1 = await fetch(url);
    const r2 = await fetch(url, { headers: { ...pub, Authorization: `Bearer ${KEY.startsWith('eyJ') ? KEY : ''}` } });
    assert.ok(r1.status >= 400 && r2.status >= 400, `${url} → ${r1.status}/${r2.status}`);
  }
});

await check('Visiteur déconnecté : liste des photos vide', async () => {
  const r = await fetch(`${SB}/storage/v1/object/list/photos`, {
    method: 'POST', headers: { ...pub, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix: `${owner.uid}/`, limit: 10 }),
  });
  const body = await r.json().catch(() => null);
  assert.ok(r.status >= 400 || (Array.isArray(body) && body.length === 0), `statut ${r.status}, ${JSON.stringify(body).slice(0, 120)}`);
});

await check('Inscription publique refusée', async () => {
  const r = await fetch(`${SB}/auth/v1/signup`, {
    method: 'POST', headers: { ...pub, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `essai-${Date.now()}@exemple.test`, password: 'Essai-inscription-2026' }),
  });
  assert.ok(r.status >= 400, `statut ${r.status}`);
});

await check('Le site lui-même ne contient aucune donnée ni clé secrète', async () => {
  assert.doesNotMatch(cfgSrc, /sb_secret_|service_role/);
  const html = await (await fetch(BASE)).text();
  assert.doesNotMatch(html, /sb_secret_|service_role/);
});

if (process.env.MPM_OTHER_USER) {
  const other = await login(process.env.MPM_OTHER_USER, process.env.MPM_OTHER_PASSWORD);
  await check('Autre compte : ne voit aucune fiche du propriétaire', async () => {
    for (const t of ['addresses', 'units', 'transactions', 'photos']) {
      const body = await (await fetch(`${SB}/rest/v1/${t}?select=id`, { headers: other.headers })).json();
      assert.equal(body.length, 0, `${t} : ${body.length} lignes visibles`);
    }
  });
  await check('Autre compte : ne peut ni modifier ni supprimer une fiche du propriétaire', async () => {
    const r = await fetch(`${SB}/rest/v1/transactions?id=eq.${tx.id}`, {
      method: 'PATCH', headers: { ...other.headers, 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify({ notes: 'piraté' }),
    });
    assert.deepEqual(await r.json(), []);
    const d = await fetch(`${SB}/rest/v1/rpc/delete_transactions`, {
      method: 'POST', headers: { ...other.headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_ids: [tx.id] }),
    });
    assert.equal((await d.json()).deleted, 0);
    const still = await (await fetch(`${SB}/rest/v1/transactions?id=eq.${tx.id}&select=notes`, { headers: owner.headers })).json();
    assert.equal(still.length, 1);
    assert.notEqual(still[0].notes, 'piraté');
  });
  await check('Autre compte : ne peut ni lire ni remplacer la photo du propriétaire', async () => {
    const r = await fetch(`${SB}/storage/v1/object/authenticated/photos/${photoPath}`, { headers: other.headers });
    assert.ok(r.status >= 400, `lecture : statut ${r.status}`);
    const s = await fetch(`${SB}/storage/v1/object/sign/photos/${photoPath}`, {
      method: 'POST', headers: { ...other.headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: 60 }),
    });
    assert.ok(s.status >= 400, `lien signé : statut ${s.status}`);
    const u = await fetch(`${SB}/storage/v1/object/photos/${photoPath}`, {
      method: 'PUT', headers: { ...other.headers, 'Content-Type': 'image/jpeg', 'x-upsert': 'true' }, body: new Uint8Array([255, 216, 255, 217]),
    });
    assert.ok(u.status >= 400, `remplacement : statut ${u.status}`);
  });
  await check('Autre compte : ne peut ni s’approprier ni vider la galerie du propriétaire', async () => {
    const rpc = (txId, photos) => fetch(`${SB}/rest/v1/rpc/save_reference`, {
      method: 'POST', headers: { ...other.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_address: { id: 'aaaaaaaa-2222-4222-8222-222222222222', street: 'Rue Essai', postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011', lat: 50.43, lng: 4.48 },
        p_unit: { id: 'aaaaaaaa-3333-4333-8333-333333333333', property_type: 'maison' },
        p_tx: { id: txId, kind: 'vente', tx_date: '2025-03-01', price: 1 }, p_photos: photos,
      }),
    });
    const steal = await rpc('aaaaaaaa-4444-4444-8444-444444444444', [{ id: tx.photo_id }]);
    assert.ok(steal.status >= 400, `rattacher sa photo : statut ${steal.status}`);
    const wipe = await rpc(tx.id, []);
    assert.ok(wipe.status >= 400, `vider sa galerie : statut ${wipe.status}`);
    const still = await (await fetch(`${SB}/rest/v1/photos?id=eq.${tx.photo_id}&select=transaction_id`, { headers: owner.headers })).json();
    assert.equal(still[0]?.transaction_id, tx.id, 'la photo reste sur la transaction du propriétaire');
  });
}

console.log('\nAccès aux fiches et aux photos :');
for (const [s, n] of results) console.log(`  ${s} ${n}`);
process.exit(results.some(([s]) => s === '✖') ? 1 : 0);
