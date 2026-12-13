// Vérifie que MyPinMap s'installe comme application et se comporte correctement sans réseau.
//   MPM_URL=https://….netlify.app MPM_USER=e-mail MPM_PASSWORD=… npm run test:application
// En local (http://localhost:8080), le navigateur traite localhost comme une adresse sécurisée.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.MPM_URL || 'http://localhost:8080';
const USER = process.env.MPM_USER, PASS = process.env.MPM_PASSWORD;
if (!USER || !PASS) { console.error('Définissez MPM_USER et MPM_PASSWORD.'); process.exit(1); }
const SHOTS = new URL('./screenshots/', import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const results = [];
async function step(name, fn) {
  try { await fn(); results.push([name, 'OK']); console.log(`• ${name} … OK`); }
  catch (e) { results.push([name, 'ÉCHEC']); console.log(`• ${name} … ÉCHEC\n   ${e.message.split('\n').join('\n   ')}`); }
}
async function open(kind) {
  const ctx = await browser.newContext(kind === 'mobile' ? { ...devices['iPhone 13'] } : { viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.fill('input[name=email]', USER);
  await page.fill('input[name=password]', PASS);
  await page.click('button[type=submit]');
  await page.waitForSelector('#results-list .ref', { state: 'attached', timeout: 20000 });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForSelector('#results-list .ref', { state: 'attached', timeout: 20000 });
  return { ctx, page };
}

await step('Installable : manifeste, icônes, service worker, fenêtre propre', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  const cdp = await ctx.newCDPSession(page); // session d'inspection à part : elle perturbe le mode hors ligne simulé
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  assert.deepEqual(installabilityErrors, [], 'Chrome / Edge proposent l’installation');
  const man = await (await page.request.get(`${BASE}/manifest.webmanifest`)).json();
  assert.equal(man.name, 'MyPinMap');
  assert.equal(man.display, 'standalone', 'ouverture dans sa propre fenêtre');
  assert.ok(man.icons.some((i) => i.sizes === '512x512') && man.icons.some((i) => i.purpose === 'maskable'));
  assert.equal(await page.getAttribute('link[rel=apple-touch-icon]', 'href'), '/icons/apple-touch-icon.png', 'icône iPhone');
  assert.equal(await page.getAttribute('meta[name=apple-mobile-web-app-capable]', 'content'), 'yes', 'iPhone : plein écran depuis l’icône');
  await ctx.close();
});

await step('Coupure du réseau en cours d’utilisation : les biens déjà affichés restent consultables', async () => {
  const { ctx, page } = await open('desktop');
  const n = await page.locator('#results-list .ref').count();
  await ctx.setOffline(true);
  await page.waitForSelector('#offline-banner:not([hidden])');
  assert.equal(await page.locator('#results-list .ref').count(), n);
  await page.locator('#results-list .ref').first().click();
  await page.waitForSelector('#sheet:not([hidden]) .detail-price');
  await page.waitForSelector('#detail-extra:has-text("hors connexion")', { timeout: 5000 });
  await page.screenshot({ path: SHOTS + 'app-coupure.png' });
  await ctx.setOffline(false);
  await page.waitForSelector('#offline-banner', { state: 'hidden', timeout: 10000 });
  await ctx.close();
});

await step('iPhone : ouverture depuis l’icône sans réseau, puis retour du réseau', async () => {
  const { ctx, page } = await open('mobile');
  await ctx.setOffline(true);
  // session expirée pendant la nuit : l'application s'ouvre quand même, sans écran de connexion
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('mpm-auth')); s.expires_at = Math.floor(Date.now() / 1000) - 3600; localStorage.setItem('mpm-auth', JSON.stringify(s)); });
  const t0 = Date.now();
  await page.reload();
  await page.waitForSelector('#offline-banner:not([hidden])', { timeout: 5000 });
  assert.ok(Date.now() - t0 < 5000, 'message immédiat');
  assert.ok(await page.isHidden('#login'), 'pas d’écran de connexion');
  assert.equal((await page.textContent('#results-count')).trim(), 'Hors connexion');
  await page.screenshot({ path: SHOTS + 'app-iphone-hors-ligne.png' });
  await ctx.setOffline(false);
  await page.waitForSelector('#results-list .ref', { state: 'attached', timeout: 15000 });
  assert.ok(await page.isHidden('#offline-banner'));
  await page.click('#settings-btn');
  await page.waitForSelector('#install-zone:has-text("Sur l’écran d’accueil")');
  await ctx.close();
});

await browser.close();
console.log('\nRésumé :');
for (const [n, r] of results) console.log(`  ${r === 'OK' ? '✔' : '✘'} ${n}`);
process.exit(results.every(([, r]) => r === 'OK') ? 0 : 1);
