import { StrictMode, Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { api, bekleyen, git, onCikis, store, useYol } from './api.js';
import { Bos, Dugme, Haber, Site, haber } from './ui.jsx';
import Ana, { Isaret } from './sayfa/ana.jsx';
import { Giris, Kayit, Kod, Metin, Sifre, Yonetici } from './sayfa/giris.jsx';
import { AliciOzet, Atolye, Tedarikciler } from './sayfa/alici.jsx';
import { Liste } from './sayfa/liste.jsx';
import { ParcaDetay, ParcaEkle, Parcalar } from './sayfa/parca.jsx';
import { Aktar, Eslesme, Kayitlar, Tutarsiz } from './sayfa/fiyat.jsx';
import { TalepDetay, Talepler, TeklifAl } from './sayfa/talep.jsx';
import { SiparisDetay, Siparisler } from './sayfa/siparis.jsx';
import { IsDetay, Isler, Makineler, Tekliflerim } from './sayfa/atolye.jsx';
import { Bildirimler, Ekip, Firma, Hesap } from './sayfa/firma.jsx';
const Yonetim = lazy(() => import('./sayfa/yonetim.jsx'));
const yonetimAdresi = /^admin\./.test(location.hostname);

const SAYFA = { // yol: [bilesen, kim]
  parcalar: [Parcalar, 'alici'], 'parca-ekle': [ParcaEkle, 'alici'], parca: [ParcaDetay, 'alici'], fiyatlar: [({ alt, ...x }) => ({ tutarsiz: <Tutarsiz {...x} />, eslesme: <Eslesme {...x} />, aktar: <Aktar {...x} /> })[alt] || <Kayitlar {...x} />, 'alici'], talepler: [Talepler, 'alici'], 'teklif-al': [TeklifAl, 'alici'], 'talep-yeni': [TeklifAl, 'alici'], talep: [TalepDetay, 'alici'], tedarikciler: [Tedarikciler, 'alici'],
  isler: [Isler, 'atolye'], is: [IsDetay, 'atolye'], tekliflerim: [Tekliflerim, 'atolye'], makineler: [Makineler, 'atolye'], liste: [Liste, 'atolye'], siparisler: [Siparisler], siparis: [SiparisDetay], atolye: [Atolye], firma: [({ alt, ...x }) => (alt === 'ekip' ? <Ekip {...x} /> : <Firma {...x} />)], hesap: [Hesap], bildirimler: [Bildirimler],
};
function App() {
  const [cfg, setCfg] = useState(null), [u, setU] = useState(store.get('im_token') ? undefined : null), [hata, setHata] = useState(''), yol = useYol(), [p0, p1] = yol.p;
  const yukle = useCallback(async () => { const m = await api('auth/me').catch((e) => { if (e.status === 401) return null; throw e; }); setU(m); return m; }, []);
  useEffect(() => { onCikis(() => { setU(null); }); api('config').then((c) => { setCfg(c); document.title = c.ad; }).catch((e) => setHata(e.message)); if (store.get('im_token')) yukle().catch((e) => { setU(null); haber(e.message, true); }); }, [yukle]);
  useEffect(() => { if (!u) return; const t = setInterval(() => { if (!document.hidden) yukle().catch(() => {}); }, 60000); return () => clearInterval(t); }, [!!u, yukle]);
  const gir = async (r, hedef) => { store.set('im_token', r.token); await yukle(); git(hedef || (bekleyen.files && r.user.company?.is_buyer ? '/teklif-al' : r.user.role === 'admin' && !r.user.company ? '/yonetim' : '/panel')); }, cik = async () => { await api('auth/logout', 'POST').catch(() => {}); store.set('im_token', null); setU(null); git('/'); };
  if (hata) return <main className="grid min-h-dvh place-items-center p-6 text-center"><div><h1 className="text-2xl font-bold">Site şu an açılamıyor</h1><p className="mt-2 text-ikincil">{hata}</p><button className="btn mt-4" onClick={() => location.reload()}>Tekrar dene</button></div></main>;
  if (!cfg || u === undefined) return <div role="status" aria-label="Yükleniyor" className="min-h-dvh" />;
  const x = { q: yol.q, id: p1, alt: p1, gir, yenileUye: yukle, cik }; let s;
  if (!p0 && !(yonetimAdresi)) s = <Ana gir={gir} />;
  else if (p0 === 'yonetici') s = <Yonetici gir={gir} />;
  else if (['sozlesme', 'kisisel-veri', 'dosya-gizliligi'].includes(p0)) s = <Metin k={p0} />;
  else if (!u) s = p0 === 'kayit' ? <Kayit gir={gir} q={yol.q} /> : p0 === 'davet' ? <Kayit gir={gir} q={yol.q} davet={p1} /> : p0 === 'sifre' ? <Sifre gir={gir} /> : <Giris gir={(r) => gir(r, p0 && !['giris', 'panel'].includes(p0) ? yol.yol : yonetimAdresi ? '/yonetim' : undefined)} />;
  else if (u.need_code) s = <Kod yenile={yukle} cik={cik} />;
  else s = <Kabuk {...{ cfg, u, p0, p1, cik, gir }}>{icerik()}</Kabuk>;
  function icerik() {
    if (['yonetim', undefined].includes(p0) && u.role === 'admin') return <Suspense fallback={null}><Yonetim alt={p1} id={yol.p[2]} q={yol.q} yenileUye={yukle} /></Suspense>;
    const c = u.company; if (!c && p0 !== 'hesap' && p0 !== 'bildirimler') return u.role === 'admin' ? <Suspense fallback={null}><Yonetim yenileUye={yukle} q={yol.q} /></Suspense> : <Bos ad="Hesabınıza bağlı firma yok">Bir firma yöneticisinden davet bağlantısı isteyin.</Bos>;
    if (['panel', 'giris', 'kayit', 'davet', 'sifre', undefined].includes(p0)) return c?.is_buyer ? <AliciOzet /> : <Isler {...x} />;
    const [B, kim] = SAYFA[p0] || []; if (!B) return <Bos ad="Sayfa bulunamadı" sag={<a className="btn" href="#/panel">Panele dön</a>} />;
    if (kim === 'alici' && !c.is_buyer) return <Bos ad="Bu bölüm alıcı hesapları için" sag={<a className="btn" href="#/firma">Firma sayfasından aç</a>} />; if (kim === 'atolye' && c.supplier === 'yok') return <Bos ad="Bu bölüm atölyeler için" sag={<a className="btn" href="#/firma">Firma sayfasından aç</a>} />;
    return <B key={`${p0}/${kim === undefined && p0 !== 'siparis' && p0 !== 'atolye' ? '' : p1}`} {...x} />;
  }
  return <Site value={{ cfg, u, yenileUye: yukle }}>{s}{p0 || yonetimAdresi ? <Haber /> : null}</Site>;
}
// Ust menu: gunluk isler. Ikincil sayfalar hesap menusunde durur.
const ANA = (u) => [...(u.company?.is_buyer ? [['parcalar', 'Parçalarım', ['parca', 'parca-ekle']], ['talepler', 'Teklifler', ['talep', 'teklif-al', 'talep-yeni']]] : []), ...(u.company && u.company.supplier !== 'yok' ? [['isler', 'İşler', ['is', 'tekliflerim']], ['makineler', 'Makinelerim'], ['liste', 'Fiyat listem']] : []), ...(u.company ? [['siparisler', 'Siparişler', ['siparis']]] : [])];
const DIGER = (u) => [['bildirimler', 'Bildirimler'], ...(u.company?.is_buyer ? [['fiyatlar', 'Fiyat geçmişi'], ['tedarikciler', 'Tedarikçiler']] : []), ...(u.company ? [['firma', u.company.kind === 'PERSONAL' ? 'Bilgilerim' : 'Firma ve ekip']] : []), ['hesap', 'Hesabım'], ...(u.role === 'admin' ? [['yonetim', 'Site yönetimi']] : [])];
const Okunmamis = ({ n }) => (n > 0 ? <span className="rounded-full bg-kirmizi px-2 text-sm font-medium text-white">{n}<span className="sr-only"> okunmamış</span></span> : null);
function Kabuk({ cfg, u, p0, cik, gir, children }) {
  const [ac, setAc] = useState(false), kap = useRef(), su = p0 || 'yonetim'; useEffect(() => setAc(false), [p0, children]);
  useEffect(() => { if (!ac) return; const k = (e) => { if (e.key === 'Escape' || (e.type === 'pointerdown' && !kap.current?.contains(e.target))) setAc(false); }; addEventListener('keydown', k); addEventListener('pointerdown', k); return () => { removeEventListener('keydown', k); removeEventListener('pointerdown', k); }; }, [ac]);
  const Bag = ({ k, ad, alt = [], sinif }) => { const b = su === k || alt.includes(su); return <a href={`#/${k}`} aria-current={b ? 'page' : undefined} onClick={() => setAc(false)} className={sinif(b)}>{ad}{k === 'bildirimler' && <Okunmamis n={u.unread} />}</a>; }, satir = (b) => `flex min-h-11 items-center justify-between gap-3 rounded-md px-3 font-medium hover:bg-zemin ${b ? 'bg-zemin' : ''}`;
  return <div>
    <a href="#icerik" onClick={(e) => { e.preventDefault(); document.getElementById('icerik').focus(); }} className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-white focus:p-3">İçeriğe geç</a>
    <header ref={kap} className="sticky top-0 z-30 bg-yuzey"><div className="mx-auto flex h-16 max-w-[90rem] items-center gap-4 px-4 lg:gap-8 lg:px-8"><a href="#/panel" className="flex min-h-11 items-center gap-2.5 text-lg font-bold whitespace-nowrap"><Isaret />{cfg.ad}</a>
      <nav aria-label="Ana menü" className="hidden h-full flex-1 items-center gap-1 lg:flex">{ANA(u).map(([k, ad, alt]) => <Bag key={k} k={k} ad={ad} alt={alt} sinif={(b) => `flex h-full items-center border-b-2 px-3 font-medium ${b ? 'border-murekkep' : 'border-transparent text-ikincil hover:text-murekkep'}`} />)}</nav>
      <button type="button" aria-expanded={ac} aria-controls="menu" onClick={() => setAc(!ac)} className="ml-auto flex min-h-11 items-center gap-2 rounded-md px-3 font-medium hover:bg-zemin"><span className="hidden max-w-44 truncate lg:block">{u.name}</span><span className="lg:hidden">Menü</span><Okunmamis n={u.unread} /><svg viewBox="0 0 12 8" className="w-3" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" /></svg></button></div>
      {ac && <div id="menu" className="gel absolute inset-x-0 top-16 grid max-h-[calc(100dvh-4rem)] gap-0.5 overflow-y-auto border-t border-cizgi bg-yuzey p-4 lg:inset-x-auto lg:right-8 lg:w-72 lg:rounded-b-xl lg:border lg:p-2"><nav aria-label="Ana menü" className="grid gap-0.5 border-b border-ince pb-2 lg:hidden">{ANA(u).map(([k, ad, alt]) => <Bag key={k} k={k} ad={ad} alt={alt} sinif={satir} />)}</nav>{DIGER(u).map(([k, ad]) => <Bag key={k} k={k} ad={ad} sinif={satir} />)}<button type="button" onClick={cik} className="min-h-11 rounded-md px-3 text-left font-medium hover:bg-zemin">Çıkış yap</button></div>}</header>
    {u.company?.demo && <div className="bg-kehribara text-kehribar"><div className="mx-auto flex max-w-[90rem] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-2.5 text-[15px] lg:px-8"><p><strong>Örnek hesap.</strong> Firmalar, fiyatlar ve siparişler gerçek değildir; 24 saat sonra silinir.</p><div className="flex flex-wrap gap-2"><Dugme sinif="btnk text-murekkep" is={async () => gir(await api('auth/ornek-gecis', 'POST'))}>{u.company.is_buyer ? 'Atölye tarafını gör' : 'Alıcı tarafını gör'}</Dugme><Dugme sinif="btnk text-murekkep" is={cik}>Örnekten çık</Dugme></div></div></div>}
    <main id="icerik" tabIndex={-1} className="mx-auto w-full max-w-[90rem] px-4 pt-8 pb-16 outline-none lg:px-8 lg:pt-10">{children}</main>
  </div>;
}
createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
