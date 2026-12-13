// Crée ou modifie l'unique compte privé (aucune inscription publique n'existe).
// Usage interactif : npm run setup
// Non interactif   : MPM_USER=moi MPM_PASSWORD='…' npm run setup
import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { setAccount } from '../server/auth.js';
import { loadDemo, hasDemo } from '../server/demo-data.js';
import { db } from '../server/db.js';

let user = process.env.MPM_USER, pass = process.env.MPM_PASSWORD, demo = process.env.MPM_DEMO;
if (!user || !pass) {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  user = (await rl.question('Identifiant : ')).trim();
  pass = await rl.question('Mot de passe (12 caractères minimum) : ');
  if (demo === undefined && !db.prepare('SELECT 1 FROM transactions LIMIT 1').get()) {
    demo = (await rl.question('Charger les données de démonstration fictives ? (o/n) ')).trim().toLowerCase().startsWith('o') ? '1' : '0';
  }
  rl.close();
}
if (!user || user.length < 3) { console.error('Identifiant trop court (3 caractères minimum).'); process.exit(1); }
if (!pass || pass.length < 12) { console.error('Mot de passe trop court (12 caractères minimum).'); process.exit(1); }
setAccount(user, pass);
console.log(`Compte « ${user} » enregistré. Tous les appareils connectés ont été déconnectés.`);
if (demo === '1' && !hasDemo()) console.log(`${loadDemo()} transactions fictives chargées.`);
