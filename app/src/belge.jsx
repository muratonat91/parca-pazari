// PDF ve resimleri site icinde gosterir; PDF'ten okunan bilgileri listeler
import { useEffect, useRef, useState } from 'react';
import { ham, indir } from './api.js';
import { Dugme, Pencere, useSite } from './ui.jsx';

export function PdfSayfa({ file, tek }) {
  const kap = useRef(), [h, setH] = useState(''), [n, setN] = useState(0), [buyuk, setB] = useState(false);
  useEffect(() => {
    let c = true, doc; const el = kap.current; el.replaceChildren(); setH(''); setN(0);
    (async () => { const { pdfAc, sayfaCiz } = await import('./cad/pdf.js'); doc = await pdfAc(new Uint8Array(await file.arrayBuffer())); if (!c) return; const s = tek ? 1 : Math.min(doc.numPages, 20); setN(doc.numPages); for (let i = 1; i <= s && c; i++) { const k = await sayfaCiz(doc, i, tek ? 1400 : 2200); if (!c) return; k.className = 'mb-3 block h-auto w-full border border-cizgi bg-white'; k.setAttribute('role', 'img'); k.setAttribute('aria-label', `${file.name || 'PDF'}, sayfa ${i}`); el.append(k); } })().catch((e) => c && setH(e.message)).finally(() => !c && doc?.loadingTask.destroy());
    return () => { c = false; doc?.loadingTask.destroy(); };
  }, [file, tek]);
  return <div>{!tek && n > 0 && <div className="mb-3 flex items-center gap-3"><button type="button" className="btnk" onClick={() => setB(!buyuk)}>{buyuk ? 'Sığdır' : 'Yakınlaştır'}</button><span className="text-sm text-ikincil">{n} sayfa{n > 20 && ', ilk 20 sayfa gösteriliyor'}</span></div>}{h ? <p role="alert" className="text-kirmizi">{h}</p> : !n && <p role="status" className="text-ikincil">PDF açılıyor…</p>}<div className="overflow-x-auto"><div ref={kap} style={{ width: buyuk ? '220%' : '100%' }} /></div></div>;
}
function ResimGor({ file }) { const [u, set] = useState(''); useEffect(() => { const x = URL.createObjectURL(file); set(x); return () => URL.revokeObjectURL(x); }, [file]); return u && <img src={u} alt={file.name || ''} className="h-auto w-full" />; }
export const gorulur = (ad) => /\.(pdf|png|jpe?g)$/i.test(ad);
export const BelgePencere = ({ file, ad, kapat }) => <Pencere genis="cok" baslik={ad || file.name} kapat={kapat}>{/\.pdf$/i.test(ad || file.name) ? <PdfSayfa file={file} /> : <ResimGor file={file} />}</Pencere>;
/** Sunucudaki dosya icin Goruntule + Indir dugmeleri */
export function DosyaAc({ f, ad }) {
  const [d, set] = useState(null);
  return <>{gorulur(f.name) && <Dugme sinif="btnk" is={async () => { const b = await (await ham(`files/${f.id}`)).blob(); set(new File([b], f.name, { type: /\.pdf$/i.test(f.name) ? 'application/pdf' : /\.png$/i.test(f.name) ? 'image/png' : 'image/jpeg' })); }}>{ad ? `${f.name} aç` : 'Görüntüle'}</Dugme>}<Dugme sinif="btnk" is={() => indir(`files/${f.id}`, f.name)}>{ad ? `${f.name} indir` : 'İndir'}</Dugme>{d && <BelgePencere file={d} kapat={() => set(null)} />}</>;
}

const ALAN = { material: 'Malzeme', tolerance: 'En dar tolerans', roughness: 'Yüzey pürüzlülüğü', threads: 'Diş', finishes: 'Yüzey işlemi', adet: 'Adet', no: 'Parça kodu', ad: 'Parça adı', bilgi: 'Bilgi' };
export function Bulgular({ bulgu, celiski, simdi, uygula }) {
  const { cfg } = useSite(), goster = (b) => (b.alan === 'material' ? cfg.malzemeler[b.deger]?.[0] : b.alan === 'finishes' ? cfg.yuzeyler[b.deger] : b.alan === 'tolerance' ? `±${String(b.deger).replace('.', ',')} mm` : b.alan === 'roughness' ? `Ra ${String(b.deger).replace('.', ',')}` : String(b.deger)), ayni = (b) => (b.alan === 'finishes' ? (simdi.finishes || []).includes(b.deger) : String(simdi[b.alan] ?? '') === String(b.deger));
  return <div className="rounded-xl bg-zemin p-4 text-[15px]"><p className="text-base font-semibold">Teknik resimden okunanlar</p><ul className="mt-1 divide-y divide-cizgi">{bulgu.map((b, i) => <li key={i} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1.5"><span className="min-w-0"><strong>{ALAN[b.alan]}:</strong> {goster(b)}<span className="block text-sm break-words text-ikincil">Resimde: “{b.yazi}”</span></span>{b.alan !== 'bilgi' && (ayni(b) ? <span className="text-sm font-semibold text-yesil">Yazıldı</span> : <button type="button" className="btnk" onClick={() => uygula(b)}>Bunu kullan</button>)}</li>)}</ul>{celiski && <p className="mt-1 text-kehribar">Resimde birden çok malzeme geçiyor ({celiski.map((m) => cfg.malzemeler[m]?.[0]).join(', ')}), doğrusunu siz seçin.</p>}<p className="mt-1 text-sm text-ikincil">Göndermeden önce çizimle karşılaştırın.</p></div>;
}
