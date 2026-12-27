// Étape 7 : « aucun prospect oublié », réglages des notifications, sauvegarde ZIP (données fictives).
// Lancement : npx vite --port 5173, puis node verifications/etape7.cjs
const { chromium } = require('playwright');
const { unzipSync, strFromU8 } = require('fflate');
const fs = require('fs');
const URL = 'http://localhost:5173';
const res = []; const ok = (nom, cond, detail = '') => { res.push({ nom, ok: !!cond }); console.log((cond ? 'OK  ' : 'ÉCHEC ') + nom + (detail ? ' — ' + detail : '')) };
const w = ms => new Promise(r => setTimeout(r, ms));
const DAY = 86400000;
const banniere = async (p) => (await p.locator('#controle').count()) ? (await p.textContent('#controle')) : '';
(async () => {
  const b = await chromium.launch();
  const T0 = new Date('2026-12-28T10:00:00+01:00');
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-BE', acceptDownloads: true });
  await ctx.grantPermissions(['notifications'], { origin: URL });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.clock.install({ time: T0 });
  await p.goto(URL + '/'); await w(2500);

  // 1. Contrôle quotidien : l'encart apparaît (données de démonstration avec prospects sans action / en retard)
  let t = await banniere(p);
  ok('Accueil : encart « N prospects nécessitent une intervention »', /\d+ prospects? nécessitent? une intervention/.test(t), t.slice(0, 90));
  // Ouvrir une fiche depuis l'encart ne traite rien
  await p.click('#controle'); await w(500);
  const n0 = await p.locator('role=dialog >> li').count();
  await p.click('role=dialog >> li >> nth=0 >> role=button[name="Ouvrir"]'); await w(1200);
  await p.goto(URL + '/'); await w(1500);
  await p.click('#controle'); await w(500);
  ok('Ouvrir une fiche sans agir ne la sort pas du contrôle', (await p.locator('role=dialog >> li').count()) === n0, `${n0} prospect(s)`);
  // Programmer chaque prospect : l'encart disparaît quand plus rien n'est à faire
  for (let i = 0; i < 12 && (await p.locator('role=dialog >> role=button[name="Programmer"]').count()); i++) {
    await p.click('role=dialog >> role=button[name="Programmer"] >> nth=0'); await w(400);
    await p.click('role=dialog >> role=button[name="7 j"]'); await w(700);
  }
  await p.keyboard.press('Escape'); await w(500);
  ok('Tout est programmé : l’encart disparaît (affiché seulement si nécessaire)', (await banniere(p)) === '');

  // 2. Contact commercial sans bien : une prochaine action est proposée d'office (+3 j)
  await p.goto(URL + '/contacts/nouveau'); await w(1500);
  await p.getByLabel('Prénom').fill('Paul'); await p.getByLabel('Nom', { exact: true }).fill('Commercial-Fictif');
  await p.fill('input[aria-label="Téléphone 1"]', '0478 11 22 33');
  const dateDefaut = await p.inputValue('input[aria-label="Date de relance"]');
  ok('Nouveau contact : relance proposée d’office dans 3 jours', dateDefaut === '2026-12-31', dateDefaut);
  // Relance à heure précise
  await p.fill('input[aria-label="Heure précise (facultatif)"]', '14:30'); await w(300);
  t = await p.textContent('main');
  ok('Heure précise : « à 14h30 (notification à cette heure) »', /14h30 \(notification à cette heure\)/.test(t));
  await p.click('role=button[name="Enregistrer"] >> nth=-1'); await w(1500);
  await p.goto(URL + '/'); await w(1500);
  await p.click('text=Prochaines relances').catch(() => {}); await w(400);
  t = await p.textContent('main');
  ok('Accueil : Paul Commercial-Fictif est dans les prochaines relances', /Commercial-Fictif/.test(t));

  // 3. Ignoré plus de 60 jours : signalé « oublié »
  await p.clock.setSystemTime(new Date(T0.getTime() + 65 * DAY)); await p.goto(URL + '/'); await w(2500);
  t = await banniere(p);
  ok('65 jours sans rien faire : l’encart signale les prospects oubliés (plus de 60 j)', /plus de 60 j/.test(t), t.slice(0, 120));
  ok('…et ils sont toujours à l’accueil, en retard', /Commercial-Fictif/.test(await p.textContent('#retard').catch(() => '')));

  // 4. Après l'intervention : programmer la suite OU clôturer volontairement (feuille de résultat)
  await p.clock.setSystemTime(T0); await p.goto(URL + '/reperer?objectif=achat'); await w(2000);
  await p.click('text=Plus de détails');
  await p.setInputFiles('input[type=file][accept="image/*"]:not([capture]) >> nth=0', '/tmp/e7/maison.jpg'); await w(1500);
  await p.fill('input[aria-label="Téléphone"]', '0471 99 88 77');
  await p.fill('input[aria-label="Rue"]', 'Rue de la Clôture'); await p.fill('input[aria-label="Numéro"]', '9'); await p.fill('input[aria-label="Code postal"]', '6000');
  await p.click('button:has-text("Enregistrer") >> nth=-1'); await p.waitForURL(/\/pistes\//); await w(1200);
  const fiche = p.url();
  await p.goto(URL + '/'); await w(1500);
  ok('Nouvelle maison : à traiter aujourd’hui', /Rue de la Clôture 9/.test(await p.textContent('#jour').catch(() => '')));
  await p.goto(fiche); await w(1200);
  await p.click('text=C’est fait'); await w(800);
  await p.click('role=radio[name="Pas intéressé"]').catch(async () => { await p.click('role=radio >> nth=2') }); await w(300);
  await p.click('text=Ou clôturer ce dossier'); await w(300);
  await p.click('role=dialog >> role=button[name="Abandonné"]'); await w(1500);
  t = await p.textContent('main');
  ok('Clôture depuis la feuille de résultat : dossier clôturé « Abandonné »', (await p.locator('role=dialog').count()) === 0 && /Abandonné/.test(t));
  await p.goto(URL + '/'); await w(1500);
  ok('Dossier clôturé : plus à l’accueil ni dans le contrôle', !/Rue de la Clôture/.test(await p.textContent('main')));

  // 5. « Ne plus contacter » avec un dossier encore ouvert : signalé, clôture en un geste
  await p.goto(URL + '/reperer?objectif=mandat'); await w(2000);
  await p.click('text=Plus de détails');
  await p.fill('input[aria-label="Téléphone"]', '0472 55 44 33');
  await p.fill('input[aria-label="Rue"]', 'Rue du Refus'); await p.fill('input[aria-label="Numéro"]', '4'); await p.fill('input[aria-label="Code postal"]', '6000');
  await p.click('button:has-text("Enregistrer") >> nth=-1'); await p.waitForURL(/\/pistes\//); await w(1200);
  const lienContact = await p.locator('a[href^="/contacts/"]').first().getAttribute('href').catch(() => null);
  if (lienContact) {
    await p.goto(URL + lienContact.replace(/\/?$/, '') + '/modifier'); await w(1500);
    await p.check('label:has-text("Ne pas contacter") input'); await p.click('role=button[name="Enregistrer"] >> nth=-1'); await w(1500);
    await p.goto(URL + '/'); await w(2000);
    t = await banniere(p);
    ok('« Ne plus contacter » avec dossier ouvert : signalé dans l’encart', /Ne plus contacter/.test(t), t.slice(0, 120));
    await p.click('#controle'); await w(500);
    await p.click('role=dialog >> li:has-text("Rue du Refus") >> role=button[name="Clôturer"]'); await w(1200);
    await p.keyboard.press('Escape'); await w(500);
    ok('…clôturé en un geste, l’encart ne le signale plus', !/Ne plus contacter/.test(await banniere(p)));
  } else ok('Lien vers le propriétaire trouvé sur la fiche', false);

  // 6. Paramètres : trois systèmes réglables + tests clairement séparés
  await p.goto(URL + '/parametres'); await w(2000);
  t = await p.textContent('main');
  ok('Paramètres : récapitulatif, heure précise, rappel du soir, rendez-vous', /1\. Récapitulatif quotidien/.test(t) && /2\. Relance à une heure précise/.test(t) && /3\. Rappel de fin de journée/.test(t) && /Rappel avant un rendez-vous/.test(t));
  ok('Récapitulatif à 08:30 par défaut', (await p.inputValue('input[aria-label="Heure du récapitulatif"]')) === '08:30');
  ok('Rappel du soir désactivé par défaut', !(await p.isChecked('label:has-text("3. Rappel de fin de journée") input')));
  await p.check('label:has-text("3. Rappel de fin de journée") input'); await w(300);
  ok('Rappel du soir activé : 17:30 proposé', (await p.inputValue('input[aria-label="Heure du rappel du soir"]')) === '17:30');
  ok('État de l’appareil : installation, notifications, application fermée, synchronisation', /État de cet appareil/.test(t) && /Synchronisation iPhone ↔ ordinateur/.test(t));
  const activer = p.locator('role=button[name="Activer"]');
  if (await activer.count()) { await activer.click(); await w(1200) }
  t = await p.textContent('main');
  ok('Boutons de test : réel (serveur), réel dans 2 minutes, simulée', /Recevoir un test du serveur \(réel\)/.test(t) && /Test réel dans 2 minutes/.test(t) && /Notification simulée/.test(t));
  await p.click('text=Recevoir un test du serveur (réel)'); await w(800);
  ok('Sans serveur de test : le test réel dit clairement qu’il est impossible ici', /seule la notification simulée est possible/.test(await p.textContent('main')));
  await p.reload(); await w(2000);
  ok('Réglage mémorisé après rechargement', await p.isChecked('label:has-text("3. Rappel de fin de journée") input'));

  // 7. Sauvegarde ZIP complète puis restauration sur un environnement vierge
  await p.goto(URL + '/import-export'); await w(2000);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('text=Sauvegarde complète (.zip)')]);
  const chemin = '/tmp/e7/sauvegarde.zip'; await dl.saveAs(chemin); await w(500);
  const zip = unzipSync(new Uint8Array(fs.readFileSync(chemin)));
  const json = JSON.parse(strFromU8(zip['sauvegarde.json']));
  ok('ZIP : sauvegarde.json + ma photo (pleine taille et miniature) + LISEZMOI', !!zip['LISEZMOI.txt'] && json.format === 'linkimmo-sauvegarde' && Object.keys(zip).filter(k => k.startsWith('photos/')).length === 2, Object.keys(zip).length + ' fichiers, ' + Object.keys(zip).filter(k => k.startsWith('photos/')).length + ' photo(s)');
  const ctx2 = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-BE' });
  const q = await ctx2.newPage(); q.on('pageerror', e => errs.push('vierge: ' + e.message));
  await q.goto(URL + '/contacts'); await w(2500);
  ok('Environnement vierge : Paul Commercial-Fictif absent', !/Commercial-Fictif/.test(await q.textContent('main')));
  await q.goto(URL + '/import-export'); await w(1500);
  await q.setInputFiles('input[aria-label="Fichier de sauvegarde"]', chemin); await w(800);
  await q.click('role=alertdialog >> role=button[name="Restaurer"]'); await w(2500);
  t = await q.textContent('main');
  ok('Restauration du ZIP : bilan affiché', /restaurée?s?/.test(t), (t.match(/\d+ fiches? restaurée[^.]*\./) || [''])[0]);
  await q.goto(URL + '/contacts'); await w(2000);
  ok('Environnement vierge restauré : Paul Commercial-Fictif est revenu', /Commercial-Fictif/.test(await q.textContent('main')));
  await q.goto(fiche); await w(2500);
  const img = await q.evaluate(() => [...document.querySelectorAll('main img')].some(i => i.complete && i.naturalWidth > 100));
  ok('Environnement vierge restauré : la photo de la maison s’affiche', img);

  ok('Aucune erreur JavaScript', errs.length === 0, errs.join(' | '));
  console.log(`${res.filter(r => r.ok).length}/${res.length} vérifications réussies`);
  await b.close();
})();
