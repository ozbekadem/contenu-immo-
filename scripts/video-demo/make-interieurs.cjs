// Génère les intérieurs d'illustration FICTIFS de la démonstration « galerie » (dessins, aucune vraie photo).
// Deux maisons : l'une rénovée (cuisine neuve), l'autre à rénover (cuisine d'origine).
const { chromium } = require('playwright');
const path = require('path');

const W = 1200, H = 800;
// Pièce en perspective : plafond, murs, sol, mur du fond (180,90)–(1020,560)
const room = ({ wall, side, ceil, floor, floorLines = '', back = '', front = '', defs = '' }) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs>${defs}</defs>
  <polygon points="0,0 1200,0 1020,90 180,90" fill="${ceil}"/>
  <polygon points="0,0 180,90 180,560 0,800" fill="${side}"/>
  <polygon points="1200,0 1020,90 1020,560 1200,800" fill="${side}"/>
  <rect x="180" y="90" width="840" height="470" fill="${wall}"/>
  <polygon points="0,800 180,560 1020,560 1200,800" fill="${floor}"/>${floorLines}
  ${back}${front}${label}</svg>`;
const label = `<g><rect x="${W - 560}" y="${H - 78}" width="540" height="58" rx="12" fill="rgba(20,50,58,.86)"/>
  <text x="${W - 290}" y="${H - 38}" font-family="Inter, sans-serif" font-size="30" font-weight="800" fill="#fff" text-anchor="middle">Illustration fictive · démo</text></g>`;
const planks = (c) => { let s = ''; for (let i = -6; i <= 6; i++) s += `<line x1="${600 + i * 70}" y1="560" x2="${600 + i * 160}" y2="800" stroke="${c}" stroke-width="2"/>`; return s + `<line x1="90" y1="680" x2="1110" y2="680" stroke="${c}" stroke-width="1.5" opacity=".6"/>`; };
const tiles = (a, b) => { let s = ''; const rows = [560, 600, 650, 715, 800]; for (let r = 0; r < 4; r++) { const y0 = rows[r], y1 = rows[r + 1]; const f0 = (y0 - 560) / 240, f1 = (y1 - 560) / 240; for (let c = 0; c < 10; c++) { const x = (k, f) => 180 - 180 * f + (840 + 360 * f) * (k / 10); s += `<polygon points="${x(c, f0)},${y0} ${x(c + 1, f0)},${y0} ${x(c + 1, f1)},${y1} ${x(c, f1)},${y1}" fill="${(r + c) % 2 ? a : b}"/>`; } } return s; };
const windowEl = (x, y, w, h, frame, glass = '#bfe0ee', mullion = true) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${frame}"/><rect x="${x + 10}" y="${y + 10}" width="${w - 20}" height="${h - 20}" fill="${glass}"/>
  <path d="M${x + 20} ${y + h - 20} L${x + w - 30} ${y + 25}" stroke="#fff" stroke-width="10" opacity=".35"/>${mullion ? `<rect x="${x + w / 2 - 4}" y="${y + 10}" width="8" height="${h - 20}" fill="${frame}"/>` : ''}`;
const plant = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-22 0 h44 l-6 46 h-32z" fill="#d9cbb3"/><path d="M0 0 C-10 -50 -50 -70 -60 -90 M0 0 C 5 -60 20 -90 10 -120 M0 0 C 20 -40 50 -50 70 -70" stroke="#3f7a45" stroke-width="10" fill="none" stroke-linecap="round"/><ellipse cx="-58" cy="-92" rx="18" ry="9" fill="#4e8c4f"/><ellipse cx="10" cy="-122" rx="10" ry="18" fill="#4e8c4f"/><ellipse cx="70" cy="-72" rx="18" ry="9" fill="#4e8c4f"/></g>`;

// ---------------------------------------------------------------- Maison rénovée
const cuisineRenovee = room({
  wall: '#f4f2ee', side: '#e9e6df', ceil: '#fbfaf8', floor: '#d8b98f', floorLines: planks('#c4a273'),
  back: `
  ${windowEl(470, 130, 260, 170, '#2f3b3f')}
  <rect x="200" y="140" width="250" height="150" fill="#fbfbfa" stroke="#e4e1da"/><line x1="325" y1="140" x2="325" y2="290" stroke="#e4e1da" stroke-width="3"/>
  <rect x="750" y="140" width="130" height="150" fill="#fbfbfa" stroke="#e4e1da"/>
  <rect x="200" y="300" width="680" height="95" fill="#ffffff"/>
  ${Array.from({ length: 6 }, (_, r) => `<line x1="200" y1="${300 + r * 16}" x2="880" y2="${300 + r * 16}" stroke="#e8e6e1" stroke-width="2"/>`).join('')}
  <rect x="190" y="392" width="700" height="16" fill="#ebe6dd"/>
  <rect x="200" y="408" width="680" height="140" fill="#5f7a6d"/>
  ${[200, 370, 540, 710].map((x) => `<rect x="${x + 6}" y="414" width="158" height="128" fill="#6a8678"/><rect x="${x + 50}" y="422" width="70" height="5" rx="2" fill="#c7a86a"/>`).join('')}
  <rect x="560" y="383" width="170" height="10" rx="3" fill="#1d2326"/><circle cx="600" cy="388" r="3" fill="#c84"/>
  <path d="M330 392 v-34 q0 -14 14 -14 h18" stroke="#9aa3a6" stroke-width="7" fill="none"/>
  <rect x="890" y="130" width="125" height="418" fill="#2f3b3f"/><rect x="905" y="260" width="95" height="80" rx="6" fill="#141a1c"/><rect x="905" y="352" width="95" height="60" rx="6" fill="#141a1c"/><rect x="915" y="150" width="75" height="6" fill="#c7a86a"/>
  ${plant(250, 345, .55)}`,
  front: `
  ${[400, 600, 800].map((x) => `<line x1="${x}" y1="0" x2="${x}" y2="250" stroke="#2b2b2b" stroke-width="3"/><path d="M${x - 45} 300 Q${x} 225 ${x + 45} 300Z" fill="#c7a86a"/><ellipse cx="${x}" cy="300" rx="45" ry="8" fill="#fff6d0"/>`).join('')}
  <polygon points="300,560 900,560 960,610 240,610" fill="#f1eee8"/>
  <rect x="240" y="610" width="720" height="160" fill="#b58b5d"/>${Array.from({ length: 9 }, (_, i) => `<line x1="${240 + i * 90}" y1="610" x2="${240 + i * 90}" y2="770" stroke="#9c7449" stroke-width="3"/>`).join('')}
  <rect x="240" y="604" width="720" height="10" fill="#e2ddd3"/>
  ${[340, 600, 860].map((x) => `<rect x="${x - 40}" y="690" width="80" height="14" rx="6" fill="#2f3b3f"/><line x1="${x - 30}" y1="704" x2="${x - 36}" y2="800" stroke="#2f3b3f" stroke-width="6"/><line x1="${x + 30}" y1="704" x2="${x + 36}" y2="800" stroke="#2f3b3f" stroke-width="6"/>`).join('')}
  <circle cx="470" cy="585" r="22" fill="#f2b84b"/><circle cx="500" cy="590" r="18" fill="#e97d3c"/><ellipse cx="485" cy="602" rx="50" ry="10" fill="#fff" opacity=".7"/>`,
});

const sejourClair = room({
  wall: '#f1efe9', side: '#e6e2d9', ceil: '#faf9f6', floor: '#d6b88e', floorLines: planks('#c2a274'),
  back: `${windowEl(240, 120, 380, 330, '#2f3b3f', '#cfe6f0')}<path d="M260 300 Q 330 240 420 290 T 600 270 V430 H260Z" fill="#9cc08a" opacity=".8"/>
  <rect x="700" y="170" width="250" height="150" fill="#2b3134"/><rect x="708" y="178" width="234" height="134" fill="#3d4a50"/>
  <rect x="680" y="470" width="300" height="70" fill="#e9e4d9"/><rect x="690" y="480" width="135" height="50" fill="#dcd5c6"/><rect x="835" y="480" width="135" height="50" fill="#dcd5c6"/>
  ${plant(990, 490, .8)}`,
  front: `<ellipse cx="560" cy="690" rx="380" ry="70" fill="#e9dcc6"/>
  <rect x="250" y="520" width="560" height="60" rx="18" fill="#8e9aa0"/><rect x="230" y="560" width="600" height="90" rx="20" fill="#9aa7ad"/>
  ${[300, 470, 640].map((x) => `<rect x="${x}" y="540" width="150" height="60" rx="16" fill="#aab6bb"/>`).join('')}
  <rect x="260" y="650" width="16" height="30" fill="#5b4c3c"/><rect x="784" y="650" width="16" height="30" fill="#5b4c3c"/>
  <rect x="610" y="520" width="80" height="60" rx="10" fill="#f2b84b"/>
  <ellipse cx="560" cy="735" rx="130" ry="26" fill="#c9a77a"/><rect x="440" y="735" width="10" height="50" fill="#9b7a55"/><rect x="670" y="735" width="10" height="50" fill="#9b7a55"/>`,
});

const sdbRenovee = room({
  wall: '#d9dcdc', side: '#cfd3d3', ceil: '#f6f6f5', floor: '#8f9497',
  floorLines: tiles('#8a8f92', '#979c9f'),
  back: `${Array.from({ length: 4 }, (_, r) => `<line x1="180" y1="${90 + r * 118}" x2="1020" y2="${90 + r * 118}" stroke="#c9cdcd" stroke-width="3"/>`).join('')}
  ${Array.from({ length: 6 }, (_, c) => `<line x1="${180 + c * 168}" y1="90" x2="${180 + c * 168}" y2="560" stroke="#c9cdcd" stroke-width="3"/>`).join('')}
  <rect x="600" y="100" width="400" height="460" fill="#bfe0ee" opacity=".35" stroke="#9aa3a6" stroke-width="6"/><line x1="800" y1="100" x2="800" y2="560" stroke="#9aa3a6" stroke-width="4"/>
  <circle cx="760" cy="150" r="34" fill="#9aa3a6"/><line x1="760" y1="184" x2="760" y2="280" stroke="#9aa3a6" stroke-width="6"/>
  <circle cx="360" cy="220" r="95" fill="#e8eef0" stroke="#c7a86a" stroke-width="10"/>
  <rect x="230" y="360" width="260" height="22" rx="6" fill="#f7f7f5"/><rect x="230" y="382" width="260" height="90" fill="#b58b5d"/><line x1="360" y1="382" x2="360" y2="472" stroke="#9c7449" stroke-width="3"/>
  <path d="M360 360 v-28 h22" stroke="#2b2b2b" stroke-width="6" fill="none"/>
  ${plant(520, 520, .55)}`,
});

const jardin = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#86bfe3"/><stop offset="1" stop-color="#eaf4f8"/></linearGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#s)"/><rect y="300" width="${W}" height="140" fill="#3f6e33"/>
  ${[120, 330, 980, 1120].map((x, i) => `<circle cx="${x}" cy="${260 + (i % 2) * 20}" r="${90 + (i % 2) * 20}" fill="#4f7d3a"/>`).join('')}
  <rect y="420" width="${W}" height="380" fill="#7fae5f"/>${Array.from({ length: 12 }, (_, i) => `<path d="M${i * 110} 800 L${i * 110 + 40} 420" stroke="#77a457" stroke-width="40" opacity=".5"/>`).join('')}
  <polygon points="0,560 520,560 640,800 0,800" fill="#cbb79a"/>${Array.from({ length: 7 }, (_, i) => `<line x1="0" y1="${580 + i * 34}" x2="${530 + i * 17}" y2="${580 + i * 34}" stroke="#b5a184" stroke-width="3"/>`).join('')}
  <rect x="120" y="610" width="200" height="14" rx="4" fill="#f1eee8"/><line x1="140" y1="624" x2="140" y2="700" stroke="#2f3b3f" stroke-width="6"/><line x1="300" y1="624" x2="300" y2="700" stroke="#2f3b3f" stroke-width="6"/>
  <rect x="60" y="600" width="50" height="60" rx="8" fill="#2f3b3f"/><rect x="330" y="600" width="50" height="60" rx="8" fill="#2f3b3f"/>
  <path d="M220 610 v-180" stroke="#5b4c3c" stroke-width="6"/><path d="M90 440 Q220 360 350 440Z" fill="#f2b84b"/>
  ${label}</svg>`;

// ---------------------------------------------------------------- Maison à rénover
const stain = (x, y, r) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * .7}" fill="#a88a4e" opacity=".28"/><ellipse cx="${x + 6}" cy="${y + 4}" rx="${r * .6}" ry="${r * .4}" fill="#8a6d3b" opacity=".22"/>`;
const crack = (x, y) => `<path d="M${x} ${y} l14 22 l-8 18 l20 26 l-6 20" stroke="#6b5a3a" stroke-width="3" fill="none"/>`;
const cuisineARenover = room({
  wall: '#e3d49f', side: '#d6c58e', ceil: '#ece4c6', floor: '#b0643a', floorLines: tiles('#b0643a', '#d9a46b'),
  back: `
  <path d="M180 90 H1020 V140 H180Z" fill="#cdb77a"/>${stain(820, 130, 60)}${stain(300, 110, 40)}
  ${windowEl(500, 140, 220, 160, '#efe7d2', '#c9d6c9', true)}<rect x="500" y="300" width="220" height="10" fill="#d8ceb3"/>
  <rect x="200" y="150" width="270" height="140" fill="#7a4a2a"/><rect x="212" y="162" width="118" height="116" fill="#8b5a36" stroke="#5f381d" stroke-width="4"/><rect x="340" y="162" width="118" height="116" fill="#8b5a36" stroke="#5f381d" stroke-width="4"/>
  <g transform="rotate(9 750 150)"><rect x="750" y="150" width="140" height="140" fill="#8b5a36" stroke="#5f381d" stroke-width="4"/></g>
  <rect x="200" y="300" width="680" height="95" fill="#d9caa0"/>
  ${Array.from({ length: 6 }, (_, r) => Array.from({ length: 14 }, (_, c) => `<rect x="${202 + c * 48.4}" y="${302 + r * 15.5}" width="46" height="13.5" fill="${(r * 3 + c) % 7 === 0 ? '#bfa66a' : '#e4d6ad'}"/>`).join('')).join('')}
  <rect x="440" y="318" width="92" height="30" fill="#9e8a5a"/>${crack(620, 305)}
  <rect x="190" y="392" width="700" height="16" fill="#c9b27a"/><path d="M300 396 q12 -6 20 0" stroke="#5a3a1a" stroke-width="5" fill="none"/>
  <rect x="200" y="408" width="560" height="140" fill="#6f4224"/>
  ${[200, 340, 480, 620].map((x) => `<rect x="${x + 8}" y="416" width="124" height="124" fill="#7d4c2b" stroke="#55301a" stroke-width="5"/><circle cx="${x + 70}" cy="440" r="7" fill="#c9b27a"/>`).join('')}
  <rect x="760" y="380" width="130" height="168" rx="6" fill="#ece7da" stroke="#b9b2a2" stroke-width="3"/><rect x="772" y="430" width="106" height="90" rx="5" fill="#3b3b38"/>
  ${[790, 860].map((x) => [386, 398].map((y) => `<ellipse cx="${x}" cy="${y}" rx="18" ry="5" fill="#2b2b2b"/>`).join('')).join('')}
  <rect x="910" y="150" width="90" height="140" rx="8" fill="#f0ecdf" stroke="#b9b2a2" stroke-width="3"/><circle cx="955" cy="250" r="12" fill="#c33" opacity=".7"/><path d="M930 290 v60 M980 290 v40" stroke="#9aa3a6" stroke-width="5"/>
  <rect x="905" y="380" width="100" height="168" fill="#e9e4d6"/><path d="M905 380 l30 50 l-30 40" fill="#cdb77a"/>`,
  front: `<line x1="600" y1="0" x2="600" y2="60" stroke="#444" stroke-width="3"/><rect x="470" y="60" width="260" height="22" rx="10" fill="#f6f6ee"/><rect x="480" y="66" width="240" height="10" rx="5" fill="#fffde6"/>
  ${stain(1090, 330, 70)}<path d="M1060 60 l-20 140 l18 6 l22 -150Z" fill="#c7b37f"/>
  <rect x="380" y="650" width="380" height="18" fill="#d9d2c0"/><rect x="380" y="668" width="380" height="8" fill="#a89f88"/><line x1="400" y1="676" x2="396" y2="800" stroke="#8b8270" stroke-width="10"/><line x1="740" y1="676" x2="744" y2="800" stroke="#8b8270" stroke-width="10"/>
  <rect x="300" y="610" width="70" height="12" fill="#8b5a36"/><line x1="310" y1="622" x2="306" y2="800" stroke="#6f4224" stroke-width="7"/><line x1="360" y1="622" x2="364" y2="800" stroke="#6f4224" stroke-width="7"/><rect x="300" y="520" width="12" height="96" fill="#6f4224"/>`,
});

const sejourAncien = room({
  wall: '#d8c39a', side: '#ccb68b', ceil: '#e9dfc7', floor: '#6d4a3a', floorLines: '',
  defs: `<pattern id="wp" width="60" height="60" patternUnits="userSpaceOnUse"><rect width="60" height="60" fill="#d8c39a"/><circle cx="15" cy="15" r="7" fill="#b88f5e"/><circle cx="45" cy="45" r="7" fill="#9e7a4c"/><path d="M15 22 v14 M45 52 v8" stroke="#7a6a3a" stroke-width="2"/></pattern>`,
  back: `<rect x="180" y="90" width="840" height="470" fill="url(#wp)"/>${stain(720, 120, 50)}
  <path d="M960 90 v140 q-10 20 -30 10 v-150Z" fill="#c0aa7c"/>
  ${windowEl(260, 150, 260, 230, '#efe7d2', '#b7c7c2', true)}<rect x="240" y="140" width="40" height="300" fill="#7a2f2a"/><rect x="500" y="140" width="40" height="300" fill="#7a2f2a"/>
  <rect x="640" y="300" width="300" height="250" fill="#5f381d"/><rect x="655" y="315" width="130" height="110" fill="#bfd0d0" opacity=".6"/><rect x="795" y="315" width="130" height="110" fill="#bfd0d0" opacity=".6"/><rect x="655" y="440" width="270" height="95" fill="#6f4224"/>
  <rect x="690" y="250" width="70" height="50" fill="#3b3b38"/>`,
  front: `<rect x="0" y="0" width="1200" height="800" fill="none"/><path d="M600 0 v80" stroke="#555" stroke-width="3"/><path d="M560 80 h80 l-20 40 h-40z" fill="#e8d9a8"/>
  <polygon points="140,800 300,600 900,600 1060,800" fill="#7a3f33"/>${Array.from({ length: 8 }, (_, i) => `<line x1="${300 + i * 85}" y1="600" x2="${140 + i * 131}" y2="800" stroke="#6a3329" stroke-width="2"/>`).join('')}
  <rect x="200" y="560" width="440" height="140" rx="26" fill="#8a5a3a"/><rect x="230" y="600" width="380" height="70" rx="14" fill="#9c6a48"/><rect x="180" y="580" width="60" height="130" rx="20" fill="#7a4a2a"/><rect x="600" y="580" width="60" height="130" rx="20" fill="#7a4a2a"/>
  <path d="M300 640 q30 -20 60 0" stroke="#6b4228" stroke-width="5" fill="none"/>`,
});

const chambreAncienne = room({
  wall: '#cfd6c4', side: '#c3cab7', ceil: '#e6e3d6', floor: '#8a7a64', floorLines: '',
  defs: `<pattern id="st" width="40" height="10" patternUnits="userSpaceOnUse"><rect width="40" height="10" fill="#cfd6c4"/><rect width="10" height="10" fill="#b9c3aa"/></pattern>`,
  back: `<rect x="180" y="90" width="840" height="470" fill="url(#st)" transform="rotate(0)"/>
  ${Array.from({ length: 21 }, (_, i) => `<rect x="${180 + i * 40}" y="90" width="12" height="470" fill="#b9c3aa"/>`).join('')}${stain(400, 140, 55)}
  ${windowEl(700, 140, 220, 200, '#efe7d2', '#b7c7c2', true)}
  <rect x="210" y="200" width="200" height="350" fill="#6f4224"/><rect x="222" y="212" width="84" height="326" fill="#7d4c2b" stroke="#55301a" stroke-width="4"/><rect x="314" y="212" width="84" height="326" fill="#7d4c2b" stroke="#55301a" stroke-width="4"/><rect x="210" y="186" width="200" height="16" fill="#55301a"/>`,
  front: `<polygon points="140,800 300,600 900,600 1060,800" fill="#9a8a72"/>
  <rect x="470" y="440" width="380" height="120" fill="#6f4224"/><rect x="430" y="540" width="460" height="130" fill="#e9e2cf"/><rect x="430" y="560" width="460" height="110" fill="#b7a07a"/>
  <rect x="470" y="510" width="120" height="44" rx="12" fill="#f3eee0"/><rect x="730" y="510" width="120" height="44" rx="12" fill="#f3eee0"/>
  <rect x="440" y="670" width="16" height="60" fill="#55301a"/><rect x="864" y="670" width="16" height="60" fill="#55301a"/>`,
});

const PHOTOS = {
  'cuisine-renovee': cuisineRenovee, 'sejour-clair': sejourClair, 'sdb-renovee': sdbRenovee, jardin,
  'cuisine-a-renover': cuisineARenover, 'sejour-ancien': sejourAncien, 'chambre-ancienne': chambreAncienne,
};

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: W, height: H } });
  for (const [name, svg] of Object.entries(PHOTOS)) {
    await p.setContent(`<html><body style="margin:0">${svg}</body></html>`);
    await p.screenshot({ path: path.join(__dirname, 'photos', `${name}.jpg`), type: 'jpeg', quality: 86 });
  }
  await b.close();
  console.log('intérieurs générés');
})();
