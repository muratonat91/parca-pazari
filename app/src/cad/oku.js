// Dosyayi arka planda okutur: { ozet, mesh, ag, kucuk(Blob) }
let w, no = 0, sira = Promise.resolve(); const bekleyen = new Map();
function isci() {
  if (w) return w; w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  w.onmessage = ({ data }) => { const b = bekleyen.get(data.no); if (!b) return; if (data.asama) return b.asama?.(data.asama); bekleyen.delete(data.no); if (data.hata) b.no(new Error(data.hata)); else b.ok(data.sonuc); };
  w.onerror = () => { for (const b of bekleyen.values()) b.no(new Error('Dosya okunamadı, tarayıcınızı güncelleyip deneyin')); bekleyen.clear(); w.terminate(); w = null; }; return w;
}
const png = (rgba) => new Promise((ok) => { const c = document.createElement('canvas'); c.width = 320; c.height = 240; c.getContext('2d').putImageData(new ImageData(rgba, 320, 240), 0, 0); c.toBlob(ok, 'image/png'); });
export const cadMi = (f) => /\.(step|stp|stl|igs|iges|brep|brp)$/i.test(f.name), dxfMi = (f) => /\.dxf$/i.test(f.name), cizimMi = (f) => /\.(pdf|png|jpe?g|dwg|dxf)$/i.test(f.name);
export const KABUL_MODEL = '.step,.stp,.stl,.igs,.iges,.brep,.brp', KABUL = `${KABUL_MODEL},.dxf,.dwg,.pdf,.png,.jpg,.jpeg`;
// Programa ozel dosyalar yalnizca kendi programinda acilir; dosyayi taniyip nasil cevrilecegini soyleriz
const OZEL = [[/\.(sldprt|sldasm)$/i, 'SolidWorks', 'Dosya > Farklı Kaydet > STEP AP214'], [/\.(ipt|iam)$/i, 'Inventor', 'Dosya > Dışa Aktar > CAD Biçimi > STEP'], [/\.(catpart|catproduct)$/i, 'CATIA', 'File > Save As > stp'], [/\.(prt|asm)(\.\d+)?$/i, 'NX veya Creo', 'File > Export veya Save a Copy > STEP'], [/\.(par|psm)$/i, 'Solid Edge', 'Farklı Kaydet > STEP'], [/\.(f3d|f3z)$/i, 'Fusion 360', 'File > Export > STEP'], [/\.(x_t|x_b|xmt_txt)$/i, 'Parasolid', 'STEP olarak dışa aktarma'], [/\.(sat|sab)$/i, 'ACIS', 'STEP olarak dışa aktarma'], [/\.3dm$/i, 'Rhino', 'File > Export Selected > STEP'], [/\.fcstd$/i, 'FreeCAD', 'Dosya > Dışa Aktar > STEP'], [/\.(3mf|obj)$/i, 'ağ modeli', 'STL veya STEP olarak dışa aktarma'], [/\.(zip|rar|7z)$/i, 'sıkıştırılmış', 'arşivden çıkarma']];
export function tani(ad) { const o = OZEL.find(([r]) => r.test(ad)); return o ? `Bu bir ${o[1]} dosyası, tarayıcıda açılamaz. Çözüm: ${o[2]}.` : 'Bu dosya türü desteklenmiyor. STEP, STL, IGES, DXF veya PDF yükleyin.'; }
const adres = (y) => new URL(`assets/${y}.wasm.gz`, document.baseURI).href;
const sirala = (is) => { const p = sira.then(is, is); sira = p.catch(() => {}); return p; };
function gonder(ileti, asama, aktar = []) { const n = ++no; let saat; return new Promise((ok, hata) => { bekleyen.set(n, { ok, no: hata, asama }); saat = setTimeout(() => { bekleyen.delete(n); w?.terminate(); w = null; hata(new Error('Dosya çok karmaşık, 2 dakikada okunamadı')); }, 120000); isci().postMessage({ no: n, url: { step: adres('step-okuyucu-5.28.0'), iges: adres('iges-okuyucu-0.0.23') }, ...ileti }, aktar); }).finally(() => clearTimeout(saat)); }
const resimli = async (r) => ({ ...r, kucuk: await png(r.resim) });
export const cadOku = (file, asama, olcek = 1) => sirala(async () => { if (!cadMi(file)) throw new Error(tani(file.name)); if (file.size > 45e6) throw new Error('Dosya en çok 45 MB olabilir'); const buf = await file.arrayBuffer(); return resimli(await gonder({ ad: file.name, buf, olcek }, asama, [buf])); });
/** DXF icindeki kesim profili veya resim yazilari */
export const dxfAc = (file) => sirala(async () => { if (file.size > 45e6) throw new Error('Dosya en çok 45 MB olabilir'); const buf = await file.arrayBuffer(); return gonder({ tur: 'dxf', buf }, null, [buf]); });
export const dxfKati = (profil, kalinlik, olcek = 1) => sirala(async () => resimli(await gonder({ tur: 'kati', profil: { dis: profil.dis, ic: profil.ic }, kalinlik, olcek })));
