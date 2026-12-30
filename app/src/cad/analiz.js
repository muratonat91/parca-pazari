// Kati modelden olcu ve ozellik cikarir (tarayicida worker icinde, testlerde Node'da calisir).
// Geometri dogrudan CAD yuzeylerinden okunur: silindirin yaricapi olculmez, dosyadaki tanimdan gelir.
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z, sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }), add = (a, b, k = 1) => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }), len = (a) => Math.hypot(a.x, a.y, a.z), unit = (a) => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; };
const r3 = (n) => Math.round(n * 1000) / 1000;
// Eksenin yonu ± ayni sayilir
const canon = (v) => { const u = unit(v), m = [u.x, u.y, u.z].find((n) => Math.abs(n) > 1e-6) || 1; return m < 0 ? { x: -u.x, y: -u.y, z: -u.z } : u; };
const parallel = (a, b) => Math.abs(dot(a, b)) > 0.9998;
const lineDist = (p, o, d) => len(cross(sub(p, o), d));

/** Rastgele nokta ciftleri arasindaki uzaklik dagilimi: parcanin bicim parmak izi (dondurmeden ve boydan bagimsiz). */
export function formIzi(pos, idx, n = 20000) {
  const tri = idx.length / 3, cum = new Float64Array(tri); let total = 0, s = 1234567;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
  const P = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
  for (let t = 0; t < tri; t++) { const a = P(idx[t * 3]), b = P(idx[t * 3 + 1]), c = P(idx[t * 3 + 2]), u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; total += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; cum[t] = total; }
  const pick = () => { const x = rnd() * total; let lo = 0, hi = tri - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < x) lo = m + 1; else hi = m; } let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const a = P(idx[lo * 3]), b = P(idx[lo * 3 + 1]), c = P(idx[lo * 3 + 2]); return [0, 1, 2].map((k) => a[k] + u * (b[k] - a[k]) + v * (c[k] - a[k])); };
  const d = new Float64Array(n); let sum = 0;
  for (let i = 0; i < n; i++) { const a = pick(), b = pick(); d[i] = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); sum += d[i]; }
  const mean = sum / n || 1, bins = new Array(24).fill(0); for (const x of d) bins[Math.min(23, Math.floor((x / mean) * 8))]++;
  return bins.map((b) => Math.round((b / n) * 10000) / 10000);
}

// Burc gibi yalnizca eksenli parcalarda ikinci yon yoktur; herhangi bir dik yon yeter
const dik = (a) => ({ v: canon(cross(a.v, Math.abs(a.v.x) < 0.8 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 })) });
// Parca dosyada egik durabilir: buyuk duz yuzeylerin ve silindirlerin yonlerinden en kucuk kutuyu veren duruma cevrilir
function duzelt(k, shape, faces) {
  const dirs = [];
  for (const f of faces) { const v = f.d.kind === 'plane' ? f.d.normal : f.d.axis; if (!v || !['plane', 'cylinder', 'cone'].includes(f.d.kind)) continue; const c = canon(v), h = dirs.find((x) => parallel(x.v, c)); if (h) h.a += f.area; else dirs.push({ v: c, a: f.area }); }
  dirs.sort((a, b) => b.a - a.a);
  const box = (s) => { const b = k.getBoundingBox(s); return [b.xmax - b.xmin, b.ymax - b.ymin, b.zmax - b.zmin]; }, vol = (d) => d[0] * d[1] * d[2];
  let best = { s: shape, d: box(shape), m: null }; const start = vol(best.d);
  for (const a of dirs.slice(0, 3)) for (const b of [...dirs.slice(0, 6), dik(a)]) {
    if (a === b || Math.abs(dot(a.v, b.v)) > 0.02) continue;
    const z = a.v, x = unit(sub(b.v, { x: z.x * dot(b.v, z), y: z.y * dot(b.v, z), z: z.z * dot(b.v, z) })), y = cross(z, x);
    if ([x, y, z].every((v) => Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) > 0.99999)) continue;
    const s = k.transform(shape, [x.x, x.y, x.z, 0, y.x, y.y, y.z, 0, z.x, z.y, z.z, 0]), d = box(s);
    if (vol(d) < vol(best.d) * 0.995) best = { s, d };
  }
  return vol(best.d) < start * 0.995 ? best : { s: shape, d: box(shape) };
}
// Bazi CAD programlari duzlem ve silindiri serbest yuzey (B-spline) olarak yazar; normallerinden taninir
function tani(k, f) {
  const b = k.uvBounds(f), N = 7, g = []; if (![b.uMin, b.uMax, b.vMin, b.vMax].every((x) => Number.isFinite(x) && Math.abs(x) < 1e9)) return null;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const u = b.uMin + ((b.uMax - b.uMin) * (i + 0.02)) / (N - 0.96), v = b.vMin + ((b.vMax - b.vMin) * (j + 0.02)) / (N - 0.96); g.push({ p: k.pointOnSurface(f, u, v), n: unit(k.surfaceNormal(f, u, v)) }); }
  if (g.some((x) => ![x.n.x, x.n.y, x.n.z].every(Number.isFinite) || len(x.n) < 0.9)) return null;
  if (g.every((x) => dot(x.n, g[0].n) > 0.99999)) return { kind: 'plane', normal: g[0].n, location: g[0].p };
  let axis = null, top = 0; for (const x of g) { const c = cross(g[0].n, x.n); if (len(c) > top) { top = len(c); axis = unit(c); } }
  if (top < 0.02 || g.some((x) => Math.abs(dot(x.n, axis)) > 0.004)) return null;
  const far = g.reduce((a, x) => (dot(x.n, g[0].n) < dot(a.n, g[0].n) ? x : a)), dn = sub(g[0].n, far.n), dp = sub(g[0].p, far.p), flat = sub(dp, { x: axis.x * dot(dp, axis), y: axis.y * dot(dp, axis), z: axis.z * dot(dp, axis) }), s = dot(flat, dn) / dot(dn, dn), r = Math.abs(s), o = add(g[0].p, g[0].n, -s);
  if (!(r > 0.01) || g.some((x) => Math.abs(lineDist(x.p, o, axis) - r) > Math.max(0.002, r * 0.002))) return null;
  const turn = (at) => { let a = 0; for (let i = 1; i < N; i++) a += Math.acos(Math.max(-1, Math.min(1, dot(g[at(i)].n, g[at(i - 1)].n)))); return (a * (N - 0.96)) / (N - 1); }, h = g.map((x) => dot(x.p, canon(axis))), lo = Math.min(...h), hi = Math.max(...h);
  return { kind: 'cylinder', radius: r, location: o, axis, fit: { sweep: Math.min(2 * Math.PI, Math.max(turn((i) => i * N + 3), turn((i) => 3 * N + i))), lo: lo - ((hi - lo) / (N - 1)) * 0.02, hi: hi + ((hi - lo) / (N - 1)) * 0.02, hollow: s < 0 } };
}
const kindOf = (k, f) => { let d; try { d = k.surfaceData(f); } catch { d = { kind: 'other' }; } if (['bspline', 'bezier', 'revolution', 'extrusion', 'other'].includes(d.kind)) try { return tani(k, f) || d; } catch { /* taninmadi */ } return d; };

/** Silindir ve duz yuzeylerden delikleri, kademeleri ve donel parcayi bulur. isin: [{origin, direction}] -> [{distance} | null]. doner: ag parcasi eksen cevresinde donuyor mu (yalniz STL benzeri aglarda) */
function ozellik({ cyl, faces, area, dims, kutu, isin, doner }) {
  // Ayni eksen ve yaricaptaki yarim silindirler bir araya gelir; tam tur donuyorsa deliktir, donmuyorsa ic kose radyusudur
  const groups = [];
  for (const c of cyl.filter((c) => c.kind === 'cylinder' && c.hollow)) {
    const g = groups.find((g) => Math.abs(g.r - c.r) < Math.max(0.005, c.r * 0.002) && parallel(g.dir, c.dir) && lineDist(c.o, g.o, g.dir) < 0.02 && c.lo < g.hi + 0.01 && c.hi > g.lo - 0.01);
    if (g) { g.sweep += c.sweep * ((c.hi - c.lo) || 1); g.w = Math.max(g.w, c.hi - c.lo); g.lo = Math.min(g.lo, c.lo); g.hi = Math.max(g.hi, c.hi); } else groups.push({ ...c, sweep: c.sweep * ((c.hi - c.lo) || 1), w: c.hi - c.lo });
  }
  for (const g of groups) g.turn = g.sweep / Math.max(g.hi - g.lo, 1e-6);
  const full = groups.filter((g) => g.turn > 2 * Math.PI * 0.8), corners = groups.filter((g) => g.turn <= 2 * Math.PI * 0.8);
  // Kademeli delik (havsa, fatura) tek delik sayilir
  const holes = [];
  for (const g of full.sort((a, b) => a.lo - b.lo)) {
    const h = holes.find((h) => parallel(h.dir, g.dir) && lineDist(g.o, h.o, h.dir) < 0.02 && g.lo - h.hi < Math.max(0.3, Math.min(g.r, h.r)));
    if (h) { h.steps.push(g.r * 2); if (g.r < h.r) { h.r = g.r; h.deep = g.hi - g.lo; } h.hi = Math.max(h.hi, g.hi); } else holes.push({ o: g.o, dir: g.dir, r: g.r, lo: g.lo, hi: g.hi, deep: g.hi - g.lo, steps: [g.r * 2] });
  }
  const reach = dims[0] * 3;
  for (const h of holes) {
    const c = add(h.o, h.dir, (h.lo + h.hi) / 2 - dot(h.o, h.dir)), half = (h.hi - h.lo) / 2, hit = isin([1, -1].map((s) => ({ origin: c, direction: { x: h.dir.x * reach * s, y: h.dir.y * reach * s, z: h.dir.z * reach * s } })));
    h.blind = hit.some((x) => x && x.distance < half + h.r * 1.3);
  }
  // Donel parca: dis yuzeylerin cogu tek bir eksen cevresinde donuyorsa
  let axis = null;
  for (const c of cyl.filter((c) => !c.hollow)) {
    if (axis?.tried?.some((t) => parallel(t.dir, c.dir) && lineDist(c.o, t.o, t.dir) < 0.02)) continue;
    const same = cyl.filter((x) => parallel(x.dir, c.dir) && lineDist(x.o, c.o, c.dir) < 0.02), out = same.filter((x) => !x.hollow).reduce((a, x) => a + x.area, 0);
    const flat = faces.filter((x) => x.d.kind === 'plane' && parallel(canon(x.d.normal), c.dir)).reduce((a, x) => a + x.area, 0), side = Math.max(area - flat - cyl.filter((x) => x.hollow).reduce((a, x) => a + x.area, 0), 1e-6);
    const cand = { dir: c.dir, o: c.o, score: (out + (doner ? faces.filter((x) => doner(x, c)).reduce((a, x) => a + x.area, 0) : 0)) / side, dia: 2 * Math.max(...same.filter((x) => !x.hollow).map((x) => x.r)), out };
    axis = { best: !axis || cand.out > axis.best.out ? cand : axis.best, tried: [...(axis?.tried || []), cand] };
  }
  const a = axis?.best, along = a && ['x', 'y', 'z'].findIndex((q) => Math.abs(a.dir[q]) > 0.9998), raw = kutu;
  const across = a && along >= 0 ? raw.filter((_, i) => i !== along) : null, turned = !!(a && across && a.score > 0.55 && Math.max(...across) <= a.dia * 1.02 && Math.min(...across) > a.dia * 0.7);
  const central = (h) => turned && parallel(h.dir, a.dir) && lineDist(h.o, a.o, a.dir) < 0.05;
  const list = [];
  for (const h of holes) { const d = r3(h.r * 2), t = r3(h.deep), b = !!h.blind, step = h.steps.length > 1, m = central(h), x = list.find((x) => Math.abs(x.d - d) < 0.02 && Math.abs(x.depth - t) < 0.05 && x.blind === b && x.step === step && x.center === m); if (x) x.n++; else list.push({ d, depth: t, blind: b, step, center: m, n: 1 }); }
  const way = []; for (const h of holes) if (!central(h) && !way.some((w) => parallel(w, h.dir))) way.push(h.dir);
  const sideFlat = turned && faces.some((x) => x.d.kind === 'plane' && !parallel(canon(x.d.normal), a.dir) && x.area > area * 0.003 && !(doner && (Math.abs(dot(x.d.normal, a.dir)) > 0.02 || doner(x, a))));
  const radii = corners.filter((c) => c.turn < 5 && c.hi - c.lo > 0.5).map((c) => c.r);
  return { shape: turned ? 'donel' : 'prizmatik', dia: turned ? r3(a.dia) : null, length: turned ? r3(raw[along]) : null, holes: list.sort((x, y) => y.n - x.n || x.d - y.d).slice(0, 60), hole_count: holes.filter((h) => !central(h)).length, bore: holes.some(central), hole_dirs: way.length, side_mill: !!(turned && (sideFlat || way.length)), min_radius: radii.length ? r3(Math.min(...radii)) : null };
}
/** Duz yuzeylerden ice isin: karsidaki yuzey de duz ve paralelse et kalinligi sayilir; halka kesitlerde ic ve dis silindir arasi */
const halkaDuvar = (cyl, wall) => { for (const d of cyl) for (const i of cyl) if (!d.hollow && i.hollow && d.kind === 'cylinder' && i.kind === 'cylinder' && d.sweep > 3 && parallel(d.dir, i.dir) && Math.min(d.hi, i.hi) - Math.max(d.lo, i.lo) > 0.1) { const w = d.r - i.r - lineDist(i.o, d.o, d.dir); if (w > 0.05 && (wall === null || w < wall)) wall = w; } return wall; };

/** sac: ince agdan sac tanima (istege bagli) */
export function stepAnaliz(k, data, sac) {
  let shape = k.importStep(data);
  let solids = k.getSubShapes(shape, 'solid');
  if (!solids.length) { try { shape = k.healSolid(shape); solids = k.getSubShapes(shape, 'solid'); } catch { /* yuzey modeli */ } }
  if (!solids.length) throw new Error('Dosyada katı parça bulunamadı. CAD programından "katı (solid) STEP" olarak kaydedin.');
  const read = (s) => k.getSubShapes(s, 'face').map((f) => ({ f, d: kindOf(k, f), area: k.getSurfaceArea(f) }));
  let faces = read(shape);
  if (faces.length > 20000) throw new Error('Model çok karmaşık (20.000 yüzeyden fazla)');
  const dz = duzelt(k, shape, faces); if (dz.s !== shape) { shape = dz.s; faces = read(shape); }
  const volume = Math.abs(k.getVolume(shape)), area = faces.reduce((a, f) => a + f.area, 0), dims = [...dz.d].sort((a, b) => b - a);
  if (!(volume > 0) || dims.some((x) => !(x > 0))) throw new Error('Parçanın hacmi hesaplanamadı');

  // Silindirler: ici bos (delik/ic kose) mu, dolu (mil/dis kose) mi?
  const cyl = [];
  for (const x of faces) if (x.d.fit) cyl.push({ kind: 'cylinder', r: x.d.radius, o: x.d.location, dir: canon(x.d.axis), area: x.area, ...x.d.fit });
  else if (x.d.kind === 'cylinder' || x.d.kind === 'cone') {
    const b = k.uvBounds(x.f), u = (b.uMin + b.uMax) / 2, v = (b.vMin + b.vMax) / 2, p = k.pointOnSurface(x.f, u, v), n = k.surfaceNormal(x.f, u, v), dir = canon(x.d.axis), rad = sub(sub(p, x.d.location), { x: dir.x * dot(sub(p, x.d.location), dir), y: dir.y * dot(sub(p, x.d.location), dir), z: dir.z * dot(sub(p, x.d.location), dir) });
    const ends = [b.vMin, b.vMax].map((w) => dot(k.pointOnSurface(x.f, u, w), dir));
    cyl.push({ kind: x.d.kind, r: x.d.kind === 'cylinder' ? x.d.radius : Math.max(...[b.vMin, b.vMax].map((w) => lineDist(k.pointOnSurface(x.f, u, w), x.d.location, dir))), o: x.d.location, dir, hollow: dot(n, rad) < 0, sweep: b.uMax - b.uMin, lo: Math.min(...ends), hi: Math.max(...ends), area: x.area });
  }
  const oz = ozellik({ cyl, faces, area, dims, kutu: dz.d, isin: (r) => k.castRays(shape, r) }), reach = dims[0] * 3;

  // Ag: goruntuleme, bicim izi ve et kalinligi icin
  let mesh, q = Math.max(0.02, Math.min(1, dims[0] / 600));
  for (let i = 0; i < 6; i++) { mesh = k.meshShape(shape, { linearDeflection: q, angularDeflection: 0.35 + i * 0.15 }); if (mesh.triangleCount <= 60000) break; q *= 2.2; }
  // Et kalinligi: duz yuzeylerden ice dogru isin; karsidaki yuzey de duz ve paralelse kalinlik sayilir
  const rays = [], src = [], step = Math.max(1, Math.floor(mesh.triangleCount / 500));
  for (let t = 0; t < mesh.triangleCount; t += step) {
    const [i, j, l] = [0, 1, 2].map((e) => mesh.indices[t * 3 + e] * 3), pt = (i) => ({ x: mesh.positions[i], y: mesh.positions[i + 1], z: mesh.positions[i + 2] }), A = pt(i), B = pt(j), C = pt(l), n = unit(cross(sub(B, A), sub(C, A)));
    if (!len(n)) continue; const c = { x: (A.x + B.x + C.x) / 3, y: (A.y + B.y + C.y) / 3, z: (A.z + B.z + C.z) / 3 };
    rays.push({ origin: add(c, n, -0.005), direction: { x: -n.x * reach, y: -n.y * reach, z: -n.z * reach } }); src.push(n);
  }
  let wall = null; k.castRays(shape, rays).forEach((h, i) => { if (!h || h.distance < 0.05) return; const f = faces[h.face]; if (f?.d.kind !== 'plane' || !parallel(canon(f.d.normal), canon(src[i]))) return; if (wall === null || h.distance < wall) wall = h.distance + 0.005; });
  wall = halkaDuvar(cyl, wall);
  if (wall !== null && wall > Math.min(...dims) * 1.001) wall = null; // dolu mil boyu et kalinligi degildir
  let sheet; if (sac) try { const m = k.meshShape(shape, { linearDeflection: Math.max(0.02, dims[0] / 2500), angularDeflection: 0.12 }); sheet = solids.length === 1 && m.triangleCount <= 250000 ? sac(m) : null; } catch { sheet = null; }
  const share = (t) => r3(faces.filter((x) => t.includes(x.d.kind)).reduce((s, x) => s + x.area, 0) / area);
  return {
    ozet: { source: 'step', ...oz, dims: dims.map(r3), volume: r3(volume), area: r3(area), solids: solids.length, faces: faces.length, min_wall: wall === null ? null : r3(wall),
      ...(sac ? { sheet } : {}), surface: { plane: share(['plane']), round: share(['cylinder', 'cone', 'torus', 'sphere']), free: share(['bspline', 'bezier', 'revolution', 'extrusion', 'offset', 'other']) }, form: formIzi(mesh.positions, mesh.indices) },
    mesh: { positions: mesh.positions, indices: mesh.indices },
  };
}

export { canon, dik, cross, dot, halkaDuvar, len, lineDist, ozellik, parallel, r3, sub, unit };
