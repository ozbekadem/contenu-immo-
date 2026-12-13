import { loadDemo, removeDemo, hasDemo } from '../server/demo-data.js';
const cmd = process.argv[2];
if (cmd === 'load') {
  if (hasDemo()) console.log('Les données de démonstration sont déjà présentes.');
  else console.log(`${loadDemo()} transactions fictives ajoutées (marquées « Démo – fictif »).`);
} else if (cmd === 'remove') {
  console.log(`${removeDemo()} transactions fictives retirées. Vos propres données ne sont pas touchées.`);
} else {
  console.log('Usage : npm run demo:load | npm run demo:remove');
}
