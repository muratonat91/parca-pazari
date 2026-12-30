// Ucgen agdan (STL, IGES, DXF) olcu ve ozellik cikarir. STL'de "delik" bilgisi yoktur; ucgenlerden silindirler yeniden kurulur.
import { canon, cross, dik, dot, formIzi, halkaDuvar, len, lineDist, ozellik, parallel, r3, sub, unit } from './analiz.js';
const COS = (d) => Math.cos((d * Math.PI) / 180), DUZ = COS(0.35), KOMSU = COS(32), COK = 700000;

/** Ayni noktalari birlestirir; ucgen corbasindan (9'lu dizi) indeksli ag uretir */
export function kaynat(raw) {
  const map = new Map(), pos = [], idx = []; let o = Math.max(...[0, 1, 2].map((k) => { let a = Infinity, b = -Infinity; for (let i = k; i < raw.length; i += 3) { if (raw[i] < a) a = raw[i]; if (raw[i] > b) b = raw[i]; } return b - a; }));
  const q = 1 / Math.max(o * 2e-6, 1e-5), id = (i) => { const x = raw[i], y = raw[i + 1], z = raw[i + 2], key = `${Math.round(x * q)},${Math.round(y * q)},${Math.round(z * q)}`; let n = map.get(key); if (n === undefined) { n = pos.length / 3; pos.push(x, y, z); map.set(key, n); } return n; };
  for (let t = 0; t + 8 < raw.length; t += 9) { const a = id(t), b = id(t + 3), c = id(t + 6); if (a !== b && b !== c && a !== c) idx.push(a, b, c); }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

function yamalar(P, I) {
  const T = I.length / 3, V = P.length / 3, pt = (v) => ({ x: P[v * 3], y: P[v * 3 + 1], z: P[v * 3 + 2] }), N = new Float64Array(T * 3), A = new Float64Array(T); let acik = 0;
  for (let t = 0; t < T; t++) { const a = pt(I[t * 3]), c = cross(sub(pt(I[t * 3 + 1]), a), sub(pt(I[t * 3 + 2]), a)), l = len(c); A[t] = l / 2; if (l > 0) { N[t * 3] = c.x / l; N[t * 3 + 1] = c.y / l; N[t * 3 + 2] = c.z / l; } }
  const kenar = new Map(), kom = new Int32Array(T * 3).fill(-1);
  for (let t = 0; t < T; t++) for (let e = 0; e < 3; e++) { const a = I[t * 3 + e], b = I[t * 3 + ((e + 1) % 3)], key = Math.min(a, b) * V + Math.max(a, b), o = kenar.get(key); if (o === undefined) kenar.set(key, t * 3 + e); else if (o >= 0) { kom[t * 3 + e] = (o / 3) | 0; kom[o] = t; kenar.set(key, -1); } }
  for (const v of kenar.values()) if (v >= 0) acik++;
  const sira = Array.from({ length: T }, (_, i) => i).sort((a, b) => A[b] - A[a]), yama = new Int32Array(T).fill(-1), Y = [], nd = (t, n) => N[t * 3] * n.x + N[t * 3 + 1] * n.y + N[t * 3 + 2] * n.z;
  for (const s of sira) {
    if (yama[s] >= 0 || !A[s]) continue; const n = { x: N[s * 3], y: N[s * 3 + 1], z: N[s * 3 + 2] }, y = { no: Y.length, tris: [s], n, area: 0, m: { x: 0, y: 0, z: 0 }, kom: new Map(), cyl: null }; yama[s] = y.no;
    for (let i = 0; i < y.tris.length; i++) for (let e = 0; e < 3; e++) { const k = kom[y.tris[i] * 3 + e]; if (k >= 0 && yama[k] < 0 && (!A[k] || nd(k, n) > DUZ)) { yama[k] = y.no; y.tris.push(k); } }
    const vs = new Set(); for (const t of y.tris) { y.area += A[t]; for (let e = 0; e < 3; e++) { const v = I[t * 3 + e]; vs.add(v); y.m.x += (P[v * 3] * A[t]) / 3; y.m.y += (P[v * 3 + 1] * A[t]) / 3; y.m.z += (P[v * 3 + 2] * A[t]) / 3; } }
    y.m = { x: y.m.x / y.area, y: y.m.y / y.area, z: y.m.z / y.area }; y.v = [...vs].map(pt); Y.push(y);
  }
  // Komsu yama ciftleri: ortak en uzun kenar
  const cift = [];
  for (let t = 0; t < T; t++) for (let e = 0; e < 3; e++) { const k = kom[t * 3 + e]; if (k < t || yama[k] === yama[t] || yama[k] < 0 || yama[t] < 0) continue; const a = Y[yama[t]], b = Y[yama[k]], p = pt(I[t * 3 + e]), d = sub(pt(I[t * 3 + ((e + 1) % 3)]), p), l = len(d), o = a.kom.get(b.no); if (o === undefined || o.l < l) { const x = o || { a, b }; x.l = l; x.p = p; x.d = unit(d); if (!o) { a.kom.set(b.no, x); b.kom.set(a.no, x); cift.push(x); } } }
  return { Y, cift, yama, acik };
}

const eksenAyar = (v) => { const u = unit(v), k = ['x', 'y', 'z'].find((q) => Math.abs(u[q]) > 0.99999); return canon(k ? { x: 0, y: 0, z: 0, [k]: 1 } : u); };
/** Komsu iki seritten baslayip ayni silindire oturan butun parcalari toplar */
function silindirler(Y, cift, boy) {
  const out = [], sirali = cift.filter((c) => { const d = dot(c.a.n, c.b.n); return d > KOMSU && d < DUZ; }).sort((a, b) => b.l - a.l);
  // Delik ekseni cogunlukla buyuk duz yuzeylere diktir; egri agda kenar ekseni birkac derece sapabilir, bu yonler de denenir
  const ana = []; for (const y of [...Y].sort((a, b) => b.area - a.area).slice(0, 200)) { const v = eksenAyar(y.n); if (ana.length < 12 && !ana.some((x) => parallel(x, v))) ana.push(v); }
  for (const c of sirali) { if (c.a.cyl || c.b.cyl) continue; const e = eksenAyar(c.d), x0 = cross(c.a.n, c.b.n); if (Math.abs(dot(e, x0)) / len(x0) < 0.97) continue; const yakin = ana.filter((v) => Math.abs(dot(v, e)) > 0.985); for (const dir of yakin.some((v) => parallel(v, e)) ? yakin : [...yakin, e]) if (dene(c, dir)) break; }
  function dene(c, dir) {
    const t = Math.abs(dir.x) < 0.8 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 }, u = unit(cross(dir, t)), w = cross(dir, u), iz = (p) => [dot(p, u), dot(p, w)], uzak = (Yy, q) => Yy.v.map(iz).reduce((m, p) => { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); return d > m.d ? { d, p } : m; }, { d: -1 }).p;
    const q = iz(c.p), a = uzak(c.a, q), b = uzak(c.b, q), D = 2 * (a[0] * (q[1] - b[1]) + q[0] * (b[1] - a[1]) + b[0] * (a[1] - q[1])); if (Math.abs(D) < 1e-12) return false;
    const s = (p) => p[0] ** 2 + p[1] ** 2; let ox = (s(a) * (q[1] - b[1]) + s(q) * (b[1] - a[1]) + s(b) * (a[1] - q[1])) / D, oy = (s(a) * (b[0] - q[0]) + s(q) * (a[0] - b[0]) + s(b) * (q[0] - a[0])) / D, r = Math.hypot(a[0] - ox, a[1] - oy); if (r > boy * 3 || r < 0.02) return false;
    let uye = null;
    for (let tur = 0; tur < 3; tur++) {
      const tol = tur === 0 ? Math.max(0.01, r * 0.01) : Math.max(0.004, r * 0.0006, boy * 4e-6), yon = Math.sign(dot(c.a.n, u) * (iz(c.a.m)[0] - ox) + dot(c.a.n, w) * (iz(c.a.m)[1] - oy)), uyar = (y) => { if (y.cyl || Math.abs(dot(y.n, dir)) > 0.25) return false; const m = iz(y.m), dx = m[0] - ox, dy = m[1] - oy, l = Math.hypot(dx, dy) || 1; if ((yon * (dot(y.n, u) * dx + dot(y.n, w) * dy)) / l < 0.82) return false; return y.v.every((p) => { const z = iz(p); return Math.abs(Math.hypot(z[0] - ox, z[1] - oy) - r) <= tol; }); };
      if (!uyar(c.a) || !uyar(c.b)) { uye = null; break; } const set = new Set([c.a.no, c.b.no]); for (const n of set) for (const [k, x] of Y[n].kom) if (!set.has(k) && dot(x.a.n, x.b.n) > KOMSU && uyar(Y[k])) set.add(k);
      uye = [...set].map((n) => Y[n]); if (tur < 2) { // en kucuk kareler cemberi
        let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0, sz = 0, n = 0; const pts = uye.flatMap((y) => y.v.map(iz)), mx = pts.reduce((s, p) => s + p[0], 0) / pts.length, my = pts.reduce((s, p) => s + p[1], 0) / pts.length; for (const [px, py] of pts) { const X = px - mx, Z = py - my, z = X * X + Z * Z; sx += X; sy += Z; sxx += X * X; syy += Z * Z; sxy += X * Z; sxz += X * z; syz += Z * z; sz += z; n++; }
        const det = sxx * syy - sxy * sxy; if (det > 1e-12 * sz * sz) { const cx = (sxz * syy - syz * sxy) / (2 * det), cy = (syz * sxx - sxz * sxy) / (2 * det); ox = cx + mx; oy = cy + my; r = Math.sqrt(cx * cx + cy * cy + sz / n); }
      }
    }
    if (!uye || uye.length < 4) return false; const bin = new Uint8Array(720); let lo = Infinity, hi = -Infinity, area = 0;
    for (const y of uye) { const m = iz(y.m), a0 = Math.atan2(m[1] - oy, m[0] - ox); let g0 = 0, g1 = 0; for (const p of y.v) { const z = iz(p); let g = Math.atan2(z[1] - oy, z[0] - ox) - a0; if (g > Math.PI) g -= 2 * Math.PI; if (g < -Math.PI) g += 2 * Math.PI; g0 = Math.min(g0, g); g1 = Math.max(g1, g); const h = dot(p, dir); lo = Math.min(lo, h); hi = Math.max(hi, h); } for (let i = Math.floor(((a0 + g0) / Math.PI) * 360 + 0.5); i < ((a0 + g1) / Math.PI) * 360; i++) bin[((i % 720) + 720) % 720] = 1; area += y.area; }
    const sweep = (bin.reduce((s, x) => s + x, 0) / 360) * Math.PI, m = iz(c.a.m), hollow = dot(c.a.n, u) * (m[0] - ox) + dot(c.a.n, w) * (m[1] - oy) < 0; if (sweep < 0.5 || (sweep > 5 && uye.length < 8)) return false;
    const s1 = { kind: 'cylinder', r, dir, o: { x: u.x * ox + w.x * oy, y: u.y * ox + w.y * oy, z: u.z * ox + w.z * oy }, hollow, sweep, lo, hi, area }; for (const y of uye) y.cyl = s1; out.push(s1); return true;
  }
  return out;
}

/** Mesh isin izleme: en yakin ucgen */
function isinci(P, I) {
  return (rays) => rays.map(({ origin: o, direction }) => {
    const L = len(direction), d = unit(direction); let best = Infinity, tri = -1;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, ax = P[a], ay = P[a + 1], az = P[a + 2], e1x = P[b] - ax, e1y = P[b + 1] - ay, e1z = P[b + 2] - az, e2x = P[c] - ax, e2y = P[c + 1] - ay, e2z = P[c + 2] - az;
      const px = d.y * e2z - d.z * e2y, py = d.z * e2x - d.x * e2z, pz = d.x * e2y - d.y * e2x, det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-12) continue;
      const sx = o.x - ax, sy = o.y - ay, sz = o.z - az, u = (sx * px + sy * py + sz * pz) / det; if (u < -1e-6 || u > 1.000001) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (d.x * qx + d.y * qy + d.z * qz) / det; if (v < -1e-6 || u + v > 1.000001) continue;
      const h = (e2x * qx + e2y * qy + e2z * qz) / det; if (h > 1e-6 && h < best) { best = h; tri = t / 3; }
    }
    return best <= L ? { distance: best, tri } : null;
  });
}

/** Egik duran modeli en kucuk kutuya oturtan donme (yoksa null) */
function donme(P, Y, cyl) {
  const dirs = [], ek = (v, a) => { const c = canon(v), h = dirs.find((x) => parallel(x.v, c)); if (h) h.a += a; else if (dirs.length < 400) dirs.push({ v: c, a }); }; for (const y of Y) if (!y.cyl) ek(y.n, y.area); for (const c of cyl) ek(c.dir, c.area); dirs.sort((a, b) => b.a - a.a);
  const hac = (E) => E.reduce((s, e) => { let a = Infinity, b = -Infinity; for (let i = 0; i < P.length; i += 3) { const d = P[i] * e.x + P[i + 1] * e.y + P[i + 2] * e.z; if (d < a) a = d; if (d > b) b = d; } return s * (b - a); }, 1), ilk = hac([{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }]); let best = { v: ilk, E: null };
  for (const a of dirs.slice(0, 3)) for (const b of [...dirs.slice(0, 6), dik(a)]) { if (a === b || Math.abs(dot(a.v, b.v)) > 0.02) continue; const z = a.v, q = dot(b.v, z), x = unit({ x: b.v.x - z.x * q, y: b.v.y - z.y * q, z: b.v.z - z.z * q }), y = cross(z, x); if ([x, y, z].every((v) => Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) > 0.99999)) continue; const v = hac([x, y, z]); if (v < best.v * 0.995) best = { v, E: [x, y, z] }; }
  return best.E;
}

export { isinci, silindirler, yamalar };
export function agAnaliz({ positions: P, indices: I }, source = 'stl') {
  if (!I.length || P.some((x) => !Number.isFinite(x))) throw new Error('Dosya boş veya bozuk');
  const T = I.length / 3, detay = T <= COK; let y = detay ? yamalar(P, I) : null, cyl = y ? silindirler(y.Y, y.cift, boyu(P)) : [];
  const E = y && donme(P, y.Y, cyl);
  if (E) { const [x1, y1, z1] = E, R = (p) => ({ x: dot(p, x1), y: dot(p, y1), z: dot(p, z1) }), Q = new Float32Array(P.length); for (let i = 0; i < P.length; i += 3) { const p = R({ x: P[i], y: P[i + 1], z: P[i + 2] }); Q[i] = p.x; Q[i + 1] = p.y; Q[i + 2] = p.z; } P = Q; for (const q of y.Y) { q.n = R(q.n); q.m = R(q.m); q.v = q.v.map(R); } for (const c of cyl) { const d = R(c.dir), n = eksenAyar(d); c.o = R(c.o); if (dot(d, n) < 0) [c.lo, c.hi] = [-c.hi, -c.lo]; c.dir = n; } }
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < P.length; i++) { const k = i % 3; if (P[i] < min[k]) min[k] = P[i]; if (P[i] > max[k]) max[k] = P[i]; }
  let vol = 0, area = 0; for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [0, 1, 2].map((e) => { const i = I[t + e] * 3; return { x: P[i] - min[0], y: P[i + 1] - min[1], z: P[i + 2] - min[2] }; }), n = cross(sub(b, a), sub(c, a)); area += len(n) / 2; vol += dot(a, cross(b, c)) / 6; }
  const kutu = max.map((x, k) => x - min[k]), dims = [...kutu].sort((a, b) => b - a); if (dims.some((x) => !(x > 0)) || !(Math.abs(vol) > dims[0] * dims[1] * dims[2] * 1e-5)) throw new Error('Model kapalı bir gövde oluşturmuyor');
  if (vol < 0) for (const c of cyl) c.hollow = !c.hollow; // ters yazilmis yuzeyler
  let oz = { shape: 'prizmatik', dia: null, length: null, holes: [], hole_count: null, bore: false, hole_dirs: null, side_mill: false, min_radius: null }, wall = null;
  if (detay) {
    const isin = isinci(P, I), faces = y.Y.map((q) => ({ d: q.cyl ? { kind: 'cylinder' } : { kind: 'plane', normal: q.n }, area: q.area, y: q }));
    // Koni, pah ve egri yuzeylerin dar seritleri: normali eksenden gecer ve eksenden bakinca dardir
    const doner = (f, c) => { const q = f.y; if (q.cyl || q.area > area * 0.1) return false; const e = dot(q.n, c.dir); if (Math.abs(e) > 0.9998 || Math.abs(e) < 1e-4) return false; const m = sub(q.m, c.o), h = dot(m, c.dir), rd = { x: m.x - c.dir.x * h, y: m.y - c.dir.y * h, z: m.z - c.dir.z * h }, l = len(rd); if (!l) return false; const nr = { x: q.n.x - c.dir.x * e, y: q.n.y - c.dir.y * e, z: q.n.z - c.dir.z * e }, k = dot(unit(nr), { x: rd.x / l, y: rd.y / l, z: rd.z / l }); return k > 0.97; };
    oz = ozellik({ cyl, faces, area, dims, kutu, isin, doner });
    const duz = y.Y.filter((q) => !q.cyl).sort((a, b) => b.area - a.area).slice(0, Math.max(30, Math.min(300, Math.floor(6e7 / T)))), reach = dims[0] * 3, bir = duz.map((q) => { const t = q.tris.reduce((m, x) => { const s = alan(P, I, x); return s > m.s ? { s, x } : m; }, { s: -1 }).x, p = [0, 1, 2].map((e) => I[t * 3 + e] * 3), n = vol < 0 ? { x: -q.n.x, y: -q.n.y, z: -q.n.z } : q.n; return { origin: { x: (P[p[0]] + P[p[1]] + P[p[2]]) / 3 - n.x * 0.005, y: (P[p[0] + 1] + P[p[1] + 1] + P[p[2] + 1]) / 3 - n.y * 0.005, z: (P[p[0] + 2] + P[p[1] + 2] + P[p[2] + 2]) / 3 - n.z * 0.005 }, direction: { x: -n.x * reach, y: -n.y * reach, z: -n.z * reach } }; });
    isin(bir).forEach((h, i) => { if (!h || h.distance < 0.05) return; const q = y.Y[y.yama[h.tri]]; if (q && !q.cyl && parallel(q.n, duz[i].n) && (wall === null || h.distance < wall)) wall = h.distance + 0.005; });
    wall = halkaDuvar(cyl, wall); if (wall !== null && wall > Math.min(...dims) * 1.001) wall = null;
  }
  return { ozet: { source, ...oz, dims: dims.map(r3), volume: r3(Math.abs(vol)), area: r3(area), solids: 1, faces: T, min_wall: wall === null ? null : r3(wall), surface: null, form: formIzi(P, I) }, mesh: { positions: P, indices: I }, acik: y ? y.acik : 0 };
}
const alan = (P, I, t) => { const [a, b, c] = [0, 1, 2].map((e) => { const i = I[t * 3 + e] * 3; return { x: P[i], y: P[i + 1], z: P[i + 2] }; }); return len(cross(sub(b, a), sub(c, a))) / 2; };
const boyu = (P) => { let m = 0; for (let k = 0; k < 3; k++) { let a = Infinity, b = -Infinity; for (let i = k; i < P.length; i += 3) { if (P[i] < a) a = P[i]; if (P[i] > b) b = P[i]; } m = Math.max(m, b - a); } return m; };

/** STL'de birim yazmaz; olcek ile mm'ye cevrilir (inc 25,4 / cm 10 / m 1000) */
export function stlAnaliz(buf, olcek = 1) {
  const dv = new DataView(buf), n = buf.byteLength >= 84 ? dv.getUint32(80, true) : 0; let raw;
  if (n && 84 + n * 50 <= buf.byteLength && buf.byteLength - 84 - n * 50 < 1024) { if (n > 2000000) throw new Error('STL çok büyük (2 milyondan fazla üçgen)'); raw = new Float32Array(n * 9); for (let i = 0; i < n; i++) for (let j = 0; j < 9; j++) raw[i * 9 + j] = dv.getFloat32(84 + i * 50 + 12 + j * 4, true); }
  else { const t = new TextDecoder().decode(buf); if (!/^\s*solid/i.test(t)) throw new Error('STL dosyası okunamadı'); const v = []; for (const m of t.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/gi)) v.push(Number(m[1]), Number(m[2]), Number(m[3])); raw = new Float32Array(v.slice(0, v.length - (v.length % 9))); }
  if (!raw.length || raw.some((x) => !Number.isFinite(x))) throw new Error('STL dosyası boş veya bozuk');
  if (olcek !== 1) raw = raw.map((x) => x * olcek);
  return agAnaliz(kaynat(raw), 'stl');
}
