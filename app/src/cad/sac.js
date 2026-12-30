// Ucgen agdan sac parca tanima: esit kalinlik, bukumler (aci, ic yaricap, boy), kesim boyu, delme sayisi ve acinim.
// Yontem: kalinlik kadar arayla duran paralel yuzey ciftleri ile es eksenli ic/dis silindir ciftleri bulunur; bu yuzeylerin alani 2 x hacim / kalinlik olmalidir.
import { canon, cross, dot, len, lineDist, parallel, r3, sub, unit } from './analiz.js';
import { isinci, silindirler, yamalar } from './ag.js';
const ek = (a, b, k = 1) => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k }), KF = (r, t) => (r / t < 1 ? 0.35 : r / t < 3 ? 0.4 : 0.45);

export function sacBul({ positions: P, indices: I }) {
  const T = I.length / 3; if (T > 250000 || T < 12) return null;
  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], vol = 0, area = 0; for (let i = 0; i < P.length; i++) { const k = i % 3; if (P[i] < min[k]) min[k] = P[i]; if (P[i] > max[k]) max[k] = P[i]; }
  const boy = Math.max(...max.map((x, i) => x - min[i])), pt = (v) => ({ x: P[v * 3], y: P[v * 3 + 1], z: P[v * 3 + 2] }), O = { x: min[0], y: min[1], z: min[2] };
  for (let t = 0; t < T; t++) { const a = sub(pt(I[t * 3]), O), b = sub(pt(I[t * 3 + 1]), O), c = sub(pt(I[t * 3 + 2]), O); vol += dot(a, cross(b, c)) / 6; area += len(cross(sub(b, a), sub(c, a))) / 2; }
  if (vol < 0) { const J = new Uint32Array(I.length); for (let t = 0; t < I.length; t += 3) { J[t] = I[t]; J[t + 1] = I[t + 2]; J[t + 2] = I[t + 1]; } return sacBul({ positions: P, indices: J }); } if (!(vol > 0)) return null;
  const { Y, cift, yama, acik } = yamalar(P, I), cyl = silindirler(Y, cift, boy), isin = isinci(P, I), duz = Y.filter((y) => !y.cyl).sort((a, b) => b.area - a.area);
  // Kalinlik adaylari: buyuk duz yuzeylerden ice isin
  const alan = (t) => len(cross(sub(pt(I[t * 3 + 1]), pt(I[t * 3])), sub(pt(I[t * 3 + 2]), pt(I[t * 3])))) / 2, merkez = (t) => { const [a, b, c] = [0, 1, 2].map((e) => pt(I[t * 3 + e])); return { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3, z: (a.z + b.z + c.z) / 3 }; };
  const bak = (q, n) => isin(q.tris.map((t) => [alan(t), t]).sort((a, b) => b[0] - a[0]).slice(0, n).map(([, t]) => ({ origin: ek(merkez(t), q.n, -0.002), direction: ek({ x: 0, y: 0, z: 0 }, q.n, -boy * 3) }))).map((h) => { const k = h && Y[yama[h.tri]]; return k && !k.cyl && dot(k.n, q.n) < -0.9995 ? { d: h.distance + 0.002, k } : null; }).filter(Boolean);
  const oy = []; for (const q of duz.slice(0, 24)) for (const h of bak(q, 1)) { const o = oy.find((x) => Math.abs(x.t - h.d) < Math.max(0.02, h.d * 0.01)); if (o) o.a += q.area; else oy.push({ t: h.d, a: q.area }); }
  oy.sort((a, b) => b.a - a.a); let en = null;
  for (const { t } of oy.slice(0, 3)) {
    if (t < 0.25 || t > 60 || t > boy * 0.34) continue; const tol = Math.max(0.03, t * 0.015);
    // Es eksenli ic/dis silindir ciftleri (bukumler)
    const ci = new Map(); for (const a of cyl) if (!a.hollow) for (const b of cyl) if (b.hollow && Math.abs(a.r - b.r - t) < Math.max(tol, t * 0.04) && parallel(a.dir, b.dir) && lineDist(b.o, a.o, a.dir) < Math.max(0.05, t * 0.04) && Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) > 0.2) { ci.set(a, b); ci.set(b, a); }
    const S = new Set(); for (const q of duz) { if (q.area < t * t * 0.3) continue; const h = bak(q, 3); if (h.some((x) => Math.abs(x.d - t) < tol)) S.add(q); }
    // Bukum silindiri: komsusu olan sac yuzeyi eksene paralel olmali (kose yuvarlatmasi degil)
    const bag = new Map(); for (const q of S) for (const [no] of q.kom) { const k = Y[no]; if (k.cyl && ci.has(k.cyl) && Math.abs(dot(q.n, k.cyl.dir)) < 0.02 && dot(q.n, k.n) > 0.8) { if (!bag.has(k.cyl)) bag.set(k.cyl, new Set()); bag.get(k.cyl).add(q); } }
    const buk = new Set([...bag.keys()].filter((c) => bag.get(c).size)); for (const c of [...buk]) buk.add(ci.get(c)); const As = [...S].reduce((s, q) => s + q.area, 0) + [...buk].reduce((s, c) => s + c.area, 0), oran = (As * t) / (2 * vol);
    if (Math.abs(oran - 1) < 0.035 && (!en || Math.abs(oran - 1) < Math.abs(en.oran - 1) - 0.01)) en = { t, S, ci, bag, buk, As, oran };
  }
  if (!en) return null; const { t, S, ci, bag, As } = en, kesit = duz.filter((q) => !S.has(q));
  // Cep: sac yuzeyine paralel ama iki yuzeyden de baska duzlemde genis taban varsa freze isidir
  // Acinim: en buyuk yuzeyden baslanip ayni kabuk boyunca yururuz
  const kok = [...S].sort((a, b) => b.area - a.area)[0], M = new Map(), kenarsiz = (a) => { const e1 = unit(cross(a.n, Math.abs(a.n.x) < 0.8 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 })); return { o: a.m, q: [0, 0], e: [[e1, [1, 0]], [cross(a.n, e1), [0, 1]]] }; };
  const yer = (f, p) => { const d = sub(p, f.o), r = [...f.q]; for (const [e, g] of f.e) { const s = dot(d, e); r[0] += g[0] * s; r[1] += g[1] * s; } return r; }, yon = (f, v) => { const r = [0, 0]; for (const [e, g] of f.e) { const s = dot(v, e); r[0] += g[0] * s; r[1] += g[1] * s; } return r; };
  M.set(kok, kenarsiz(kok)); const sira = [kok], bends = [], egri = new Map(); let kapali = false, keskin = false;
  const ayak = (c, q) => { const d = dot(sub(q.m, c.o), q.n); return ek(c.o, q.n, d); }; // eksenin yuzey duzlemine izdusumu
  const ekle = (b) => { const e = bends.find((x) => parallel(x.dir, b.dir) && lineDist(x.o, b.o, b.dir) < Math.max(0.1, t * 0.1) && Math.abs(x.angle - b.angle) < 1); if (e) { e.lo = Math.min(e.lo, b.lo); e.hi = Math.max(e.hi, b.hi); } else bends.push(b); };
  for (const a of sira) {
    const fa = M.get(a);
    for (const [no] of a.kom) {
      const y = Y[no];
      if (y.cyl && en.buk.has(y.cyl) && bag.get(y.cyl)?.has(a)) {
        const c = y.cyl, r = c.hollow ? c.r : ci.get(c).r, pa = ayak(c, a), cy = Y.filter((q) => q.cyl === c), mA = cy.reduce((s, q) => s + q.area, 0), cm = cy.reduce((s, q) => ek(s, q.m, q.area / mA), { x: 0, y: 0, z: 0 }), ua = teget(c, a, sub(cm, pa));
        for (const b of bag.get(c)) {
          if (b === a) continue; const aci = Math.acos(Math.max(-1, Math.min(1, dot(a.n, b.n)))); if (aci < 0.03) { continue; } const th = c.sweep > Math.PI * 1.06 ? c.sweep : aci, ba = th * (r + KF(r, t) * t), pb = ayak(c, b), ub0 = teget(c, b, sub(cm, pb)), ub = { x: -ub0.x, y: -ub0.y, z: -ub0.z }, q0 = yer(fa, pa), g = yon(fa, ua), gd = yon(fa, c.dir), f = { o: pb, q: [q0[0] + g[0] * ba, q0[1] + g[1] * ba], e: [[ub, g], [c.dir, gd]] };
          if (M.has(b)) { const v = M.get(b), p1 = yer(v, b.m), p2 = yer(f, b.m); if (Math.hypot(p1[0] - p2[0], p1[1] - p2[1]) > Math.max(1, t)) kapali = true; } else { M.set(b, f); sira.push(b); }
          if (!egri.has(c)) egri.set(c, { q0, g, gd, pa, ba, th, n: a.n, ua, c }); ekle({ dir: c.dir, o: c.o, lo: c.lo, hi: c.hi, angle: (th * 180) / Math.PI, r });
        }
      } else if (S.has(y) && !y.cyl) { // keskin koseli kivrim
        const x = a.kom.get(no), aci = Math.acos(Math.max(-1, Math.min(1, dot(a.n, y.n)))); if (aci < 0.17 || aci > 2.8 || x.l < t * 2) continue; const d = x.d, ic = dot(cross(a.n, y.n), d) , m1 = sub(a.m, x.p), h1 = dot(m1, d), ua = unit(ek({ x: -m1.x, y: -m1.y, z: -m1.z }, d, h1)), m2 = sub(y.m, x.p), h2 = dot(m2, d), ub = unit(ek(m2, d, -h2)), g = yon(fa, ua), gd = yon(fa, d), disari = dot(ua, y.n) > 0, uzat = disari ? -t * (1 - 0.35) * Math.tan(aci / 2) : t * 0.35 * Math.tan(aci / 2), q0 = yer(fa, x.p),
        f = { o: x.p, q: [q0[0] + g[0] * uzat, q0[1] + g[1] * uzat], e: [[ub, g], [d, gd]] };
        if (M.has(y)) { const p1 = yer(M.get(y), y.m), p2 = yer(f, y.m); if (Math.hypot(p1[0] - p2[0], p1[1] - p2[1]) > Math.max(1, t)) kapali = true; continue; } M.set(y, f); sira.push(y); keskin = true; let lo = Infinity, hi = -Infinity; for (const p of a.v) { if (Math.abs(dot(sub(p, x.p), y.n)) < 0.02 && Math.abs(dot(sub(p, x.p), a.n)) < 0.02) { const h = dot(p, d); lo = Math.min(lo, h); hi = Math.max(hi, h); } } ekle({ dir: canon(d), o: x.p, lo, hi, angle: (aci * 180) / Math.PI, r: 0, ic });
      }
    }
  }
  if (kapali) return null; const kabuk = [...M.keys()].reduce((s, q) => s + q.area, 0) + [...egri.keys()].reduce((s, c) => s + c.area, 0), orta = vol / t; if (Math.abs(kabuk / orta - 1) > 0.3 && !keskin) return null;
  if (!bends.length && [...S].some((q) => !parallel(q.n, kok.n))) return null; if (!bends.length && cyl.some((c) => c.sweep > 6 && ci.has(c) && c.area > area * 0.2)) return null;
  // Taban arayan cepler
  for (const q of kesit) if (q.area > area * 0.01 && [...M.keys()].some((s) => parallel(s.n, q.n) && Math.abs(dot(sub(q.m, s.m), s.n)) < t * 0.97 && Math.abs(dot(sub(q.m, s.m), s.n)) > t * 0.03 && s.v.length && kutuda(s, q.m))) return null;
  // Acinim cizgileri: kabuk ucgenlerinin sinir kenarlari
  const koy = new Int32Array(T).fill(-1), F = []; for (const [q, f] of M) { for (const x of q.tris) koy[x] = F.length; F.push((p) => yer(f, p)); }
  for (const [c, e] of egri) { const f = (p) => { const v = sub(p, e.pa), h = dot(v, c.dir), R = sub(p, c.o), z = dot(R, e.n) * (c.hollow ? -1 : 1), w = dot(R, e.ua); let a = Math.atan2(w, z); if (a < -0.3) a += 2 * Math.PI; const s = (Math.max(0, Math.min(a, e.th)) / e.th) * e.ba; return [e.q0[0] + e.g[0] * s + e.gd[0] * h, e.q0[1] + e.g[1] * s + e.gd[1] * h]; }; for (const q of Y) if (q.cyl === c) for (const x of q.tris) koy[x] = F.length; F.push(f); }
  const say = new Map(), V = P.length / 3; for (let x = 0; x < T; x++) if (koy[x] >= 0) for (let e = 0; e < 3; e++) { const a = I[x * 3 + e], b = I[x * 3 + ((e + 1) % 3)], k = Math.min(a, b) * V + Math.max(a, b), o = say.get(k); if (o) o.n++; else say.set(k, { n: 1, a, b, f: F[koy[x]] }); }
  const seg = [...say.values()].filter((e) => e.n === 1).map((e) => ({ a: e.a, b: e.b, p: e.f(pt(e.a)), q: e.f(pt(e.b)) })), hat = zincir(seg); if (!hat.length) return null;
  const nokta = hat.flat(), D = kutula(nokta), d2 = D.map((x) => x), w = Math.max(d2[0], d2[1]), h = Math.min(d2[0], d2[1]); if (t > h * 0.5 || t > w * 0.25) return null;
  const c = Math.cos(d2[2]), s = Math.sin(d2[2]), cevir = d2[0] >= d2[1], don = ([x, y]) => { const u = x * c + y * s - d2[3], v = -x * s + y * c - d2[4]; return cevir ? [u, v] : [v, d2[0] - u]; }, hatlar = hat.map((l) => sade(l.map(don)));
  const alanlar = hatlar.map((l) => Math.abs(l.reduce((a, p, i) => { const q = l[(i + 1) % l.length]; return a + (p[0] * q[1] - q[0] * p[1]) / 2; }, 0))), dis = alanlar.indexOf(Math.max(...alanlar)), af = alanlar[dis] * 2 - alanlar.reduce((a, b) => a + b, 0);
  const kenarA = area - As; let euler = V - kenarSay(I, V) + T; const delme = acik === 0 ? Math.max(1, 1 + Math.round((2 - euler) / 2)) : hatlar.length, tt = Math.round(t * 100) / 100, st = Math.round(t * 20) / 20;
  const cizgi = [...egri.values()].map((e) => { const o = [e.q0[0] + (e.g[0] * e.ba) / 2, e.q0[1] + (e.g[1] * e.ba) / 2], b0 = dot(e.pa, e.c.dir); return [e.c.lo - b0, e.c.hi - b0].map((k) => don([o[0] + e.gd[0] * k, o[1] + e.gd[1] * k]).map((x) => Math.round(x * 10) / 10)); });
  let cizim = { hat: [hatlar[dis], ...hatlar.filter((_, i) => i !== dis)].map((l) => l.flatMap((p) => p.map((x) => Math.round(x * 100) / 100))), bukum: cizgi }; if (cizim.hat.reduce((a, l) => a + l.length, 0) > 6000) cizim = null;
  const g = []; for (const b of bends) { const x = { angle: Math.round(b.angle * 10) / 10, r: Math.round(b.r * 20) / 20, len: Math.round((b.hi - b.lo) * 10) / 10 }, o = g.find((q) => q.angle === x.angle && q.r === x.r && Math.abs(q.len - x.len) < 1); if (o) o.n++; else g.push({ ...x, n: 1 }); }
  return { t: Math.abs(st - t) < 0.015 ? st : tt, bends: g, bend_count: bends.length, keskin, cut_len: Math.round(kenarA / t), pierces: delme, flat: [Math.round(w * 10) / 10, Math.round(h * 10) / 10], area_flat: Math.round(af), cizim };
}
const teget = (c, q, d) => { const u = unit(cross(c.dir, q.n)); return dot(d, u) < 0 ? { x: -u.x, y: -u.y, z: -u.z } : u; };
const kutuda = (s, p) => { let a = [Infinity, Infinity, Infinity], b = [-Infinity, -Infinity, -Infinity]; for (const v of s.v) ['x', 'y', 'z'].forEach((k, i) => { a[i] = Math.min(a[i], v[k]); b[i] = Math.max(b[i], v[k]); }); const n = [s.n.x, s.n.y, s.n.z]; return ['x', 'y', 'z'].every((k, i) => Math.abs(n[i]) > 0.7 || (p[k] >= a[i] - 0.1 && p[k] <= b[i] + 0.1)); };
const kenarSay = (I, V) => { const s = new Set(); for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = I[t + e], b = I[t + ((e + 1) % 3)]; s.add(Math.min(a, b) * V + Math.max(a, b)); } return s.size; };
function zincir(S) { const m = new Map(); for (const s of S) { if (!m.has(s.a)) m.set(s.a, []); m.get(s.a).push(s); } const out = []; for (const s0 of S) { if (s0.k) continue; const l = []; let s = s0; while (s && !s.k) { s.k = 1; l.push(s.p); s = m.get(s.b)?.find((x) => !x.k); } if (l.length > 2) out.push(l); } return out; }
/** Cizgi uzerindeki gereksiz noktalar atilir */
const sade = (l) => { const o = l.filter((p, i) => { const a = l[(i - 1 + l.length) % l.length], b = l[(i + 1) % l.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return L < 1e-9 || Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / L > 0.004; }); return o.length > 2 ? o : l; };
/** En kucuk alanli cevreleyen dikdortgen: [en, boy, aci, minX, minY] */
function kutula(N) {
  const s = [...N].sort((a, b) => a[0] - b[0] || a[1] - b[1]), yap = (l) => { const h = []; for (const p of l) { while (h.length > 1 && (h.at(-1)[0] - h.at(-2)[0]) * (p[1] - h.at(-2)[1]) - (h.at(-1)[1] - h.at(-2)[1]) * (p[0] - h.at(-2)[0]) <= 1e-9) h.pop(); h.push(p); } h.pop(); return h; }, H = [...yap(s), ...yap([...s].reverse())]; let en = null;
  for (let i = 0; i < H.length; i++) { const a = H[i], b = H[(i + 1) % H.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-6) continue; const t = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(t), q = Math.sin(t); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const p of H) { const u = p[0] * c + p[1] * q, v = -p[0] * q + p[1] * c; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); } const A = (x1 - x0) * (y1 - y0); if (!en || A < en.A * 0.9999) en = { A, v: [x1 - x0, y1 - y0, t, x0, y0] }; } return en.v;
}
export { r3 };
