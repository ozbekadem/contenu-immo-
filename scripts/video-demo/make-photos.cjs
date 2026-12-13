// Génère les photos d'illustration FICTIVES de la démonstration (façades dessinées, aucune vraie photo).
const { chromium } = require('playwright');
const path = require('path');

const W = 1200, H = 800;
const tree = (x, y, s = 1, c = '#4f7d3a') => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-8" y="0" width="16" height="70" fill="#6b4a32"/><circle cx="0" cy="-20" r="55" fill="${c}"/><circle cx="-35" cy="5" r="38" fill="${c}" opacity=".92"/><circle cx="35" cy="0" r="40" fill="${c}" opacity=".9"/></g>`;
const win = (x, y, w = 70, h = 90, frame = '#f4f1ea') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${frame}"/><rect x="${x + 6}" y="${y + 6}" width="${w - 12}" height="${h - 12}" fill="#9cc3d6"/><path d="M${x + 6} ${y + h - 6} L${x + w - 6} ${y + 10}" stroke="#c9e2ee" stroke-width="6" opacity=".7"/><rect x="${x + w / 2 - 2}" y="${y + 6}" width="4" height="${h - 12}" fill="${frame}"/><rect x="${x - 4}" y="${y + h}" width="${w + 8}" height="8" fill="#d8d2c4"/>`;
const sky = (a, b) => `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
  <pattern id="brick" width="40" height="20" patternUnits="userSpaceOnUse"><rect width="40" height="20" fill="var(--b)"/><path d="M0 19.5H40M20 0V10M0 10H40M40 10V20M0 10V20" stroke="rgba(0,0,0,.13)" stroke-width="1.5"/></pattern></defs>
  <rect width="${W}" height="${H}" fill="url(#sky)"/><circle cx="1040" cy="120" r="60" fill="#fff6d8" opacity=".8"/>
  <path d="M0 230 Q 200 200 420 235 T 900 220 T 1200 240 V 520 H0Z" fill="#a9c39a" opacity=".55"/>`;
const ground = `<rect y="590" width="${W}" height="210" fill="#7fae5f"/><rect y="590" width="${W}" height="14" fill="#6c9a4f"/><path d="M520 800 L560 640 H640 L680 800Z" fill="#cfc6b6"/>`;
const label = `<g><rect x="${W - 330}" y="${H - 52}" width="310" height="36" rx="8" fill="rgba(20,50,58,.78)"/><text x="${W - 175}" y="${H - 28}" font-family="Inter, sans-serif" font-size="19" font-weight="700" fill="#fff" text-anchor="middle">Illustration fictive · démo</text></g>`;

function house({ brick, roof, door, skyA, skyB, wide = false, garage = false, hedge = true }) {
  const x = wide ? 250 : 330, w = wide ? 700 : 540;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" style="--b:${brick}">${sky(skyA, skyB)}
  ${tree(120, 470, 1.4)}${tree(1080, 480, 1.2, '#5b8a43')}
  ${ground}
  <rect x="${x + w - 150}" y="150" width="46" height="120" fill="#7a4b36"/>
  <rect x="${x}" y="300" width="${w}" height="300" fill="url(#brick)"/>
  <path d="M${x - 40} 310 L${x + w / 2} 130 L${x + w + 40} 310Z" fill="${roof}"/><path d="M${x - 40} 310 L${x + w / 2} 130 L${x + w + 40} 310" fill="none" stroke="rgba(0,0,0,.25)" stroke-width="6"/>
  ${win(x + 50, 360)}${win(x + w - 120, 360)}${wide ? win(x + w / 2 + 70, 360) : ''}
  <rect x="${x + w / 2 - 45}" y="440" width="90" height="160" fill="${door}"/><circle cx="${x + w / 2 + 28}" cy="525" r="6" fill="#e8c46a"/><rect x="${x + w / 2 - 55}" y="430" width="110" height="12" fill="#d8d2c4"/>
  ${win(x + w / 2 - 35, 200, 70, 70)}
  ${garage ? `<rect x="${x + w + 10}" y="430" width="200" height="170" fill="url(#brick)"/><rect x="${x + w + 30}" y="460" width="160" height="140" fill="#e5e1d8"/><path d="M${x + w + 30} 490 H${x + w + 190} M${x + w + 30} 520 H${x + w + 190} M${x + w + 30} 550 H${x + w + 190} M${x + w + 30} 580 H${x + w + 190}" stroke="#c9c3b6" stroke-width="3"/><rect x="${x + w}" y="420" width="220" height="14" fill="#3f4a4e"/>` : ''}
  ${hedge ? `<rect x="40" y="600" width="440" height="60" rx="28" fill="#3f6e33"/><rect x="720" y="600" width="440" height="60" rx="28" fill="#3f6e33"/>` : ''}
  ${label}</svg>`;
}

function apartment() {
  let wins = '';
  for (const y of [190, 330, 470]) for (const x of [300, 450, 650, 800]) wins += win(x, y, 90, 100, '#efece5');
  const balc = [330, 470].map((y) => `<rect x="630" y="${y + 92}" width="270" height="14" fill="#5d6a6e"/><path d="M640 ${y + 92} v-40 M890 ${y + 92} v-40 M640 ${y + 52} H890" stroke="#5d6a6e" stroke-width="5"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" style="--b:#d9c7a8">${sky('#8ec5e6', '#e7f2f7')}
  ${tree(130, 490, 1.3)}${tree(1090, 500, 1.1, '#5b8a43')}${ground}
  <rect x="250" y="150" width="700" height="450" fill="url(#brick)"/><rect x="235" y="130" width="730" height="26" fill="#3f4a4e"/>
  ${wins}${balc}
  <rect x="555" y="480" width="90" height="120" fill="#2e4b55"/><rect x="545" y="470" width="110" height="12" fill="#3f4a4e"/>
  ${label}</svg>`;
}

const PHOTOS = {
  'ferme-blanche': house({ brick: '#b5654a', roof: '#3d4448', door: '#2e5560', skyA: '#7fb8e0', skyB: '#e3f0f6' }),
  'oseraie': house({ brick: '#e8e0d2', roof: '#4a3b35', door: '#7a2f2a', skyA: '#9cc7e8', skyB: '#f1f5f2', wide: true, garage: true }),
  'fayt': apartment(),
  'pirotia': house({ brick: '#c98a5a', roof: '#8a3b2a', door: '#14323A', garage: true, skyA: '#86bfe3', skyB: '#eaf4f8', hedge: true }),
};

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: W, height: H } });
  for (const [name, svg] of Object.entries(PHOTOS)) {
    await p.setContent(`<html><body style="margin:0">${svg}</body></html>`);
    await p.screenshot({ path: path.join(__dirname, 'photos', `${name}.jpg`), type: 'jpeg', quality: 86 });
  }
  await b.close();
  console.log('photos générées');
})();
