// Sunucuyla konusma, sayi/tarih yazimi, adres (hash) yonetimi
import { useCallback, useEffect, useRef, useState } from 'react';
const mem = {};
export const store = {
  get(k) { try { return localStorage.getItem(k) ?? mem[k] ?? null; } catch { return mem[k] ?? null; } },
  set(k, v) { mem[k] = v; try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* gizli pencere */ } if (v === null) delete mem[k]; },
};
let cikis = () => {}; export const onCikis = (f) => { cikis = f; };
export async function ham(path, method = 'GET', body) {
  const token = store.get('im_token'); let r;
  try { r = await fetch(`api/${path}`, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }); } catch { throw new Error('Bağlantı kurulamadı, internetinizi kontrol edin'); }
  if (!r.ok) { const j = await r.json().catch(() => ({})); if (r.status === 401 && token) { store.set('im_token', null); cikis(); } throw Object.assign(new Error(j.error || 'Bir sorun oluştu, tekrar deneyin'), { status: r.status }); }
  return r;
}
export const api = async (...a) => (await ham(...a)).json();
/** Sayfa verisi: { d, hata, bekle, yenile } */
export function useGet(path) {
  const [s, set] = useState({ bekle: true }), no = useRef(0);
  const yenile = useCallback(async () => { if (!path) return; const n = ++no.current; try { const d = await api(path); if (n === no.current) set({ d, yol: path }); return d; } catch (e) { if (n === no.current) set({ hata: e.message, yol: path }); } }, [path]);
  useEffect(() => { yenile(); return () => { no.current++; }; }, [yenile]);
  return { ...s, bekle: s.yol !== path && !s.hata, yenile };
}
export async function indir(path, ad) { const b = await (await ham(path)).blob(), u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = ad; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 10000); }
export const b64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error('Dosya okunamadı')); r.readAsDataURL(blob); });
export const gzip = async (data) => (typeof CompressionStream === 'undefined' ? null : new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'))).blob());
export async function dosyaYolla(path, file, kind, etiket) { const z = await gzip(file), k = z && z.size < file.size * 0.95 ? z : null, g = k || file; if (g.size > 8e6) throw new Error('Dosya çok büyük: sıkıştırılmış hâli en çok 8 MB olabilir'); return api(path, 'POST', { etiket, kind, name: file.name, gz: !!k, data: await b64(g) }); }

const F = (n, a, b) => Number(n).toLocaleString('tr-TR', { minimumFractionDigits: a, maximumFractionDigits: b });
export const sy = (n, b = 1) => (n === null || n === undefined ? '' : F(n, 0, b));
/** Birim fiyat: 3,25 TL ; 1 TL altinda 4 haneye kadar */
export const tl = (n) => (n === null || n === undefined ? '' : `${n < 1 ? F(n, 2, 4) : n >= 10000 ? F(n, 0, 0) : F(n, 2, 2)} TL`);
export const tam = (n) => `${F(Math.round(n), 0, 0)} TL`;
export const kurus = (k) => `${F(k / 100, 2, 2)} TL`;
export const yuzde = (n) => `%${F(Math.abs(n), 0, Math.abs(n) < 10 ? 1 : 0)}`;
export const gunu = (d) => { if (!d) return ''; const s = String(d); return (s.length === 10 ? s : new Date(s).toLocaleDateString('sv', { timeZone: 'Europe/Istanbul' })).split('-').reverse().join('.'); };
export const saat = (d) => new Date(d).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const gunSonra = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('sv', { timeZone: 'Europe/Istanbul' });
export const kalan = (d) => { const n = Math.round((Date.parse(d) - Date.parse(gunSonra(0))) / 864e5); return n < 0 ? 'süresi doldu' : n === 0 ? 'bugün son gün' : `${n} gün kaldı`; };
export const boyut = (b) => (b > 1e6 ? `${F(b / 1e6, 0, 1)} MB` : `${Math.max(1, Math.round(b / 1000))} KB`);
export const olcu = (p) => (!p?.dims ? 'Ölçü girilmemiş' : p.shape === 'donel' ? `Ø${sy(p.dia, 2)} × ${sy(p.length, 2)} mm` : `${p.dims.map((x) => sy(x, 2)).join(' × ')} mm`);

const oku = () => { const [yol, q] = (location.hash.replace(/^#/, '') || '/').split('?'); return { yol, p: yol.split('/').filter(Boolean), q: new URLSearchParams(q || '') }; };
export const git = (yol, degistir) => { if (degistir) { history.replaceState(null, '', `#${yol}`); dispatchEvent(new HashChangeEvent('hashchange')); } else location.hash = yol; };
export function useYol() { const [y, set] = useState(oku); useEffect(() => { const f = () => set((o) => { const n = oku(); if (n.yol !== o.yol) scrollTo(0, 0); return n; }); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []); return y; }

/** Acilis sayfasinda birakilan dosyalar, uyelikten sonra teklif sayfasina tasinir (yalniz bellekte) */
export const bekleyen = { files: null, al() { const f = this.files; this.files = null; return f; } };
