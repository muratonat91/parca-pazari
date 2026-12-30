// Parca kaydi: gelen olculer denetlenir, hafiza (gecmis fiyat) ile birlikte hesaplanir.
import { db } from './db.js';
import { Fail, bugun, imza, int, must, sayi, str } from './lib.js';
import { maliyetAyar } from './settings.js';
import { MALZEMELER, YUZEYLER, tahmin, uyarilar } from './core/maliyet.js';
import { benzerlik, enBenzer } from './core/benzer.js';
import { beklenen, hukum, kodSade } from './core/fiyat.js';
import { DIS, islemler, sorular, yanitlar, yontemSec } from './core/islem.js';

/** Ucgen agdan okunan modeller: olcu kesin, delikler hesapla bulunur; kullanici delik sayisini duzeltebilir */
export const AG = ['stl', 'iges', 'brep', 'dxf'];
const boyut = (v) => sayi(v, 0.05, 20000), dizi = (a, n) => (Array.isArray(a) ? a.slice(0, n) : []);
/** Tarayicidan gelen olcu ozetini izinli alanlara indirger. Yanlis deger kabul edilmez. */
export function temizSpec(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Fail('Parça ölçüleri eksik');
  const source = ['step', ...AG, 'elle'].includes(b.source) ? b.source : 'elle', shape = b.shape === 'donel' ? 'donel' : 'prizmatik', s = { source, shape };
  if (shape === 'donel') {
    const dia = must(boyut(b.dia), 'Çapı mm olarak girin'), length = must(boyut(b.length), 'Boyu mm olarak girin');
    s.dia = dia; s.length = length; s.dims = [dia, dia, length].sort((x, y) => y - x);
  } else s.dims = [0, 1, 2].map((i) => must(boyut(Array.isArray(b.dims) ? b.dims[i] : null), 'En, boy ve yüksekliği mm olarak girin')).sort((x, y) => y - x);
  const env = shape === 'donel' ? (Math.PI / 4) * s.dia ** 2 * s.length : s.dims[0] * s.dims[1] * s.dims[2], v = sayi(b.volume, 0, 1e13), a = sayi(b.area, 0, 1e11);
  s.volume = v && v <= env * 1.02 ? v : null; s.area = a || null;
  if (source !== 'elle' && !s.volume) throw new Fail('Modelin hacmi okunamadı');
  s.holes = dizi(b.holes, 60).map((h) => ({ d: sayi(h?.d, 0.05, 5000), depth: sayi(h?.depth, 0.01, 20000), n: int(h?.n, 1, 5000), blind: h?.blind === true, step: h?.step === true, center: h?.center === true })).filter((h) => h.d && h.depth && h.n);
  s.hole_count = b.hole_count === null || b.hole_count === undefined || b.hole_count === '' ? (AG.includes(source) ? null : 0) : must(int(b.hole_count, 0, 5000) !== null, 'Delik sayısı 0 ile 5.000 arasında olmalı') && int(b.hole_count, 0, 5000);
  s.hole_dirs = int(b.hole_dirs ?? (s.hole_count ? 1 : 0), 0, 50) ?? 0; s.bore = b.bore === true; s.side_mill = shape === 'donel' && b.side_mill === true;
  s.min_radius = sayi(b.min_radius, 0.001, 5000); s.min_wall = sayi(b.min_wall, 0.001, 20000); s.solids = int(b.solids ?? 1, 1, 100000) || 1; s.faces = int(b.faces ?? 0, 0, 5e6) || 0;
  s.surface = b.surface && typeof b.surface === 'object' ? { plane: sayi(b.surface.plane, 0, 1.01) || 0, round: sayi(b.surface.round, 0, 1.01) || 0, free: sayi(b.surface.free, 0, 1.01) || 0 } : null;
  const form = dizi(b.form, 24).map((x) => sayi(x, 0, 1)); s.form = form.length === 24 && !form.includes(null) ? form : null;
  s.sheet = temizSac(b.sheet); s.acik_kenar = int(b.acik_kenar ?? 0, 0, 5e6) || 0; if (b.kaynak_ad) s.kaynak_ad = str(b.kaynak_ad, 140);
  s.farklar = dizi(b.farklar, 5).map((f) => ({ id: str(f?.id, 12).replace(/[^a-z0-9]/gi, '') || 'x', dosya: str(f?.dosya, 140), ana: str(f?.ana, 140), metin: str(f?.metin, 300) })).filter((f) => f.dosya && f.ana && f.metin);
  s.yz_soru = dizi(b.yz_soru, 8).map((q) => ({ id: str(q?.id, 12), soru: str(q?.soru, 300), secenek: dizi(q?.secenek, 5).map((x) => str(x, 80)).filter(Boolean), kritik: q?.kritik === true })).filter((q) => /^yz\d{1,3}$/.test(q.id) && q.soru);
  s.malzeme_celiski = dizi(b.malzeme_celiski, 6).map((x) => str(x, 20)).filter((x) => Object.hasOwn(MALZEMELER, x)); s.cevap = temizCevap(b.cevap); const o = { ...s, ...temizIstek(b) }; o.yontem = yontemSec(o); return o;
}
const temizCevap = (c) => Object.fromEntries(Object.entries(c && typeof c === 'object' && !Array.isArray(c) ? c : {}).slice(0, 40).filter(([k, v]) => /^[a-z]{2,8}(_[A-Za-z0-9_]{1,14})?\d{0,3}$/.test(k) && !['__proto__', 'constructor'].includes(k) && typeof v === 'string').map(([k, v]) => [k, str(v, 300)]));
/** Sac bilgisi: kalinlik, acinim, bukumler. Eksik veya imkansiz degerde sac sayilmaz. */
export function temizSac(x) {
  if (!x || typeof x !== 'object') return null; const t = sayi(x.t, 0.1, 200), flat = dizi(x.flat, 2).map((v) => sayi(v, 1, 20000)); if (!t || flat.length !== 2 || flat.includes(null)) return null; flat.sort((a, b) => b - a);
  const bends = dizi(x.bends, 40).map((b) => ({ angle: sayi(b?.angle, 1, 270), r: sayi(b?.r, 0, 5000) ?? 0, len: sayi(b?.len, 1, 20000), n: int(b?.n ?? 1, 1, 200) })).filter((b) => b.angle && b.len && b.n), cevre = 2 * (flat[0] + flat[1]), kesim = sayi(x.cut_len, 1, 1e7), alan = sayi(x.area_flat, 1, flat[0] * flat[1] * 1.02);
  const nokta = (l, n) => dizi(l, n).map((v) => sayi(v, -50000, 50000)), hat = dizi(x.cizim?.hat, 2000).map((l) => nokta(l, 6000)).filter((l) => l.length >= 6 && l.length % 2 === 0 && !l.includes(null)), buk = dizi(x.cizim?.bukum, 60).map((l) => dizi(l, 2).map((p) => nokta(p, 2))).filter((l) => l.length === 2 && l.every((p) => p.length === 2 && !p.includes(null)));
  return { t, flat, bends, bend_count: bends.reduce((a, b) => a + b.n, 0), keskin: x.keskin === true, cut_len: kesim || cevre, pierces: int(x.pierces ?? 1, 1, 20000) || 1, area_flat: alan || flat[0] * flat[1], cizim: hat.length && hat.reduce((a, l) => a + l.length, 0) <= 6000 ? { hat, bukum: buk } : null };
}
/** Modelden okunamayan, kullanicinin sectigi bilgiler */
export function temizIstek(b) {
  const m = str(b.material, 20), tol = sayi(b.tolerance, 0.001, 5), ra = sayi(b.roughness, 0.05, 50);
  if (m && !Object.hasOwn(MALZEMELER, m)) throw new Fail('Malzemeyi listeden seçin');
  const l = new Map(); for (const x of dizi(b.threads_list, 20)) { const k = str(x?.m, 6), n = int(x?.n, 1, 2000); if (Object.hasOwn(DIS, k) && n) l.set(k, (l.get(k) || 0) + n); } const threads_list = [...l].map(([k, n]) => ({ m: k, n })), top = threads_list.reduce((a, x) => a + x.n, 0);
  return { material: m || null, tolerance: tol, roughness: ra, threads: Math.max(top, int(b.threads || 0, 0, 5000) ?? 0), threads_list, finishes: [...new Set(dizi(b.finishes, 10).map((x) => str(x, 20)))].filter((x) => x !== 'yok' && Object.hasOwn(YUZEYLER, x)) };
}
export const duz = (r) => ({ ...r.spec, id: r.id, code: r.code, name: r.name });
const gor = (p) => { const { form, yz_soru, sheet, ...s } = p.spec; return { id: p.id, rev: p.rev || 1, code: p.code, name: p.name, note: p.note, archived: p.archived, created_at: p.created_at, ...s, sheet: sheet ? (({ cizim, ...x }) => x)(sheet) : null, sac: s.yontem === 'sac' && !!sheet, soru: sorular(p.spec).filter((q) => q.zorunlu).length, thumb: p.thumb ? `api/kucuk/${p.thumb}?i=${imza(p.thumb)}` : null }; };
export const parcaGor = gor;
/** Tek parca sayfasi icin: islem listesi, acik sorular, yanitlar, acinim */
export const parcaIs = (s) => ({ islemler: islemler(s), sorular: sorular(s), yanitlar: yanitlar(s), acinim: s.yontem === 'sac' ? s.sheet?.cizim || null : null });
export const PARCA = "SELECT p.*, (SELECT f.id FROM files f WHERE f.part_id = p.id AND f.kind = 'kucuk' AND f.rev = p.rev ORDER BY f.id DESC LIMIT 1) thumb FROM parts p";
export const parcaAl = async (id, companyId, t = db) => must(await t.one(`${PARCA} WHERE p.id = $1 AND p.company_id = $2`, [id, companyId]), 'Parça bulunamadı', 404);
export const kodCek = (v) => { const c = must(str(v, 60), 'Parça kodunu yazın'); must(kodSade(c), 'Parça kodunda harf veya rakam olmalı'); return c; };

/** Firmanin butun parcalari ve fiyat gecmisi */
export async function hafiza(co) {
  const [parts, records] = await Promise.all([db.q(`${PARCA} WHERE p.company_id = $1 AND p.spec ? 'dims' ORDER BY p.id DESC LIMIT 5000`, [co.id]), db.q('SELECT * FROM prices WHERE company_id = $1 ORDER BY day DESC, id DESC LIMIT 30000', [co.id])]);
  const byPart = new Map(); for (const r of records) { if (!byPart.has(r.part_id)) byPart.set(r.part_id, []); byPart.get(r.part_id).push(r); }
  return { rows: new Map(parts.map((p) => [p.id, p])), parts: parts.map(duz), records, byPart, secenek: { ayar: maliyetAyar(), yillik: co.yearly_rate, tarih: Date.parse(bugun()) } };
}
export const BENZER_ESIK = 75;
/** Parcanin beklenen fiyati: kendi gecmisi + benzer parcalarin gecmisi. haric: degerlendirilen kaydin kendisi */
export function gecmisten(h, spec, adet, { haric = () => false, partId, tarih } = {}) {
  const uygun = (id) => (h.byPart.get(id) || []).filter((r) => !haric(r) && (!tarih || new Date(r.day).getTime() <= tarih)), out = [], self = h.parts.find((p) => p.id === partId);
  if (self) { const k = uygun(self.id); if (k.length) out.push({ part: self, puan: 100, kayitlar: k }); }
  for (const b of enBenzer({ ...spec, id: partId }, h.parts.filter((p) => h.byPart.has(p.id)), { en: BENZER_ESIK, limit: 25 })) { const k = uygun(b.part.id); if (k.length) out.push({ part: b.part, puan: b.puan, kayitlar: k }); }
  return beklenen(spec, adet, out, { ...h.secenek, ...(tarih ? { tarih } : {}) });
}
const kayitGor = (r) => ({ id: r.id, kind: r.kind, supplier_name: r.supplier_name, qty: r.qty, unit: r.unit, currency: r.currency, unit_try: r.unit_try, day: r.day, doc: r.doc, source: r.source });
export { kayitGor };
export function beklenenGor(b, h) { return b && { birim: b.birim, alt: b.alt, ust: b.ust, adet: b.adet, dayanak: b.dayanak.slice(0, 8).map((x) => ({ ...kayitGor(x.kayit), puan: x.puan, bugun: x.birim, part: h.rows.has(x.part.id) ? { id: x.part.id, code: x.part.code, name: x.part.name, thumb: gor(h.rows.get(x.part.id)).thumb } : null })) }; }
export function analiz(h, spec, adet, partId) {
  const t = tahmin(spec, adet, h.secenek.ayar), b = gecmisten(h, spec, adet, { partId });
  const benzer = enBenzer({ ...spec, id: partId }, h.parts, { en: 60, limit: 12 }).map((x) => ({ puan: x.puan, kriterler: x.kriterler, part: gor(h.rows.get(x.part.id)), son: (h.byPart.get(x.part.id) || []).slice(0, 3).map(kayitGor) }));
  return { tahmin: t, kademe: spec.material ? [1, 10, 50, 100, 500, 1000, 5000].map((q) => ({ q, birim: tahmin(spec, q, h.secenek.ayar)?.birim })) : [], beklenen: beklenenGor(b, h), benzer, uyarilar: uyarilar(spec) };
}
export { hukum, benzerlik };
