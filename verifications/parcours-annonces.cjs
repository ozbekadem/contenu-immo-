// Étape 6 : suivi des annonces, parcours complet avec des données fictives (version de test locale).
// Lancement : npx vite --port 5173, puis node verifications/parcours-annonces.cjs
const { chromium } = require('playwright');
const URL = 'http://localhost:5173';
const res = []; const ok = (nom, cond, detail = '') => { res.push({ nom, ok: !!cond, detail }); console.log((cond ? 'OK  ' : 'ÉCHEC ') + nom + (detail ? ' — ' + detail : '')) };
const w = ms => new Promise(r => setTimeout(r, ms));
const DAY = 86400000;
(async () => {
  const b = await chromium.launch();
  const T0 = new Date('2026-12-28T10:00:00+01:00');
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-BE' });
  const p = await ctx.newPage(); const errs = [];
  ctx.on('page', np => { if (np !== p) np.close().catch(() => {}) }); // l'annonce (fictive) s'ouvre dans un onglet : on le referme
  p.on('pageerror', e => errs.push(e.message));
  await p.clock.install({ time: T0 });
  const au = async n => { await p.clock.setSystemTime(new Date(T0.getTime() + n * DAY)); await p.reload(); await w(1500) };
  const main = () => p.textContent('main');
  await p.goto(URL + '/'); await w(2500);

  // Le « + » est dans la barre du bas, plus de bouton flottant au-dessus du contenu
  const plus = await p.locator('a[aria-label="Ajouter une maison"]').evaluateAll(l => l.filter(a => a.offsetParent).map(a => !!a.closest('nav')));
  ok('Smartphone : le « + » est dans la barre d’onglets (ne recouvre plus rien)', plus.length === 1 && plus[0]);

  // 1. Maison mise en vente : annonce d'agence, lien et prix
  await p.goto(URL + '/reperer?objectif=mandat'); await w(1500);
  await p.click('text=Plus de détails');
  await p.fill('input[aria-label="Rue"]', 'Rue des Essais'); await p.fill('input[aria-label="Numéro"]', '21'); await p.fill('input[aria-label="Code postal"]', '6001'); await p.fill('input[aria-label="Localité"]', 'Marcinelle');
  await p.fill('input[aria-label="Lien de l’annonce"]', 'https://www.immoweb.be/fr/annonce/maison/a-vendre/marcinelle/6001/99999999');
  await p.fill('input[aria-label="Prix demandé"]', '249000');
  await p.click('button:has-text("Enregistrer") >> nth=-1'); await p.waitForURL(/\/pistes\//); await w(1000);
  const url = p.url();
  let t = await main();
  ok('Fiche de suivi créée (prix, 1re observation, date réelle inconnue)', /Suivi de l’annonce/.test(t) && /249\s000/.test(t) && /1re observation : 28\/12\/2026/.test(t) && /Date réelle non connue/.test(t));

  // Annonceur : agence et coordonnées
  await p.click('#suivi-annonce >> text=Modifier'); await w(400);
  await p.click('role=dialog >> text=Agence'); await p.fill('input[aria-label="Nom de l’annonceur"]', 'Agence Fictive'); await p.fill('input[aria-label="Téléphone de l’annonceur"]', '071 11 11 11');
  await p.click('role=dialog >> button:has-text("Enregistrer")'); await w(800);
  t = await main(); ok('Annonceur enregistré (agence, nom, téléphone)', /Agence Fictive/.test(t) && /071 11 11 11/.test(t));

  const verifier = async (resultat, avant) => {
    await p.click('text=Ouvrir et vérifier'); await w(500);
    await p.click(`role=dialog >> role=button[name="${resultat}"]`); await w(300);
    if (avant) await avant();
    await p.click('role=dialog >> text=Enregistrer la vérification'); await w(900);
  };

  // 2. +30 j : toujours en vente → revérifier dans 30 jours
  await au(30); await p.goto(url); await w(1500);
  await verifier('Toujours en vente');
  t = await main(); ok('Toujours en vente → vérifier dans 30 j (26/02/2027), à part de la relance du dossier', /Prochaine : 26\/02\/2027/.test(t), (t.match(/Prochaine : \S+/) || [''])[0]);

  // 3. +60 j : baisse de prix → écart en € et en %, revérifier dans 15 j
  await au(60);
  await verifier('Prix modifié', () => p.fill('input[aria-label="Nouveau prix"]', '229000'));
  t = await main();
  ok('Baisse de prix : −20 000 € (−8 %) par rapport au prix initial', /−20\s000 € \(−8 %\)/.test(t) && /Prix initial : 249\s000/.test(t));
  ok('Baisse de prix → vérifier dans 15 j (13/03/2027)', /Prochaine : 13\/03\/2027/.test(t));

  // 4. +75 j : annonce retirée → jamais « vendu », action de vérification à 7 j
  await au(75);
  await p.click('text=Ouvrir et vérifier'); await w(500); await p.click('role=dialog >> role=button[name="Annonce retirée"]'); await w(300);
  t = await p.textContent('role=dialog'); ok('Retirée : message « ce n’est pas considéré comme vendu »', /pas considéré comme vendu/.test(t));
  await p.click('role=dialog >> text=Enregistrer la vérification'); await w(900);
  t = await main();
  ok('Retirée → dossier toujours ouvert, vérification le 20/03/2027', /Prochaine : 20\/03\/2027/.test(t) && !/Dossier clôturé/.test(t));
  await p.goto(URL + '/mandats'); await w(1500);
  await p.click('role=button[name="Annonce retirée"]'); await w(500);
  t = await main(); ok('Mandats : filtre « Annonce retirée » retrouve la maison', /Rue des Essais 21/.test(t));

  // 5. +82 j : remise en vente → réexaminer aujourd'hui
  await au(82); await p.goto(url); await w(1500);
  await verifier('Remis en vente');
  t = await main(); ok('Remis en vente → à réexaminer aujourd’hui (20/03/2027)', /Prochaine : 20\/03\/2027|À revérifier : 20\/03\/2027/.test(t), (t.match(/(Prochaine|À revérifier) : \S+/) || [''])[0]);

  // 6. Nouvelle relance manuelle (appel), puis une vérification : la relance n'est pas écrasée
  await p.click('role=button[name="Reporter"]'); await w(400); await p.click('role=dialog >> role=button[name="7 j"]'); await w(900);
  t = await main(); const manuelle = (t.match(/Prochaine action(.{0,40}?)Dernier/) || [, ''])[1];
  await au(84);
  await p.click('text=Ouvrir et vérifier'); await w(500); await p.click('role=dialog >> role=button[name="Toujours en vente"]'); await w(300);
  t = await p.textContent('role=dialog'); ok('Vérification : la relance programmée à la main est signalée comme conservée', /est conservée/.test(t));
  await p.click('role=dialog >> text=Enregistrer la vérification'); await w(900);
  t = await main(); const apres = (t.match(/Prochaine action(.{0,40}?)Dernier/) || [, ''])[1];
  ok('…et elle n’est pas écrasée', manuelle && manuelle === apres, `${manuelle} → ${apres}`);

  // 7. Historique daté et un seul dossier
  await p.click('text=Historique de l’annonce'); await w(300);
  t = await main();
  ok('Historique de l’annonce : 5 vérifications datées + 1re observation', /Historique de l’annonce \(6\)/.test(t) && /27\/01\/2027Toujours en vente/.test(t) && /13\/03\/2027Annonce retirée/.test(t));
  await p.goto(URL + '/mandats'); await w(1500);
  await p.fill('input[type="search"], input[placeholder^="Adresse"]', 'Essais'); await w(700);
  const n = await p.locator('main a[href^="/pistes/"]').count();
  ok('Un seul dossier pour la maison malgré prix, retrait et remise en vente', n === 1, `${n} dossier(s)`);
  await p.fill('input[placeholder^="Adresse"]', ''); await p.click('role=button[name="Prix baissé"]'); await w(500);
  t = await main(); ok('Mandats : filtre « Prix baissé » retrouve la maison', /Rue des Essais 21/.test(t));
  ok('Liste : indicateur discret de baisse de prix', /Prix -8 %|Prix −8 %/.test(t));
  await p.click('role=button[name="Prix baissé"]'); await p.click('role=button[name="Plus d’un an"]'); await w(500);
  t = await main(); ok('Mandats : filtre « Plus d’un an » (annonce de notaire fictive)', /Rue Puissant 5/.test(t) && !/Rue des Essais/.test(t));

  // 8. Vendu confirmé → proposition de clôture, rien d'automatique
  await p.goto(url); await w(1500);
  await verifier('Vendu confirmé');
  t = await p.textContent('role=dialog'); ok('Vendu confirmé → proposition de clôturer', /Veux-tu clôturer ce dossier/.test(t));
  await p.click('role=dialog >> text=Garder le dossier ouvert'); await w(600);
  t = await main(); ok('…sans clôture automatique', !/Dossier clôturé/.test(t));
  await p.reload(); await w(1500); t = await main();
  ok('Données conservées après actualisation', /Agence Fictive/.test(t) && /−20\s000 €/.test(t));
  ok('Aucune erreur JavaScript', errs.length === 0, errs.join(' | '));

  // Ordinateur : 5 menus + « Plus » repliable
  const d = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-BE' });
  const q = await d.newPage(); await q.goto(URL + '/'); await w(2000);
  const avant = await q.locator('aside >> text=Contacts').count();
  await q.click('aside >> role=button[name="Plus"]'); await w(300);
  const apresOuv = await q.locator('aside >> text=Contacts').count();
  ok('Ordinateur : « Plus » fermé par défaut, s’ouvre et montre les autres fonctions', avant === 0 && apresOuv === 1);
  await q.reload(); await w(1500);
  ok('…et le choix est mémorisé', (await q.locator('aside >> text=Contacts').count()) === 1);

  console.log(`${res.filter(r => r.ok).length}/${res.length} vérifications réussies`);
  require('fs').writeFileSync('/tmp/e2e6.json', JSON.stringify(res, null, 1));
  await b.close();
})();
