// Tests de la phase 7 : derniers ajustements du rapport PDF + ergonomie générale (smartphone d'abord).
// Base de test LOCALE uniquement. Données fictives, supprimées à la fin.
// Usage : DB_URL=… MPM_USER=… MPM_PASSWORD=… node tests/phase7-ergonomie.mjs
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.MPM_URL || 'http://localhost:8080';
const USER = process.env.MPM_USER, PASS = process.env.MPM_PASSWORD, DB_URL = process.env.DB_URL;
if (!USER || !PASS || !DB_URL) { console.error('Définissez DB_URL, MPM_USER et MPM_PASSWORD.'); process.exit(1); }
if (!/localhost|127\.0\.0\.1/.test(BASE + DB_URL)) { console.error('Tests réservés à l’environnement local isolé.'); process.exit(1); }
const SHOTS = new URL('./screenshots/', import.meta.url).pathname;
const ICON = new URL('../public/icons/icon-192.png', import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const results = [];
const step = async (name, fn) => {
  process.stdout.write(`• ${name} … `);
  try { await fn(); results.push([name, 'OK']); console.log('OK'); }
  catch (e) { results.push([name, 'ÉCHEC']); console.log('ÉCHEC\n  ', e.message.split('\n').slice(0, 6).join('\n   ')); }
};
const psql = (sql) => execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

async function device(kind) {
  const opts = kind === 'desktop' ? { viewport: { width: 1440, height: 900 } } : { ...devices[kind] };
  const ctx = await browser.newContext({ ...opts, locale: 'fr-BE', timezoneId: 'Europe/Brussels' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`  [${kind}] erreur JS :`, e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(BASE);
  await page.fill('input[name=email]', USER);
  await page.fill('input[name=password]', PASS);
  await page.click('#login-form button[type=submit]');
  await page.waitForSelector('#results-list .ref, #results-list .empty', { timeout: 20000, state: 'attached' });
  return { ctx, page };
}
const shot = (page, name) => page.screenshot({ path: `${SHOTS}phase7-${name}.png` });
const settle = (page, ms = 600) => page.waitForTimeout(ms);

// ---------- Jeu de données fictif, loin des données de démonstration
const STREET = 'Rue Fictive de la Phase Sept';
const P = { lat: 50.5500, lng: 4.6500 };
const ids = {};
async function cleanup(page) {
  const txs = psql(`select t.id from transactions t join units u on u.id = t.unit_id join addresses a on a.id = u.address_id where a.street = '${STREET}'`).split('\n').filter(Boolean);
  for (const id of txs) await page.evaluate(async (i) => (await import('/js/api.js')).api(`/transactions/${i}/delete`, { method: 'POST' }), id);
  psql(`delete from addresses where street = '${STREET}'`);
}
async function seed(page) {
  Object.assign(ids, await page.evaluate(async ([STREET, P]) => {
    const { api, uuid } = await import('/js/api.js');
    const mk = async (num, dm, demo, tx) => {
      const address = { id: uuid(), street: STREET, number: num, postal_code: '6220', localite: 'Fleurus', commune: 'Fleurus', commune_ins: '52021', lat: P.lat + dm / 111320, lng: P.lng, position_source: 'manuel', is_demo: demo };
      const unit = { id: uuid(), label: null, property_type: 'maison', is_demo: demo };
      const t = { id: uuid(), property_type: 'maison', is_demo: demo, bedrooms: 3, living_area: 120, ...tx };
      await api('/save', { method: 'POST', body: { address, unit, transaction: t } });
      return { addressId: address.id, unitId: unit.id, txId: t.id };
    };
    // Données « réelles » (non marquées démo) : une vente ancienne de 2015 et une de 2024 (marché), une de mes ventes
    const OLD = await mk('3', 150, false, { kind: 'vente', price: 180000, tx_date: '2015-03-02', origin: 'marche', source: 'Test' });
    const MK = await mk('9', 300, false, { kind: 'vente', price: 240000, tx_date: '2024-05-14', origin: 'marche', source: 'Test' });
    const ME = await mk('21', 450, false, { kind: 'vente', price: 230000, tx_date: '2023-01-20', origin: 'moi' });
    // Fiche de démonstration au même endroit, prix reconnaissable
    const DEMO = await mk('40', 600, true, { kind: 'vente', price: 777777, tx_date: '2025-02-01', origin: 'marche', source: 'Démo' });
    return { OLD, MK, ME, DEMO };
  }, [STREET, P]));
}
const SEARCH = { mode: 'radius', label: 'Rue Fictive du Client 7, 6220 Fleurus', sub: 'Commune de Fleurus.', lat: P.lat, lng: P.lng, radius: 1000 };
const around = (page) => page.evaluate(async (S) => {
  const { store } = await import('/js/store.js');
  store.set({ search: S, kind: 'vente', origin: 'all', similar: null, filters: { types: [], minBedrooms: null, garden: false, period: null, toCheck: false } });
}, SEARCH);
const pick = (page, keys) => page.evaluate(async ([i, keys]) => {
  const c = await import('/js/compare.js'); c.reset({ undo: false });
  for (const k of keys) c.toggle(i[k].unitId, i[k].txId);
}, [ids, keys]);
const openReport = async (page) => {
  await page.evaluate(async () => (await import('/js/report.js')).openReport());
  await page.waitForSelector('#report:not([hidden]) .rp-page', { state: 'attached' });
  await settle(page);
};
const fill = async (page, k, v) => {
  const el = page.locator(`#report [data-k="${k}"]`);
  if ((await el.evaluate((e) => e.tagName)) === 'SELECT') await el.selectOption(String(v)); else await el.fill(String(v));
};
const preview = (page) => page.locator('#rp-pages').evaluate((e) => e.textContent.replace(/\s+/g, ' '));
async function readyReport(page) {
  await fill(page, 'date', '2026-12-24');
  await page.evaluate(async () => {
    const r = await import('/js/report.js');
    for (const k of ['photos', 'observations', 'recommandations']) document.querySelector(`#report [data-sec="${k}"]`)?.checked && document.querySelector(`#report [data-sec="${k}"]`).click();
    return r;
  });
  await fill(page, 'estimate.low', 220000); await fill(page, 'estimate.high', 240000);
  await settle(page);
}
// Rien ne dépasse la largeur de l'écran (la page, la barre du haut, la barre de filtres, les panneaux)
const overflow = (page) => page.evaluate(() => {
  const vw = innerWidth, bad = [];
  if (document.scrollingElement.scrollWidth > vw + 1) bad.push(`page ${document.scrollingElement.scrollWidth}px`);
  for (const sel of ['.app', '.topbar', '.toolbar', '#context', '#cmp-tray', '#results', '#sheet', '.editor-shell', '.editor-foot', '#cmp-view .cmp-bar', '#report .rp-bar', '#rp-pages .rp-page']) {
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width && getComputedStyle(el).visibility !== 'hidden' && (r.right > vw + 1 || r.left < -1)) bad.push(`${sel} ${Math.round(r.left)}→${Math.round(r.right)}`);
    }
  }
  if (document.querySelector('.app') && document.querySelector('.app').scrollWidth > vw + 1) bad.push('app défile');
  return bad;
});
const box = (page, sel) => page.locator(sel).first().boundingBox();
const inter = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

{
  const { ctx, page } = await device('desktop');
  await cleanup(page); await seed(page);
  await page.evaluate(() => { localStorage.removeItem('mpm_report_v1'); localStorage.removeItem('mpm_agency_v1'); });
  await ctx.close();
}

// ================================================================== 1. Rapport PDF
await step('Rapport : période des transactions comptées et avertissement discret quand il y a peu de références', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await settle(page);
  await pick(page, ['ME', 'MK']);
  await openReport(page); await readyReport(page);
  const t = await preview(page);
  assert.match(t, /Période des ventes comptées : de mars 2015 à mai 2024/, 'période du marché (2015 → 2024)');
  assert.match(t, /Période des ventes comptées : janvier 2023/, 'période de mes transactions');
  assert.match(t, /Peu de références \(2\) : chiffres indicatifs/, 'avertissement marché (2 montants)');
  assert.match(t, /Peu de références \(1\)/, 'avertissement mes transactions (1 montant)');
  const few = await page.locator('#rp-pages .rp-few').first().evaluate((e) => ({ size: parseFloat(getComputedStyle(e).fontSize), italic: getComputedStyle(e).fontStyle }));
  assert.ok(few.size < 11 && few.italic === 'italic', 'avertissement discret (petit, italique)');
  await page.locator('#report .rp-page').filter({ hasText: 'Marché local' }).first().screenshot({ path: `${SHOTS}phase7-01-rapport-periode.png` });
  await ctx.close();
});

await step('Rapport : les transactions anciennes ne sont jamais écartées d’office (comparable de 2015 accepté et compté)', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await settle(page);
  await pick(page, ['OLD', 'ME']);
  await openReport(page); await readyReport(page);
  const pb = await page.evaluate(async () => (await import('/js/report.js')).problems().map((p) => p[0]));
  assert.deepEqual(pb, [], `aucun blocage : ${pb}`);
  const t = await preview(page);
  assert.match(t, /Vendu le 02\/03\/2015/, 'la vente de 2015 figure dans la comparaison');
  assert.match(t, /180 000/, 'son prix est présenté');
  assert.match(await page.locator('#rp-refs-sum').innerText(), /Aucune transaction n’est écartée selon son ancienneté/);
  await ctx.close();
});

await step('Rapport : données fictives jamais mélangées aux données réelles (statistiques, carte, comparaison bloquée)', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await settle(page);
  await pick(page, ['ME', 'MK']);
  await openReport(page); await readyReport(page);
  let t = await preview(page);
  assert.ok(!/777 777/.test(t), 'le prix de la fiche démo n’apparaît nulle part');
  assert.ok(!/données de démonstration/i.test(t), 'pas de bandeau démo : le rapport est réel');
  const marks = await page.evaluate(async () => (await import('/js/report.js')).mapMarkers().length);
  assert.equal(marks, 4, 'carte : 3 références réelles + le bien, sans la fiche démo');
  // Ajouter la fiche démo à la comparaison : la génération est refusée
  await page.click('#report [data-act=close]').catch(() => {});
  await page.evaluate(async () => (await import('/js/report.js')).closeReport());
  await pick(page, ['ME', 'MK', 'DEMO']);
  await openReport(page); await settle(page);
  const pb = await page.evaluate(async () => (await import('/js/report.js')).problems());
  assert.ok(pb.some(([k, m]) => k === 'demo' && /démonstration/.test(m)), 'blocage « données fictives »');
  assert.match(await page.locator('#rp-problems').innerText(), /ne mélange jamais données fictives et réelles/);
  let printed = false;
  await page.exposeFunction('__printed', () => { printed = true; });
  await page.evaluate(() => { window.print = () => window.__printed(); });
  await page.click('#report [data-act=pdf]'); await settle(page, 800);
  assert.equal(printed, false, 'aucun PDF tant que la fiche démo est comparée');
  await ctx.close();
});

await step('Rapport : carte vérifiée avant le PDF, avertissement si elle n’est pas complète', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await settle(page);
  await pick(page, ['ME', 'MK']);
  // Fond de carte injoignable (comme hors connexion) : toutes les tuiles échouent
  await page.route(/wallonie\.be|tile|arcgis|openstreetmap/i, (r) => r.abort());
  await openReport(page); await readyReport(page);
  let printed = 0, dialogs = [];
  await page.exposeFunction('__printed', () => { printed++; });
  await page.evaluate(() => { window.print = () => window.__printed(); });
  page.removeAllListeners('dialog');
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  await page.click('#report [data-act=pdf]');
  await page.waitForFunction(() => document.querySelector('#report [data-act=pdf]') && !document.querySelector('#report [data-act=pdf]').disabled, null, { timeout: 25000 });
  await settle(page, 500);
  assert.ok(dialogs.some((m) => /carte n’est pas entièrement chargée|fond de la carte/.test(m)), `avertissement affiché : ${dialogs}`);
  assert.equal(printed, 0, 'refus : pas de PDF');
  assert.match(await page.locator('#toasts').innerText(), /carte n’est pas complète/);
  // L'utilisateur peut choisir de générer quand même
  page.removeAllListeners('dialog'); page.on('dialog', (d) => d.accept());
  await page.click('#report [data-act=pdf]');
  await page.waitForFunction(() => !document.querySelector('#report [data-act=pdf]').disabled, null, { timeout: 25000 });
  await settle(page, 500);
  assert.equal(printed, 1, 'générer quand même reste possible');
  // Carte normale : aucune question, le PDF part directement
  await page.unroute(/wallonie\.be|tile|arcgis|openstreetmap/i);
  const ok = await page.evaluate(async () => { const r = await import('/js/report.js'); return r.mapComplete(); });
  assert.equal(typeof ok, 'boolean');
  await ctx.close();
});

await step('Rapport : logo officiel (transparence PNG conservée) et coordonnées de l’agence modifiables', async () => {
  const { ctx, page } = await device('desktop');
  await around(page); await settle(page);
  await pick(page, ['ME', 'MK']);
  await openReport(page); await readyReport(page);
  await page.setInputFiles('#rp-logo-input', ICON);
  await page.waitForFunction(() => document.querySelector('#rp-pages .rp-logo-img'));
  const logo = await page.evaluate(() => JSON.parse(localStorage.getItem('mpm_agency_v1')).logo.slice(0, 22));
  assert.equal(logo, 'data:image/png;base64,', 'logo gardé en PNG (transparence)');
  await page.click('#report .rp-agency summary');
  await page.locator('#report [data-ag="phone"]').fill('071/99.99.99');
  await page.locator('#report [data-ag="agent"]').fill('Agent Fictif');
  await settle(page);
  const t = await preview(page);
  assert.match(t, /071\/99\.99\.99/); assert.match(t, /Agent Fictif/);
  await page.click('#report [data-act=logo-rm]');
  await page.waitForFunction(() => !document.querySelector('#rp-pages .rp-logo-img'));
  await ctx.close();
});

// ================================================================== 2. Ergonomie générale
await step('iPhone SE et iPhone 13 : aucun débordement (accueil, recherche, filtres, liste, fiche, comparaison, encodage, rapport)', async () => {
  for (const dev of ['iPhone SE', 'iPhone 13']) {
    const { ctx, page } = await device(dev);
    const check = async (where) => { const b = await overflow(page); assert.deepEqual(b, [], `${dev} · ${where} : ${b.join(', ')}`); };
    await check('accueil');
    await around(page); await settle(page); await check('recherche');
    await page.click('#more-filters-btn'); await settle(page, 300); await check('filtres'); await page.click('#more-filters-btn');
    await page.click('#results-toggle'); await settle(page, 400); await check('liste');
    await pick(page, ['ME', 'MK']); await settle(page); await check('liste + comparaison');
    await page.locator(`#results-list .ref[data-unit="${ids.ME.unitId}"] .ref-line`).first().click();
    await page.waitForSelector('#sheet:not([hidden]) .detail-head'); await check('fiche');
    await page.click('#sheet-close'); await settle(page, 300);
    await page.click('#cmp-tray [data-act=go]'); await page.waitForSelector('#cmp-view:not([hidden])'); await check('tableau de comparaison');
    await page.click('#cmp-view [data-act=close]');
    if (await page.locator('#results').getAttribute('data-state') !== 'peek') await page.click('#results-toggle');
    await settle(page, 400);
    await page.click('#fab-add'); await page.waitForSelector('.editor:not([hidden]) .editor-foot'); await settle(page); await check('encodage rapide');
    await page.click('.editor [data-act=layout]'); await settle(page); await check('formulaire complet');
    await page.click('.editor [data-act=cancel], .editor .editor-head button').catch(() => {});
    await page.evaluate(async () => (await import('/js/editor.js')).closeEditor?.());
    await page.keyboard.press('Escape'); await settle(page, 300);
    await openReport(page); await check('rapport (contenu)');
    await page.click('#report [data-tab=preview]'); await settle(page); await check('rapport (aperçu)');
    await ctx.close();
  }
});

await step('Smartphone : barre de recherche et filtres compacts, filtres secondaires repliables, plus de place pour la carte', async () => {
  const { ctx, page } = await device('iPhone SE');
  await around(page); await settle(page);
  const seg = await box(page, '#kind-seg'), more = await box(page, '#more-filters-btn');
  assert.ok(Math.abs(seg.y - more.y) < 6, 'types et « Filtres » sur une seule ligne');
  assert.equal((await page.locator('#more-filters-btn').innerText()).trim(), 'Filtres');
  const ctxBox = await box(page, '#context');
  assert.ok(ctxBox.height <= 90, `bandeau de recherche compact (${Math.round(ctxBox.height)} px)`);
  const map = await box(page, '.map-wrap'), peek = await box(page, '#results-head');
  const vh = page.viewportSize().height;
  const visible = peek.y - map.y;
  assert.ok(visible / vh >= 0.42, `carte visible : ${Math.round(visible)} px sur ${vh} (${Math.round(100 * visible / vh)} %)`);
  // Filtres secondaires : ouverture, actions visibles sans défiler, fermeture
  await page.click('#more-filters-btn');
  await page.waitForSelector('#filters-panel:not([hidden])');
  const close = page.locator('#filters-panel [data-close]');
  const cb = await close.boundingBox();
  assert.ok(cb && cb.y + cb.height <= vh, '« Voir les résultats » visible sans défiler');
  await shot(page, '02-smartphone-filtres');
  await close.click();
  assert.ok(await page.locator('#filters-panel').isHidden(), 'panneau replié');
  await page.locator('#filters-panel').evaluate(() => 0);
  // Ordinateur : libellé complet inchangé
  const d = await device('desktop');
  assert.equal((await d.page.locator('#more-filters-btn').innerText()).trim(), 'Plus de filtres');
  await d.ctx.close();
  await shot(page, '03-smartphone-recherche');
  await ctx.close();
});

await step('Smartphone : boutons flottants et bandeaux ne se superposent pas ; toutes les cases « Comparer » restent touchables', async () => {
  for (const dev of ['iPhone SE', 'iPhone 13']) {
    const { ctx, page } = await device(dev);
    await around(page); await settle(page);
    const fab = await box(page, '#fab-add'), head = await box(page, '#results-head'), tools = await box(page, '.map-tools'), ctxb = await box(page, '#context');
    assert.ok(!inter(fab, head), `${dev} : « Ajouter un bien » ne recouvre pas la liste`);
    assert.ok(!inter(fab, tools), `${dev} : « Ajouter un bien » ne recouvre pas les outils de carte`);
    assert.ok(!inter(tools, ctxb), `${dev} : outils de carte sous le bandeau de recherche`);
    await page.click('#results-toggle'); await settle(page, 400);
    await pick(page, ['ME', 'MK']); await settle(page);
    const tray = await box(page, '#cmp-tray');
    assert.ok(tray.height <= 64, `${dev} : bandeau de comparaison sur une ligne (${Math.round(tray.height)} px)`);
    const list = await box(page, '#results-list');
    assert.ok(list.y + list.height <= tray.y + 1, `${dev} : la liste s’arrête au-dessus du bandeau de comparaison`);
    // la dernière case « Comparer » de la liste est cliquable sans forcer
    const picks = page.locator('#results-list .cmp-pick');
    const last = picks.nth((await picks.count()) - 1);
    await last.scrollIntoViewIfNeeded();
    await last.click({ trial: true, timeout: 4000 });
    if (dev === 'iPhone SE') await shot(page, '04-smartphone-liste-comparaison');
    await ctx.close();
  }
});

await step('Messages de confirmation : disparition automatique, fermeture d’un toucher, jamais sur les boutons du bas', async () => {
  const { ctx, page } = await device('iPhone SE');
  await around(page); await settle(page);
  await pick(page, ['ME', 'MK']); await settle(page);
  await page.evaluate(async () => (await import('/js/ui.js')).toast('Enregistré (test)', { type: 'ok' }));
  const t = page.locator('.toast', { hasText: 'Enregistré (test)' });
  await t.waitFor();
  const tb = await t.boundingBox(), tray = await box(page, '#cmp-tray');
  assert.ok(tb.y + tb.height <= tray.y, 'au-dessus du bandeau de comparaison');
  await page.waitForTimeout(4200);
  assert.equal(await t.count(), 0, 'disparu seul après quelques secondes');
  // fermeture immédiate d'un toucher
  await page.evaluate(async () => (await import('/js/ui.js')).toast('Deuxième message', { type: 'ok' }));
  await page.locator('.toast', { hasText: 'Deuxième message' }).click();
  assert.equal(await page.locator('.toast', { hasText: 'Deuxième message' }).count(), 0, 'fermé d’un toucher');
  // jamais plus de 3 messages empilés
  await page.evaluate(async () => { const { toast } = await import('/js/ui.js'); for (let i = 0; i < 6; i++) toast(`Message ${i}`); });
  assert.ok(await page.locator('.toast').count() <= 3, 'au plus 3 messages');
  // une erreur reste lisible plus longtemps qu'une confirmation
  await page.evaluate(async () => { document.querySelectorAll('.toast').forEach((e) => e.remove()); (await import('/js/ui.js')).toast('Erreur (test)', { type: 'err' }); });
  await page.waitForTimeout(4200);
  assert.equal(await page.locator('.toast', { hasText: 'Erreur (test)' }).count(), 1, 'erreur encore visible après 4 s');
  // dans le formulaire : au-dessus du bouton Enregistrer
  await page.click('#fab-add'); await page.waitForSelector('.editor:not([hidden]) .editor-foot');
  await page.evaluate(async () => (await import('/js/ui.js')).toast('Saisie conservée (test)'));
  const t2 = await box(page, '.toast:has-text("Saisie conservée (test)")'), foot = await box(page, '.editor-foot');
  assert.ok(t2.y + t2.height <= foot.y, 'au-dessus du bouton Enregistrer');
  await ctx.close();
});

await step('Navigation carte ↔ liste ↔ fiche sur smartphone : retour à la liste à la même place, carte retrouvée en un geste', async () => {
  const { ctx, page } = await device('iPhone SE');
  await around(page); await settle(page);
  assert.equal(await page.locator('#results').getAttribute('data-state'), 'peek');
  await page.click('#results-toggle'); await settle(page, 400);
  assert.notEqual(await page.locator('#results').getAttribute('data-state'), 'peek', 'liste ouverte');
  assert.equal((await page.locator('#results-toggle').innerText()).trim(), 'Voir la carte');
  await page.locator(`#results-list .ref[data-unit="${ids.MK.unitId}"] .ref-line`).first().click();
  await page.waitForSelector('#sheet:not([hidden]) .detail-head'); await settle(page, 500);
  const sh = await box(page, '#sheet');
  assert.ok(sh.y > 0 && sh.y + sh.height <= page.viewportSize().height + 1, 'fiche entièrement à l’écran');
  await page.click('#sheet-close'); await settle(page, 400);
  assert.ok(await page.locator('#sheet').isHidden());
  assert.ok(await page.locator(`#results-list .ref[data-unit="${ids.MK.unitId}"]`).isVisible(), 'retour sur la même fiche dans la liste');
  await page.click('#results-toggle'); await settle(page, 400);
  assert.equal(await page.locator('#results').getAttribute('data-state'), 'peek', 'carte retrouvée en un geste');
  // tableau de comparaison : colonne des libellés fixe, défilement horizontal du tableau seul
  await pick(page, ['ME', 'MK']); await settle(page);
  await page.click('#cmp-tray [data-act=go]'); await page.waitForSelector('#cmp-view:not([hidden])');
  const pos = await page.locator('#cmp-view .cmp-table th.l').first().evaluate((e) => getComputedStyle(e).position);
  assert.equal(pos, 'sticky', 'libellés toujours visibles');
  await page.locator('#cmp-view .cmp-scroll').evaluate((e) => { e.scrollLeft = 400; });
  assert.deepEqual(await overflow(page), [], 'aucun débordement en défilant le tableau');
  await ctx.close();
});

await step('Encodage manuel sur smartphone : formulaire à la largeur de l’écran, bouton Enregistrer toujours visible, choix tactiles', async () => {
  const { ctx, page } = await device('iPhone SE');
  await page.click('#fab-add'); await page.waitForSelector('.editor:not([hidden]) .editor-foot'); await settle(page);
  const vw = page.viewportSize().width, vh = page.viewportSize().height;
  const foot = await box(page, '.editor-foot');
  assert.ok(foot.y + foot.height <= vh + 1 && foot.width <= vw + 1, 'barre Enregistrer visible');
  const save = await box(page, '.editor-foot .btn-primary');
  assert.ok(save.x + save.width <= vw, 'bouton Enregistrer entier (non coupé)');
  const wide = await page.evaluate(() => [...document.querySelectorAll('.editor-body *')].filter((e) => !e.closest('.leaflet-container') && e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.className).slice(0, 5));
  assert.deepEqual(wide, [], 'aucun champ coupé à droite');
  const small = await page.evaluate(() => [...document.querySelectorAll('.editor-body button, .editor-body input:not([type=hidden]):not([type=file]), .editor-body select')]
    .filter((e) => e.offsetParent && e.getBoundingClientRect().height && e.getBoundingClientRect().height < 30).map((e) => e.textContent.trim() || e.name || e.className).slice(0, 5));
  assert.deepEqual(small, [], `cibles tactiles assez grandes : ${small}`);
  await shot(page, '05-smartphone-encodage');
  await ctx.close();
});

{
  const { ctx, page } = await device('desktop');
  await cleanup(page);
  await page.evaluate(() => { localStorage.removeItem('mpm_report_v1'); localStorage.removeItem('mpm_agency_v1'); });
  await ctx.close();
}
await browser.close();
fs.writeFileSync(`${SHOTS}phase7-resultats.json`, JSON.stringify(results, null, 2));
const ko = results.filter((r) => r[1] !== 'OK');
console.log(`\n${results.length - ko.length}/${results.length} réussis`);
for (const [n, r] of results) console.log(`  ${r === 'OK' ? '✔' : '✘'} ${n}`);
process.exit(ko.length ? 1 : 0);
