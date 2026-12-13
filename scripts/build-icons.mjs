// Génère les icônes PNG (écran d'accueil smartphone) à partir des SVG, via Playwright/Chromium.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // npm i -D playwright si absent
import fs from 'node:fs';
const dir = new URL('../public/icons/', import.meta.url);
const svg = fs.readFileSync(new URL('icon.svg', dir), 'utf8');
const mask = fs.readFileSync(new URL('icon-maskable.svg', dir), 'utf8');
const browser = await chromium.launch();
const page = await browser.newPage();
async function render(src, size, out) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${src.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.screenshot({ path: new URL(out, dir).pathname, omitBackground: true });
}
await render(svg, 192, 'icon-192.png');
await render(svg, 512, 'icon-512.png');
await render(mask, 512, 'icon-maskable-512.png');
await render(mask, 180, 'apple-touch-icon.png');
await browser.close();
console.log('Icônes générées.');
