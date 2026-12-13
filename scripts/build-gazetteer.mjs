// Construit public/data/localites.json à partir du service officiel ICAR (SPW, Wallonie).
// Usage : node scripts/build-gazetteer.mjs
// Chaque entrée : { cp, l (localité), c (commune), ins (code INS commune), b: [ouest, sud, est, nord], n (nb d'adresses) }
import { writeFile } from 'node:fs/promises';

const BASE = 'https://geoservices.wallonie.be/arcgis/rest/services/DONNEES_BASE/ICAR_ADR_PT/MapServer/1/query';

async function getJson(params, tries = 4) {
  const url = BASE + '?' + new URLSearchParams({ ...params, f: 'json' });
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
      const j = await r.json();
      if (j.error) throw new Error(JSON.stringify(j.error));
      return j;
    } catch (e) {
      if (i === tries - 1) throw e;
      await new Promise((res) => setTimeout(res, 1000 * (i + 1)));
    }
  }
}

const groups = await getJson({
  where: '1=1',
  outStatistics: JSON.stringify([{ statisticType: 'count', onStatisticField: 'OBJECTID', outStatisticFieldName: 'n' }]),
  groupByFieldsForStatistics: 'CODE_POSTAL,ZONE_ADRES,COM_INS,COM_NM',
});
const rows = groups.features.map((f) => f.attributes)
  .filter((a) => a.CODE_POSTAL && a.ZONE_ADRES && a.COM_INS && a.COM_NM);
console.log(rows.length, 'localités');

const out = [];
let done = 0;
const queue = [...rows];
const r5 = (v) => Math.round(v * 1e5) / 1e5;
async function worker() {
  while (queue.length) {
    const a = queue.shift();
    const esc = (s) => String(s).replace(/'/g, "''");
    try {
      const j = await getJson({
        where: `CODE_POSTAL='${esc(a.CODE_POSTAL)}' AND ZONE_ADRES='${esc(a.ZONE_ADRES)}' AND COM_INS='${esc(a.COM_INS)}'`,
        returnExtentOnly: 'true', outSR: '4326',
      });
      const e = j.extent;
      if (e && Number.isFinite(e.xmin)) {
        out.push({ cp: a.CODE_POSTAL, l: a.ZONE_ADRES, c: a.COM_NM, ins: a.COM_INS, b: [r5(e.xmin), r5(e.ymin), r5(e.xmax), r5(e.ymax)], n: a.N ?? a.n });
      }
    } catch (e) {
      console.error('échec', a, e.message);
    }
    if (++done % 100 === 0) console.log(done, '/', rows.length);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
out.sort((x, y) => x.c.localeCompare(y.c, 'fr') || x.l.localeCompare(y.l, 'fr') || x.cp.localeCompare(y.cp));
await writeFile(new URL('../public/data/localites.json', import.meta.url), JSON.stringify({
  source: 'ICAR — Service public de Wallonie (geoservices.wallonie.be)', generated: new Date().toISOString().slice(0, 10), items: out,
}));
console.log('écrit', out.length);
