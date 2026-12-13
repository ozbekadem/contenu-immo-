// Vérification automatique des 4 parcours demandés (navigateur Chromium via Playwright).
// Fonctionne sur la version hébergée (Netlify + Supabase) comme sur le site construit en local.
// Les données de démonstration fictives sont chargées automatiquement si le compte est vide.
//   MPM_URL=https://….netlify.app MPM_USER=e-mail MPM_PASSWORD=… npm run test:e2e
// Captures d'écran : tests/screenshots/
import { createRequire } from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const { chromium, devices } = createRequire(import.meta.url)('playwright'); // npm i -D playwright si absent
const BASE = process.env.MPM_URL || 'http://localhost:8080';
const USER = process.env.MPM_USER, PASS = process.env.MPM_PASSWORD;
if (!USER || !PASS) { console.error('Définissez MPM_USER et MPM_PASSWORD.'); process.exit(1); }
const SHOTS = new URL('./screenshots/', import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const results = [];
const step = async (name, fn) => {
  process.stdout.write(`• ${name} … `);
  try { await fn(); results.push([name, 'OK']); console.log('OK'); }
  catch (e) { results.push([name, 'ÉCHEC']); console.log('ÉCHEC\n  ', e.message); }
};

async function device(kind) {
  const opts = kind === 'mobile' ? { ...devices['iPhone 13'] } : { viewport: { width: 1440, height: 900 } };
  const ctx = await browser.newContext({ ...opts, locale: 'fr-BE', timezoneId: 'Europe/Brussels' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`  [${kind}] erreur JS :`, e.message));
  await page.goto(BASE);
  await page.fill('input[name=email]', USER);
  await page.fill('input[name=password]', PASS);
  await page.click('#login-form button[type=submit]');
  await page.waitForSelector('#results-list .ref, #results-list .empty', { timeout: 20000, state: 'attached' });
  return { ctx, page };
}

// Requête directe à Supabase avec la session de la page (contrôles du nombre de lignes)
const rest = (page, query) => page.evaluate(async (q) => {
  const { default: cfg } = await import('/js/config.js');
  const s = JSON.parse(localStorage.getItem('mpm-auth'));
  const r = await fetch(`${cfg.supabaseUrl}/rest/v1/${q}`, { headers: { apikey: cfg.supabaseKey, Authorization: `Bearer ${s.access_token}` } });
  return r.json();
}, query);

// Charge les données de démonstration fictives si le compte n'en a pas encore
async function ensureDemo() {
  const { ctx, page } = await device('desktop');
  // Retire les fiches laissées par un passage précédent de ce test (repérées par leur note)
  const old = await rest(page, `transactions?select=id&notes=eq.${encodeURIComponent('Note de test : acheteur investisseur.')}`);
  for (const t of old) await page.evaluate(async (id) => (await import('/js/api.js')).api(`/transactions/${id}/delete`, { method: 'POST' }), t.id);
  const demo = await rest(page, 'transactions?select=id&is_demo=eq.true');
  if (!demo.length) {
    await page.click('#settings-btn');
    await page.click('[data-act=demo-load]');
    await page.waitForSelector('.toast.ok:has-text("fictives ajoutées")', { timeout: 60000 });
  }
  await ctx.close();
}
await ensureDemo();

// Petite photo JPEG fictive (dégradé) générée par le navigateur
async function makeJpeg(page) {
  const b64 = await page.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 640, height: 420 });
    const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 640, 420); gr.addColorStop(0, '#14323A'); gr.addColorStop(1, '#F2B84B');
    g.fillStyle = gr; g.fillRect(0, 0, 640, 420);
    g.fillStyle = '#fff'; g.font = 'bold 40px sans-serif'; g.fillText('Photo fictive de test', 120, 220);
    return c.toDataURL('image/jpeg', 0.85).split(',')[1];
  });
  return { name: 'photo-test.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') };
}
const openList = async (page) => {
  if ((await page.getAttribute('#results', 'data-state')) === 'peek') await page.click('#results-head');
  await page.waitForTimeout(350);
};
const shot = (page, name) => page.screenshot({ path: SHOTS + name + '.png' });

// Prix et date uniques pour ce passage du test
const price = 200000 + Math.floor(Math.random() * 90) * 500;
const priceTxt = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(price);
const d = new Date(Date.now() - 20 * 864e5);
const dateTxt = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;

// ------------------------------------------------------------------
await step('Parcours 1 — encoder une vente sur ordinateur, la retrouver sur smartphone', async () => {
  const { ctx, page } = await device('desktop');
  await page.click('#add-btn');
  await page.fill('#addr-search', 'Rue des Nutons 22 Gilly');
  await page.waitForSelector('#addr-sugg .sugg');
  await page.click('#addr-sugg .sugg');
  await page.waitForSelector('#geo-status.ok', { timeout: 15000 });
  await page.click('[data-ptype=maison]');
  await page.fill('[data-path="unit.bedrooms"]', '3');
  await page.fill('[data-path="unit.living_area"]', '132');
  await page.click('[data-tri="unit.garden"][data-v="1"]');
  await page.click('.kind-toggle [data-kind=vente]');
  await page.fill('[data-path="tx.tx_date"]', dateTxt.replaceAll('/', ''));
  assert.equal(await page.inputValue('[data-path="tx.tx_date"]'), dateTxt, 'saisie de date jj/mm/aaaa');
  await page.fill('[data-path="tx.price"]', String(price));
  await page.fill('[data-path="tx.notes"]', 'Note de test : acheteur investisseur.');
  await page.setInputFiles('#photo-input', await makeJpeg(page));
  await page.waitForSelector('#photo-zone .photo-preview');
  // Coupure réseau simulée au premier enregistrement → la saisie est conservée, pas de doublon
  let blocked = false;
  await page.route('**/rest/v1/rpc/save_reference', (route) => { if (!blocked) { blocked = true; return route.abort('internetdisconnected'); } return route.continue(); });
  await shot(page, '1a-encodage-ordinateur');
  await page.click('#save-btn');
  await page.waitForSelector('#save-status.err', { timeout: 15000 });
  assert.match(await page.textContent('#save-status'), /Connexion perdue/);
  await shot(page, '1b-coupure-reseau');
  await page.click('#save-btn'); // « Réessayer »
  await page.waitForSelector('.toast.ok', { timeout: 15000 });
  assert.match(await page.textContent('.toast.ok'), /Bien enregistré/);
  await page.waitForSelector('#sheet:not([hidden]) .detail-price');
  assert.equal((await page.textContent('#sheet .detail-price')).trim(), priceTxt);
  await shot(page, '1c-fiche-ordinateur');
  await page.waitForFunction(() => document.querySelector('#sheet .detail-photo')?.naturalWidth > 0, null, { timeout: 15000 });
  const count = (await rest(page, `transactions?select=id,photo_id&price=eq.${price}`));
  assert.equal(count.length, 1, 'une seule transaction malgré la nouvelle tentative');
  assert.ok(count[0].photo_id, 'photo liée à la transaction');
  await ctx.close();

  // Autre appareil (smartphone) : nouvelle session, mêmes données
  const m = await device('mobile');
  await m.page.fill('#search-input', 'Nutons');
  await m.page.waitForSelector('#suggestions .sugg');
  await m.page.click('#suggestions .sugg:has-text("Rue des Nutons 22")');
  await m.page.waitForSelector('#sheet:not([hidden]) .detail-price');
  assert.equal((await m.page.textContent('#sheet .detail-price')).trim(), priceTxt);
  assert.match(await m.page.textContent('#sheet-body'), new RegExp(`Vendu le ${dateTxt}`));
  assert.ok(await m.page.isHidden('#notes-box'), 'notes masquées par défaut');
  await m.page.waitForFunction(() => document.querySelector('#sheet .detail-photo')?.naturalWidth > 0, null, { timeout: 15000 });
  assert.ok(!(await m.page.getAttribute('#sheet .detail-photo', 'src')).startsWith('http'), 'photo affichée sans lien public');
  await shot(m.page, '1d-fiche-smartphone');
  await m.ctx.close();
});

// ------------------------------------------------------------------
await step('Parcours 2 — recherche autour d’une adresse, bien situé dans une autre commune', async () => {
  const { ctx, page } = await device('mobile');
  await page.fill('#search-input', 'Chaussée de Fleurus 473B Gilly');
  await page.waitForSelector('#suggestions .sugg:has-text("Autour")', { timeout: 15000 });
  await page.click('#suggestions .sugg:has-text("Autour")');
  await page.waitForSelector('#context:not([hidden]) [data-radius]');
  await page.click('#context [data-radius="500"]');
  let list = await page.textContent('#results-list');
  assert.ok(!list.includes('Rue Fictive des Tilleuls'), 'hors rayon à 500 m');
  await page.click('#context [data-radius="1000"]');
  await openList(page);
  await page.waitForTimeout(300);
  list = await page.textContent('#results-list');
  assert.ok(list.includes('Rue Fictive des Tilleuls'), 'trouvé à 1 km');
  assert.match(list, /6200 Châtelineau/);
  const dists = await page.$$eval('#results-list .ref-dist', (els) => els.map((e) => e.textContent));
  const meters = dists.map((t) => (t.includes('km') ? parseFloat(t.replace(',', '.')) * 1000 : parseFloat(t)));
  assert.deepEqual(meters, [...meters].sort((a, b) => a - b), 'tri du plus proche au plus éloigné');
  assert.match(await page.textContent('#results-count'), /à moins de 1 km/);
  await shot(page, '2a-rayon-1km-smartphone');
  await page.click('#results-list .ref:has-text("Rue Fictive des Tilleuls")');
  await page.waitForSelector('#sheet:not([hidden])');
  assert.match(await page.textContent('#sheet-body'), /commune de Châtelet/);
  assert.match(await page.textContent('#sheet-body'), /à vol d’oiseau/);
  await shot(page, '2b-fiche-autre-commune');
  // Message utile quand rien ne correspond
  await page.click('#sheet-close');
  await page.click('#context [data-radius="500"]');
  await page.click('#kind-seg [data-kind=location]');
  await page.waitForSelector('#results-list .empty');
  assert.match(await page.textContent('#results-list .empty'), /Aucune location enregistrée à moins de 500 m/);
  assert.match(await page.textContent('#results-list .empty'), /Élargir à 1 km/);
  await shot(page, '2c-aucun-resultat');
  await page.click('#kind-seg [data-kind=all]');
  await ctx.close();
});

// ------------------------------------------------------------------
await step('Parcours 3 — deux logements à la même adresse et locations successives', async () => {
  const { ctx, page } = await device('mobile');
  await page.fill('#search-input', 'Place de la Démo');
  await page.waitForSelector('#suggestions .sugg:has-text("Place de la Démo")');
  await page.click('#suggestions .sugg:has-text("Place de la Démo")');
  await page.waitForSelector('#sheet:not([hidden]) .unit-pick');
  const units = await page.$$eval('#sheet .unit-pick .ref', (els) => els.map((e) => e.textContent));
  assert.ok(units.some((t) => t.includes('Appartement 011')) && units.some((t) => t.includes('Appartement 021')), 'les deux appartements sont distingués');
  await shot(page, '3a-choix-unite');
  await page.click('#sheet .unit-pick .ref:has-text("Appartement 011")');
  await page.waitForSelector('#sheet .history .hist >> nth=1');
  const hist = await page.$$eval('#sheet .history .hist', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ')));
  assert.equal(hist.length >= 2, true, 'au moins deux locations');
  assert.ok(hist.some((h) => h.includes('690')) && hist.some((h) => h.includes('620')), 'loyers 690 € et 620 € conservés');
  await shot(page, '3b-historique-011');
  // Relocation du 021 : nouvelle transaction, l'ancienne est conservée
  await page.click('#sheet .back-link');
  await page.click('#sheet .unit-pick .ref:has-text("Appartement 021")');
  await page.click('#sheet [data-act=new-tx]');
  await page.waitForSelector('#editor:not([hidden])');
  await page.fill('[data-path="tx.tx_date"]', dateTxt);
  await page.fill('[data-path="tx.rent"]', '675');
  await page.fill('[data-path="tx.charges"]', '50');
  assert.ok(await page.isVisible('text=Loyer mensuel hors charges'), 'libellé visible après saisie');
  await shot(page, '3c-relocation');
  await page.click('#save-btn');
  await page.waitForSelector('.toast.ok');
  await page.waitForSelector('#sheet .history .hist >> nth=1');
  const hist2 = await page.$$eval('#sheet .history .hist', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ')));
  assert.ok(hist2.some((h) => h.includes('675')) && hist2.some((h) => h.includes('650')), 'nouveau loyer + précédent');
  await shot(page, '3d-historique-021');
  await ctx.close();
});

// ------------------------------------------------------------------
await step('Parcours 4 — fermer une fiche sur smartphone sans perdre carte, filtres et liste', async () => {
  const { ctx, page } = await device('mobile');
  await page.fill('#search-input', 'Gilly');
  await page.waitForSelector('#suggestions .sugg:has-text("Localité")');
  await page.click('#suggestions .sugg:has-text("Gilly (6060)")');
  await page.click('#more-filters-btn');
  await page.click('#filters-panel [data-period="10y"]');
  await page.click('#filters-panel [data-close]');
  await openList(page);
  await page.evaluate(() => { document.querySelector('#results-list').scrollTop = 60; });
  await page.waitForTimeout(300);
  const snap = () => page.evaluate(() => {
    const m = window.__mpmMap?.();
    return {
      search: document.querySelector('#search-input').value,
      context: document.querySelector('#context').textContent.replace(/\s+/g, ' ').trim(),
      filters: document.querySelector('#active-filters').textContent.trim(),
      kind: document.querySelector('#kind-seg [aria-checked=true]').dataset.kind,
      count: document.querySelector('#results-count').textContent,
      scroll: document.querySelector('#results-list').scrollTop,
      panel: document.querySelector('#results').dataset.state,
      map: m ? (() => { const p = m.project(m.getCenter(), m.getZoom()); return `z${m.getZoom()} x${Math.round(p.x / 2)} y${Math.round(p.y / 2)}`; })() : null, // à 2 px près
    };
  });
  const before = await snap();
  await shot(page, '4a-avant-fiche');
  await page.locator('#results-list .ref >> nth=1').dispatchEvent('click'); // toucher sans défilement automatique
  await page.waitForSelector('#sheet:not([hidden]) .detail-price');
  await page.click('#sheet-next');
  await page.waitForTimeout(300);
  await shot(page, '4b-fiche-ouverte');
  await page.click('#sheet-close');
  await page.waitForTimeout(400);
  const after = await snap();
  await shot(page, '4c-apres-fermeture');
  assert.deepEqual(after, before);
  await ctx.close();
});

// ------------------------------------------------------------------
await step('Contrôle — sauvegarde, suppression puis restauration d’une fiche avec sa photo', async () => {
  const { ctx, page } = await device('desktop');
  const [tx] = await rest(page, `transactions?select=id,photo_id&price=eq.${price}`);
  assert.ok(tx?.photo_id, 'fiche du parcours 1 avec photo');
  // 1. Sauvegarde téléchargée (hors de l'application)
  await page.click('#settings-btn');
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('[data-act=backup]')]);
  const zipPath = SHOTS + 'sauvegarde-test.zip';
  await dl.saveAs(zipPath);
  assert.match(dl.suggestedFilename(), /^mypinmap-sauvegarde-\d{4}-\d{2}-\d{2}\.zip$/);
  // 2. Archivage puis suppression définitive : la fiche et la photo disparaissent
  await page.evaluate(async (id) => (await import('/js/api.js')).api(`/transactions/${id}/archive`, { method: 'POST' }), tx.id);
  await page.click('[data-act=close]');
  await page.click('#settings-btn');
  page.once('dialog', (d) => d.accept());
  await page.click(`[data-delete="${tx.id}"]`);
  await page.waitForSelector('.toast.ok:has-text("supprimée définitivement")');
  assert.equal((await rest(page, `transactions?select=id&id=eq.${tx.id}`)).length, 0, 'fiche supprimée');
  assert.equal((await rest(page, `photos?select=id&id=eq.${tx.photo_id}`)).length, 0, 'photo supprimée');
  const status = await page.evaluate(async (id) => {
    const { default: cfg } = await import('/js/config.js');
    const s = JSON.parse(localStorage.getItem('mpm-auth'));
    const r = await fetch(`${cfg.supabaseUrl}/storage/v1/object/authenticated/photos/${s.user.id}/${id}`,
      { cache: 'no-store', headers: { apikey: cfg.supabaseKey, Authorization: `Bearer ${s.access_token}` } });
    return r.status;
  }, tx.photo_id);
  assert.ok(status >= 400, `fichier photo effacé de l’espace privé (statut ${status})`);
  // 3. Restauration depuis le fichier
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-act=restore-pick]')]);
  await chooser.setFiles(zipPath);
  await page.waitForSelector('.toast.ok:has-text("Restauration terminée")', { timeout: 60000 });
  await page.click('[data-act=close]');
  // 4. La fiche revient avec sa photo, son prix, sa date et ses notes
  await page.fill('#search-input', 'Nutons');
  await page.waitForSelector('#suggestions .sugg');
  await page.click('#suggestions .sugg:has-text("Rue des Nutons 22")');
  await page.waitForSelector('#sheet:not([hidden]) .detail-price');
  assert.equal((await page.textContent('#sheet .detail-price')).trim(), priceTxt);
  assert.match(await page.textContent('#sheet-body'), new RegExp(`Vendu le ${dateTxt}`));
  await page.waitForFunction(() => document.querySelector('#sheet .detail-photo')?.naturalWidth > 0, null, { timeout: 15000 });
  await page.waitForSelector('[data-act=notes]');
  assert.equal((await rest(page, `transactions?select=id&price=eq.${price}`)).length, 1, 'pas de doublon après restauration');
  await shot(page, '5-fiche-restauree');
  await ctx.close();
});

await browser.close();
console.log('\nRésumé :');
for (const [n, r] of results) console.log(`  ${r === 'OK' ? '✔' : '✘'} ${n}`);
process.exit(results.every(([, r]) => r === 'OK') ? 0 : 1);
