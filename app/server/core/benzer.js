// Parca benzerligi: her olcut 0-1 arasi puan alir, bilinmeyen olcut hesaba girmez ve agirligi digerlerine dagilir.
import { MALZEMELER, geometri } from './maliyet.js';
const oran = (a, b) => (a > 0 && b > 0 ? Math.min(a, b) / Math.max(a, b) : 0), clamp = (x) => Math.max(0, Math.min(1, x));
const tl = (n, d = 1) => Number(n).toLocaleString('tr-TR', { maximumFractionDigits: d });
const holesOf = (p) => (p.holes || []).flatMap((h) => Array(Math.min(h.n, 200)).fill(h.d)).sort((a, b) => a - b);
function delikEs(a, b) { // cap cap esleme: capi %8 icinde olan delikler ayni sayilir
  const A = holesOf(a), B = holesOf(b); if (!A.length || !B.length) return null; let i = 0, j = 0, n = 0;
  while (i < A.length && j < B.length) { if (Math.abs(A[i] - B[j]) <= Math.max(0.15, A[i] * 0.08)) { n++; i++; j++; } else if (A[i] < B[j]) i++; else j++; }
  return (2 * n) / (A.length + B.length);
}
const olcu = (p) => { const g = geometri(p); return g.donel ? `Ø${tl(g.dia)} × ${tl(g.len)}` : p.dims.map((x) => tl(x)).join(' × '); };
export function benzerlik(a, b) {
  if (!a.dims || !b.dims) return null;
  const k = [], add = (ad, agirlik, puan, x, y) => { if (puan !== null && puan !== undefined && Number.isFinite(puan)) k.push({ ad, agirlik, puan: clamp(puan), a: x, b: y }); };
  const A = geometri(a), B = geometri(b), don = A.donel && B.donel;
  const d = don ? [oran(A.dia, B.dia), oran(A.len, B.len)] : a.dims.map((x, i) => oran(x, b.dims[i])), mean = d.reduce((s, x) => s + x, 0) / d.length, low = Math.min(...d);
  add('Ölçüler', 30, clamp((mean * 0.6 + low * 0.4 - 0.3) / 0.7) , `${olcu(a)} mm`, `${olcu(b)} mm`);
  add('Parça tipi', 10, A.donel === B.donel ? 1 : 0, A.donel ? 'Dönel' : 'Prizmatik', B.donel ? 'Dönel' : 'Prizmatik');
  if (a.volume && b.volume) add('Hacim', 8, clamp((oran(a.volume, b.volume) - 0.3) / 0.7), `${tl(a.volume / 1000)} cm³`, `${tl(b.volume / 1000)} cm³`);
  const sa = a.yontem === 'sac' && a.sheet, sb = b.yontem === 'sac' && b.sheet; if (sa && sb) { add('Sac kalınlığı', 14, oran(sa.t, sb.t), `${tl(sa.t)} mm`, `${tl(sb.t)} mm`); const x = sa.bends?.length || 0, y = sb.bends?.length || 0; if (x || y) add('Büküm sayısı', 12, 1 - Math.abs(x - y) / Math.max(x, y, 2), String(x), String(y)); add('Kesim boyu', 8, clamp((oran(sa.cut_len, sb.cut_len) - 0.3) / 0.7), `${tl(sa.cut_len / 1000)} m`, `${tl(sb.cut_len / 1000)} m`); }
  const m = MALZEMELER[a.material], n = MALZEMELER[b.material];
  if (m && n) add('Malzeme', 17, a.material === b.material ? 1 : m[1] === n[1] ? 0.75 : 0.15 + 0.25 * oran(m[4], n[4]), m[0], n[0]);
  if (a.hole_count !== null && b.hole_count !== null && a.hole_count !== undefined && b.hole_count !== undefined) add('Delik sayısı', 12, a.hole_count === b.hole_count ? 1 : 1 - Math.abs(a.hole_count - b.hole_count) / Math.max(a.hole_count, b.hole_count, 3), String(a.hole_count), String(b.hole_count));
  add('Delik çapları', 6, delikEs(a, b), [...new Set(holesOf(a))].slice(0, 5).map((x) => `Ø${tl(x)}`).join(' '), [...new Set(holesOf(b))].slice(0, 5).map((x) => `Ø${tl(x)}`).join(' '));
  if (a.form?.length === 24 && b.form?.length === 24) { const l1 = a.form.reduce((s, x, i) => s + Math.abs(x - b.form[i]), 0); add('Biçim (3B)', 12, 1 - l1 / 0.6, 'model', `%${Math.round(clamp(1 - l1 / 0.6) * 100)} aynı`); }
  if (a.tolerance && b.tolerance) add('Tolerans', 6, 1 - Math.min(1, Math.abs(Math.log10(a.tolerance / b.tolerance))), `±${tl(a.tolerance, 3)}`, `±${tl(b.tolerance, 3)}`);
  if (a.threads || b.threads) add('Diş sayısı', 4, 1 - Math.abs((a.threads || 0) - (b.threads || 0)) / Math.max(a.threads || 0, b.threads || 0, 2), String(a.threads || 0), String(b.threads || 0));
  const fa = a.finishes || [], fb = b.finishes || []; if (fa.length || fb.length) add('Yüzey işlemi', 5, fa.filter((x) => fb.includes(x)).length / new Set([...fa, ...fb]).size, fa.join(', ') || 'yok', fb.join(', ') || 'yok');
  const w = k.reduce((s, x) => s + x.agirlik, 0); let puan = (k.reduce((s, x) => s + x.agirlik * x.puan, 0) / w) * 100;
  if (!!sa !== !!sb) puan = Math.min(puan, 45); // sac isi ile talasli is kiyaslanmaz
  if (A.donel !== B.donel) puan = Math.min(puan, 45); // torna parcasi ile freze parcasi fiyatca kiyaslanmaz
  if (low < 0.35) puan = Math.min(puan, 55); else if (low < 0.5) puan = Math.min(puan, 72);
  if (m && n && m[1] !== n[1]) puan = Math.min(puan, 74);
  return { puan: Math.round(puan), kriterler: k };
}
/** Hizli on eleme: olculeri cok farkli olanlar tam hesaba girmez */
export const aday = (a, b) => a.dims && b.dims && oran(a.dims[0], b.dims[0]) > 0.45 && oran(a.dims[0] * a.dims[1] * a.dims[2], b.dims[0] * b.dims[1] * b.dims[2]) > 0.12;
export function enBenzer(p, list, { en = 60, limit = 20 } = {}) {
  return list.filter((x) => x.id !== p.id && aday(p, x)).map((x) => ({ part: x, ...benzerlik(p, x) })).filter((x) => x.puan >= en).sort((a, b) => b.puan - a.puan).slice(0, limit);
}
