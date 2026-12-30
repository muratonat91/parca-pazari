// Bir parcanin birden cok dosyasi (STEP + STL + DXF + PDF) ile kaydedilmeden onceki hali. Arayuzden bagimsizdir, ayrica denenir.
import { MALZEMELER } from '../server/core/maliyet.js';
import { cevapla, islemler, sorular, yaz, yontemSec } from '../server/core/islem.js';

/** Turkce sayi yazimi: 1.250 = bin iki yuz elli, 3.5 ve 3,5 = uc bucuk */
export const nk = (v) => { const t = String(v ?? '').replace(/\s|TL|₺/g, ''), n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^[1-9]\d{0,2}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t); return Number.isFinite(n) ? n : 0; };
const UZANTI = { step: 'step', stp: 'step', brep: 'brep', brp: 'brep', igs: 'iges', iges: 'iges', stl: 'stl', dxf: 'dxf' };
/** Ana model onceligi: yuzey bilgisi tasiyan dosya once gelir */
export const SIRA = ['step', 'brep', 'iges', 'stl', 'dxf'];
export const dosyaTuru = (ad) => UZANTI[/\.([a-z0-9]+)$/i.exec(ad)?.[1].toLowerCase()] || null;
export const kodu = (ad) => ad.replace(/\.[^.]+$/, '').slice(0, 60);

const EK = /-(?:rev-?[a-z0-9]{1,2}|v\d{1,2}|3d|2d|model|resim|resmi|teknik|cizim|cizimi|drawing|acinim|acilim|kesim|flat|profil|kati|montaj|son|final|step|stp|stl|dxf|pdf|iges|igs)$/;
const duz = (ad) => ad.replace(/\.[^.]+$/, '').toLocaleLowerCase('tr').replace(/[çğıöşü]/g, (c) => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' })[c]).replace(/\((\d+)\)$/, '').replace(/[\s_.]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
/** "PLK-120_revA teknik resim.pdf" -> "plk-120" */
export function taban(ad) { let s = duz(ad); while (EK.test(s)) s = s.replace(EK, ''); return s; }
/** Cizim adi modelin adiyla basliyorsa onundur; PLK-12 ile PLK-120 karismaz */
export const cizimEslesir = (model, cizim) => { const a = taban(model), b = taban(cizim); return a === b || (b.startsWith(a) && !/[a-z0-9]/.test(b[a.length])) || (a.startsWith(b) && !/[a-z0-9]/.test(a[b.length])); };

const KENAR = ['En uzun kenar', 'Orta kenar', 'En kısa kenar'], sirali = (d) => [...d].sort((a, b) => b - a);
/** Iki model ayni parca ama birimi farkli mi? Doner: carpan (or. 25.4) veya null */
export function birimOrani(a, b) { const A = sirali(a.dims), B = sirali(b.dims); return [25.4, 10, 1000, 1 / 25.4, 0.1, 0.001].find((k) => A.every((v, i) => Math.abs(v / B[i] / k - 1) < 0.01)) || null; }
export function fark(a, b) {
  const A = sirali(a.dims), B = sirali(b.dims), n = []; A.forEach((v, i) => { if (Math.abs(v - B[i]) > Math.max(0.15, v * 0.005)) n.push(`${KENAR[i]} ${yaz(v)} / ${yaz(B[i])} mm`); });
  if (!n.length && a.volume && b.volume && Math.abs(b.volume / a.volume - 1) > 0.02) n.push(`Hacim ${yaz(a.volume / 1000, 1)} / ${yaz(b.volume / 1000, 1)} cm³`);
  if (Number.isInteger(a.hole_count) && Number.isInteger(b.hole_count) && a.hole_count !== b.hole_count) n.push(`Delik ${a.hole_count} / ${b.hole_count}`); return n.join(', ');
}
/** DXF kesim profili, 3B modelin acinimiyla ayni mi? */
export function dxfFark(o, d, olcek = 1) { const [x, y] = o.sheet?.flat || sirali(o.dims), en = d.en * olcek, boy = d.boy * olcek, pay = Math.max(0.5, x * 0.006); return Math.abs(en - x) > pay || Math.abs(boy - y) > pay ? `Açınım ${yaz(x, 1)} × ${yaz(y, 1)} / ${yaz(en, 1)} × ${yaz(boy, 1)} mm` : ''; }
export const ayniParca = (a, b) => !!a && !!b && !fark({ ...a, hole_count: null }, { ...b, hole_count: null });

/** Ana model: kullanicinin sectigi, yoksa okunabilenlerin en iyisi */
export const anaModel = (x) => { const l = x.modeller.filter((m) => m.r); return l.find((m) => m.tur === x.ana) || SIRA.map((t) => l.find((m) => m.tur === t)).find(Boolean) || null; };
export function farklar(x) {
  const a = anaModel(x); if (!a) return []; return x.modeller.filter((m) => m !== a).map((m) => { const metin = m.dxf ? dxfFark(a.r.ozet, m.dxf, m.olcek || 1) : m.r ? fark(a.r.ozet, m.r.ozet) : ''; return metin && { id: m.tur, dosya: m.file.name, ana: a.file.name, metin }; }).filter(Boolean);
}

const YOG = { aluminyum: 2.7, celik: 7.85, takim: 7.8, paslanmaz: 7.95, titanyum: 4.43, bakir: 8.6, dokum: 7.15, plastik: 1.3 };
const disler = (x) => ({ threads: Number(x.threads) || 0, threads_list: x.threads_list || [] });
export const istek = (d) => ({ material: d.material || '', tolerance: d.tolerance || '', roughness: d.roughness || '', finishes: d.finishes || [], ...disler(d) });
/** Dosyasiz, olculeri elle girilen parca. Eksik olcude hata verir. */
export function elleSpec(d) {
  const g = (d.delikler || []).filter((h) => h.n || h.d || h.depth), sac = d.shape === 'sac', t = nk(d.t); for (const h of g) if (!(nk(h.n) > 0 && nk(h.d) > 0 && (sac || nk(h.depth) > 0))) throw new Error(sac ? 'Her delik satırında adet ve çapı doldurun' : 'Her delik satırında adet, çap ve derinliği doldurun');
  const holes = g.map((h) => ({ n: nk(h.n), d: nk(h.d), depth: sac ? t : nk(h.depth) })), ortak = { source: 'elle', holes, hole_count: holes.reduce((s, h) => s + h.n, 0), ...istek(d) };
  if (sac) {
    const en = nk(d.en), boy = nk(d.boy); if (!(en > 0 && boy > 0 && t > 0)) throw new Error('Açık sac ölçüsünü ve kalınlığı girin'); const b = (d.bukumler || []).filter((z) => z.len || z.n || z.angle); for (const z of b) if (!(nk(z.len) > 0 && nk(z.n) > 0 && nk(z.angle) > 0)) throw new Error('Her büküm satırında adet, boy ve açıyı doldurun');
    const delikAlan = holes.reduce((s, h) => s + (h.n * Math.PI * h.d ** 2) / 4, 0), alan = Math.max(1, en * boy - delikAlan); return { ...ortak, shape: 'prizmatik', dims: [en, boy, t], volume: alan * t, area: 2 * alan, sheet: { t, flat: [en, boy], bends: b.map((z) => ({ angle: nk(z.angle), r: nk(z.r) || t, len: nk(z.len), n: nk(z.n) })), cut_len: 2 * (en + boy) + holes.reduce((s, h) => s + h.n * Math.PI * h.d, 0), pierces: 1 + ortak.hole_count, area_flat: alan }, cevap: { ...(d.cevap || {}), yontem: 'sac' } };
  }
  const y = YOG[MALZEMELER[d.material]?.[1]], kg = nk(d.kg), dims = [d.en, d.boy, d.yuk].map(nk), dia = nk(d.dia), length = nk(d.length); if (d.shape === 'donel' ? !(dia > 0 && length > 0) : !dims.every((v) => v > 0)) throw new Error(d.shape === 'donel' ? 'Çap ve boyu girin' : 'En, boy ve yüksekliği girin');
  const env = d.shape === 'donel' ? (Math.PI / 4) * dia ** 2 * length : dims[0] * dims[1] * dims[2], volume = kg > 0 && y ? (kg / y) * 1e6 : null; if (volume && volume > env * 1.02) throw new Error('Yazdığınız ağırlık bu ölçülerdeki parçadan fazla');
  return { ...ortak, shape: d.shape === 'donel' ? 'donel' : 'prizmatik', dims: d.shape === 'donel' ? sirali([dia, dia, length]) : sirali(dims), ...(d.shape === 'donel' ? { dia, length } : {}), volume, cevap: d.cevap || {} };
}
/** Taslagin sunucuya gidecek ve sorulari uretecek hali; olcu yoksa hata verir */
export function spec(x) {
  const a = anaModel(x); let s; if (!a) s = elleSpec(x); else {
    const o = a.r.ozet, ayni = x.delikSay === undefined || x.delikSay === '' || Number(x.delikSay) === o.hole_count; s = { ...o, dims: sirali(o.dims), ...istek(x), cevap: x.cevap || {}, kaynak_ad: a.file.name, farklar: farklar(x), ...(x.sheet ? { sheet: x.sheet } : {}), ...(ayni ? {} : { hole_count: Number(x.delikSay), holes: (o.holes || []).filter((h) => h.center), hole_dirs: Number(x.delikSay) ? Math.max(1, o.hole_dirs || 0) : 0 }) };
    if (a.dxf?.bukum?.length && s.sheet) s.sheet = { ...s.sheet, bends: a.dxf.bukum.map((b, i) => ({ angle: nk(x.acilar?.[i]) || 90, r: s.sheet.t, len: b.len, n: 1 })), bend_count: a.dxf.bukum.length };
  }
  s = { ...s, yz_soru: x.yz_soru || [], malzeme_celiski: x.material ? [] : x.malzeme_celiski || [] }; s.yontem = yontemSec(s); return s;
}
export const guvenliSpec = (x) => { try { return spec(x); } catch { return null; } };
export const sorulari = (x) => { const s = guvenliSpec(x); return s ? sorular(s) : []; };
export const islemleri = (x) => { const s = guvenliSpec(x); return s ? islemler(s) : []; };

/** Bir soruya yanit. Doner: { deg } (taslaga yazilacaklar), { oku: carpan } (dosya baska birimle okunmali), { mesaj } veya null */
export function yanitla(x, id, deger) {
  const s = guvenliSpec(x), q = s && sorular(s).find((k) => k.id === id); if (!q) return null;
  if (q.tip === 'birim' && deger !== 'mm') return { oku: { inc: 25.4, cm: 10, m: 1000 }[deger] };
  if (q.tip === 'dosya' && deger === 'diger') { const eski = anaModel(x), yeni = x.modeller.find((m) => m.tur === id.slice(5)); return { deg: { ana: yeni.tur, sheet: undefined, delikSay: undefined, cevap: { ...temelCevap(x.cevap), [`fark_${eski.tur}`]: 'ana' }, ...(yeni.dxf && !yeni.kal && s.sheet ? { kal: yaz(s.sheet.t).replace('.', '') } : {}) } }; }
  if (id === 'govde' && deger === 'ayri') return { mesaj: 'CAD programında her gövdeyi ayrı STEP dosyası olarak kaydedip birlikte bırakın; hepsi tek talepte toplanır.' };
  if (id === 'acik' && deger === 'yeni') return { mesaj: 'Yeni dosyayı bu parçanın üzerine bırakın.' };
  const o = cevapla(s, id, deger); if (!o) return null; return { deg: { material: o.material || '', threads: o.threads || 0, threads_list: o.threads_list || [], cevap: o.cevap || {}, ...(o.sheet && s.sheet && o.sheet.t !== s.sheet.t ? { sheet: o.sheet } : {}) } };
}
/** Model degisince modele bagli yanitlar gecersizlesir; yapay zeka yanitlari kalir */
export const temelCevap = (c) => Object.fromEntries(Object.entries(c || {}).filter(([k]) => /^yz\d/.test(k)));

/** Cizimden okunani yalnizca bos alanlara yazar */
export function doldur(x, b) {
  const y = {}; for (const k of ['material', 'tolerance', 'roughness']) if (b[k] && !x[k]) y[k] = b[k]; if (b.finishes?.length && !x.finishes?.length) y.finishes = b.finishes;
  if (b.threads_list?.length && !x.threads_list?.length && !Number(x.threads)) { y.threads_list = b.threads_list; y.threads = Math.max(b.threads || 0, b.threads_list.reduce((t, d) => t + d.n, 0)); } else if (b.threads && !x.threads_list?.length && !Number(x.threads)) y.threads = b.threads;
  if (b.celiski?.length > 1 && !x.material && !b.material) y.malzeme_celiski = b.celiski; if (b.adet && !x.adetElle) y.adet = String(b.adet); if (b.no && !x.modeller.length && !x.kodElle) y.kod = b.no; if (b.ad && !x.ad) y.ad = b.ad; return y;
}
const S = (n) => String(n).replace('.', ',');
/** Yapay zeka sonucu: bos alanlar, sorular ve (model yoksa) olcu onerisi */
export function yzBirlestir(x, o) {
  const y = doldur(x, { ...o, threads: o.threads_list?.reduce((t, d) => t + d.n, 0) }), no = (x.yzNo || 0), q = (o.sorular || []).map((s, i) => ({ ...s, id: `yz${no + i + 1}` })); y.yz_soru = [...(x.yz_soru || []), ...q].slice(0, 8); y.yzNo = no + q.length;
  const k = o.olcu; if (k && !x.modeller.length && !['en', 'boy', 'yuk', 'dia', 'length', 't'].some((a) => x[a])) { if (o.kalinlik && (o.bukum > 0 || o.kalinlik <= 6) && k.en && k.boy) Object.assign(y, { shape: 'sac', en: S(k.en), boy: S(k.boy), t: S(o.kalinlik) }); else if (k.cap && k.uzunluk) Object.assign(y, { shape: 'donel', dia: S(k.cap), length: S(k.uzunluk) }); else if (k.en && k.boy) Object.assign(y, { shape: 'prizmatik', en: S(k.en), boy: S(k.boy), yuk: k.yukseklik || o.kalinlik ? S(k.yukseklik || o.kalinlik) : '' }); if (k.delikler?.length && !x.delikler?.length) y.delikler = k.delikler.map((d) => ({ n: String(d.n), d: S(d.d), depth: d.derin ? S(d.derin) : k.yukseklik || o.kalinlik ? S(k.yukseklik || o.kalinlik) : '' })); } return y;
}

let no = 0; export const yeniNo = () => ++no;
export const bosTaslak = (o = {}) => ({ no: yeniNo(), kod: '', ad: '', adet: '100', kademe: '', modeller: [], ekler: [], shape: 'prizmatik', finishes: [], threads: 0, threads_list: [], cevap: {}, yz_soru: [], ...o });
/** Yeni dosyalari var olan taslaklara dagitir. files: [{ file }] ; hedef verilirse hepsi o parcanindir. Doner: { liste, yeniModel, yeniEk } */
export function dagit(liste, files, hedef) {
  let l = liste; const yeniModel = [], yeniEk = [], acik = () => l.filter((x) => !x.id), koy = (n, d) => { l = l.map((x) => (x.no === n ? d(x) : x)); };
  const modelEkle = (n, f) => { const m = { no: yeniNo(), file: f, tur: dosyaTuru(f.name), okunuyor: true, asama: 'Sırada' }; yeniModel.push(m); koy(n, (x) => { const eski = x.modeller.find((k) => k.tur === m.tur); return { ...x, ...(eski ? { sheet: undefined, delikSay: undefined, cevap: temelCevap(x.cevap) } : {}), modeller: [...x.modeller.filter((k) => k !== eski), m], kod: x.kod || kodu(f.name) }; }); };
  const model = files.filter((f) => dosyaTuru(f.name)).sort((a, b) => SIRA.indexOf(dosyaTuru(a.name)) - SIRA.indexOf(dosyaTuru(b.name))), cizim = files.filter((f) => !dosyaTuru(f.name));
  for (const f of model) { const tur = dosyaTuru(f.name), h = hedef || acik().find((x) => !x.modeller.some((m) => m.tur === tur) && [...x.modeller, ...x.ekler].some((m) => taban(m.file.name) === taban(f.name)))?.no; if (h) modelEkle(h, f); else { const y = bosTaslak(); l = [...l, y]; modelEkle(y.no, f); } }
  for (const f of cizim) {
    const e = { no: yeniNo(), file: f, okunuyor: /\.pdf$/i.test(f.name) }, a = acik(), M = a.filter((x) => x.modeller.length); yeniEk.push(e);
    const h = hedef || M.filter((x) => x.modeller.some((m) => cizimEslesir(m.file.name, f.name))).sort((p, q) => taban(q.modeller[0].file.name).length - taban(p.modeller[0].file.name).length)[0]?.no || a.find((x) => x.ekler.some((k) => taban(k.file.name) === taban(f.name)))?.no || (M.length === 1 && a.length === 1 && !M[0].ekler.length ? M[0].no : null);
    if (h) koy(h, (x) => ({ ...x, ekler: [...x.ekler, e] })); else l = [...l, bosTaslak({ kod: kodu(f.name), ekler: [e] })];
  }
  return { liste: l, yeniModel, yeniEk };
}
/** Iki taslagi tek parca yapar (a kalir). Ayni turden dosya varsa a'nınki kalir. */
export function birlestir(a, b) { return { ...a, modeller: [...a.modeller, ...b.modeller.filter((m) => !a.modeller.some((k) => k.tur === m.tur))], ekler: [...a.ekler, ...b.ekler], ...doldur(a, { ...istek(b), ad: b.ad }), kod: a.modeller.length || !b.modeller.length ? a.kod : b.kod, sheet: undefined, cevap: temelCevap({ ...b.cevap, ...a.cevap }) }; }
/** Ayni parca gibi duran taslak: turleri cakismayan, olculeri tutan */
export const birlesirMi = (x, l) => { const a = anaModel(x); return a ? l.find((y) => y.no !== x.no && !y.id && anaModel(y) && !y.modeller.some((m) => x.modeller.some((k) => k.tur === m.tur)) && ayniParca(a.r.ozet, anaModel(y).r.ozet)) || null : null; };
export const kademeOku = (s, adet) => [...new Set(String(s || '').split(/[^\d.]+/).map((v) => Number(v.replace(/\./g, ''))).filter((n) => Number.isInteger(n) && n > 0 && n !== Number(adet)))].sort((a, b) => a - b).slice(0, 4);
