const { chromium } = require('playwright');
const fs = require('fs');
const URL = 'http://localhost:5173';
const PH = { width: 390, height: 844 }, DK = { width: 1440, height: 900 };
const w = ms => new Promise(r => setTimeout(r, ms));
const T0 = new Date('2026-12-28T10:00:00+01:00'), DAY = 86400000, H = 3600000;
const at = (j, h, m = 0) => new Date(new Date(`2026-12-${28 + j > 31 ? '31' : 28 + j}T00:00:00+01:00`).getTime() + (28 + j > 31 ? (28 + j - 31) * DAY : 0) + h * H + m * 60000);
async function tap(p, sel, pause = 700) { const el = p.locator(sel).first(); await el.scrollIntoViewIfNeeded(); const bx = await el.boundingBox(); if (bx) await p.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2, { steps: 8 }); await w(250); await el.click(); await w(pause) }
async function scroll(p, dy, steps = 10) { for (let i = 0; i < steps; i++) { await p.mouse.wheel(0, dy / steps); await w(60) } }
// Bannière de notification SIMULÉE, dessinée dans la page pour la vidéo (aucune vraie notification)
async function notif(p, heure, titre, corps, duree = 4200) {
  await p.evaluate(([heure, titre, corps]) => {
    const d = document.createElement('div'); d.id = 'notif-simulee';
    d.style.cssText = 'position:fixed;left:10px;right:10px;top:10px;z-index:9999;font-family:Inter,system-ui;transform:translateY(-140%);transition:transform .45s cubic-bezier(.2,.9,.3,1.2)';
    d.innerHTML = `<div style="background:#b42318;color:#fff;font-size:11px;font-weight:800;letter-spacing:.04em;text-align:center;border-radius:12px 12px 0 0;padding:4px 6px">NOTIFICATION SIMULÉE · pas reçue sur un appareil</div>
    <div style="background:rgba(250,250,252,.97);box-shadow:0 10px 30px rgba(0,0,0,.25);border-radius:0 0 18px 18px;padding:11px 12px;display:flex;gap:10px;align-items:flex-start">
      <img src="/pwa-192.png" style="width:36px;height:36px;border-radius:9px"><div style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between;font-size:12px;color:#667085"><b style="color:#172033">PROSPECT’IMMO</b><span>${heure}</span></div>
      <div style="font-size:14.5px;font-weight:700;color:#172033;margin-top:2px">${titre}</div><div style="font-size:13.5px;color:#344054">${corps}</div></div></div>`;
    document.body.appendChild(d); requestAnimationFrame(() => requestAnimationFrame(() => d.style.transform = 'translateY(0)'));
  }, [heure, titre, corps]);
  await w(duree);
  await p.evaluate(() => { const d = document.getElementById('notif-simulee'); if (d) { d.style.transform = 'translateY(-140%)'; setTimeout(() => d.remove(), 500) } }); await w(600);
}
async function aller(p, t, chemin) { await p.clock.setSystemTime(t); await p.goto(URL + chemin); await w(1800) }
async function enregistrer(b, name, vp, setup, scenes) {
  const dir = '/tmp/vid7/shots_' + name; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
  const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: vp === PH ? 2 : 1, locale: 'fr-BE' });
  await ctx.grantPermissions(['notifications'], { origin: URL });
  // Chromium sans écran répond toujours « denied » après rechargement : on reproduit un téléphone où l'autorisation a été donnée.
  await ctx.addInitScript(() => { try { Object.defineProperty(Notification, 'permission', { get: () => 'granted' }) } catch { } });
  const p = await ctx.newPage(); p.on('pageerror', e => console.log('ERR', name, e.message));
  await p.clock.install({ time: T0 });
  await setup(p);
  const times = [], marks = []; let i = 0; const t0 = Date.now();
  // Captures poussées par le navigateur (screencast) : rien ne bloque pendant les sauts d'horloge.
  const cdp = await ctx.newCDPSession(p);
  cdp.on('Page.screencastFrame', async f => { fs.writeFileSync(`${dir}/${String(i).padStart(5, '0')}.jpg`, Buffer.from(f.data, 'base64')); times.push(Date.now() - t0); i++; cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => { }) });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: vp.width * (vp === PH ? 2 : 1), maxHeight: vp.height * (vp === PH ? 2 : 1), everyNthFrame: 1 });
  for (const [nom, fn] of scenes) { marks.push([nom, i]); await fn(p) }
  await w(300); await cdp.send('Page.stopScreencast'); marks.push(['fin', i]); times.push(Date.now() - t0); await ctx.close();
  for (let s = 0; s < marks.length - 1; s++) {
    let l = ''; for (let k = marks[s][1]; k < marks[s + 1][1]; k++) { const d = (times[k + 1] - times[k]) / 1000; l += `file '${dir}/${String(k).padStart(5, '0')}.jpg'\nduration ${d.toFixed(3)}\n` }
    l += `file '${dir}/${String(marks[s + 1][1] - 1).padStart(5, '0')}.jpg'\n`;
    fs.writeFileSync(`/tmp/vid7/${name}_${marks[s][0]}.txt`, l);
    console.log(name, marks[s][0], ((times[marks[s + 1][1]] - times[marks[s][1]]) / 1000).toFixed(1) + ' s');
  }
}
(async () => {
  const b = await chromium.launch({ args: ['--lang=fr-BE'], env: { ...process.env, LANG: 'fr_BE.UTF-8', LANGUAGE: 'fr_BE:fr', LC_ALL: 'fr_BE.UTF-8' } });
  const only = process.argv[2];
  let fiche = '';
  if (!only || only === 'tel') await enregistrer(b, 'tel', PH, async p => {
    // Préparation hors caméra : on programme les fiches de démonstration et on active le rappel du soir
    await p.goto(URL + '/'); await w(2500);
    await p.click('#controle'); await w(400);
    for (let i = 0; i < 12 && (await p.locator('role=dialog >> role=button[name="Programmer"]').count()); i++) { await p.click('role=dialog >> role=button[name="Programmer"] >> nth=0'); await w(300); await p.click('role=dialog >> role=button[name="3 mois"]'); await w(500) }
    await p.keyboard.press('Escape'); await w(300);
    for (const s of ['#retard', '#jour']) for (let i = 0; i < 12 && (await p.locator(`${s} button[aria-label^="Reporter"]`).count()); i++) { await p.click(`${s} button[aria-label^="Reporter"] >> nth=0`); await w(300); await p.click('role=dialog >> role=button[name="3 mois"]'); await w(500) }
    await p.goto(URL + '/parametres'); await w(1500); await p.click('role=button[name="Activer"]').catch(() => { }); await w(800);
    await p.check('label:has-text("3. Rappel de fin de journée") input'); await w(400);
    await p.goto(URL + '/'); await w(1500);
  }, [
    ['s1', async p => { // Encoder un prospect
      await w(800); await tap(p, '[aria-label="Ajouter une maison"]:visible', 1200);
      if (await p.locator('text=Maison à acheter').count()) await tap(p, 'text=Maison à acheter', 1000);
      await p.setInputFiles('input[type=file][accept="image/*"]:not([capture]) >> nth=0', '/home/user/contenu-immo-/verifications/maison-fictive.jpg'); await w(1500);
      await tap(p, 'text=Plus de détails', 600);
      await p.locator('input[aria-label="Téléphone"]').pressSequentially('0471 12 34 56', { delay: 25 });
      await p.locator('input[aria-label="Rue"]').pressSequentially('Rue des Glycines', { delay: 25 }); await p.fill('input[aria-label="Numéro"]', '12'); await p.fill('input[aria-label="Code postal"]', '6061');
      await w(500); await tap(p, 'button:has-text("Enregistrer") >> nth=-1', 300); await p.waitForURL(/\/pistes\//); fiche = p.url(); await w(2500);
    }],
    ['s2', async p => { // Programmer à heure précise
      await tap(p, 'role=button[name="Reporter"]', 900);
      await p.fill('role=dialog >> input[aria-label="Heure précise (facultatif)"]', '14:30'); await w(1200);
      await tap(p, 'role=dialog >> role=button[name="Demain"]', 1500); await w(1500);
    }],
    ['s3', async p => { // 8 h 30 : récapitulatif
      await aller(p, at(1, 8, 30), '/'); await w(400);
      const kpi = async (l) => (await p.locator(`text=${l}`).first().locator('xpath=..').textContent()).match(/\d+/)?.[0] ?? '0';
      const r = await kpi('Relances en retard'), j = await kpi('Relances du jour');
      await notif(p, '08:30', `Bonjour ! ${r !== '0' ? r + ' en retard, ' : ''}${j} aujourd’hui`, 'Ouvre Prospect’Immo pour traiter tes prospects.');
      await w(1500);
    }],
    ['s4', async p => { // 14 h 30 : relance à heure précise, puis ignorée
      await aller(p, at(1, 14, 30), '/'); await w(300);
      await notif(p, '14:30', 'Appeler · Rue des Glycines 12, Montignies-sur-Sambre', 'Relance prévue à 14h30.');
      await aller(p, at(1, 16, 0), '/'); await w(2500);
    }],
    ['s5', async p => { // 17 h 30 : rappel du soir
      await aller(p, at(1, 17, 30), '/'); await w(300);
      await notif(p, '17:30', 'Il reste 1 prospect à traiter', '1 prévu(s) aujourd’hui');
      await w(1200);
    }],
    ['s6', async p => { // Traitement + prochaine action
      await tap(p, '#jour li:has-text("Rue des Glycines") button[aria-label^="C’est fait"]', 1200);
      await tap(p, 'role=radio[name="Intéressé"]', 1200);
      await p.locator('role=dialog >> text=Ou clôturer ce dossier').scrollIntoViewIfNeeded(); await w(1800);
      await tap(p, 'role=dialog >> role=button[name="Enregistrer"]', 1800);
      await p.goto(fiche); await w(2800);
      await p.goto(URL + '/'); await w(1200); await tap(p, 'text=Prochaines relances', 1000).catch(() => { }); await w(2200);
    }],
    ['s7', async p => { // Oubli : contrôle quotidien
      await aller(p, new Date(at(1, 9).getTime() + 70 * DAY), '/'); await w(2200);
      await tap(p, '#controle', 2200);
      await tap(p, 'role=dialog >> li:has-text("Glycines") >> role=button[name="Programmer"]', 1200).catch(() => tap(p, 'role=dialog >> role=button[name="Programmer"]', 1200));
      await tap(p, 'role=dialog >> role=button[name="7 j"]', 1500); await p.keyboard.press('Escape'); await w(2000);
    }],
    ['s8', async p => { // Paramètres
      await p.goto(URL + '/parametres'); await w(1200);
      if (await p.locator('role=button[name="Activer"]').count()) { await tap(p, 'role=button[name="Activer"]', 1500) }
      await p.locator('#etat').scrollIntoViewIfNeeded(); await w(2500);
      await p.locator('text=1. Récapitulatif quotidien').scrollIntoViewIfNeeded(); await scroll(p, 120, 4); await w(3000);
      await p.locator('text=Tester').last().scrollIntoViewIfNeeded(); await scroll(p, 200, 4); await w(1200);
      await tap(p, 'text=Recevoir un test du serveur (réel)', 3500);
    }],
  ]);
  if (!only || only === 'dk') await enregistrer(b, 'dk', DK, async p => { await p.goto(URL + '/'); await w(2500); await p.clock.setSystemTime(new Date(T0.getTime() + 70 * DAY)); await p.goto(URL + '/'); await w(2000) }, [
    ['d1', async p => { await w(2500); await tap(p, '#controle', 3000); await p.keyboard.press('Escape'); await w(800);
      await p.goto(URL + '/import-export'); await w(2500); await p.goto(URL + '/parametres'); await w(1500); await p.locator('#etat').scrollIntoViewIfNeeded(); await w(3500) }],
  ]);
  await b.close();
})();
