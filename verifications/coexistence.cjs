// Une relance téléphonique et une vérification d'annonce coexistent sur un même dossier (données fictives).
// Lancement : npx vite --port 5173, puis node verifications/coexistence.cjs
const { chromium } = require('playwright');
const URL = 'http://localhost:5173';
const res = []; const ok = (nom, cond, detail = '') => { res.push({ nom, ok: !!cond }); console.log((cond ? 'OK  ' : 'ÉCHEC ') + nom + (detail ? ' — ' + detail : '')) };
const w = ms => new Promise(r => setTimeout(r, ms));
const DAY = 86400000;
(async () => {
  const b = await chromium.launch();
  const T0 = new Date('2026-12-28T10:00:00+01:00');
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-BE' });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  ctx.on('page', np => { if (np !== p) np.close().catch(() => {}) });
  await p.clock.install({ time: T0 });
  await p.goto(URL + '/reperer?objectif=mandat'); await w(2000);
  await p.click('text=Plus de détails');
  await p.fill('input[aria-label="Téléphone"]', '0471 22 33 44');
  await p.fill('input[aria-label="Rue"]', 'Rue du Double Suivi'); await p.fill('input[aria-label="Numéro"]', '3'); await p.fill('input[aria-label="Code postal"]', '6000');
  await p.fill('input[aria-label="Lien de l’annonce"]', 'https://www.immoweb.be/fr/annonce/maison/a-vendre/charleroi/6000/88888888');
  await p.click('button:has-text("Enregistrer") >> nth=-1'); await p.waitForURL(/\/pistes\//); await w(1000);
  const url = p.url();
  // Appel programmé à la main dans 1 mois
  await p.click('role=button[name="Reporter"]'); await w(400); await p.click('role=dialog >> role=button[name="1 mois"]'); await w(900);
  // Vérification : annonce retirée → vérifier dans 7 jours, l'appel est gardé
  await p.click('text=Ouvrir et vérifier'); await w(500); await p.click('role=dialog >> role=button[name="Annonce retirée"]'); await w(300);
  await p.click('role=dialog >> text=Enregistrer la vérification'); await w(900);
  let t = await p.textContent('main');
  ok('Fiche : l’appel du 28/01/2027 reste la prochaine action', /Appeler · 28\/01\/2027/.test(t), (t.match(/Appeler · \S+/) || [''])[0]);
  ok('Fiche : vérification de l’annonce prévue à part le 04/01/2027', /Prochaine : 04\/01\/2027/.test(t));
  // 7 jours plus tard : l'accueil montre la vérification aujourd'hui, l'appel reste à venir
  await p.clock.setSystemTime(new Date(T0.getTime() + 7 * DAY)); await p.goto(URL + '/'); await w(2500);
  const jour = await p.textContent('#jour').catch(() => '');
  ok('Accueil : « Vérifier l’annonce · aujourd’hui » pour la maison', /Rue du Double Suivi 3[\s\S]*Vérifier l’annonce · aujourd'hui/.test(jour));
  await p.click('text=Prochaines relances'); await w(400);
  const proch = await p.textContent('#prochaines').catch(() => '');
  ok('Accueil : l’appel du 28/01/2027 reste dans « Prochaines relances »', /Rue du Double Suivi 3[\s\S]*Appeler · 28\/01\/2027/.test(proch));
  // « Fait » sur la vérification ouvre directement la feuille de vérification
  await p.click('#jour li:has-text("Rue du Double Suivi") button[aria-label^="C’est fait"]'); await w(1500);
  ok('« Fait » ouvre la vérification de l’annonce sur la fiche', await p.locator('role=dialog[name="Vérification de l’annonce"]').count() === 1);
  await p.click('role=dialog >> role=button[name="Toujours en vente"]'); await w(300);
  await p.click('role=dialog >> text=Enregistrer la vérification'); await w(900);
  t = await p.textContent('main');
  ok('Après vérification : l’appel du 28/01/2027 n’a pas bougé', /Appeler · 28\/01\/2027/.test(t));
  // L'appel fait (pas de réponse) ne touche pas à la vérification
  await p.clock.setSystemTime(new Date('2027-01-28T10:00:00+01:00')); await p.goto(url); await w(1500);
  const avant = (await p.textContent('#suivi-annonce')).match(/Prochaine : (\S+)/)?.[1];
  await p.click('text=C’est fait'); await w(800); await p.click('role=radio[name="Pas de réponse"]'); await w(400);
  await p.click('role=button[name="Enregistrer"]'); await w(1200);
  const apres = (await p.textContent('#suivi-annonce')).match(/Prochaine : (\S+)/)?.[1];
  ok('Appel noté « Pas de réponse » : la date de vérification de l’annonce ne change pas', avant && avant === apres, `${avant} → ${apres}`);
  ok('Aucune erreur JavaScript', errs.length === 0, errs.join(' | '));
  console.log(`${res.filter(r => r.ok).length}/${res.length} vérifications réussies`);
  await b.close();
})();
