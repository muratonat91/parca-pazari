// CAD dosyasi kullanicinin bilgisayarinda, ayri is parcaciginda okunur
import { OcctKernel } from 'occt-wasm';
import igesKur from 'occt-import-js/dist/occt-import-js.js';
import { agAnaliz, kaynat, stlAnaliz } from './ag.js';
import { stepAnaliz } from './analiz.js';
import { dxfAg, dxfMetin, dxfOku } from './dxf.js';
import { okuAg } from './iges.js';
import { agYaz, ciz } from './resim.js';
import { sacBul } from './sac.js';
let k, g;
const duzle = (m) => { const o = new Float32Array(m.indices.length * 3); let n = 0; for (const i of m.indices) { o[n++] = m.positions[i * 3]; o[n++] = m.positions[i * 3 + 1]; o[n++] = m.positions[i * 3 + 2]; } return o; };
async function wasm(url) { const r = await fetch(url); if (!r.ok) throw new Error('Dosya okuyucu indirilemedi, sayfayı yenileyin'); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }
onmessage = async ({ data: { no, tur, ad, buf, url, olcek = 1, profil, kalinlik } }) => {
  const asama = (m) => postMessage({ no, asama: m });
  try {
    if (tur === 'dxf') return postMessage({ no, sonuc: dxfOku(dxfMetin(buf)) });
    let r; const bas = buf && new TextDecoder('latin1').decode(buf.slice(0, 600));
    if (tur === 'kati') r = agAnaliz(kaynat(dxfAg(profil, kalinlik, olcek)), 'dxf');
    else if (/\.stl$/i.test(ad)) { asama('Ölçüler ve delikler okunuyor'); r = stlAnaliz(buf, olcek); }
    else if (/\.(igs|iges|brep|brp)$/i.test(ad)) {
      const brep = /\.br/i.test(ad); if (brep ? !/CASCADE Topology|DBRep_DrawableShape/.test(bas) : !/^.{72}S/.test(bas)) throw new Error(`Bu bir ${brep ? 'BREP' : 'IGES'} dosyası değil`);
      if (!g) { asama('Okuyucu hazırlanıyor (ilk seferde yaklaşık 3 MB iner)'); g = await igesKur({ wasmBinary: await wasm(url.iges), print: () => {}, printErr: () => {} }); }
      asama('Ölçüler ve delikler okunuyor'); r = agAnaliz(kaynat(okuAg(g, ad, new Uint8Array(buf))), brep ? 'brep' : 'iges');
    } else {
      if (!bas.includes('ISO-10303-21')) throw new Error('Bu bir STEP dosyası değil');
      if (!k) { asama('Okuyucu hazırlanıyor (ilk seferde yaklaşık 7 MB iner)'); k = await OcctKernel.init({ wasm: await wasm(url.step) }); }
      asama('Ölçüler ve delikler okunuyor');
      try { r = stepAnaliz(k, buf, (m) => sacBul(kaynat(duzle(m)))); } finally { try { k.releaseAll(); } catch { k = null; } }
    }
    if (r.ozet.sheet === undefined) try { r.ozet.sheet = sacBul(r.mesh); } catch (e) { console.warn('sac', e); r.ozet.sheet = null; }
    if (r.acik) r.ozet.acik_kenar = r.acik;
    const v = r.mesh.positions.length / 3, t = r.mesh.indices.length / 3;
    postMessage({ no, sonuc: { ozet: r.ozet, acik: r.acik || 0, mesh: r.mesh, ag: v <= 4e5 && t <= 2e5 ? agYaz(r.mesh) : null, resim: ciz(r.mesh, 320, 240) } });
  } catch (e) { const acik = /[çğışöüÇĞİŞÖÜ]|dosya/i.test(e?.message || ''); if (!acik) console.warn('CAD', e); postMessage({ no, hata: acik ? e.message : 'Dosya okunamadı. CAD programından STEP AP214 veya AP242 olarak yeniden kaydedip deneyin.' }); }
};
