// Fiyat hafizasi: gecmis teklif ve alimlari hedef parcaya, adede ve bugune cevirir; yeni fiyatin tutarli olup olmadigini soyler.
import { benzerlik, aday } from './benzer.js';
import { tahmin } from './maliyet.js';
const YIL = 365.25 * 864e5, FOLD = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
export const sade = (s) => String(s || '').toLocaleLowerCase('tr').replace(/[çğıöşüâîû]/g, (c) => FOLD[c]).replace(/i̇/g, 'i');
/** "Ahmet CNC San. ve Tic. Ltd. Şti." ile "AHMET CNC" ayni tedarikcidir */
export const firmaAdi = (s) => { const t = sade(s).replace(/[^a-z0-9]+/g, ' ').trim(), k = t.split(' ').filter((w) => !['ltd', 'sti', 'as', 'a', 's', 'san', 'sanayi', 'tic', 'ticaret', 've', 'limited', 'sirketi', 'anonim'].includes(w)).join(' '); return k || t; };
export const kodSade = (s) => sade(s).replace(/[^a-z0-9]+/g, '');

/** Kaydin fiyatini hedef parca + adet + tarih kosullarina tasir. */
export function uyarla(kayit, kaynak, hedef, adet, { ayar, yillik = 0, tarih = Date.now() }) {
  const a = tahmin(kaynak, kayit.qty, ayar), b = tahmin(hedef, adet, ayar); let k = a && b ? b.birim / a.birim : 1;
  k = Math.max(0.2, Math.min(5, k)); // model en cok 5 kat duzeltme yapabilir
  const yil = (tarih - new Date(kayit.day).getTime()) / YIL, zam = kayit.currency === 'TRY' ? (1 + yillik / 100) ** yil : 1;
  return { birim: kayit.unit_try * k * zam, kat: k, zam, modelsiz: !(a && b) };
}
function ceyrek(list, q) { const w = list.reduce((s, x) => s + x.w, 0); let c = 0; for (const x of list) { c += x.w; if (c >= w * q) return x.v; } return list.at(-1).v; }
/**
 * gecmis: [{ part, puan, kayitlar: [...] }]  (ayni parca icin puan 100)
 * Doner: beklenen birim fiyat, araligi ve dayandigi kayitlar
 */
export function beklenen(hedef, adet, gecmis, secenek) {
  const out = [];
  for (const g of gecmis) for (const r of g.kayitlar) {
    const u = uyarla(r, g.part, hedef, adet, secenek), yas = Math.abs((secenek.tarih || Date.now()) - new Date(r.day).getTime()) / YIL;
    out.push({ kayit: r, part: g.part, puan: g.puan, ...u, w: (g.puan / 100) ** 4 * (r.kind === 'alim' ? 1 : 0.7) * 0.75 ** yas * (Math.min(r.qty, adet) / Math.max(r.qty, adet)) ** 0.25 });
  }
  if (!out.length) return null;
  const s = out.map((x) => ({ v: x.birim, w: x.w })).sort((a, b) => a.v - b.v), orta = ceyrek(s, 0.5);
  return { birim: orta, alt: Math.min(ceyrek(s, 0.25), orta * 0.92), ust: Math.max(ceyrek(s, 0.75), orta * 1.08), adet: out.length, dayanak: out.sort((a, b) => b.w - a.w) };
}
export const ESIK = { pahali: 20, yuksek: 50, ucuz: -30 };
export function hukum(birim, b) {
  if (!b) return { durum: 'veri_yok', fark: null };
  const fark = (birim / b.birim - 1) * 100;
  return { fark, durum: fark > ESIK.yuksek ? 'cok_pahali' : fark > ESIK.pahali && birim > b.ust ? 'pahali' : fark < ESIK.ucuz ? 'cok_ucuz' : 'uygun' };
}
/** Butun gecmisi tarar: benzer parcalara verilmis tutarsiz fiyatlar. Ayni tedarikci ise one cikar. */
export async function tutarsizlik(parts, records, { ayar, yillik, en = 75, esik = 25 }) {
  const byPart = new Map(), out = []; for (const r of records) { if (!byPart.has(r.part_id)) byPart.set(r.part_id, []); byPart.get(r.part_id).push(r); }
  const P = parts.filter((p) => byPart.has(p.id) && p.dims).sort((a, b) => a.dims[0] - b.dims[0]); let n = 0;
  const bak = (a, b, sim) => {
    for (const x of byPart.get(a.id)) for (const y of byPart.get(b.id)) {
      if (a.id === b.id && x.id >= y.id) continue;
      const [once, sonra, po, ps] = new Date(x.day) <= new Date(y.day) ? [x, y, a, b] : [y, x, b, a];
      const u = uyarla(once, po, ps, sonra.qty, { ayar, yillik, tarih: new Date(sonra.day).getTime() }), fark = (sonra.unit_try / u.birim - 1) * 100; if (fark < esik) continue;
      out.push({ once, sonra, once_part: po, sonra_part: ps, puan: sim, beklenen: u.birim, fark, ayni: once.supplier_key === sonra.supplier_key, kayip: (sonra.unit_try - u.birim) * sonra.qty });
    }
  };
  for (let i = 0; i < P.length; i++) {
    bak(P[i], P[i], 100);
    for (let j = i + 1; j < P.length && P[i].dims[0] / P[j].dims[0] > 0.45; j++) { if (++n % 20000 === 0) await new Promise((r) => setImmediate(r)); if (!aday(P[i], P[j])) continue; const s = benzerlik(P[i], P[j]); if (s && s.puan >= en) bak(P[i], P[j], s.puan); }
  }
  // Her yeni fiyat icin tek uyari: once ayni tedarikcinin en benzer parcasi, yoksa en benzer parca
  const best = new Map(); for (const x of out) { const o = best.get(x.sonra.id), v = (x.ayni ? 1000 : 0) + x.puan; if (!o || v > o.v) best.set(x.sonra.id, { v, x }); }
  // Teklif sonra ayni tedarikciden alima donustuyse tek olaydir; yalnizca alim gosterilir
  const l = [...best.values()].map(({ x }) => x), al = l.filter((x) => x.sonra.kind === 'alim');
  return l.filter((x) => x.sonra.kind === 'alim' || !al.some((a) => a.sonra.part_id === x.sonra.part_id && a.sonra.supplier_key === x.sonra.supplier_key && new Date(a.sonra.day) >= new Date(x.sonra.day) && new Date(a.sonra.day) - new Date(x.sonra.day) < YIL)).sort((a, b) => b.kayip - a.kayip);
}
/** Alimlari kendilerinden onceki tekliflerle eslestirir. */
export function eslestir(records, { gun = 365 } = {}) {
  const T = new Map(); for (const r of records) if (r.kind === 'teklif') { if (!T.has(r.part_id)) T.set(r.part_id, []); T.get(r.part_id).push(r); }
  return records.filter((r) => r.kind === 'alim').map((a) => {
    const t = new Date(a.day).getTime(), c = (T.get(a.part_id) || []).filter((q) => { const x = new Date(q.day).getTime(); return x <= t + 864e5 && t - x <= gun * 864e5; });
    const near = (q) => Math.min(q.qty, a.qty) / Math.max(q.qty, a.qty), kendi = c.filter((q) => q.supplier_key === a.supplier_key).sort((x, y) => (y.id === a.quote_id) - (x.id === a.quote_id) || near(y) - near(x) || new Date(y.day) - new Date(x.day))[0] || null;
    const ucuz = c.filter((q) => q.supplier_key !== a.supplier_key && near(q) >= 0.5 && q.unit_try < a.unit_try * 0.98).sort((x, y) => x.unit_try - y.unit_try)[0] || null;
    const fark = kendi ? (a.unit_try / kendi.unit_try - 1) * 100 : null;
    return { alim: a, teklif: kendi, ucuz, fark, adet_farkli: kendi ? near(kendi) < 0.5 : false, durum: !kendi ? 'teklifsiz' : fark > 2 ? 'teklif_ustu' : fark < -2 ? 'teklif_alti' : 'tutuyor', kayip: Math.max(kendi && fark > 2 ? (a.unit_try - kendi.unit_try) * a.qty : 0, ucuz ? (a.unit_try - ucuz.unit_try) * a.qty : 0) };
  });
}
