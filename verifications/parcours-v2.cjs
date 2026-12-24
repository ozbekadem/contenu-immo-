// Lancement : npx vite --port 5173, puis node verifications/parcours-v2.cjs (Playwright requis)
// Parcours complets avec données fictives (version de test locale, rien n'est envoyé)
const { chromium } = require('playwright');
const URL='http://localhost:5173';
const res=[]; const ok=(nom,cond,detail='')=>{res.push({nom,ok:!!cond,detail});console.log((cond?'OK  ':'ÉCHEC ')+nom+(detail?' — '+detail:''))};
const w=ms=>new Promise(r=>setTimeout(r,ms));
const DAY=86400000;
(async()=>{
  const b=await chromium.launch();
  const T0=new Date('2026-12-28T10:00:00+01:00');
  // Contexte A : GPS disponible
  const ctx=await b.newContext({viewport:{width:390,height:844},locale:'fr-BE',geolocation:{latitude:50.4205,longitude:4.4401},permissions:['geolocation']});
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.clock.install({time:T0});
  await p.goto(URL+'/');await w(2500);
  // 1. Maison à acheter (photo + GPS seulement)
  let t=Date.now();
  await p.click('a[aria-label="Ajouter une maison"] >> nth=-1');await p.click('text=Maison à acheter');
  const [fc]=await Promise.all([p.waitForEvent('filechooser'),p.click('text=Prendre une photo')]);await fc.setFiles(require('path').join(__dirname,'maison-fictive.jpg'));
  await p.waitForSelector('button:has-text("Enregistrer"):not([disabled])');await p.click('button:has-text("Enregistrer") >> nth=-1');
  await p.waitForURL(/\/pistes\//);const dureeAchat=(Date.now()-t)/1000;
  ok('Achat : enregistré avec une photo et le GPS, sans rien d’autre',true,`${dureeAchat.toFixed(1)} s pour le script (4 appuis)`);
  const urlAchat=p.url();await w(1500);
  let txt=await p.textContent('main');
  ok('Achat : première action « Rechercher le propriétaire » à 3 jours',/Rechercher le propriétaire · 31\/12\/2026/.test(txt),(txt.match(/PROCHAINE ACTION.{0,60}|Prochaine action.{0,60}/i)||[''])[0]);
  // 2. Doublon : même position GPS
  await p.goto(URL+'/reperer?objectif=mandat');await w(2500);
  txt=await p.textContent('main');
  ok('Doublon : même endroit signalé à l’ajout suivant',/peut-être déjà enregistrée/.test(txt));
  // 3. Mandat avec téléphone, sans GPS utilisé : relié au doublon ? non, nouveau dossier avec numéro
  await p.click('text=Plus de détails');await p.fill('input[aria-label="Téléphone"]','0477 11 22 33');await p.fill('input[aria-label="Nom du propriétaire"]','Propriétaire Test');
  await p.fill('input[aria-label="Rue"]','Rue du Test');await p.fill('input[aria-label="Numéro"]','12');await p.fill('input[aria-label="Code postal"]','6000');
  await p.click('button:has-text("Enregistrer") >> nth=-1');await p.waitForURL(/\/pistes\//);await w(800);
  const urlMandat=p.url();txt=await p.textContent('main');
  ok('Mandat : numéro connu → « Appeler » aujourd’hui',/Appeler · Aujourd'hui/.test(txt));
  ok('Adresse corrigée à la main conservée',/Rue du Test 12/.test(txt));
  // 4. Doublon de numéro
  await p.goto(URL+'/reperer?objectif=mandat');await w(1500);await p.click('text=Plus de détails');await p.fill('input[aria-label="Téléphone"]','0477112233');await w(900);
  txt=await p.textContent('main');ok('Doublon : même numéro reconnu',/Numéro déjà connu/.test(txt)&&/Propriétaire Test/.test(txt));
  // 5. Résultat « Pas de réponse » → 3 jours, compteur de tentatives
  await p.goto(urlMandat);await w(1500);await p.click('text=C’est fait');await w(800);
  await p.click('role=radio[name="Pas de réponse"]');await w(400);
  const aucune=await p.locator('text=Aucune').count();ok('« Aucune » relance impossible sur un dossier actif',aucune===0);
  await p.click('role=button[name="Enregistrer"]');await w(1200);txt=await p.textContent('main');
  ok('Pas de réponse → relance à 3 jours (31/12/2026)',/Appeler · 31\/12\/2026/.test(txt),(txt.match(/Appeler · \S+/)||[''])[0]);
  ok('Tentatives et date du dernier échange affichées',/1 tentative sans réponse/.test(txt)&&/Dernier échange/.test(txt));
  // 6. Persistance après actualisation
  await p.reload();await w(2000);txt=await p.textContent('main');ok('Données conservées après actualisation',/Appeler · 31\/12\/2026/.test(txt)&&/Rue du Test 12/.test(txt));
  // 7. Échéance dépassée : on avance de 5 jours
  await p.clock.setSystemTime(new Date(T0.getTime()+5*DAY));await p.goto(URL+'/');await w(2500);txt=await p.textContent('main');
  ok('Échéance dépassée : le dossier reste dans « En retard »',/EN RETARD|En retard/.test(txt)&&/Rue du Test 12/.test(txt)&&/retard 2 j · 31\/12\/2026/.test(txt),(txt.match(/retard \d+ j · [\d/]+/g)||[]).join(', '));
  // 8. Reporter depuis l'accueil, historique gardé
  const ligne=p.locator('li',{hasText:'Rue du Test 12'}).first();await ligne.locator('button[aria-label^="Reporter"]').click();await w(600);
  await p.click('button:has-text("7 j")');await w(1200);
  await p.goto(urlMandat);await w(1500);txt=await p.textContent('main');
  ok('Reporter depuis l’accueil : nouvelle date et trace dans l’historique',/Appeler · 09\/01\/2027/.test(txt)&&/Relance reportée au 09\/01\/2027/.test(txt));
  // 9. Clôture puis réouverture
  await p.click('text=Clôturer le dossier');await w(500);await p.click('role=button[name="Vendu à un tiers"]');await w(1000);txt=await p.textContent('main');
  ok('Clôture motivée « Vendu à un tiers »',/Clôturé : Vendu à un tiers/.test(txt));
  await p.goto(URL+'/mandats');await w(1500);txt=await p.textContent('main');ok('Dossier clôturé sorti des dossiers en cours',!/Rue du Test 12/.test(txt));
  await p.click('text=Archives');await w(800);txt=await p.textContent('main');ok('…et visible dans « Archives »',/Rue du Test 12/.test(txt));
  await p.goto(urlMandat);await w(1200);await p.click('role=button[name="Rouvrir"]');await w(1200);txt=await p.textContent('main');
  ok('Réouverture : nouvelle action et échéance (demain)',/Appeler · Demain/.test(txt));
  // 10. Ne plus contacter
  await p.click('text=Clôturer le dossier');await w(500);await p.click('role=button[name="Ne plus contacter"]');await w(1000);txt=await p.textContent('main');
  ok('« Ne plus contacter » : appels bloqués',/appels et messages sont bloqués/.test(txt)&&await p.locator('button:has-text("Appeler")').first().isDisabled());
  await p.goto(URL+'/reperer?objectif=mandat');await w(1500);await p.click('text=Plus de détails');await p.fill('input[aria-label="Téléphone"]','0477 11 22 33');await w(900);
  txt=await p.textContent('main');ok('« Ne plus contacter » signalé si le numéro revient',/Ne plus contacter/.test(txt));
  // 11. Parcours achat : visite, offre refusée → 1 mois
  await p.goto(urlAchat);await w(1500);await p.click('text=C’est fait');await w(800);
  await p.click('text=Autres résultats');await p.click('role=radio[name="Offre refusée"]');await w(400);await p.click('role=button[name="Enregistrer"]');await w(1200);txt=await p.textContent('main');
  ok('Achat : offre refusée → « Relancer une offre » dans 1 mois',/Relancer une offre · 02\/02\/2027/.test(txt),(txt.match(/Relancer une offre · \S+/)||[''])[0]);
  await p.click('text=Clôturer le dossier');await w(500);await p.click('role=button[name="Maison achetée"]');await w(1000);txt=await p.textContent('main');
  ok('Achat : clôture « Maison achetée »',/Clôturé : Maison achetée/.test(txt));
  ok('Aucune erreur JavaScript',errs.length===0,errs.join(' | '));
  await ctx.close();
  // Contexte B : GPS refusé
  const ctx2=await b.newContext({viewport:{width:390,height:844},locale:'fr-BE',permissions:[]});
  const q=await ctx2.newPage();await q.goto(URL+'/reperer?objectif=achat');await w(2500);
  txt=await q.textContent('main');ok('GPS indisponible : message clair',/Pas de GPS \?/.test(txt),(txt.match(/Position introuvable|refus\S*/)||[''])[0]);
  await q.click('button:has-text("Enregistrer") >> nth=-1');await q.waitForURL(/\/pistes\//,{timeout:8000}).catch(()=>{});
  ok('GPS indisponible : la maison est enregistrée quand même',/\/pistes\//.test(q.url()));
  await ctx2.close();await b.close();
  
  console.log(`${res.filter(r=>r.ok).length}/${res.length} vérifications réussies`);
})().catch(e=>{console.log('ERREUR',e.message.split('\n')[0]);process.exit(1)});
