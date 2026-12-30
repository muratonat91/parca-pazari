// TCMB doviz kurlari: gunluk kur ve gecmis alimlar icin aylik kur
import { XMLParser } from 'fast-xml-parser';
import { db } from './db.js';
import { Fail, bugun } from './lib.js';
export const BIRIMLER = ['TRY', 'USD', 'EUR', 'GBP'];
let rates = {}, at = 0;
const oku = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) }); if (!r.ok) return null;
  const x = new XMLParser({ ignoreAttributes: false, parseTagValue: false, attributeNamePrefix: '@' }).parse(await r.text()), out = {};
  for (const c of [x.Tarih_Date?.Currency].flat().filter(Boolean)) { const v = Number(c.ForexSelling) / (Number(c.Unit) || 1); if (v > 0) out[c['@Kod'] || c['@CurrencyCode']] = v; }
  return out.USD ? out : null;
};
export async function loadRates() { if (Date.now() - at < 6 * 36e5) return; const r = await oku('https://www.tcmb.gov.tr/kurlar/today.xml'); if (!r) throw new Error('TCMB kurları okunamadı'); rates = r; at = Date.now(); }
export const kurlar = () => Object.fromEntries(BIRIMLER.filter((b) => rates[b]).map((b) => [b, rates[b]]));
/** Verilen gunun TL kuru. Gecmis icin o ayin kuru kullanilir ve saklanir. */
export async function kur(code, day) {
  if (code === 'TRY') return 1; if (!BIRIMLER.includes(code)) throw new Fail('Para birimi TRY, USD, EUR veya GBP olmalı');
  const month = day.slice(0, 7); if (month === bugun().slice(0, 7)) { await loadRates().catch(() => {}); if (rates[code]) return rates[code]; }
  const have = await db.one('SELECT rate FROM rates WHERE code = $1 AND month = $2', [code, month]); if (have) return have.rate;
  const [y, m] = month.split('-');
  for (const d of ['15', '16', '17', '14', '18', '12', '20', '10']) {
    if (`${month}-${d}` > bugun()) continue;
    const r = await oku(`https://www.tcmb.gov.tr/kurlar/${y}${m}/${d}${m}${y}.xml`).catch(() => null); if (!r) continue;
    for (const c of BIRIMLER) if (r[c]) await db.q('INSERT INTO rates VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [c, month, r[c]]);
    if (r[code]) return r[code];
  }
  throw new Fail(`${month} için ${code} kuru bulunamadı; kuru elle girin`);
}
