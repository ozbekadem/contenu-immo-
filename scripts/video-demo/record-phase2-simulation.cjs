// Vidéo de SIMULATION de la phase 2 (sauvegarde automatique), AVANT tout développement → MP4 1920 × 1080.
// N'ajoute rien à l'application : la carte « Sauvegardes » proposée est un prototype superposé à l'écran Réglages actuel
// (mêmes styles), marqué « Simulation ». La sauvegarde manuelle montrée est la fonction réelle existante.
// Prérequis : Supabase LOCAL, site construit, studio.html et demo-photos copiés dans dist/, dist/ servi sur :8090.
// Usage : node scripts/video-demo/record-phase2-simulation.cjs <dossier de sortie>
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const OUTDIR = process.argv[2] || path.join(__dirname, 'phase2');
const FRAMES = path.join(OUTDIR, 'frames');
const BASE = 'http://localhost:8090';
const USER = 'proprio@exemple.test', PASS = 'Essai-MyPinMap-2026';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUTDIR, { recursive: true });

// ---------- Prototype de la carte « Sauvegardes » (exécuté dans la page de l'application)
const PROTO_CSS = `
.bk-sim{display:inline-block;font-size:11px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;background:#F2B84B;color:#14323A;border-radius:6px;padding:2px 7px;margin-left:8px;vertical-align:2px}
.bk-status{display:grid;grid-template-columns:auto 1fr;gap:10px;align-items:start;border-radius:12px;padding:12px 14px;background:#E7F3EC;color:#14323A}
.bk-status.err{background:#FBE9E6}
.bk-dot{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;color:#fff;font-weight:800;font-size:13px;background:#2E7D4F;margin-top:1px}
.bk-status.err .bk-dot{background:#B3392B}
.bk-status b{display:block;font-size:15px}
.bk-status small{display:block;color:#4b5d61;font-size:13px;margin-top:2px;line-height:1.35}
.bk-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.bk-grid div{background:var(--paper,#F6F4EF);border-radius:10px;padding:8px 10px;font-size:13px;color:#4b5d61}
.bk-grid div b{display:block;color:#14323A;font-size:14px}
.bk-vers{display:grid;gap:4px;max-height:0;overflow:hidden;transition:max-height .5s}
.bk-vers.open{max-height:260px}
.bk-vers div{display:flex;justify-content:space-between;font-size:13px;padding:6px 10px;border-radius:8px;background:var(--paper,#F6F4EF)}
.bk-vers div span:last-child{color:#4b5d61}
.bk-link{border:0;background:none;color:#14323A;font-weight:700;text-decoration:underline;padding:0;text-align:left;font-size:14px;justify-self:start}
.bk-sep{border:0;border-top:1px solid var(--line,#e3e0d8);margin:2px 0}
`;
function protoCard({ state = 'ok' } = {}) {
  const ok = state === 'ok';
  return `<h3>Sauvegardes <span class="bk-sim">Simulation</span></h3>
    <div class="bk-status ${ok ? '' : 'err'}" id="bk-status"><span class="bk-dot">${ok ? '✓' : '!'}</span><span>
      ${ok ? `<b>Dernière sauvegarde réussie : aujourd’hui à 03:12</b><small>Toutes les fiches, caractéristiques, historiques, notes et photos · chiffrée · 1,1 Go</small>`
    : `<b>Échec de la sauvegarde de cette nuit (03:12)</b><small>Dernière sauvegarde réussie : hier à 03:11 · vos données ne sont pas touchées. Un e-mail vous a été envoyé ; la sauvegarde sera retentée la nuit prochaine.</small>`}
    </span></div>
    <div class="bk-grid">
      <div>Sauvegarde automatique<b>Chaque nuit · 03:00</b></div>
      <div>Fonctionne appareils éteints<b>Oui (serveur externe)</b></div>
      <div>Chiffrement<b>AES-256, clé hors de l’application</b></div>
      <div>Versions conservées<b>30 jours + 12 mois</b></div>
      <div>Dernier test de restauration intégrale<b>01/12/2026 · réussi</b></div>
      <div>Alerte<b>E-mail en cas d’échec uniquement</b></div>
    </div>
    <button type="button" class="bk-link" data-sim="versions">Voir les versions disponibles (42)</button>
    <div class="bk-vers" id="bk-vers">
      <div><span>Aujourd’hui 03:12</span><span>quotidienne</span></div>
      <div><span>Hier 03:11</span><span>quotidienne</span></div>
      <div><span>21/12/2026 03:12</span><span>quotidienne</span></div>
      <div><span>… 27 autres jours</span><span></span></div>
      <div><span>01/12/2026 03:12</span><span>mensuelle</span></div>
      <div><span>01/11/2026 03:10</span><span>mensuelle</span></div>
    </div>
    <hr class="bk-sep">
    <p class="field-hint" style="margin:0"><b>Sauvegarde manuelle complémentaire</b> : un fichier .zip avec toutes les fiches et photos, à garder hors de l’application (ordinateur, clé USB…).</p>
    <button type="button" class="btn btn-primary" data-act="backup">Télécharger une sauvegarde</button>
    <button type="button" class="btn btn-secondary" data-sim="restore">Restaurer…</button>
    <button type="button" class="bk-link" data-sim="key">Clé de chiffrement : procédure de récupération</button>
    <p class="field-hint" id="backup-status" role="status" style="margin:0"></p>`;
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: 'fr-BE', timezoneId: 'Europe/Brussels', acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(`${BASE}/studio.html`);
  let f = null, mobile = false;
  const loadApp = async () => {
    await page.evaluate(() => { sessionStorage.clear(); localStorage.removeItem('mpm_draft_v1'); localStorage.setItem('mpm_map_v1', JSON.stringify({ lat: 50.4135, lng: 4.4445, zoom: 13 })); document.querySelector('#app').src = '/'; });
    await wait(600);
    f = page.frame({ name: 'app' });
    await f.waitForSelector('#results-list .ref, #results-list .empty, #login:not([hidden])', { state: 'attached', timeout: 20000 });
    if (await f.isVisible('#login')) {
      await f.fill('input[name=email]', USER); await f.fill('input[name=password]', PASS);
      await f.click('#login-form button[type=submit]'); await f.waitForSelector('#results-list .ref, #results-list .empty', { state: 'attached', timeout: 20000 });
    }
    if (mobile) await f.evaluate(() => { document.documentElement.style.overflow = 'hidden'; document.body.style.overflow = 'hidden'; });
    await wait(1800);
  };
  await page.evaluate(() => localStorage.clear());
  await loadApp();
  // Données de démonstration fictives (fonction existante des Réglages)
  const stats = await f.evaluate(async () => {
    const { api } = await import('/js/api.js');
    let s = (await api('/references')).stats;
    if (!s.transactions) { await api('/demo/load', { method: 'POST' }); s = (await api('/references')).stats; }
    return s;
  });
  console.log('données :', stats);
  await loadApp();

  // ---------- Capture par segments (même procédé que les vidéos précédentes)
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
  const segment = async (name) => {
    await cdp.send('Page.stopScreencast'); await wait(300);
    if (frames.length > 1) {
      frames.push({ file: frames[frames.length - 1].file, t: frames[frames.length - 1].t + 0.4 });
      let list = 'ffconcat version 1.0\n';
      for (let i = 0; i < frames.length - 1; i++) list += `file '${frames[i].file}'\nduration ${Math.min(Math.max(frames[i + 1].t - frames[i].t, 0.001), 8).toFixed(4)}\n`;
      list += `file '${frames[frames.length - 1].file}'\n`;
      const lf = path.join(OUTDIR, `${name}.txt`); fs.writeFileSync(lf, list);
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lf, '-vf', 'scale=1920:1080:flags=lanczos,fps=30,format=yuv420p',
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', path.join(OUTDIR, `${name}.mp4`)], { stdio: 'inherit' });
      console.log('segment', name, frames.length);
    }
    frames = []; seg++;
  };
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
  const point = async (sel, ms) => { const { x, y } = await box(sel); await page.evaluate(([a, b]) => cursorTo(a, b), [x, y]); await wait(ms); };
  const cap = (n, html) => page.evaluate(([a, b]) => caption(a, b), [n, html]);
  const sd = (a, b, c) => page.evaluate(([x, y, z]) => side(x, y, z), [a, b, c]);
  const card = (html) => page.evaluate((h) => window.card(h), html);
  const hide = () => page.evaluate(() => cursorHide());
  const mode = async (m) => { mobile = m === 'mobile'; await page.evaluate((x) => setMode(x), m); await loadApp(); };
  // Ouvre les Réglages et remplace la carte « Sauvegarde » actuelle par le prototype
  const openProto = async (state = 'ok') => {
    await tap('#settings-btn', 900);
    await f.evaluate(([css, html]) => {
      if (!document.querySelector('#bk-css')) document.head.insertAdjacentHTML('beforeend', `<style id="bk-css">${css}</style>`);
      const sec = [...document.querySelectorAll('#settings .card')].find((c) => c.querySelector('h3')?.textContent.startsWith('Sauvegarde'));
      sec.id = 'bk-card'; sec.innerHTML = html;
      sec.parentElement.insertBefore(sec, sec.parentElement.querySelector('.card'));
      sec.addEventListener('click', (e) => {
        const b = e.target.closest('[data-sim]'); if (!b) return;
        e.stopPropagation();
        if (b.dataset.sim === 'versions') document.querySelector('#bk-vers').classList.toggle('open');
      }, true);
    }, [PROTO_CSS, protoCard({ state })]);
    await wait(700);
  };
  const scrollCard = (sel, block = 'start') => f.locator(sel).first().evaluate((el, b) => el.scrollIntoView({ behavior: 'smooth', block: b }), block).then(() => wait(900));

  const BOX = 'display:inline-block;background:#1d4550;border:2px solid #2f5f6b;border-radius:14px;padding:14px 18px;margin:6px;font-size:19px;min-width:220px;vertical-align:middle;text-align:left';
  const ARROW = '<span style="color:#F2B84B;font-size:30px;vertical-align:middle;margin:0 4px">→</span>';

  // ================= Introduction
  await card(`<div><img src="/icons/icon.svg" alt=""><h1>MyPinMap · phase 2</h1><div class="tag">Sauvegarde automatique · simulation avant développement</div>
    <p>Ce que vous verriez dans les Réglages actuels de MyPinMap avec la solution recommandée.<br>La carte « Sauvegardes » est une <b>simulation</b> : rien n’est encore développé ni mis en ligne.<br>Toutes les données montrées sont <b>fictives</b>.</p></div>`);
  await rec(); await wait(7500);
  await card(`<div style="max-width:1180px"><div class="tag">La solution recommandée</div><h1 style="font-size:40px">Chaque nuit, sans aucun appareil allumé</h1>
    <div style="margin-top:26px">
      <span style="${BOX}"><b style="color:#F2B84B">03:00</b><br>Tâche planifiée<br><small style="color:#9fb6bb">GitHub Actions · dépôt privé</small></span>${ARROW}
      <span style="${BOX}"><b style="color:#F2B84B">Lecture seule</b><br>Fiches, historiques,<br>notes et photos</span>${ARROW}
      <span style="${BOX}"><b style="color:#F2B84B">Chiffrement</b><br>restic · AES-256<br><small style="color:#9fb6bb">clé jamais dans l’application</small></span>${ARROW}
      <span style="${BOX}"><b style="color:#F2B84B">Stockage</b><br>Backblaze B2<br><small style="color:#9fb6bb">10 Go gratuits · versions</small></span>
    </div>
    <p style="margin-top:28px">Puis : « Dernière sauvegarde réussie » affichée dans MyPinMap · e-mail <b>uniquement en cas d’échec</b><br>· chaque mois, test de restauration intégrale dans un environnement isolé et jetable.</p></div>`);
  await wait(11000);
  await card('');
  await segment('00-intro');

  // ================= 1. Réglages : dernière sauvegarde réussie
  await rec();
  await cap('1', 'Réglages · nouvelle carte « Sauvegardes » (simulation)<small>Remplace la carte actuelle et garde la sauvegarde manuelle .zip. Même présentation, mêmes couleurs.</small>');
  await openProto('ok');
  await point('#bk-status', 3500);
  await cap('1', 'Dernière sauvegarde réussie : date, heure, contenu et taille<small>Information écrite par la tâche de nuit elle-même, une fois la copie chiffrée vérifiée.</small>');
  await point('.bk-grid div:nth-child(2)', 2200);
  await point('.bk-grid div:nth-child(3)', 2200);
  await point('.bk-grid div:nth-child(5)', 2600);
  await cap('1', 'Plusieurs versions conservées : 30 dernières nuits + 1 par mois pendant 12 mois<small>Une photo n’est stockée qu’une fois, même si elle figure dans 42 versions : peu de place utilisée.</small>');
  await tap('[data-sim=versions]', 1500);
  await point('#bk-vers', 3800);
  await tap('[data-sim=versions]', 600);
  await hide();
  await segment('10-reglages-ordinateur');

  // ================= 2. Sauvegarde manuelle (fonction réelle existante)
  await rec();
  await cap('2', 'Sauvegarde manuelle complémentaire : la fonction actuelle, conservée<small>Fichier .zip avec toutes les fiches et toutes les photos (ici réellement téléchargé, données fictives).</small>');
  await scrollCard('#bk-card [data-act=backup]', 'center');
  const dl = page.waitForEvent('download', { timeout: 60000 }).catch(() => null);
  await tap('#bk-card [data-act=backup]', 300);
  const d = await dl; if (d) await d.cancel().catch(() => {});
  await f.waitForSelector('.toast:has-text("Sauvegarde téléchargée")', { timeout: 30000 }).catch(() => {});
  await point('#backup-status', 3500);
  await hide();
  await f.click('#settings [data-act=close]'); await wait(600);
  await segment('20-manuelle-ordinateur');

  // ================= 3. Échec : alerte uniquement dans ce cas
  await rec();
  await cap('3', 'Si une nuit échoue : l’écran le dit clairement…<small>Ex. : service de stockage momentanément indisponible. Les données de MyPinMap ne sont jamais touchées.</small>');
  await openProto('err');
  await point('#bk-status', 4500);
  await hide();
  await card(`<div style="max-width:980px;text-align:left"><div class="tag" style="text-align:center">… et un e-mail est envoyé, uniquement en cas d’échec</div>
    <div style="margin-top:26px;background:#fff;color:#14323A;border-radius:16px;padding:22px 26px;font-size:20px;line-height:1.5;box-shadow:0 20px 40px rgba(0,0,0,.35)">
      <div style="font-size:14px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;background:#F2B84B;display:inline-block;padding:3px 8px;border-radius:6px">E-mail · simulation</div>
      <div style="margin-top:12px;color:#56666A;font-size:16px">De : notifications du service d’automatisation · À : votre adresse habituelle</div>
      <div style="margin-top:6px"><b>Objet : [MyPinMap] Échec de la sauvegarde quotidienne</b></div>
      <div style="margin-top:12px">La sauvegarde de cette nuit n’a pas abouti (stockage injoignable). La dernière sauvegarde réussie date d’hier, 03:11.<br>Rien à faire : un nouvel essai a lieu la nuit prochaine. Si l’échec se répète, ouvrez le lien du rapport.</div>
    </div>
    <p style="text-align:center">Les nuits réussies n’envoient rien : pas de messages inutiles.</p></div>`);
  await wait(9500);
  await card('');
  await f.click('#settings [data-act=close]').catch(() => {}); await wait(500);
  await segment('30-echec-ordinateur');

  // ================= 4. Restauration et clé
  await rec();
  await card(`<div style="max-width:1150px;text-align:left"><div class="tag" style="text-align:center">Restauration intégrale testée, sans risque</div><h1 style="font-size:38px;text-align:center">Chaque mois, automatiquement, dans un environnement isolé</h1>
    <div style="margin-top:22px;display:grid;grid-template-columns:1fr 1fr;gap:14px;font-size:19px">
      <span style="${BOX};min-width:0"><b style="color:#F2B84B">1.</b> Une base de données vide est créée, le temps du test, sur le serveur d’automatisation</span>
      <span style="${BOX};min-width:0"><b style="color:#F2B84B">2.</b> La dernière version est déchiffrée et entièrement restaurée : fiches et photos</span>
      <span style="${BOX};min-width:0"><b style="color:#F2B84B">3.</b> Contrôles : nombre de fiches, historiques, notes, empreinte de chaque photo</span>
      <span style="${BOX};min-width:0"><b style="color:#F2B84B">4.</b> L’environnement est détruit ; « Dernier test réussi » s’affiche dans les Réglages</span>
    </div>
    <p style="text-align:center">Votre MyPinMap n’est jamais touché pendant le test. En cas de besoin réel, la même procédure restaure vers MyPinMap.</p></div>`);
  await wait(11000);
  await card(`<div style="max-width:1150px;text-align:left"><div class="tag" style="text-align:center">Clé de chiffrement : récupération sécurisée</div><h1 style="font-size:38px;text-align:center">Deux clés, aucune dans l’application</h1>
    <div style="margin-top:22px;display:grid;grid-template-columns:1fr 1fr;gap:14px;font-size:19px">
      <span style="${BOX};min-width:0"><b style="color:#F2B84B">Clé de service</b><br>Rangée dans le coffre à secrets du dépôt privé ; utilisée par la tâche de nuit. Jamais affichée, ni dans le navigateur ni dans MyPinMap.</span>
      <span style="${BOX};min-width:0"><b style="color:#F2B84B">Clé de secours</b><br>Remise une seule fois sur une fiche de récupération à imprimer et ranger chez vous (et/ou dans votre gestionnaire de mots de passe).</span>
      <span style="${BOX};min-width:0"><b style="color:#F2B84B">Perte d’un appareil</b><br>Aucun effet : aucune clé n’est stockée sur vos appareils.</span>
      <span style="${BOX};min-width:0"><b style="color:#F2B84B">Perte de la clé de service</b><br>La clé de secours ouvre les sauvegardes ; une nouvelle clé de service est créée et l’ancienne révoquée.</span>
    </div>
    <p style="text-align:center">Sans l’une des deux clés, les sauvegardes sont illisibles, pour tout le monde, y compris le stockage.</p></div>`);
  await wait(12000);
  await card('');
  await segment('40-restauration-cle');

  // ================= 5. Smartphone
  await mode('mobile'); await rec();
  await sd('Smartphone', 'Les mêmes informations sur iPhone', 'Dernière sauvegarde réussie, versions, test de restauration et <b>sauvegarde manuelle</b> : dans les Réglages, comme aujourd’hui.');
  await openProto('ok');
  await point('#bk-status', 3500);
  await scrollCard('.bk-grid', 'start');
  await point('.bk-grid', 3500);
  await tap('[data-sim=versions]', 1500);
  await scrollCard('#bk-vers', 'center');
  await wait(2500);
  await hide();
  await segment('50-smartphone');

  // ================= Fin
  await mode('desktop'); await rec();
  await card(`<div><img src="/icons/icon.svg" alt=""><h1>À valider avant développement</h1><div class="tag">Recommandation : GitHub Actions + restic + Backblaze B2</div>
    <p>0 € pour 100 et 1 000 transactions avec photos · quelques centimes par mois au plus à 5 000 (au-delà des 10 Go gratuits).<br>Aucune mise en ligne, aucune dépense engagée : rien ne sera créé sans votre accord.<br>Détails, comparaison et coûts : document « MyPinMap-phase2-sauvegarde ».</p></div>`);
  await wait(9000);
  await segment('99-fin');
  await browser.close();
})();
