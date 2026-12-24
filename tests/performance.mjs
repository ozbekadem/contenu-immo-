// Test de charge : 5 000 transactions FICTIVES, dans la base Supabase LOCALE uniquement (environnement isolé).
// Ne modifie pas l'application : injecte des données de test, mesure, puis les retire.
//   DB_URL=postgresql://…@127.0.0.1:54322/postgres MPM_USER=… MPM_PASSWORD=… node tests/performance.mjs [--garder]
// Refuse de fonctionner sur une base ou un site qui ne sont pas locaux.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.MPM_URL || 'http://localhost:8080';
const DB = process.env.DB_URL || '';
const USER = process.env.MPM_USER, PASS = process.env.MPM_PASSWORD;
const N_TX = Number(process.env.MPM_N || 5000);
const local = (u) => /^(https?|postgres(ql)?):\/\/([^@/]*@)?(127\.0\.0\.1|localhost)[:/]/.test(u);
if (!local(BASE) || !local(DB)) { console.error('Refusé : ce test ne tourne que sur la base et le site LOCAUX.'); process.exit(1); }
if (!USER || !PASS) { console.error('Définissez MPM_USER et MPM_PASSWORD.'); process.exit(1); }

const PREFIX = '5000aaaa'; // toutes les lignes de charge ont un identifiant commençant ainsi : nettoyage sûr
const psql = (sql) => execFileSync('psql', [DB, '-qAt', '-v', 'ON_ERROR_STOP=1'], { input: sql, maxBuffer: 1 << 28 }).toString().trim();
const cleanup = () => psql(`delete from public.addresses where id::text like '${PREFIX}-%';
  delete from public.photos where id::text like '${PREFIX}-%';`);

// ---------- 1. Données fictives réparties dans la région de Charleroi
let seed = 42;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const id = () => `${PREFIX}-${randomUUID().slice(9)}`;
const q = (s) => (s == null ? 'null' : `'${String(s).replace(/'/g, "''")}'`);
const COMMUNES = ['52011', '52012', '52015', '52021', '52022', '52025', '52043', '52048', '52055', '52063', '52074', '52075', '56086', '56029'];
const LOC = JSON.parse(fs.readFileSync(new URL('../public/data/localites.json', import.meta.url))).items.filter((l) => COMMUNES.includes(l.ins));
const STREETS = ['Rue des Essais', 'Rue du Modèle', 'Avenue de l’Exemple', 'Rue Fictive', 'Chaussée du Spécimen', 'Place de la Démo', 'Rue du Test', 'Allée des Maquettes'];
const TYPES = [['maison', 50], ['appartement', 25], ['studio', 6], ['immeuble', 5], ['commerce', 4], ['terrain', 5], ['garage', 3], ['entrepot', 1], ['autre', 1]];
const wtype = () => { let r = rnd() * 100; for (const [t, w] of TYPES) if ((r -= w) < 0) return t; return 'maison'; };
const COND = ['neuf', 'renove', 'bon', 'a_rafraichir', 'a_renover', null];
const PEB = ['A', 'B', 'C', 'D', 'E', 'F', 'G', null, null];

function generate(uid) {
  const A = [], U = [], T = [];
  while (T.length < N_TX) {
    const l = pick(LOC), [x0, y0, x1, y1] = l.b;
    const a = { id: id(), street: pick(STREETS), number: String(1 + Math.floor(rnd() * 250)), cp: l.cp, loc: l.l, com: l.c, ins: l.ins,
      lat: y0 + rnd() * (y1 - y0), lng: x0 + rnd() * (x1 - x0) };
    A.push(a);
    const nUnits = rnd() < 0.08 ? 2 + Math.floor(rnd() * 4) : 1; // ~8 % d'immeubles à plusieurs lots
    for (let k = 0; k < nUnits && T.length < N_TX; k++) {
      const type = nUnits > 1 ? 'appartement' : wtype();
      const built = !['terrain', 'garage'].includes(type);
      const u = { id: id(), a: a.id, label: nUnits > 1 ? `Appartement ${k + 1}1` : null, type,
        bed: built ? Math.floor(rnd() * 5) : null, liv: built && rnd() > 0.1 ? 40 + Math.floor(rnd() * 200) : null,
        land: type === 'maison' || type === 'terrain' ? 100 + Math.floor(rnd() * 1500) : null,
        garden: built ? (rnd() < 0.5 ? 1 : rnd() < 0.7 ? 0 : null) : null, terrace: built ? (rnd() < 0.4 ? 1 : 0) : null, parking: rnd() < 0.3 ? 1 : 0 };
      U.push(u);
      const nTx = rnd() < 0.2 ? 2 + Math.floor(rnd() * 2) : 1; // relocations / reventes
      for (let j = 0; j < nTx && T.length < N_TX; j++) {
        const vente = type === 'terrain' || type === 'immeuble' ? true : rnd() < 0.6;
        const d = new Date(2012, 0, 1); d.setDate(d.getDate() + Math.floor(rnd() * 5300));
        const price = vente ? Math.round((80000 + rnd() * 420000) / 500) * 500 : null;
        const rent = vente ? null : Math.round((450 + rnd() * 900) / 5) * 5;
        T.push({ id: id(), u: u.id, kind: vente ? 'vente' : 'location', date: d.toISOString().slice(0, 10), price,
          ask: vente && rnd() > 0.2 ? Math.round(price * (1 + rnd() * 0.12) / 500) * 500 : null, rent,
          charges: vente ? null : (rnd() < 0.6 ? Math.round(rnd() * 150) : null), askRent: !vente && rnd() > 0.3 ? rent + 25 : null,
          cond: pick(COND), peb: pick(PEB), notes: rnd() < 0.3 ? 'Note fictive du test de charge.' : null });
      }
    }
  }
  const sql = ['begin;'];
  const chunk = (rows, head, fn) => { for (let i = 0; i < rows.length; i += 500) sql.push(`${head} values ${rows.slice(i, i + 500).map(fn).join(',')};`); };
  chunk(A, 'insert into public.addresses (id,owner_id,street,number,postal_code,localite,commune,commune_ins,lat,lng,is_demo)',
    (a) => `(${q(a.id)},${q(uid)},${q(a.street)},${q(a.number)},${q(a.cp)},${q(a.loc)},${q(a.com)},${q(a.ins)},${a.lat},${a.lng},true)`);
  chunk(U, 'insert into public.units (id,owner_id,address_id,label,property_type,bedrooms,living_area,land_area,garden,terrace,parking,is_demo)',
    (u) => `(${q(u.id)},${q(uid)},${q(u.a)},${q(u.label)},${q(u.type)},${u.bed ?? 'null'},${u.liv ?? 'null'},${u.land ?? 'null'},${u.garden ?? 'null'},${u.terrace ?? 'null'},${u.parking ?? 'null'},true)`);
  // Phase 1 : chaque transaction porte ses propres caractéristiques (celles du bien à sa date)
  const UB = new Map(U.map((u) => [u.id, u]));
  chunk(T, 'insert into public.transactions (id,owner_id,unit_id,kind,tx_date,price,asking_price,rent,charges,asking_rent,condition,peb,notes,is_demo,property_type,bedrooms,living_area,land_area,garden,terrace,parking)',
    (t) => { const u = UB.get(t.u); return `(${q(t.id)},${q(uid)},${q(t.u)},${q(t.kind)},${q(t.date)},${t.price ?? 'null'},${t.ask ?? 'null'},${t.rent ?? 'null'},${t.charges ?? 'null'},${t.askRent ?? 'null'},${q(t.cond)},${q(t.peb)},${q(t.notes)},true,${q(u.type)},${u.bed ?? 'null'},${u.liv ?? 'null'},${u.land ?? 'null'},${u.garden ?? 'null'},${u.terrace ?? 'null'},${u.parking ?? 'null'})`; });
  // Phase 3 : environ un tiers des biens sont des références du marché (repères gris, prix du marché)
  sql.push(`do $$ begin if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'transactions' and column_name = 'origin') then
    update public.transactions set origin = 'marche' where id::text like '${PREFIX}-%' and get_byte(decode(md5(unit_id::text), 'hex'), 0) < 90;
  end if; end $$;`);
  sql.push('commit;');
  return { sql: sql.join('\n'), counts: { addresses: A.length, units: U.length, transactions: T.length } };
}

const uid = psql(`select id from auth.users where email = ${q(USER)}`);
if (!uid) { console.error('Compte introuvable dans la base locale.'); process.exit(1); }
cleanup();
const t0 = Date.now();
const { sql, counts } = generate(uid);
psql(sql);
const total = psql(`select count(*) from public.transactions where owner_id = ${q(uid)} and archived_at is null`);
console.log(`Données de charge : ${counts.addresses} adresses, ${counts.units} lots, ${counts.transactions} transactions fictives (${Date.now() - t0} ms). Total du compte : ${total}.`);

// ---------- 2. Mesures dans le navigateur
const browser = await chromium.launch();
const report = { counts: { ...counts, total: Number(total) }, profiles: {} };

// Exécute une action dans la page et mesure jusqu'au premier affichage qui suit (deux images)
const timed = (page, fn) => page.evaluate(async (src) => {
  const t = performance.now();
  await (0, eval)(src)();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return Math.round(performance.now() - t);
}, fn.toString());
const countText = (page) => page.textContent('#results-count');

async function profile(name, { mobile, cpu, net }) {
  const ctx = await browser.newContext({ ...(mobile ? devices['iPhone 13'] : { viewport: { width: 1440, height: 900 } }), locale: 'fr-BE', timezoneId: 'Europe/Brussels' });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  if (cpu) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  if (net) { await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, ...net }); }
  let restBytes = 0, restReq = 0;
  page.on('response', async (r) => { if (r.url().includes('/rest/v1/')) { restReq++; try { restBytes += (await r.body()).length; } catch {} } });
  page.on('pageerror', (e) => console.log(`  [${name}] erreur JS :`, e.message));
  await page.addInitScript(() => {
    window.__long = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push(e.duration))).observe({ type: 'longtask', buffered: true });
  });
  await page.goto(BASE);
  await page.fill('input[name=email]', USER);
  await page.fill('input[name=password]', PASS);
  const tLogin = Date.now();
  await page.click('#login-form button[type=submit]');
  // Chargement terminé : toutes les références sont comptées et la liste affiche ses premières fiches
  await page.waitForFunction((n) => Number(document.querySelector('#results-count')?.textContent.replace(/\D/g, '') || 0) >= n
    && document.querySelector('#results-list .ref'), Math.floor(N_TX * 0.6), { timeout: 120000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const load = Date.now() - tLogin;
  // chaque mesure est affichée dès qu'elle est prise (suivi de l'avancement)
  const r = new Proxy({}, { set(o, k, v) { o[k] = v; console.log(`  · ${k} : ${typeof v === 'number' ? `${v} ms` : v}`); return true; } });
  r['Connexion → carte et liste complètes'] = load;
  r['Références comptées (tous les résultats)'] = await countText(page);
  r['Fiches affichées d’emblée (affichage progressif)'] = String(await page.$$eval('#results-list .ref', (e) => e.length));
  // Le compteur et la carte portent sur TOUS les résultats filtrés, pas seulement les fiches affichées
  const all = await page.evaluate(async () => (await import('/js/store.js')).computeResults().length);
  r['Contrôle : compteur = total filtré'] = Number((await countText(page)).replace(/\D/g, '')) === all ? `oui (${all})` : `NON (${all})`;
  r['Défilement : 200 fiches de plus'] = await timed(page, async () => {
    const l = document.querySelector('#results-list');
    const n0 = l.querySelectorAll('.ref').length;
    for (let k = 0; k < 50 && l.querySelectorAll('.ref').length < n0 + 200; k++) { l.scrollTop = l.scrollHeight; l.dispatchEvent(new Event('scroll')); await new Promise((x) => setTimeout(x, 0)); }
  });
  await page.evaluate(() => { const l = document.querySelector('#results-list'); l.scrollTop = 0; });
  r['Repères / groupes sur la carte'] = String(await page.$$eval('.leaflet-marker-icon', (e) => e.length));
  const reset = () => page.evaluate(() => { window.__long = []; });

  await reset();
  r['Filtre « Ventes »'] = await timed(page, () => document.querySelector('[data-kind=vente]').click());
  r['  → résultat'] = await countText(page);
  r['Filtre « Locations »'] = await timed(page, () => document.querySelector('[data-kind=location]').click());
  r['Retour « Tous »'] = await timed(page, () => document.querySelector('[data-kind=all]').click());
  r['Filtre « À compléter ou à vérifier »'] = await timed(page, async () => (await import('/js/store.js')).store.setFilters({ toCheck: true }));
  r['  → résultat   '] = await countText(page);
  await page.evaluate(async () => (await import('/js/store.js')).store.setFilters({ toCheck: false }));

  // Recherche par commune (référentiel embarqué)
  await page.fill('#search-input', 'Charleroi');
  await page.waitForSelector('#suggestions .sugg');
  r['Recherche commune « Charleroi »'] = await timed(page, () => document.querySelector('#suggestions .sugg').click());
  r['  → résultat '] = await countText(page);
  r['Effacer la recherche'] = await timed(page, () => document.querySelector('#search-clear').click());

  // Recherche autour d'une adresse (registre ICAR en ligne) puis passage de 500 m à 3 km
  try {
    await page.fill('#search-input', 'Rue de la Poudrière 30 Gilly');
    const s = page.locator('#suggestions .sugg:has(.sugg-tag:text("Autour"))').first();
    await s.waitFor({ timeout: 15000 });
    const tr = Date.now(); await s.click();
    await page.waitForFunction(() => /à moins de/.test(document.querySelector('#results-count').textContent), null, { timeout: 15000 });
    r['Recherche autour d’une adresse (ICAR inclus)'] = Date.now() - tr;
    r['  → résultat  '] = await countText(page);
    for (const lbl of ['3 km', '500 m']) {
      const b = page.locator(`#context button:text-is("${lbl}")`);
      if (await b.count()) {
        const before = await countText(page); const t2 = Date.now(); await b.click();
        await page.waitForFunction((t) => document.querySelector('#results-count').textContent !== t, before, { timeout: 10000 }).catch(() => {});
        r[`Rayon ${lbl}`] = Date.now() - t2; r[`  → ${lbl}`] = await countText(page);
      }
    }
    // Phase 3 : bascule « Mes ventes » puis biens similaires au bien du client (autour de l'adresse, 3 km)
    if (await page.locator('[data-origin-view=moi]').count()) {
      r['Bascule « Mes ventes » (rayon 500 m)'] = await timed(page, async () => (await import('/js/store.js')).store.set({ origin: 'moi' }));
      r['Retour « Tout »'] = await timed(page, async () => (await import('/js/store.js')).store.set({ origin: 'all' }));
      r['Biens similaires (maison, 3 ch., 130 m²)'] = await timed(page, async () => (await import('/js/store.js')).store.set({ similar: { type: 'maison', bedrooms: 3, area: 130 }, kind: 'vente' }));
      r['  → similaires'] = await countText(page);
      r['  → prix du marché'] = (await page.textContent('#market-card').catch(() => '—')).replace(/\s+/g, ' ').trim().slice(0, 90);
      await page.evaluate(async () => (await import('/js/store.js')).store.set({ similar: null, kind: 'all' }));
    }
    await page.click('#search-clear');
  } catch (e) { r['Recherche autour d’une adresse'] = `non mesurée (${e.message.split('\n')[0]})`; }

  // Ouverture d'une fiche, puis fermeture
  if (mobile && (await page.getAttribute('#results', 'data-state')) === 'peek') await page.click('#results-head');
  await page.waitForTimeout(400);
  const tS = Date.now(); await page.click('#results-list .ref >> nth=0');
  await page.waitForSelector('#sheet:not([hidden]) .detail-price, #sheet:not([hidden]) .price, #sheet[data-open] .price, #sheet .big-price', { timeout: 20000 }).catch(() => {});
  await page.waitForFunction(() => !document.querySelector('#sheet-body .skeleton'), null, { timeout: 20000 }).catch(() => {});
  r['Ouverture d’une fiche (historique compris)'] = Date.now() - tS;
  r['Fermeture de la fiche'] = await timed(page, () => document.querySelector('#sheet-close').click());

  // Zoom et déplacement de la carte (molette), puis tâches longues observées
  await reset();
  const box = await page.locator('#map').boundingBox();
  const tz = Date.now();
  for (let i = 0; i < 3; i++) { await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.wheel(0, -300); await page.waitForTimeout(450); }
  for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(450); }
  r['Zoom avant/arrière ×3 (durée totale)'] = Date.now() - tz;
  const lt = await page.evaluate(() => window.__long);
  r['  → plus long blocage pendant le zoom'] = lt.length ? Math.round(Math.max(...lt)) : 0;

  // Sauvegarde complète (.zip)
  try {
    await page.click('#settings-btn');
    const tb = Date.now();
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click('[data-act=backup]')]);
    const path = await dl.path();
    r['Sauvegarde .zip de tout le compte'] = Date.now() - tb;
    r['  → taille de la sauvegarde'] = `${(fs.statSync(path).size / 1024).toFixed(0)} Ko`;
  } catch (e) { r['Sauvegarde .zip de tout le compte'] = `non mesurée (${e.message.split('\n')[0]})`; }

  r['Mémoire JavaScript utilisée'] = await page.evaluate(() => (performance.memory ? `${(performance.memory.usedJSHeapSize / 1048576).toFixed(0)} Mo` : 'n/d'));
  await page.screenshot({ path: new URL(`./screenshots/perf-${mobile ? 'iphone' : 'ordinateur'}.png`, import.meta.url).pathname });
  report.profiles[name] = r;
  await ctx.close();
}

try {
  await profile('Ordinateur (1 440 px, processeur normal, réseau local)', { mobile: false });
  await profile('iPhone 13 simulé, processeur ralenti ×4, réseau 4G', { mobile: true, cpu: 4,
    net: { latency: 60, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (3 * 1024 * 1024) / 8 } });
} finally {
  await browser.close();
  if (!process.argv.includes('--garder')) { cleanup(); console.log('Données de charge retirées de la base locale.'); }
}
for (const [p, r] of Object.entries(report.profiles)) {
  console.log(`\n${p}`);
  for (const [k, v] of Object.entries(r)) console.log(`  ${k.padEnd(46)} ${typeof v === 'number' ? `${v} ms` : v}`);
}
fs.writeFileSync(new URL(`./screenshots/performance-${N_TX}.json`, import.meta.url), JSON.stringify(report, null, 2));
