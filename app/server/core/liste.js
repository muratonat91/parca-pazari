// Atolyenin fiyat listesi: delik, dis, kesim, bukum ve makine saati ucretlerinden parca fiyati cikarir. Listede karsiligi olmayan is "eksik" sayilir.
import { MALZEMELER, VARSAYILAN, YUZEYLER, delmeSn, geometri, kesimHizi, matOf, tahmin } from './maliyet.js';
import { disCap, sacMi, yaz } from './islem.js';
import { sacGrup } from './uyum.js';
export const SAC_GRUP = { celik: 'Çelik', paslanmaz: 'Paslanmaz', aluminyum: 'Alüminyum', bakir: 'Bakır, pirinç' }, KESIM_T = [1, 2, 3, 4, 6, 8, 10, 15, 20], DELIK_D = [6, 12, 25, 60], DIS_M = [4, 6, 10, 16, 30], BUKUM_L = [300, 1000, 2000, 4000], INDIRIM = [10, 50, 200, 1000], SAAT = { torna: 'Torna', freze3: '3 eksen freze', freze4: '4 eksen freze', freze5: '5 eksen freze', tornafreze: 'Torna-freze' };
const y = (n, b = 1) => Math.max(b, Math.round(n / b) * b), y2 = (n) => (n >= 100 ? y(n, 5) : n >= 10 ? y(n) : Math.round(n * 10) / 10);
/** Baslangic listesi: sitenin genel maliyet degerlerinden. Atolye kendi fiyatiyla degistirir. */
export function baslangic(ayar = {}) {
  const o = { ...VARSAYILAN, ...(ayar.oran || {}) }, k = (1 + o.genel_gider / 100) * (1 + o.kar / 100), dk = (o.freze3_saat / 60) * k, laz = (o.lazer_saat / 60) * k, abk = (o.abkant_saat / 60) * k;
  return {
    saat: Object.fromEntries(Object.keys(SAAT).map((x) => [x, y(o[`${x}_saat`] * k, 10)])), hazirlik: { talas: y((o.tezgah_baglama_dk / 60) * o.hazirlik_saat * k, 10), sac: y((o.sac_hazirlik_dk / 60) * o.hazirlik_saat * k, 10), abkant: y((o.bukum_ayar_dk / 60) * o.hazirlik_saat * k, 10) },
    malzeme: Object.fromEntries(Object.keys(MALZEMELER).map((x) => [x, y2(matOf(x, ayar).fiyat * 1.1)])), fire: o.fire,
    delik: Object.fromEntries(DELIK_D.map((d, i) => [d, y2(dk * [0.25, 0.35, 0.8, 1.6][i])])), dis: Object.fromEntries(DIS_M.map((d, i) => [d, y2(dk * [0.35, 0.3, 0.35, 0.5, 0.9][i])])),
    kesim: Object.fromEntries(Object.keys(SAC_GRUP).map((g) => [g, Object.fromEntries(KESIM_T.map((t) => [t, (g === 'bakir' && t > 6) || (g !== 'celik' && t > 12) ? null : y2(laz / kesimHizi(g, t))]))])), delme: y2((laz * delmeSn(3)) / 60),
    bukum: Object.fromEntries(BUKUM_L.map((l) => [l, y2(abk * (0.35 + Math.min(0.6, l / 3000)))])), yuzey: Object.fromEntries(Object.entries(YUZEYLER).filter(([f]) => f !== 'yok' && f !== 'isil').map(([f, z]) => [f, { dm2: y2(z[1]), en_az: y(z[2], 10) }])),
    indirim: { 10: 0, 50: 3, 200: 6, 1000: 10 }, tolerans: { 0.05: 10, 0.02: 30, 0.01: 60 }, kapali: [],
  };
}
const sinir = (v, ust) => { const n = Number(String(v).replace(',', '.')); return v === null || v === '' || v === undefined || !Number.isFinite(n) || n < 0 || n > ust ? null : Math.round(n * 100) / 100; };
/** Gelen listeyi izinli alanlara indirger; bos birakilan fiyat null kalir ve o is otomatik fiyatlanmaz */
export function temizListe(b, ayar) {
  const T = baslangic(ayar), g = b && typeof b === 'object' ? b : {}, al = (t, v, ust = 1e6) => Object.fromEntries(Object.keys(t).map((k) => [k, sinir(v?.[k], ust)]));
  return { saat: al(T.saat, g.saat), hazirlik: al(T.hazirlik, g.hazirlik), malzeme: al(T.malzeme, g.malzeme), fire: sinir(g.fire, 100) ?? 0, delik: al(T.delik, g.delik), dis: al(T.dis, g.dis), kesim: Object.fromEntries(Object.keys(T.kesim).map((k) => [k, al(T.kesim[k], g.kesim?.[k])])), delme: sinir(g.delme, 1e5), bukum: al(T.bukum, g.bukum),
    yuzey: Object.fromEntries(Object.keys(T.yuzey).map((k) => [k, { dm2: sinir(g.yuzey?.[k]?.dm2, 1e5), en_az: sinir(g.yuzey?.[k]?.en_az, 1e6) ?? 0 }])), indirim: al(T.indirim, g.indirim, 60), tolerans: al(T.tolerans, g.tolerans, 500) };
}
const basamak = (t, v) => { const k = Object.keys(t).map(Number).sort((a, b) => a - b).find((x) => v <= x + 1e-6); return k === undefined ? null : t[k]; };
/** Doner: { birim, toplam, kalemler: [{ ad, adet, tek, tutar }], eksik: [] }  (tutarlar bir parca icin, TL) */
export function hesap(s, qty, L, ayar = {}) {
  const m = matOf(s.material, ayar), t = tahmin(s, qty, ayar), K = [], eksik = []; if (!m || !t) return { birim: null, kalemler: [], eksik: ['Malzeme veya ölçü eksik'] };
  const ek = (ad, adet, tek, neden = ad) => { if (tek === null || tek === undefined) { eksik.push(neden); return; } if (adet > 0 && tek > 0) K.push({ ad, adet, tek, tutar: adet * tek }); };
  ek(`${m.ad} (kg)`, Math.round(t.kg * (1 + (L.fire || 0) / 100) * 1000) / 1000, L.malzeme?.[s.material], `${m.ad} kg fiyatı`); let zam = 0;
  if (sacMi(s)) {
    const c = s.sheet, g = sacGrup(m.grup); ek(`${yaz(c.t)} mm sac kesim (m)`, Math.round(c.cut_len) / 1000, g ? basamak(L.kesim?.[g] || {}, c.t) : null, `${yaz(c.t)} mm ${m.ad} kesim`); ek('Delme', c.pierces || 1, L.delme);
    for (const b of c.bends || []) ek(`Büküm ${yaz(b.len, 0)} mm`, b.n || 1, basamak(L.bukum || {}, b.len), `${yaz(b.len, 0)} mm büküm`); ek('Sac hazırlık payı', 1, L.hazirlik?.sac === null || L.hazirlik?.sac === undefined ? null : L.hazirlik.sac / qty, 'Sac hazırlık'); if (c.bends?.length) ek('Abkant ayar payı', 1, L.hazirlik?.abkant === null || L.hazirlik?.abkant === undefined ? null : L.hazirlik.abkant / qty, 'Abkant ayarı');
    for (const h of (s.holes || []).filter((h) => h.step && !h.center)) ek(`Ø${yaz(h.d)} havşa`, h.n, basamak(L.delik || {}, h.d), `Ø${yaz(h.d)} havşa`);
  } else {
    ek('Makine süresi (dk)', Math.round(t.govde_dk * 100) / 100, L.saat?.[t.makine] === null || L.saat?.[t.makine] === undefined ? null : L.saat[t.makine] / 60, `${SAAT[t.makine] || t.makine} saat ücreti`); ek(`Bağlama payı (${t.setup} bağlama)`, 1, L.hazirlik?.talas === null || L.hazirlik?.talas === undefined ? null : (L.hazirlik.talas * t.setup) / qty, 'Bağlama ücreti');
    for (const h of s.holes || []) { const u = basamak(L.delik || {}, h.d), derin = Math.max(1, h.depth / h.d / 4); ek(`Ø${yaz(h.d)} delik`, h.n, u === null ? null : u * derin, `Ø${yaz(h.d)} delik`); } if (!s.holes?.length && s.hole_count) eksik.push('Delik çapları belli değil');
  }
  let kalan = s.threads || 0; for (const d of s.threads_list || []) { ek(`${d.m} diş`, d.n, basamak(L.dis || {}, disCap(d.m)), `${d.m} diş`); kalan -= d.n; } if (kalan > 0) eksik.push('Diş ölçüsü belli değil');
  const g = geometri(s); for (const f of s.finishes || []) { const z = L.yuzey?.[f], ad = YUZEYLER[f]?.[0] || f; if (!z || z.dm2 === null || z.dm2 === undefined) { eksik.push(ad); continue; } ek(ad, 1, Math.max((g.area / 10000) * z.dm2, (z.en_az || 0) / qty)); }
  if (s.tolerance && s.cevap?.tolerans !== 'kritik') { const k = Object.keys(L.tolerans || {}).map(Number).sort((a, b) => a - b).find((x) => s.tolerance <= x + 1e-9); if (k !== undefined) { if (L.tolerans[k] === null) eksik.push(`±${yaz(k)} mm tolerans`); else zam = L.tolerans[k]; } }
  let top = K.reduce((a, x) => a + x.tutar, 0); if (zam) { K.push({ ad: `Hassas tolerans (+%${zam})`, adet: 1, tek: (top * zam) / 100, tutar: (top * zam) / 100 }); top *= 1 + zam / 100; }
  const ind = Object.keys(L.indirim || {}).map(Number).filter((x) => qty >= x).sort((a, b) => b - a).map((x) => L.indirim[x])[0]; if (ind > 0) { K.push({ ad: `Adet indirimi (%${ind})`, adet: 1, tek: (-top * ind) / 100, tutar: (-top * ind) / 100 }); top *= 1 - ind / 100; }
  const birim = top < 100 ? Math.round(top * 100) / 100 : Math.round(top * 10) / 10; return { birim: eksik.length ? null : birim, ara: birim, toplam: birim * qty, kalemler: K.map((x) => ({ ...x, tek: Math.round(x.tek * 1e4) / 1e4, tutar: Math.round(x.tutar * 1e4) / 1e4 })), eksik: [...new Set(eksik)] };
}
/** Insan gozu isteyen parcalar kendiliginden fiyatlanmaz */
export function suphe(s) {
  const n = []; if (s.source === 'elle') n.push('Model yok, ölçüler elle girilmiş'); if ((s.surface?.free || 0) > 0.25) n.push('Serbest yüzey oranı yüksek'); if (s.tolerance && s.tolerance <= 0.01) n.push('Tolerans çok dar'); if (s.min_wall && s.min_wall < 0.8 && !sacMi(s)) n.push('Çok ince duvar'); if (s.solids > 1) n.push('Birden çok gövde'); if (s.yz_soru?.length) n.push('Alıcı, çizimle ilgili soruları yanıtlamış'); if (s.acik_kenar > 0) n.push('Model kapalı değil'); if (sacMi(s) && s.sheet.bends?.some((b) => b.angle > 135)) n.push('Çok dar büküm');
  if (!sacMi(s) && s.source === 'stl') n.push('STL modelde ölçüler yaklaşıktır'); return n;
}
