// Tahmini uretim maliyeti: malzeme + makine suresi + hazirlik + yuzey islemi. Butun birim degerler yonetim panelinden degisir.
export const MALZEMELER = {
  al6061: ['Alüminyum 6061 / 6082', 'aluminyum', 2.7, 320, 1], al7075: ['Alüminyum 7075', 'aluminyum', 2.81, 480, 0.95], al5083: ['Alüminyum 5083', 'aluminyum', 2.66, 330, 0.9],
  st37: ['Çelik St37 / S235', 'celik', 7.85, 48, 0.42], c1040: ['Çelik 1040 / C45', 'celik', 7.85, 55, 0.36], c4140: ['Çelik 4140 / 42CrMo4', 'celik', 7.85, 78, 0.27], c1_2379: ['Takım çeliği 1.2379', 'takim', 7.7, 260, 0.14], hardox: ['Hardox 400', 'takim', 7.85, 120, 0.14],
  ss304: ['Paslanmaz 304', 'paslanmaz', 7.93, 190, 0.2], ss316: ['Paslanmaz 316L', 'paslanmaz', 7.98, 270, 0.18], ti5: ['Titanyum Gr5', 'titanyum', 4.43, 2800, 0.08],
  pirinc: ['Pirinç MS58', 'bakir', 8.47, 480, 1.1], bakir: ['Bakır', 'bakir', 8.96, 620, 0.6], bronz: ['Bronz', 'bakir', 8.8, 760, 0.6], ggg40: ['Sfero döküm GGG40', 'dokum', 7.1, 70, 0.4], gg25: ['Pik döküm GG25', 'dokum', 7.2, 60, 0.45],
  pom: ['POM (Delrin)', 'plastik', 1.41, 260, 1.8], pa6: ['PA6 (Kestamid)', 'plastik', 1.15, 240, 1.6], pe1000: ['PE1000', 'plastik', 0.95, 180, 1.8], ptfe: ['PTFE (Teflon)', 'plastik', 2.2, 900, 1.6], peek: ['PEEK', 'plastik', 1.32, 7500, 1.1],
};
export const GRUPLAR = { aluminyum: 'Alüminyum', celik: 'Çelik', takim: 'Takım çeliği', paslanmaz: 'Paslanmaz', titanyum: 'Titanyum', bakir: 'Bakır, pirinç, bronz', dokum: 'Döküm', plastik: 'Plastik' };
export const YUZEYLER = { yok: ['Yok', 0, 0], capak: ['Çapak alma', 6, 250], eloksal: ['Eloksal', 32, 900], sert_eloksal: ['Sert eloksal', 60, 1500], galvaniz: ['Galvaniz / çinko', 16, 700], nikel: ['Nikel kaplama', 45, 1200], siyah: ['Siyahlatma', 14, 600], boya: ['Elektrostatik boya', 24, 800], kumlama: ['Kumlama', 12, 400], isil: ['Isıl işlem', 0, 1500], taslama: ['Taşlama', 70, 900] };
export const VARSAYILAN = { torna_saat: 1300, freze3_saat: 1500, freze4_saat: 1900, freze5_saat: 2800, tornafreze_saat: 2200, hazirlik_saat: 1100, tezgah_baglama_dk: 35, program_dk: 30, genel_gider: 22, kar: 18, fire: 5, lazer_saat: 2600, abkant_saat: 1200, sac_hazirlik_dk: 15, bukum_ayar_dk: 12 };
const num = (v, d) => (Number.isFinite(v) && v > 0 ? v : d);
export const matOf = (key, ayar = {}) => { const m = MALZEMELER[key]; return m && { key, ad: m[0], grup: m[1], yogunluk: m[2], fiyat: num(ayar.malzeme?.[key], m[3]), kolaylik: m[4] }; };
const TOL = [[0.01, 1.7], [0.02, 1.4], [0.05, 1.18], [0.1, 1.05]], RA = [[0.4, 1.35], [0.8, 1.2], [1.6, 1.07]];
const factor = (table, v) => (v ? table.find(([x]) => v <= x)?.[1] || 1 : 1);

export function geometri(p) {
  const [L, W, H] = p.dims, donel = p.shape === 'donel', dia = p.dia || W, len = p.length || L;
  const env = donel ? (Math.PI / 4) * dia * dia * len : L * W * H, vol = Math.min(num(p.volume, env * (donel ? 0.72 : 0.6)), env);
  return { L, W, H, donel, dia, len, env, vol, area: num(p.area, donel ? Math.PI * dia * len + (Math.PI / 2) * dia * dia : 2 * (L * W + L * H + W * H) * 1.15) };
}
/** Lazer kesim hizi (m/dk) ve delme suresi (sn): 3-6 kW fiber lazer ortalamasi */
export const kesimHizi = (grup, t) => Math.min(30, ({ aluminyum: 20, celik: 20, takim: 16, paslanmaz: 20, titanyum: 14, bakir: 11 }[grup] || 12) / t ** 1.15);
export const delmeSn = (t) => 0.3 + 0.12 * t ** 1.2;
const yuzeyTutar = (p, area, kg, qty) => { let y = 0; for (const f of p.finishes || []) { const z = YUZEYLER[f]; if (z) y += Math.max((area / 10000) * z[1] + (f === 'isil' ? kg * 45 : 0), z[2] / qty); } return y; };
function sacTahmin(p, qty, m, o) {
  const s = p.sheet, [w, h] = s.flat, kg = ((w + 10) * (h + 10) * s.t / 1e6) * m.yogunluk, malzeme = kg * m.fiyat * (1 + o.fire / 100) * 1.12, bukum = (s.bends || []).reduce((t, b) => t + (b.n || 1), 0);
  const kesim = s.cut_len / 1000 / kesimHizi(m.grup, s.t) + ((s.pierces || 1) * delmeSn(s.t)) / 60 + 0.15, buk = (s.bends || []).reduce((t, b) => t + (b.n || 1) * (0.3 + Math.min(0.6, b.len / 3000) + (s.t > 6 ? 0.2 : 0)), 0) * (kg > 15 ? 1.6 : 1), havsa = (p.holes || []).filter((x) => x.step && !x.center).reduce((t, x) => t + x.n, 0) * 0.25, dis = (p.threads || 0) * 0.3;
  const zor = p.tolerance && p.tolerance <= 0.1 ? 1.15 : 1, cesit = new Set((s.bends || []).map((b) => `${Math.round(b.angle)}:${Math.round(b.len / 100)}`)).size, isleme = (kesim / 60) * o.lazer_saat * zor + ((buk + havsa + dis) / 60) * o.abkant_saat * zor, hazirlik = ((o.sac_hazirlik_dk + (bukum ? o.bukum_ayar_dk + Math.min(4, cesit) * 4 : 0) + (dis ? 8 : 0)) / 60) * o.hazirlik_saat / qty;
  const net = (s.area_flat * s.t / 1e6) * m.yogunluk, yuzey = yuzeyTutar(p, p.area || s.area_flat * 2, net, qty), k = (1 + o.genel_gider / 100) * (1 + o.kar / 100), indirim = Math.max(0.8, 1 - 0.035 * Math.log10(Math.max(1, qty))), birim = malzeme * 1.1 + isleme * indirim * k + hazirlik * k + yuzey * 1.1;
  return { birim, alt: birim * 0.75, ust: birim * 1.35, malzeme: malzeme * 1.1, isleme: isleme * indirim * k, hazirlik: hazirlik * k, yuzey: yuzey * 1.1, dakika: (kesim + buk + havsa + dis) * zor, govde_dk: kesim, kg, net_kg: net, makine: 'lazer', setup: bukum ? 2 : 1 };
}
/** Doner: birim fiyat (TL, KDV haric) ve kalemleri. Olcu veya malzeme yoksa null. */
export function tahmin(p, qty, ayar = {}) {
  const m = matOf(p.material, ayar); if (!m || !p.dims || p.dims.length !== 3 || !(qty > 0)) return null;
  const o = { ...VARSAYILAN, ...Object.fromEntries(Object.entries(ayar.oran || {}).filter(([, v]) => Number.isFinite(v) && v >= 0)) }, g = geometri(p);
  if (p.yontem === 'sac' && p.sheet) return sacTahmin(p, qty, m, o);
  const stock = g.donel ? (Math.PI / 4) * (g.dia + 3) ** 2 * (g.len + 5) : (g.L + 5) * (g.W + 5) * (g.H + 3);
  const kg = (stock / 1e6) * m.yogunluk, malzeme = kg * m.fiyat * (1 + o.fire / 100);
  const removed = Math.max(stock - g.vol, 0) / 1000, small = Math.min(1, Math.max(0.12, Math.cbrt(g.env / 1e6))); // kucuk parcada takim da kucuktur
  const kaba = removed / (150 * m.kolaylik * small), ince = g.area / 100 / (90 * Math.sqrt(m.kolaylik) * Math.sqrt(small));
  let delik = 0; const hs = p.holes?.length ? p.holes : p.hole_count ? [{ d: 8, depth: Math.min(g.H, 40), n: p.hole_count }] : [];
  for (const h of hs) delik += h.n * (0.1 + (h.depth / (260 * Math.sqrt(m.kolaylik))) * Math.max(1, h.depth / h.d / 4) + (h.step ? 0.15 : 0) + (h.d > 20 ? 0.6 : 0));
  delik += (p.threads || 0) * 0.28;
  const setup = g.donel ? (p.side_mill ? 2 : 1) : Math.min(5, Math.max(p.volume && p.volume / g.env > 0.985 && !p.hole_count ? 1 : 2, (p.hole_dirs || 1) + 1)), five = !g.donel && ((p.surface?.free || 0) > 0.25 || (p.hole_dirs || 0) > 3);
  const makine = five ? 'freze5' : g.donel ? (p.side_mill ? 'tornafreze' : 'torna') : (p.hole_dirs || 0) > 1 ? 'freze4' : 'freze3';
  const zor = (p.cevap?.tolerans === 'kritik' ? 1 + (factor(TOL, p.tolerance) - 1) * 0.4 : factor(TOL, p.tolerance)) * factor(RA, p.roughness) * (1 + Math.min(0.6, (p.surface?.free || 0))) * (p.min_wall && p.min_wall < 1.5 ? 1.25 : 1);
  const dakika = (kaba + ince + delik) * zor + 0.7 * setup, isleme = (dakika / 60) * o[`${makine}_saat`], hazirlik = ((o.tezgah_baglama_dk * setup + o.program_dk) / 60) * o.hazirlik_saat / qty;
  const yuzey = yuzeyTutar(p, g.area, (g.vol / 1e6) * m.yogunluk, qty);
  const k = (1 + o.genel_gider / 100) * (1 + o.kar / 100), indirim = Math.max(0.8, 1 - 0.035 * Math.log10(Math.max(1, qty)));
  const birim = (malzeme * 1.1 + isleme * indirim * k + hazirlik * k + yuzey * 1.1);
  return { birim, alt: birim * 0.75, ust: birim * 1.35, malzeme: malzeme * 1.1, isleme: isleme * indirim * k, hazirlik: hazirlik * k, yuzey: yuzey * 1.1, dakika, govde_dk: (kaba + ince) * zor + 0.7 * setup, kg, net_kg: (g.vol / 1e6) * m.yogunluk, makine, setup };
}
/** Uretime uygunluk uyarilari */
export function uyarilar(p) {
  const out = [], add = (seviye, metin) => out.push({ seviye, metin }); if (!p.dims) return out;
  const g = geometri(p);
  if (p.yontem === 'sac' && p.sheet) {
    const s = p.sheet, kucuk = (p.holes || []).filter((h) => !h.step && !h.center && h.d < s.t * (MALZEMELER[p.material]?.[1] === 'aluminyum' || MALZEMELER[p.material]?.[1] === 'paslanmaz' ? 1 : 0.8)); if (kucuk.length) add('orta', `Ø${String(kucuk[0].d).replace('.', ',')} mm delik, ${String(s.t).replace('.', ',')} mm sac için küçük. Lazer yerine matkapla delinmesi gerekebilir.`);
    if (s.t > 25) add('orta', `${s.t} mm sacı az sayıda atölye keser; plazma veya su jeti gerekebilir.`); if (s.bends?.some((b) => b.angle > 135)) add('orta', 'Çok dar açılı büküm var; özel takım gerekebilir.');
    if (p.tolerance && p.tolerance < 0.1) add('orta', 'Sac kesim ve bükümde ±0,1 mm altı tolerans zor tutulur. Kritik ölçüler sonradan işlenebilir.'); if (p.solids > 1) add('yuksek', `Dosyada ${p.solids} ayrı gövde var; her parçayı ayrı yükleyin.`); return out;
  }
  for (const h of p.holes || []) {
    const name = `Ø${String(h.d).replace('.', ',')} mm delik`; if (h.depth / h.d > 10) add('yuksek', `${name}: derinliği çapının ${Math.round(h.depth / h.d)} katı. Derin delik işlemi gerekir; mümkünse sığlaştırın veya iki taraftan deldirin.`); else if (h.depth / h.d > 6) add('orta', `${name}: derinliği çapının ${Math.round(h.depth / h.d)} katı, süreyi uzatır.`);
    if (h.d < 1) add('yuksek', `${name}: 1 mm altındaki delikte takım kolay kırılır.`);
  }
  const plastik = MALZEMELER[p.material]?.[1] === 'plastik', limit = plastik ? 1.5 : 0.8;
  if (p.min_wall && p.min_wall < limit) add('yuksek', `En ince duvar ${String(p.min_wall).replace('.', ',')} mm. ${plastik ? 'Plastikte' : 'Metalde'} en az ${String(limit).replace('.', ',')} mm önerilir, işlerken esner.`);
  if (p.min_radius && p.min_radius < 1) add('orta', `İç köşe radyüsü ${String(p.min_radius).replace('.', ',')} mm. Çok ince takım ister; 1 mm ve üstü daha ucuza işlenir.`);
  if (g.donel && g.len / g.dia > 12) add('orta', `Boy/çap oranı ${Math.round(g.len / g.dia)}. Mil esneyebilir; punta veya yatak gerekir.`);
  if (!g.donel && g.L / g.H > 25) add('orta', `Parça çok ince (${Math.round(g.L / g.H)}:1). İşlendikten sonra çarpılabilir.`);
  if (p.volume && p.volume / g.env < 0.12) add('orta', `Kütüğün %${Math.round((1 - p.volume / g.env) * 100)} kadarı talaş olacak. Döküm veya kaynaklı yapı daha ucuz olabilir.`);
  if (p.tolerance && p.tolerance <= 0.01) add('orta', 'Genel tolerans 0,01 mm veya altında. Yalnızca gerekli ölçülere verilirse fiyat düşer.');
  if (p.solids > 1) add('yuksek', `Dosyada ${p.solids} ayrı gövde var. Montaj ise her parçayı ayrı yükleyin; ölçüler hepsinin toplamıdır.`);
  if (p.surface && p.surface.free > 0.25) add('orta', 'Serbest form yüzey oranı yüksek; 5 eksen veya uzun yüzey işleme gerekebilir.');
  return out;
}
