// Parcadan islem listesi ve sorular cikarir. Tarayici da sunucu da bu dosyayi kullanir; iki tarafta ayni sonuc cikar.
import { MALZEMELER, YUZEYLER, geometri } from './maliyet.js';
/** Metrik dis: matkap capi (dis acilmadan once) */
export const DIS = { M2: 1.6, 'M2.5': 2.05, M3: 2.5, M4: 3.3, M5: 4.2, M6: 5, M8: 6.8, M10: 8.5, M12: 10.2, M14: 12, M16: 14, M18: 15.5, M20: 17.5, M22: 19.5, M24: 21, M27: 24, M30: 26.5, M36: 32 };
export const disCap = (m) => Number(String(m).slice(1));
/** Elle olculen caplarda (3,3 / 4,2 / 6,8 / 8,5 / 10,2) dis ihtimali cok yuksek; 2,5 / 5 / 12 gibi duz caplarda belirsiz */
const KESIN = ['M4', 'M5', 'M8', 'M10', 'M12', 'M20'];
export const SACLAR = [0.5, 0.6, 0.7, 0.8, 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50];
export const sacMi = (s) => s?.yontem === 'sac' && !!s.sheet;
export const yaz = (n, d = 2) => Number(n).toLocaleString('tr-TR', { maximumFractionDigits: d });
const uzun = (mm) => (mm >= 1000 ? `${yaz(mm / 1000)} m` : `${yaz(mm, 0)} mm`);
const disSay = (s) => (s.threads_list || []).reduce((t, x) => t + x.n, 0);

/** Tek parcada yapilacak isler: [{ k, ad, n, olcu }] */
export function islemler(s) {
  const out = [], ek = (k, ad, n, olcu) => out.push({ k, ad, n, olcu }); if (!s?.dims) return out;
  if (sacMi(s)) {
    const c = s.sheet; ek('kesim', 'Sac kesim', c.pierces || 1, `${yaz(c.t)} mm sac, ${uzun(c.cut_len)} kesim`);
    const g = new Map(); for (const b of c.bends || []) { const k = `${Math.round(b.angle)}°, ${uzun(b.len)}${b.r ? `, iç R${yaz(b.r, 1)}` : ''}`; g.set(k, (g.get(k) || 0) + (b.n || 1)); } for (const [k, n] of g) ek('bukum', 'Abkant büküm', n, k);
    const h = (s.holes || []).filter((x) => x.step && !x.center); if (h.length) ek('havsa', 'Havşa veya kademe', h.reduce((t, x) => t + x.n, 0), [...new Set(h.map((x) => `Ø${yaz(x.d)}`))].join(', '));
    const d = (s.holes || []).filter((x) => !x.step && !x.center); for (const x of d.slice(0, 12)) out.push({ k: 'delik', ad: 'Kesilen delik', n: x.n, olcu: `Ø${yaz(x.d)}`, dahil: true });
  } else {
    const g = geometri(s); ek(g.donel ? 'torna' : 'freze', g.donel ? 'Tornalama' : 'Frezeleme', 1, g.donel ? `Ø${yaz(g.dia)} × ${yaz(g.len)} mm` : `${s.dims.map((x) => yaz(x)).join(' × ')} mm`);
    if (g.donel && s.side_mill) ek('freze', 'Yandan frezeleme', 1, 'dönel parçada düz yüzey veya yan delik');
    for (const h of s.holes || []) ek('delik', h.center ? 'Merkez delik' : h.blind ? 'Kör delik' : 'Delik', h.n, `Ø${yaz(h.d)}, ${yaz(h.depth)} mm derin${h.step ? ', kademeli' : ''}`);
    if (!s.holes?.some((h) => !h.center) && s.hole_count) ek('delik', 'Delik', s.hole_count, 'çapı belirtilmedi');
  }
  for (const d of s.threads_list || []) ek('dis', `${d.m} diş`, d.n, DIS[d.m] ? `Ø${yaz(DIS[d.m])} matkap` : ''); const kalan = (s.threads || 0) - disSay(s); if (kalan > 0) ek('dis', 'Diş açma', kalan, 'ölçüsü belirtilmedi');
  for (const f of s.finishes || []) if (YUZEYLER[f]) ek('yuzey', YUZEYLER[f][0], 1, s.area ? `${yaz(s.area / 100, 0)} cm² yüzey` : '');
  if (s.tolerance && s.tolerance <= 0.02) ek('hassas', 'Hassas ölçü', 1, `±${yaz(s.tolerance, 3)} mm${s.cevap?.tolerans === 'kritik' ? ', yalnız kritik ölçüler' : ''}`);
  return out;
}

const yakin = (d, m) => Math.abs(d - DIS[m]) <= Math.max(0.06, DIS[m] * 0.012);
/** Capina gore acilabilecek dis */
export const disAdayi = (d) => Object.keys(DIS).find((m) => DIS[m] >= 1.5 && yakin(d, m)) || null;
const disAnahtar = (d) => `dis_${String(Math.round(d * 100) / 100).replace('.', '_')}`;
/**
 * Dosyada gorulen belirsizlikler. Doner: [{ id, soru, neden, secenek: [[deger, metin]], zorunlu }]
 * Yanitlanan soru listeden duser (spec.cevap).
 */
export function sorular(s) {
  const out = [], c = s?.cevap || {}, ek = (id, soru, neden, secenek, zorunlu = false, ekle = {}) => { if (c[id] === undefined) out.push({ id, soru, neden, secenek, zorunlu, ...ekle }); }; if (!s?.dims) return out;
  if (!s.material) ek('malzeme', 'Malzeme ne olsun?', s.malzeme_celiski?.length > 1 ? `Çizimde birden çok malzeme geçiyor: ${s.malzeme_celiski.filter((m) => MALZEMELER[m]).map((m) => MALZEMELER[m][0]).join(', ')}.` : 'Dosyada malzeme yazmıyor.', [], true, { tip: 'malzeme' });
  for (const f of s.farklar || []) ek(`fark_${f.id}`, `${f.dosya} ile ${f.ana} aynı değil. Hangisi doğru?`, f.metin, [['ana', f.ana], ['diger', f.dosya]], true, { tip: 'dosya', dosya: f.dosya });
  if (['stl'].includes(s.source) && !c.birim && (s.dims[0] < 6 || s.dims[0] > 2500)) ek('birim', `Parçanın en uzun kenarı ${yaz(s.dims[0])} mm mi?`, 'STL dosyasında ölçü birimi yazmaz. Bu boy alışılmadık göründü.', [['mm', 'Evet, doğru'], ['inc', 'Hayır, ölçüler inç'], ['cm', 'Hayır, ölçüler santimetre'], ['m', 'Hayır, ölçüler metre']], true, { tip: 'birim' });
  if (s.solids > 1) ek('govde', `Dosyada ${s.solids} ayrı gövde var. Nasıl üretilsin?`, 'Montaj dosyasında her parça ayrı fiyatlanır.', [['tek', 'Birlikte tek parça say'], ['ayri', 'Ayrı parçalar, tek tek yükleyeceğim']], true);
  if (s.acik_kenar > 0) ek('acik', 'Modelin yüzeyi tam kapalı değil. Yine de devam edilsin mi?', `${s.acik_kenar} açık kenar var; hacim ve ağırlık şaşabilir. Mümkünse STEP yükleyin.`, [['devam', 'Evet, bu dosyayla devam'], ['yeni', 'Yeni dosya yükleyeceğim']]);
  if (s.sheet && !c.yontem && !kesinSac(s)) { const k = s.sheet; ek('yontem', k.bends?.length ? 'Parça sacdan bükülerek mi yapılsın?' : 'Parça sacdan mı kesilsin?', k.bends?.length ? `${yaz(k.t)} mm eşit kalınlıkta ve ${k.bends.length} kıvrımı var, ama köşeleri keskin.` : `${yaz(k.t)} mm kalınlıkta düz plaka. Sacdan kesim genelde ucuzdur, frezede kenarlar daha düzgün ve hassas çıkar.`, [['sac', k.bends?.length ? 'Sac kesim ve büküm' : 'Sacdan kesilsin'], ['talas', 'Frezede işlensin']], true); }
  if (sacMi(s)) {
    const t = s.sheet.t, y = SACLAR.reduce((a, x) => (Math.abs(x - t) < Math.abs(a - t) ? x : a)); if (Math.abs(y - t) > 0.03 && t < 50) ek('kalinlik', `${yaz(t)} mm sac piyasada bulunmaz. ${yaz(y)} mm kullanılsın mı?`, 'Standart kalınlık hem ucuz hem hızlı bulunur.', [['standart', `Evet, ${yaz(y)} mm olsun`], ['aynen', `Hayır, ${yaz(t)} mm şart`]], true);
    const r = Math.min(...(s.sheet.bends || []).map((b) => b.r ?? 1e9)), sert = ['al7075', 'hardox', 'ti5'].includes(s.material) ? 3 : MALZEMELER[s.material]?.[1] === 'aluminyum' ? 1 : 0.6; if (r < 1e9 && r < t * sert - 0.01) ek('radyus', `İç büküm yarıçapı R${yaz(r, 1)} şart mı?`, `Bu malzemede ${yaz(t)} mm sac için en az R${yaz(t * sert, 1)} önerilir, daha küçüğü çatlatabilir.`, [['serbest', 'Atölyenin takımına göre olsun'], ['sart', 'Evet, bu yarıçap şart']]);
  }
  // Dis: matkap capindaki delikler
  const L = s.threads_list || [], grup = new Map(); for (const h of s.holes || []) { if (h.center) continue; const m = disAdayi(h.d); if (m) grup.set(m, { m, d: h.d, n: (grup.get(m)?.n || 0) + h.n }); }
  for (const g of grup.values()) { const v = L.find((x) => x.m === g.m)?.n || 0; if (v >= g.n || (s.threads || 0) - disSay(s) > 0) continue; ek(disAnahtar(g.d), `${g.n - v} adet Ø${yaz(g.d)} deliğe ${g.m} diş açılacak mı?`, `Ø${yaz(DIS[g.m])}, ${g.m} dişin matkap çapıdır.${v ? ` Çizimde ${v} adet ${g.m} yazıyor.` : ''}`, [[g.m, `Evet, ${g.m} diş`], ['duz', 'Hayır, düz delik']], KESIN.includes(g.m), { tip: 'dis', m: g.m, n: g.n }); }
  if (s.source !== 'elle' && s.source !== 'dxf' && s.hole_count !== null && s.shape !== 'donel') for (const x of L) { if (!DIS[x.m]) continue; const n = (s.holes || []).filter((h) => !h.center && (Math.abs(h.d - DIS[x.m]) < 0.35 || Math.abs(h.d - disCap(x.m)) < 0.35)).reduce((t, h) => t + h.n, 0); if (n < x.n) ek(`uyum_${x.m.replace('.', '_')}`, `${x.n} adet ${x.m} diş yazıyor, modelde ${n ? `yalnız ${n}` : 'buna uygun'} delik ${n ? 'var' : 'yok'}. Hangisi doğru?`, 'Çizim ile model birbirini tutmuyor.', [['cizim', `Çizim doğru, ${x.n} adet ${x.m}`], ['model', n ? `Model doğru, ${n} adet` : 'Model doğru, bu diş yok']], true, { tip: 'uyum', m: x.m, n }); }
  if (s.tolerance && s.tolerance <= 0.01) ek('tolerans', `±${yaz(s.tolerance, 3)} mm bütün ölçüler için mi geçerli?`, 'Yalnız gerekli ölçülere verilirse fiyat belirgin düşer.', [['kritik', 'Hayır, yalnız çizimde işaretli ölçüler'], ['hepsi', 'Evet, bütün ölçüler']]);
  for (const q of s.yz_soru || []) ek(q.id, q.soru, 'Yapay zekâ çizimi incelerken sordu.', (q.secenek || []).map((x) => [x, x]), !!q.kritik, { tip: 'yz' });
  return out;
}
/** Kosulsuz sac sayilan parcalar: radyuslu bukumlu, veya ince ve duz */
export const kesinSac = (s) => { const k = s.sheet; if (!k) return false; return k.bends?.length ? !k.keskin : k.t <= 6 && !(s.tolerance && s.tolerance <= 0.05); };
/** Ilk okumada yontem: sac kesinse sac, degilse kullanici yanitlayana kadar talasli */
export const yontemSec = (s) => (s.cevap?.yontem ? (s.cevap.yontem === 'sac' && s.sheet ? 'sac' : 'talas') : kesinSac(s) ? 'sac' : 'talas');

/** Yaniti kaydeder ve parcaya uygular. Gecersiz yanit null doner. */
export function cevapla(s, id, deger) {
  const q = sorular(s).find((x) => x.id === id); if (!q || typeof deger !== 'string' || !deger.trim()) return null; const v = deger.trim().slice(0, 300); if (q.secenek.length && !q.secenek.some(([k]) => k === v) && q.tip !== 'yz') return null;
  if (q.tip === 'malzeme') return MALZEMELER[v] ? { ...s, material: v } : null;
  const o = { ...s, cevap: { ...(s.cevap || {}), [id]: v } }, dis = (m, n) => { const l = (s.threads_list || []).filter((x) => x.m !== m); if (n > 0) l.push({ m, n }); const once = disSay(s); o.threads_list = l; o.threads = Math.max(0, (s.threads || 0) - once) + l.reduce((t, x) => t + x.n, 0); };
  if ((id === 'govde' && v === 'ayri') || (id === 'acik' && v === 'yeni') || (q.tip === 'birim' && v !== 'mm') || (q.tip === 'dosya' && v === 'diger')) return null; // bunlar yeni dosya ister, istemci cozer
  if (q.tip === 'dis' && v === q.m) dis(q.m, q.n);
  if (q.tip === 'uyum' && v === 'model') dis(q.m, q.n);
  if (id === 'yontem') o.yontem = v === 'sac' ? 'sac' : 'talas';
  if (id === 'kalinlik' && v === 'standart') { const y = SACLAR.reduce((a, x) => (Math.abs(x - s.sheet.t) < Math.abs(a - s.sheet.t) ? x : a)); o.sheet = { ...s.sheet, t: y }; }
  return o;
}
export const eksikSoru = (s) => sorular(s).filter((q) => q.zorunlu);
const TEKRAR = { yontem: ['Üretim yöntemi', { sac: 'Sac', talas: 'Talaşlı' }], kalinlik: ['Sac kalınlığı', { standart: 'Standart kalınlık kullanılsın', aynen: 'Kalınlık aynen kalsın' }], radyus: ['Büküm yarıçapı', { serbest: 'Atölyenin takımına göre', sart: 'Çizimdeki yarıçap şart' }], tolerans: ['Hassas tolerans', { kritik: 'Yalnız çizimde işaretli ölçüler', hepsi: 'Bütün ölçüler' }], govde: ['Gövdeler', { tek: 'Birlikte tek parça' }], acik: ['Model', { devam: 'Açık kenarlara rağmen bu dosya geçerli' }], birim: ['Ölçü birimi', { mm: 'mm, doğrulandı' }] };
/** Atolyeye gosterilen soru-yanit listesi */
export function yanitlar(s) {
  const out = []; for (const [k, v] of Object.entries(s?.cevap || {})) { const t = TEKRAR[k], y = (s.yz_soru || []).find((q) => q.id === k); if (t) out.push([t[0], t[1][v] || v]); else if (y) out.push([y.soru, v]); else if (k.startsWith('dis_')) out.push([`Ø${k.slice(4).replace('_', ',')} delikler`, v === 'duz' ? 'Düz delik, diş yok' : `${v} diş açılacak`]); else if (k.startsWith('uyum_')) out.push([`${k.slice(5).replace('_', '.')} diş sayısı`, v === 'cizim' ? 'Çizimdeki geçerli' : 'Modeldeki geçerli']); else if (k.startsWith('fark_')) out.push(['Dosyalar farklı', 'Ana model geçerli']); } return out;
}
/** Yapay zekanin sordugu soru malzemeyi mi soruyor? (site bunu zaten kendi sorar) */
export const malzemeSorusu = (q) => /malzeme|alaşım|(çelik|çeliğin|metal|metalin|alüminyum|alüminyumun|paslanmaz)\s+(kalite|cins|tür|sınıf|numara)/i.test(q.soru) || (q.secenek?.length > 1 && q.secenek.every((x) => /\b(st\s?\d\d|s\d{3}|c45|10[1-6]0|41[34]0|30[34]|316|60[68][0-9]|7075|5083|1\.\d{4}|ms58)\b/i.test(x)));
