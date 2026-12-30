// DXF okur: kesim profili (dis hat + delikler) veya teknik resim yazilari. Kalinlik verilince ucgen aga cevrilir.
import { Earcut } from 'three/src/extras/Earcut.js';
const BIRIM = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 };
export function dxfMetin(buf) { const b = new Uint8Array(buf); if (new TextDecoder('latin1').decode(b.subarray(0, 22)).startsWith('AutoCAD Binary DXF')) throw new Error('İkili (binary) DXF okunamaz. "ASCII DXF" olarak kaydedin.'); try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1254').decode(b); } }
/** AutoCAD yazi kodlarini duz metne cevirir */
export const dxfYazi = (s) => s.replace(/%%c/gi, 'Ø').replace(/%%p/gi, '±').replace(/%%d/gi, '°').replace(/\\U\+([0-9A-F]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\S([^;]*?)[#^/]([^;]*);/g, '$1/$2').replace(/\\[pPA-Za-z][^\\;{}]*;/g, (m) => (/^\\P/.test(m) ? `\n${m.slice(2)}` : '')).replace(/\\P/g, '\n').replace(/\\[LlOoKk~]/g, ' ').replace(/[{}]/g, '').trim();
function oku(metin) {
  const l = metin.split(/\r\n|\r|\n/), g = []; for (let i = 0; i + 1 < l.length; i += 2) { const k = parseInt(l[i], 10); if (Number.isNaN(k)) throw new Error('DXF dosyası bozuk'); g.push([k, k === 1 || k === 3 ? l[i + 1] : l[i + 1].trim()]); }
  const head = {}, blok = new Map(), ent = []; let bol = '', cur = null, b = null, son = null;
  for (let i = 0; i < g.length; i++) {
    const [k, v] = g[i];
    if (k === 0) { son = null; if (v === 'SECTION') { bol = g[i + 1]?.[1]; cur = null; continue; } if (v === 'ENDSEC' || v === 'EOF') { bol = ''; cur = null; continue; } if (bol === 'BLOCKS') { if (v === 'BLOCK') { b = { ad: '', x: 0, y: 0, ent: [] }; cur = { t: 'BLOCK', g: [] }; b.cur = cur; continue; } if (v === 'ENDBLK') { if (b) { const f = (n) => b.cur.g.find((x) => x[0] === n)?.[1]; b.ad = f(2) || ''; b.x = Number(f(10) || 0); b.y = Number(f(20) || 0); blok.set(b.ad, b); } b = null; cur = null; continue; } } if (bol === 'ENTITIES' || (bol === 'BLOCKS' && b)) { cur = { t: v, g: [] }; (bol === 'ENTITIES' ? ent : b.ent).push(cur); } else cur = null; continue; }
    if (bol === 'HEADER') { if (k === 9) son = v; else if (son && !(son in head)) head[son] = v; } else if (cur) cur.g.push([k, v]);
  }
  return { head, blok, ent };
}
const ATLA = /(dim|olcu|ölçü|text|yazi|yazı|center|eksen|merkez|hidden|gizli|frame|cerceve|çerçeve|antet|title|border|hatch|tarama|defpoints|bend|bük)/i;
export function dxfOku(metin) {
  const { head, blok, ent } = oku(metin), olcek = BIRIM[Number(head.$INSUNITS)] || 1, parca = [], yazilar = [], bukum = []; let olcuSay = 0, say = 0;
  const gez = (liste, M, derin, ustKat) => {
    let poly = null; const kapa = () => { if (poly) { cizgi(poly.v, poly.kapali, M); poly = null; } };
    for (const e of liste) {
      if (++say > 200000) throw new Error('DXF çok karmaşık'); const f = (n, d = 0) => { const x = e.g.find((y) => y[0] === n); return x ? Number(x[1]) : d; }, s = (n) => e.g.find((y) => y[0] === n)?.[1] || '', kat = s(8) === '0' && ustKat ? ustKat : s(8), ayna = f(230, 1) < 0 ? -1 : 1, p = (x, y) => M([x * ayna, y]);
      if (e.t === 'VERTEX') { if (poly && !(f(70) & 16)) poly.v.push([f(10) * poly.ayna, f(20), f(42) * poly.ayna]); continue; } if (e.t === 'SEQEND') { kapa(); continue; } kapa();
      if (['TEXT', 'MTEXT', 'ATTRIB'].includes(e.t)) { const m = dxfYazi(e.g.filter((y) => y[0] === 3 || y[0] === 1).map((y) => y[1]).join('')), [x, y] = M([f(10), f(20)]), h = f(40, 2.5) || 2.5; m.split('\n').forEach((z, i) => z.trim() && yazilar.push({ s: z.trim(), x, y: y - i * h * 1.6, h })); continue; }
      if (e.t === 'DIMENSION') { olcuSay++; const m = dxfYazi(s(1)); if (m && m !== '<>') { const [x, y] = M([f(11), f(21)]); yazilar.push({ s: m.replace('<>', String(Math.round(f(42) * 1000) / 1000)), x, y, h: 2.5 }); } continue; }
      if (e.t === 'INSERT') { const b = blok.get(s(2)); if (b && derin < 6) { const sx = f(41, 1) || 1, sy = f(42, 1) || 1, a = (f(50) * Math.PI) / 180, c = Math.cos(a), q = Math.sin(a), ix = f(10), iy = f(20), nx = Math.min(200, f(70, 1) || 1), ny = Math.min(200, f(71, 1) || 1); for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) gez(b.ent, ([x, y]) => { const X = (x - b.x) * sx + i * f(44), Y = (y - b.y) * sy + j * f(45); return M([(X * c - Y * q + ix) * ayna, X * q + Y * c + iy]); }, derin + 1, kat); } continue; }
      if (/(bend|b[uü]k[uü]m|abkant|kat(lama)?$)/i.test(kat) && ['LINE', 'LWPOLYLINE'].includes(e.t)) { let q; if (e.t === 'LINE') q = [p(f(10), f(20)), p(f(11), f(21))]; else { const v = []; for (const [k, x] of e.g) { if (k === 10) v.push([Number(x), 0]); else if (k === 20 && v.length) v.at(-1)[1] = Number(x); } if (v.length === 2) q = v.map((z) => p(z[0], z[1])); } if (q) { const L = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]); if (L > 1) bukum.push({ len: L, q }); } continue; }
      if (ATLA.test(kat) || /(CENTER|HIDDEN|DASH|PHANTOM)/i.test(s(6))) continue;
      if (e.t === 'LINE') cizgi([[f(10), f(20), 0], [f(11), f(21), 0]], false, M);
      else if (e.t === 'CIRCLE') daire(p, f(10), f(20), f(40));
      else if (e.t === 'ARC') { let a = f(50), b = f(51); if (b <= a) b += 360; yay(p, f(10), f(20), f(40), (a * Math.PI) / 180, (b * Math.PI) / 180); }
      else if (e.t === 'LWPOLYLINE') { const v = []; for (const [k, x] of e.g) { if (k === 10) v.push([Number(x) * ayna, 0, 0]); else if (k === 20 && v.length) v.at(-1)[1] = Number(x); else if (k === 42 && v.length) v.at(-1)[2] = Number(x) * ayna; } cizgi(v, !!(f(70) & 1), M); }
      else if (e.t === 'POLYLINE') poly = { v: [], kapali: !!(f(70) & 1), ayna };
      else if (e.t === 'ELLIPSE') { const mx = f(11), my = f(21), o = f(40, 1), a = f(41), b = f(42, 2 * Math.PI) <= a ? f(42) + 2 * Math.PI : f(42, 2 * Math.PI), n = Math.max(8, Math.ceil((b - a) / (Math.PI / 36))); parca.push({ v: Array.from({ length: n + 1 }, (_, i) => { const t = a + ((b - a) * i) / n; return p(f(10) + mx * Math.cos(t) - my * o * Math.sin(t), f(20) + my * Math.cos(t) + mx * o * Math.sin(t)); }) }); }
      else if (e.t === 'SPLINE') { const al = (x, y) => { const v = []; for (const [k, z] of e.g) { if (k === x) v.push([Number(z), 0]); else if (k === y && v.length) v.at(-1)[1] = Number(z); } return v; }; const v = nurbs(al(10, 20), e.g.filter((x) => x[0] === 40).map((x) => Number(x[1])), f(71, 3), e.g.filter((x) => x[0] === 41).map((x) => Number(x[1]))) || al(11, 21); if (v.length > 1) parca.push({ v: v.map((q) => p(q[0], q[1])) }); }
    } kapa();
  };
  const daire = (p, x, y, r) => { if (!(r > 0)) return; const c = p(x, y), k = p(x + r, y), R = Math.hypot(k[0] - c[0], k[1] - c[1]); parca.push({ v: tur(c, R), kapali: true, daire: { x: c[0], y: c[1], r: R } }); };
  const yay = (p, x, y, r, a, b) => { const n = Math.max(2, Math.ceil((b - a) / (Math.PI / 36) - 1e-6)); parca.push({ v: Array.from({ length: n + 1 }, (_, i) => { const t = a + ((b - a) * i) / n; return p(x + r * Math.cos(t), y + r * Math.sin(t)); }) }); };
  function cizgi(v, kapali, M) {
    const out = [], n = v.length; if (n < 2) return; for (let i = 0; i < (kapali ? n : n - 1); i++) { const a = v[i], b = v[(i + 1) % n]; out.push(M([a[0], a[1]])); if (a[2]) { const w = 4 * Math.atan(a[2]), d = Math.hypot(b[0] - a[0], b[1] - a[1]), r = d / 2 / Math.sin(w / 2), m = Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2 - w / 2, cx = a[0] + r * Math.cos(m), cy = a[1] + r * Math.sin(m), t0 = Math.atan2(a[1] - cy, a[0] - cx), k = Math.ceil(Math.abs(w) / (Math.PI / 36)); for (let j = 1; j < k; j++) out.push(M([cx + Math.abs(r) * Math.cos(t0 + (w * j) / k), cy + Math.abs(r) * Math.sin(t0 + (w * j) / k)])); } }
    if (!kapali) out.push(M([v[n - 1][0], v[n - 1][1]])); parca.push({ v: out, kapali });
  }
  gez(ent, ([x, y]) => [x * olcek, y * olcek], 0, '');
  const { hatlar, acik } = birlestir(parca); for (const h of hatlar) { h.alan = Math.abs(alan(h.v)); h.kutu = kutu(h.v); h.daire ||= daireMi(h.v); }
  const L = hatlar.filter((h) => h.alan > 0.05).sort((a, b) => b.alan - a.alan).filter((h, i, a) => !a.slice(0, i).some((x) => Math.abs(x.alan - h.alan) < h.alan * 1e-3 && x.kutu.every((q, j) => Math.abs(q - h.kutu[j]) < 0.02))); if (L.length > 5000) throw new Error('DXF çok karmaşık');
  for (const h of L) h.derin = L.filter((x) => x !== h && x.alan > h.alan && iceride(x, h)).length; const ust = L.filter((h) => h.derin === 0), derin = Math.max(0, ...L.map((h) => h.derin));
  const neden = !L.length ? 'Dosyada kapalı bir dış hat bulunamadı' : ust.length > 1 ? 'Dosyada birden çok şekil var' : derin > 1 && !(olcuSay === 0 && yazilar.length < 5) ? 'Dosya çerçeveli bir teknik resim' : null, dis = ust[0], ic = L.filter((h) => h.derin === 1);
  if (neden) return { profil: false, neden, yazilar, olcuSay }; const [x0, y0, x1, y1] = dis.kutu;
  return { profil: true, en: Math.max(x1 - x0, y1 - y0), boy: Math.min(x1 - x0, y1 - y0), dis, ic, delik: ic.filter((h) => h.daire).length, acik, yazilar, olcuSay, birimsiz: !BIRIM[Number(head.$INSUNITS)], kalinlik: kalinlikBul(yazilar), bukum };
}
const tur = (c, r, n = 72) => Array.from({ length: n }, (_, i) => [c[0] + r * Math.cos((2 * Math.PI * i) / n), c[1] + r * Math.sin((2 * Math.PI * i) / n)]);
const alan = (v) => v.reduce((s, a, i) => { const b = v[(i + 1) % v.length]; return s + (a[0] * b[1] - b[0] * a[1]) / 2; }, 0);
const kutu = (v) => v.reduce((k, [x, y]) => [Math.min(k[0], x), Math.min(k[1], y), Math.max(k[2], x), Math.max(k[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
const icinde = (v, [x, y]) => { let c = false; for (let i = 0, j = v.length - 1; i < v.length; j = i++) if (v[i][1] > y !== v[j][1] > y && x < ((v[j][0] - v[i][0]) * (y - v[i][1])) / (v[j][1] - v[i][1]) + v[i][0]) c = !c; return c; };
const iceride = (b, k) => b.kutu[0] <= k.kutu[0] && b.kutu[1] <= k.kutu[1] && b.kutu[2] >= k.kutu[2] && b.kutu[3] >= k.kutu[3] && icinde(b.v, k.v[0]);
function daireMi(v) { if (v.length < 12) return null; const k = kutu(v), x = (k[0] + k[2]) / 2, y = (k[1] + k[3]) / 2, r = (k[2] - k[0]) / 2; return v.every((p) => Math.abs(Math.hypot(p[0] - x, p[1] - y) - r) < Math.max(0.01, r * 0.004)) ? { x, y, r } : null; }
function kalinlikBul(y) { for (const { s } of y) { const m = /(?:kal[ıi]nl[ıi]k|thickness|dicke|\bsac\b|\bt)\s*[:=]?\s*(\d+(?:[.,]\d+)?)\s*(?:mm)?/i.exec(s) || /(\d+(?:[.,]\d+)?)\s*mm\s*(?:sac|kal[ıi]n|thk|thick)/i.exec(s); const n = m && Number(m[1].replace(',', '.')); if (n > 0 && n <= 300) return n; } return null; }
/** Ucları birlesen cizgi ve yaylardan kapali hatlar */
function birlestir(P) {
  const hatlar = [], uc = []; for (const p of P) { const a = p.v[0], b = p.v.at(-1); if (p.kapali || (p.v.length > 3 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.02)) hatlar.push({ v: p.kapali ? p.v : p.v.slice(0, -1), daire: p.daire || null }); else if (p.v.length > 1 && (p.v.length > 2 || Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-6)) uc.push(p.v); }
  const T = 0.05, H = new Map(), key = (x, y) => `${x},${y}`, hu = (p) => [Math.floor(p[0] / T), Math.floor(p[1] / T)], koy = (p, i) => { const k = key(...hu(p)); if (!H.has(k)) H.set(k, []); H.get(k).push(i); }; uc.forEach((v, i) => { koy(v[0], i); koy(v.at(-1), i); });
  const kul = new Uint8Array(uc.length), bul = (p) => { const [x, y] = hu(p); let en = null; for (let dx = -1; dx < 2; dx++) for (let dy = -1; dy < 2; dy++) for (const i of H.get(key(x + dx, y + dy)) || []) if (!kul[i]) for (const s of [0, 1]) { const q = s ? uc[i].at(-1) : uc[i][0], d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < T && (!en || d < en.d)) en = { i, s, d }; } return en; };
  let acik = 0; for (let i = 0; i < uc.length; i++) { if (kul[i]) continue; kul[i] = 1; const v = [...uc[i]]; let n; while (Math.hypot(v[0][0] - v.at(-1)[0], v[0][1] - v.at(-1)[1]) >= T || v.length < 3) { n = bul(v.at(-1)); if (!n) break; kul[n.i] = 1; v.push(...(n.s ? [...uc[n.i]].reverse() : uc[n.i]).slice(1)); } if (v.length > 3 && Math.hypot(v[0][0] - v.at(-1)[0], v[0][1] - v.at(-1)[1]) < T) hatlar.push({ v: v.slice(0, -1), daire: null }); else acik++; }
  return { hatlar, acik };
}
/** NURBS egrisi (de Boor) */
function nurbs(P, U, d, W) {
  const n = P.length; if (n < d + 1 || U.length !== n + d + 1) return null; const a = U[d], b = U[n], N = Math.min(400, Math.max(24, (n - d) * 8)), out = [];
  for (let i = 0; i <= N; i++) { const t = i === N ? b - (b - a) * 1e-9 : a + ((b - a) * i) / N; let k = d; while (k < n - 1 && t >= U[k + 1]) k++; const q = Array.from({ length: d + 1 }, (_, j) => { const w = W[j + k - d] || 1, p = P[j + k - d]; return [p[0] * w, p[1] * w, w]; }); for (let r = 1; r <= d; r++) for (let j = d; j >= r; j--) { const x = U[j + k - d], y = U[j + 1 + k - r], s = y === x ? 0 : (t - x) / (y - x); q[j] = q[j].map((z, m) => (1 - s) * q[j - 1][m] + s * z); } out.push([q[d][0] / q[d][2], q[d][1] / q[d][2]]); }
  return out;
}
/** Profili kalinlik kadar yukseltir: ucgen corbasi */
export function dxfAg(d, h, olcek = 1) {
  const yon = (v, arti) => (alan(v) > 0 === arti ? v : [...v].reverse()), hat = [yon(d.dis.v, true), ...d.ic.map((x) => yon(x.v, false))].map((v) => v.map((p) => [p[0] * olcek, p[1] * olcek])), duz = [], delik = [], out = []; for (const [i, v] of hat.entries()) { if (i) delik.push(duz.length / 2); for (const p of v) duz.push(p[0], p[1]); }
  const t = Earcut.triangulate(duz, delik, 2), q = (i, z) => [duz[i * 2], duz[i * 2 + 1], z]; for (let i = 0; i < t.length; i += 3) { const a = [t[i], t[i + 1], t[i + 2]], [x, y, z] = a.map((n) => q(n, 0)), s = (y[0] - x[0]) * (z[1] - x[1]) - (z[0] - x[0]) * (y[1] - x[1]) > 0 ? a : [a[0], a[2], a[1]]; out.push(...q(s[0], h), ...q(s[1], h), ...q(s[2], h), ...q(s[0], 0), ...q(s[2], 0), ...q(s[1], 0)); }
  for (const v of hat) v.forEach((a, i) => { const b = v[(i + 1) % v.length]; out.push(...a, 0, ...b, 0, ...b, h, ...a, 0, ...b, h, ...a, h); }); return new Float32Array(out);
}
