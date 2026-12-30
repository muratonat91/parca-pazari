// PDF teknik resim: ilk sayfanin gorseli ve yazilari. Kutuphane yalnizca ilk PDF'te indirilir.
import { cizimOku, hucreler } from './cizim.js';
let lib;
const yukle = () => (lib ||= import('pdfjs-dist/legacy/build/pdf.mjs').then((p) => { p.GlobalWorkerOptions.workerPort = new Worker(new URL('pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url), { type: 'module' }); return p; }).catch((e) => { lib = null; throw e; }));
export const pdfMi = (f) => /\.pdf$/i.test(f.name);
export async function pdfAc(data) {
  const p = await yukle(); try { return await p.getDocument({ data, wasmUrl: new URL('assets/pdf/', document.baseURI).href, enableXfa: false }).promise; } catch (e) { throw new Error(e?.name === 'PasswordException' ? 'PDF şifreli, şifresiz kaydedip yükleyin' : 'PDF açılamadı, dosya bozuk olabilir'); }
}
export async function sayfaCiz(doc, no, en, boy = Infinity) {
  const s = await doc.getPage(no), v = s.getViewport({ scale: 1 }), o = Math.min(en / v.width, boy / v.height, 6), g = s.getViewport({ scale: o }), c = document.createElement('canvas'); c.width = Math.ceil(g.width); c.height = Math.ceil(g.height); await s.render({ canvas: c, viewport: g, background: '#ffffff' }).promise; return c;
}
/** Doner: { sayfa, bulgu, yazili, kucuk: Blob } */
export async function pdfOku(file) {
  if (file.size > 45e6) throw new Error('PDF en çok 45 MB olabilir'); const doc = await pdfAc(new Uint8Array(await file.arrayBuffer()));
  try {
    let say = 0; const l = []; for (let i = 1; i <= Math.min(doc.numPages, 10); i++) { const t = await (await doc.getPage(i)).getTextContent(); say += t.items.length; if (say < 40000) l.push(...hucreler(t.items)); }
    const c = await sayfaCiz(doc, 1, 640, 480), k = document.createElement('canvas'); k.width = 320; k.height = 240; const x = k.getContext('2d'), o = Math.min(320 / c.width, 240 / c.height); x.fillStyle = '#fff'; x.fillRect(0, 0, 320, 240); x.imageSmoothingQuality = 'high'; x.drawImage(c, (320 - c.width * o) / 2, (240 - c.height * o) / 2, c.width * o, c.height * o);
    return { sayfa: doc.numPages, yazili: l.length > 0, yazi: l.map((h) => h.s).join('\n').slice(0, 6000), bulgu: cizimOku(l), kucuk: await new Promise((ok) => k.toBlob(ok, 'image/png')) };
  } finally { doc.loadingTask.destroy(); }
}

const jpeg = async (c) => { for (const [k, q] of [[1, 0.85], [0.75, 0.75], [0.5, 0.7]]) { const d = k === 1 ? c : Object.assign(document.createElement('canvas'), { width: Math.round(c.width * k), height: Math.round(c.height * k) }); if (d !== c) d.getContext('2d').drawImage(c, 0, 0, d.width, d.height); const u = d.toDataURL('image/jpeg', q).split(',')[1]; if (u.length < 2.7e6) return u; } throw new Error('Çizim sayfası çok büyük'); };
/** Yapay zeka icin sayfa goruntuleri (base64 JPEG): PDF'in ilk sayfalari veya resmin kendisi */
export async function sayfaJpeg(file, en = 3) {
  if (!/\.pdf$/i.test(file.name)) { const b = await createImageBitmap(file).catch(() => { throw new Error('Resim açılamadı'); }), o = Math.min(1, 2000 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.round(b.width * o); c.height = Math.round(b.height * o); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height); b.close(); return [await jpeg(c)]; }
  const doc = await pdfAc(new Uint8Array(await file.arrayBuffer())); try { const out = []; for (let i = 1; i <= Math.min(doc.numPages, en); i++) out.push(await jpeg(await sayfaCiz(doc, i, 2000, 2000))); return out; } finally { doc.loadingTask.destroy(); }
}
