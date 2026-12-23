// Vidéo avant / après de la phase 2 (sauvegarde automatique RÉELLEMENT développée, environnement local) → segments MP4 1920 × 1080.
// Les sauvegardes montrées sont de vrais passages de l'outil (restic + stockage S3 local verrouillé, Supabase local) ;
// les données sont fictives. Rien n'est en ligne, aucun compte externe.
// Usage : node record-phase2-avant-apres.cjs <sortie> prep    (biens fictifs avec photos, version phase 2 sur :8090)
//         node record-phase2-avant-apres.cjs <sortie> avant   (version figée de la phase 1 servie sur :8091)
//         node record-phase2-avant-apres.cjs <sortie> apres   (version phase 2 sur :8090 ; variables de bk.env)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync, spawn } = require('child_process');

const OUTDIR = process.argv[2] || path.join(__dirname, 'phase2-avant-apres');
const FRAMES = path.join(OUTDIR, 'frames');
const MODE = process.argv[3] || 'apres';
const BASE = MODE === 'avant' ? 'http://localhost:8091' : 'http://localhost:8090';
const USER = 'proprio@exemple.test', PASS = 'Essai-MyPinMap-2026';
const ROOT = path.join(__dirname, '../..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUTDIR, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: 'fr-BE', timezoneId: 'Europe/Brussels', acceptDownloads: true });
  // Toute fiche créée pendant le tournage est marquée « Démo – données fictives »
  await ctx.route('**/rest/v1/rpc/save_reference', (route) => {
    const body = JSON.parse(route.request().postData());
    for (const k of ['p_address', 'p_unit', 'p_tx']) if (body[k]) body[k].is_demo = true;
    route.continue({ postData: JSON.stringify(body) });
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(`${BASE}/studio.html`);
  let f = null, mobile = false;
  const loadApp = async (view = { lat: 50.4245, lng: 4.4975, zoom: 15 }) => {
    await page.evaluate((v) => { sessionStorage.clear(); localStorage.removeItem('mpm_draft_v1'); localStorage.setItem('mpm_map_v1', JSON.stringify(v)); document.querySelector('#app').src = '/'; }, view);
    await wait(600);
    f = page.frame({ name: 'app' });
    await f.waitForSelector('#results-list .ref, #results-list .empty, #login:not([hidden])', { state: 'attached', timeout: 20000 });
    if (mobile) await f.evaluate(() => { document.documentElement.style.overflow = 'hidden'; document.body.style.overflow = 'hidden'; });
    await wait(2200);
  };

  // ---------- Préparation hors caméra : base locale isolée, biens fictifs
  await page.evaluate(() => { localStorage.clear(); });
  await loadApp();
  if (await f.isVisible('#login')) {
    await f.fill('input[name=email]', USER); await f.fill('input[name=password]', PASS);
    await f.click('#login-form button[type=submit]'); await f.waitForSelector('#app:not([hidden])');
  }
  const prep = MODE !== 'prep' ? 'biens déjà préparés' : await f.evaluate(async () => {
    const { api, uuid } = await import('/js/api.js');
    const all = (await api('/references')).addresses.flatMap((a) => a.units).flatMap((u) => u.transactions).map((t) => t.id);
    for (const id of all) await api(`/transactions/${id}/delete`, { method: 'POST' });
    for (const t of (await api('/archives'))) await api(`/transactions/${t.id}/delete`, { method: 'POST' });
    const G = { postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011' };
    const up = async (files) => { const out = []; for (const [file, room] of files) { const id = uuid(); const blob = await (await fetch(`/demo-photos/${file}.jpg`)).blob(); await api(`/photos/${id}`, { method: 'POST', raw: new Blob([blob], { type: 'image/jpeg' }) }); out.push({ id, room }); } return out; };
    const save = async (a, u, t, files = []) => { const photos = await up(files); await api('/save', { method: 'POST', body: { address: { ...a, position_source: 'icar', is_demo: true }, unit: { ...u, is_demo: true }, transaction: { ...t, id: uuid(), is_demo: true, photo_id: photos[0]?.id ?? null }, photos } }); };
    // Rue Pirotia 10 : vendue en 2018 avant travaux, puis en 2025 après rénovation (même lot)
    const pa = { ...G, id: uuid(), street: 'Rue Pirotia', number: '10', lat: 50.42612, lng: 4.49918 };
    const pu = { id: uuid(), label: null };
    await save(pa, pu, { kind: 'vente', tx_date: '2018-03-12', price: 198000, asking_price: 215000, condition: 'a_renover', peb: 'F',
      property_type: 'maison', bedrooms: 2, living_area: 120, land_area: 310, garden: 1, terrace: null, parking: 0 },
      [['pirotia', 'Façade'], ['cuisine-a-renover', 'Cuisine'], ['sejour-ancien', 'Séjour']]);
    await save(pa, pu, { kind: 'vente', tx_date: '2025-10-14', price: 289000, asking_price: 318000, condition: 'renove', peb: 'B',
      property_type: 'maison', bedrooms: 3, living_area: 150, land_area: 310, garden: 1, terrace: 1, parking: 1,
      listed_on: '2025-07-08', price_changes: [{ date: '2025-08-12', amount: 309000 }, { date: '2025-09-02', amount: 299000 }], closing_date: '2026-01-16' },
      [['pirotia', 'Façade'], ['cuisine-renovee', 'Cuisine'], ['sejour-clair', 'Séjour'], ['sdb-renovee', 'Salle de bains'], ['jardin', 'Jardin']]);
    // Rue de la Poudrière 30 : location avec sa propre commercialisation
    await save({ ...G, id: uuid(), street: 'Rue de la Poudrière', number: '30', lat: 50.42373, lng: 4.49871 }, { id: uuid(), label: 'Appartement 1er étage' },
      { kind: 'location', tx_date: '2025-10-22', rent: 740, charges: 90, asking_rent: 760, condition: 'bon', peb: 'C', listed_on: '2025-10-01', closing_date: '2025-11-01',
        property_type: 'appartement', bedrooms: 2, living_area: 84, garden: 0, terrace: 1 }, [['fayt', 'Façade']]);
    // Rue de la Station 8 : rez commercial vendu en 2016, transformé en appartement puis loué en 2024
    const sa = { ...G, id: uuid(), street: 'Rue de la Station', number: '8', lat: 50.42205, lng: 4.49402 };
    const su = { id: uuid(), label: 'Rez' };
    await save(sa, su, { kind: 'vente', tx_date: '2016-05-20', price: 142000, property_type: 'commerce', living_area: 95, condition: 'a_rafraichir' }, [['oseraie', 'Façade']]);
    await save(sa, su, { kind: 'location', tx_date: '2024-02-01', rent: 690, charges: 60, property_type: 'appartement', bedrooms: 2, living_area: 88, terrace: 0, condition: 'renove', peb: 'C' }, [['sejour-clair', 'Séjour']]);
    await save({ ...G, id: uuid(), street: 'Rue Ferme Blanche', number: '51', lat: 50.42455, lng: 4.49454 }, { id: uuid(), label: null },
      { kind: 'vente', tx_date: '2025-09-18', price: 189000, asking_price: 205000, condition: 'a_renover', peb: 'F', property_type: 'maison', bedrooms: 3, living_area: 128, land_area: 260, garden: 1 }, [['ferme-blanche', 'Façade']]);
    return (await api('/references')).stats;
  });
  console.log('préparé :', prep);
  if (MODE === 'prep') { await browser.close(); return; }
  await loadApp();

  // ---------- Capture par segments
  const cdp = await ctx.newCDPSession(page);
  let frames = [], seg = 0;
  fs.rmSync(FRAMES, { recursive: true, force: true }); fs.mkdirSync(FRAMES);
  cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
    const file = path.join(FRAMES, `s${seg}-${String(frames.length).padStart(5, '0')}.jpg`);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    frames.push({ file, t: metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:.01;'; document.body.append(d); setInterval(() => { d.style.background = d.style.background === 'red' ? 'blue' : 'red'; }, 100); });
  const rec = () => cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  const stop = () => cdp.send('Page.stopScreencast');
  const encode = (name) => {
    if (frames.length < 2) return;
    frames.push({ file: frames[frames.length - 1].file, t: frames[frames.length - 1].t + 0.4 });
    let list = 'ffconcat version 1.0\n';
    for (let i = 0; i < frames.length - 1; i++) list += `file '${frames[i].file}'\nduration ${Math.min(Math.max(frames[i + 1].t - frames[i].t, 0.001), 6).toFixed(4)}\n`;
    list += `file '${frames[frames.length - 1].file}'\n`;
    const lf = path.join(OUTDIR, `${name}.txt`);
    fs.writeFileSync(lf, list);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lf, '-vf', 'scale=1920:1080:flags=lanczos,fps=30,format=yuv420p',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', path.join(OUTDIR, `${name}.mp4`)], { stdio: 'inherit' });
    console.log('segment', name, frames.length);
  };
  const segment = async (name) => { await stop(); await wait(300); encode(name); frames = []; seg++; };

  const box = async (sel) => {
    const loc = f.locator(sel).first();
    await loc.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
    if (mobile) await f.evaluate(() => { document.scrollingElement.scrollTop = 0; });
    await wait(200);
    const b = await loc.boundingBox();
    return { loc, x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const tap = async (sel, after = 800) => {
    const { loc, x, y } = await box(sel);
    await page.evaluate(([a, b]) => cursorTo(a, b), [x, y]); await wait(650);
    await page.evaluate(([a, b]) => ripple(a, b), [x, y]);
    await loc.click(); await wait(after);
  };
  const type = async (sel, text, after = 500) => { await tap(sel, 250); await f.locator(sel).first().pressSequentially(text, { delay: 65 }); await wait(after); };
  const point = async (sel, ms) => { const { x, y } = await box(sel); await page.evaluate(([a, b]) => cursorTo(a, b), [x, y]); await wait(ms); };
  const cap = (n, html) => page.evaluate(([a, b]) => caption(a, b), [n, html]);
  const sd = (a, b, c) => page.evaluate(([x, y, z]) => side(x, y, z), [a, b, c]);
  const card = (html) => page.evaluate((h) => window.card(h), html);
  const hide = () => page.evaluate(() => cursorHide());
  const scrollIn = (sel, top) => f.locator(sel).first().evaluate((el, t) => el.scrollBy({ top: t, behavior: 'smooth' }), top);
  const scrollTo = (sel, inner) => f.locator(inner).first().evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'start' })).then(() => wait(900));
  const mode = async (m) => { mobile = m === 'mobile'; await page.evaluate((x) => setMode(x), m); await loadApp(); };
  const chapter = async (n, title, text, ms = 4500) => { await card(`<div><div class="tag">${n}</div><h1>${title}</h1><p>${text}</p></div>`); await wait(ms); };
  const searchGilly = async () => {
    await type('#search-input', 'Gilly', 300);
    await f.waitForSelector('#suggestions .sugg-tag.localite');
    await tap('#suggestions .sugg:has(.sugg-tag.localite)', 1800);
  };
  const listFull = async () => { if (mobile) { await f.evaluate(() => document.querySelector('#results').setAttribute('data-state', 'full')); await wait(500); } };

  // ---------- Outil de sauvegarde réel (environnement local) : exécuté hors caméra, résultats affichés tels quels
  const TOOL = path.join(ROOT, 'backup/mpm-sauvegarde.mjs');
  const runTool = (args, extra = {}) => {
    const r = spawnSync('node', [TOOL, ...args], { env: { ...process.env, ...extra }, encoding: 'utf8', maxBuffer: 1 << 26 });
    const res = fs.existsSync('/tmp/mpm-sauvegarde/resultat.json') ? JSON.parse(fs.readFileSync('/tmp/mpm-sauvegarde/resultat.json')) : null;
    console.log(`[outil ${args[0]}] code ${r.status}\n${r.stdout}${r.stderr}`);
    return { code: r.status, out: r.stdout, err: r.stderr, res, lines: (r.stdout + r.stderr).trim().split('\n') };
  };
  const psql = (q) => execFileSync('psql', [process.env.DB_URL, '-qAtc', q], { encoding: 'utf8' }).trim();
  const BOX = 'display:block;background:#1d4550;border:2px solid #2f5f6b;border-radius:14px;padding:14px 18px;text-align:left';
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const term = (title, lines, note) => card(`<div style="max-width:1180px;text-align:left"><div class="tag" style="text-align:center">${title}</div>
    <pre style="margin-top:22px;background:#0b1d22;color:#d8efe6;border-radius:14px;padding:18px 22px;font-size:17px;line-height:1.55;white-space:pre-wrap;font-family:ui-monospace,Menlo,monospace;border:1px solid #2f5f6b">${lines.map(esc).join('\n')}</pre>
    ${note ? `<p style="text-align:center">${note}</p>` : ''}</div>`);
  const openSettings = async () => { await tap('#settings-btn', 1000); await f.waitForSelector('#bk-card #bk-status, #settings .card'); };
  const closeSettings = async () => { await f.click('#settings [data-act=close]').catch(() => {}); await wait(500); };
  const scrollCard = (sel, block = 'start') => f.locator(sel).first().evaluate((el, b) => el.scrollIntoView({ behavior: 'smooth', block: b }), block).then(() => wait(900));

  if (MODE === 'avant') {
    await rec();
    await card(`<div><img src="/icons/icon.svg" alt=""><h1>MyPinMap · phase 2</h1><div class="tag">Sauvegarde automatique · avant / après</div>
      <p>Version développée et testée dans l’environnement de test isolé, avec des données fictives.<br><b>Non activée</b> : rien n’est en ligne, aucun compte externe n’a été créé.</p></div>`);
    await wait(7000); await card('');
    await cap('1', 'Avant · Réglages : uniquement la sauvegarde manuelle<small>Version figée de la phase 1. Aucune copie automatique : il faut penser à télécharger le .zip.</small>');
    await openSettings();
    const s = f.locator('#settings .card', { hasText: 'Télécharger une sauvegarde' });
    await s.evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'start' })); await wait(1000);
    await point('#settings [data-act=backup]', 3500);
    await point('#backup-status', 3500);
    await hide(); await closeSettings();
    await segment('a10-avant-ordinateur');
    await mode('mobile'); await rec();
    await sd('1 · avant', 'Smartphone : sauvegarde manuelle seulement', 'Ni sauvegarde automatique, ni indication de la dernière sauvegarde, ni alerte.');
    await openSettings();
    await f.locator('#settings .card', { hasText: 'Télécharger une sauvegarde' }).evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'start' })); await wait(4500);
    await closeSettings();
    await segment('a11-avant-smartphone');
    await browser.close(); return;
  }

  // ================= APRÈS
  psql('delete from private.backup_runs');
  await loadApp();
  await rec();
  await cap('2', 'Après · aujourd’hui : « Sauvegarde automatique : pas encore activée »<small>État réel tant que vous n’avez pas validé l’activation. La sauvegarde manuelle reste en dessous.</small>');
  await openSettings();
  await point('#bk-status', 4500);
  await point('.bk-grid', 3500);
  await scrollCard('#bk-card [data-act=backup]', 'center');
  await point('#bk-card [data-act=backup]', 2500);
  await hide(); await closeSettings();
  await segment('b10-non-activee');

  // Nuits 1 et 2 : vraie sauvegarde (hors caméra)
  const n1 = runTool(['sauvegarder'], { MPM_TEST_DATE: '2026-12-21T02:17:00Z' });
  const n2 = runTool(['sauvegarder'], { MPM_TEST_DATE: '2026-12-22T02:17:00Z' });
  // Nuit 3 : deux photos ajoutées par le propriétaire
  await f.evaluate(async () => {
    const { api, uuid } = await import('/js/api.js');
    const photos = [];
    for (const [file, room] of [['fayt', 'Façade'], ['sejour-clair', 'Séjour']]) { const id = uuid(); const b = await (await fetch(`/demo-photos/${file}.jpg`)).blob(); await api(`/photos/${id}`, { method: 'POST', raw: new Blob([b, new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }) }); photos.push({ id, room }); }
    const g = (await api('/geo/geocode?street=Rue%20Pirotia&number=43&postal_code=6060&localite=Gilly'))[0];
    await api('/save', { method: 'POST', body: { address: { id: uuid(), ...g, position_source: 'icar', is_demo: true },
      unit: { id: uuid(), is_demo: true }, transaction: { id: uuid(), kind: 'vente', tx_date: '2026-12-15', price: 214000, property_type: 'maison', bedrooms: 3, is_demo: true }, photos } });
  });
  const n3 = runTool(['sauvegarder'], { MPM_TEST_DATE: '2026-12-23T02:17:00Z' });
  const pick = (r) => r.lines.filter((l) => /Fiches|Photos :|Version|réussie/.test(l)).map((l) => l.replace(/^\d\d:\d\d:\d\d /, ''));
  await rec();
  await term('Nuit 1 · première sauvegarde complète (journal réel de la tâche)', pick(n1), 'Toutes les photos sont lues une fois dans Supabase, chiffrées puis envoyées au stockage verrouillé.');
  await wait(9000);
  await term('Nuit 2 · rien n’a changé', pick(n2), '<b>Aucune photo retéléchargée depuis Supabase</b>, et pourtant cette version contient toutes les photos et se restaure entièrement.');
  await wait(9000);
  await term('Nuit 3 · deux photos ajoutées dans la journée', pick(n3), 'Seules les photos nouvelles ou modifiées sont transférées. Les autres sont reprises de la version précédente, sans transfert.');
  await wait(9000);
  await card('');
  await segment('b20-nuits');

  // Test mensuel de restauration intégrale dans un Supabase jetable (hors caméra), puis l'application restaurée
  const ISO = process.env.MPM_ISOLE_DIR;
  const sb = (a) => spawnSync('npx', ['--yes', 'supabase@2.122.1', ...a], { cwd: ISO, encoding: 'utf8', env: { ...process.env, SUPABASE_INTERNAL_IMAGE_REGISTRY: 'docker.io' } });
  sb(['stop', '--no-backup']);
  sb(['start', '-x', 'studio,imgproxy,edge-runtime,logflare,vector,supavisor,realtime,postgres-meta,mailpit']);
  const KEY = JSON.parse(sb(['status', '-o', 'json']).stdout).SECRET_KEY; // clé du Supabase jetable, lue à l'exécution
  const tr = runTool(['test-restauration', '--base', 'postgresql://postgres:postgres@127.0.0.1:55322/postgres', '--api', 'http://127.0.0.1:55321', '--cle-service', KEY, '--proprietaire', USER]);
  const res = JSON.parse(tr.out.trim().split('\n').at(-1));
  await fetch(`http://127.0.0.1:55321/auth/v1/admin/users/${res.owner}`, { method: 'PUT', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'Essai-Restauration-2026' }) });
  const dIso = path.join(OUTDIR, 'dist-isole'); fs.rmSync(dIso, { recursive: true, force: true }); fs.cpSync(path.join(ROOT, 'dist'), dIso, { recursive: true });
  const cf = path.join(dIso, 'js/config.js'); fs.writeFileSync(cf, fs.readFileSync(cf, 'utf8').replaceAll('127.0.0.1:54321', '127.0.0.1:55321'));
  const srv = spawn('python3', ['-m', 'http.server', '8093'], { cwd: dIso, stdio: 'ignore' }); await wait(800);
  await rec();
  await term('Test mensuel · restauration INTÉGRALE dans un environnement isolé et jetable', tr.lines.filter((l) => /^\d\d:/.test(l)).map((l) => l.replace(/^\d\d:\d\d:\d\d /, '')),
    'Un Supabase vide est créé pour le test, la dernière version y est entièrement restaurée et comparée, puis tout est détruit. MyPinMap n’est jamais touché.');
  await wait(10000);
  await card('');
  await cap('3', 'La copie restaurée fonctionne : fiches et photos, dans l’environnement isolé<small>Connexion au Supabase jetable (port 55321) : même carte, mêmes fiches, mêmes photos.</small>');
  await page.evaluate(() => { document.querySelector('#app').src = 'http://localhost:8093/'; }); await wait(1500);
  f = page.frame({ name: 'app' });
  await f.waitForSelector('#login:not([hidden])', { timeout: 20000 });
  await f.fill('input[name=email]', USER); await f.fill('input[name=password]', 'Essai-Restauration-2026');
  await f.click('#login-form button[type=submit]'); await f.waitForSelector('#results-list .ref', { state: 'attached', timeout: 20000 }); await wait(2000);
  await tap('#results-list .ref:has-text("Pirotia 10")', 1800);
  await f.waitForFunction(() => [...document.querySelectorAll('#sheet img')].some((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 }).catch(() => {});
  await point('#sheet .detail-price', 4000);
  await hide();
  await segment('b30-restauration');
  srv.kill(); sb(['stop', '--no-backup']);

  // Réglages : sauvegarde active
  await loadApp();
  await rec();
  await cap('4', 'Après · Réglages : dernière sauvegarde réussie, versions, dernier test<small>Informations écrites par la tâche de nuit elle-même ; aucune clé de sauvegarde n’arrive dans le navigateur.</small>');
  await openSettings();
  await point('#bk-status', 4500);
  await point('.bk-grid div:nth-child(4)', 2500);
  await point('.bk-grid div:nth-child(5)', 2500);
  await tap('[data-act=bk-history]', 1200);
  await point('#bk-history', 3500);
  await tap('[data-act=bk-key]', 1200);
  await scrollCard('#bk-key', 'center');
  await point('#bk-key', 5000);
  await cap('4', 'La sauvegarde manuelle .zip est conservée<small>Fichier réellement téléchargé ici (données fictives).</small>');
  await scrollCard('#bk-card [data-act=backup]', 'center');
  const dl = page.waitForEvent('download', { timeout: 60000 }).catch(() => null);
  await tap('#bk-card [data-act=backup]', 300);
  const d = await dl; if (d) await d.cancel().catch(() => {});
  await f.waitForSelector('.toast:has-text("Sauvegarde téléchargée")', { timeout: 30000 }).catch(() => {});
  await point('#backup-status', 3000);
  await hide(); await closeSettings();
  await segment('b40-reglages-actifs');

  // Échec : alerte à l'ouverture + Réglages
  const fail = runTool(['sauvegarder'], { MPM_TEST_SABOTAGE: '1', MPM_TEST_DATE: '2026-12-23T02:47:00Z' });
  await rec();
  await term('Un incident est provoqué pour la démonstration (journal réel)', fail.lines.filter((l) => /Photos|ÉCHEC/.test(l)).map((l) => l.replace(/^\d\d:\d\d:\d\d /, '')),
    'Le contrôle de l’incrémental détecte l’anomalie, la version fautive est annulée et l’échec est enregistré. GitHub envoie alors un e-mail.');
  await wait(9000); await card('');
  await loadApp();
  await cap('5', 'À l’ouverture de MyPinMap : l’alerte s’affiche<small>Uniquement en cas d’échec ou d’absence de sauvegarde ; jamais quand tout va bien.</small>');
  await f.waitForSelector('.toast.err', { timeout: 10000 }).catch(() => {});
  await point('.toast.err', 3500);
  await tap('.toast.err button', 1200);
  await f.waitForSelector('#bk-status');
  await point('#bk-status', 5000);
  await hide(); await closeSettings();
  await segment('b50-echec');
  runTool(['sauvegarder'], { MPM_TEST_DATE: '2026-12-23T02:57:00Z' });

  // Absence de sauvegarde (veille)
  psql("update private.backup_runs set finished_at = finished_at - interval '30 hours'");
  const veille = runTool(['veille', '--sans-test']);
  await rec();
  await term('Veille de 08 h 47 : la sauvegarde de nuit ne s’est pas déclenchée (simulé : journal reculé de 30 h)', veille.lines.map((l) => l.replace(/^\d\d:\d\d:\d\d /, '')),
    'La tâche de veille échoue volontairement : GitHub envoie un e-mail d’alerte.');
  await wait(8000); await card('');
  await loadApp();
  await cap('6', 'Aucune sauvegarde depuis 30 heures : signalé dans MyPinMap aussi');
  await f.waitForSelector('.toast.err', { timeout: 10000 }).catch(() => {});
  await point('.toast.err', 3000);
  await tap('.toast.err button', 1200);
  await point('#bk-status', 4500);
  await hide(); await closeSettings();
  await segment('b60-retard');
  psql("update private.backup_runs set finished_at = finished_at + interval '30 hours'");

  // Protection et clés : résultats réels des tests automatiques
  await rec();
  await card(`<div style="max-width:1150px;text-align:left"><div class="tag" style="text-align:center">Protection contre la suppression · résultats des tests</div><h1 style="font-size:36px;text-align:center">Rien n’est effaçable pendant 30 jours, même avec les clés</h1>
    <div style="margin-top:20px;display:grid;grid-template-columns:1fr 1fr;gap:14px;font-size:19px">
      <span style="${BOX}"><b style="color:#F2B84B">Clé de la tâche de nuit volée</b><br>Toutes les versions « supprimées » : 25 effacements définitifs tentés → <b>25 refusés</b></span>
      <span style="${BOX}"><b style="color:#F2B84B">Même avec la clé maîtresse du stockage</b><br>Effacement des versions et du compartiment → <b>refusés</b> (verrou « conformité »)</span>
      <span style="${BOX}"><b style="color:#F2B84B">Fichier altéré dans le stockage</b><br>Détecté par la vérification d’intégrité, puis rétabli depuis sa version verrouillée</span>
      <span style="${BOX}"><b style="color:#F2B84B">Rétablissement</b><br>Une commande remet le stockage dans son état d’avant : toutes les versions reviennent, intactes</span>
    </div></div>`);
  await wait(12000);
  await card(`<div style="max-width:1150px;text-align:left"><div class="tag" style="text-align:center">Récupération des clés · procédure testée</div><h1 style="font-size:36px;text-align:center">Clé de service perdue : rien n’est perdu</h1>
    <div style="margin-top:20px;display:grid;grid-template-columns:1fr 1fr;gap:14px;font-size:19px">
      <span style="${BOX}"><b style="color:#F2B84B">1.</b> La clé de secours (papier + gestionnaire de mots de passe) ouvre les sauvegardes</span>
      <span style="${BOX}"><b style="color:#F2B84B">2.</b> Une nouvelle clé de service est créée, l’ancienne est retirée et n’ouvre plus rien</span>
      <span style="${BOX}"><b style="color:#F2B84B">3.</b> La sauvegarde suivante reprend, toujours incrémentale (0 photo retransférée)</span>
      <span style="${BOX}"><b style="color:#F2B84B">4.</b> Chaque photo de la dernière version vérifiée (empreinte SHA-256)</span>
    </div></div>`);
  await wait(11000);
  await card('');
  await segment('b70-protection-cles');

  // Smartphone
  await mode('mobile'); await rec();
  await sd('7 · après', 'Smartphone : les mêmes informations', 'Dernière sauvegarde réussie, versions, dernier test de restauration, procédure de la clé, et la <b>sauvegarde manuelle</b> conservée.');
  await openSettings();
  await point('#bk-status', 3500);
  await scrollCard('.bk-grid', 'start'); await wait(2500);
  await tap('[data-act=bk-history]', 1200);
  await scrollCard('#bk-history', 'center'); await wait(2200);
  await scrollCard('#bk-card [data-act=backup]', 'center'); await wait(2500);
  await hide(); await closeSettings();
  await segment('b80-smartphone');

  await mode('desktop'); await rec();
  await card(`<div><img src="/icons/icon.svg" alt=""><h1>Phase 2 prête · non activée</h1><div class="tag">49 / 49 tests existants · 15 / 15 nouveaux tests de sauvegarde et de restauration</div>
    <p>Aucune mise en ligne, aucun compte externe, aucune dépense.<br>L’activation réelle (Backblaze, dépôt GitHub privé, clés) attend votre validation.</p></div>`);
  await wait(9000);
  await segment('b99-fin');
  await browser.close();
})();
