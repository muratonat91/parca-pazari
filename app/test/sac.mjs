// Sac tanima: bilinen olculu bukumlu ve duz parcalar, STEP agindan ve STL'den ayni bulunmali; kutuk, boru ve cepli parca sac sayilmamali. node test/sac.mjs [dosya yazma klasoru]
import { mkdirSync, writeFileSync } from 'node:fs'; import { OcctKernel } from 'occt-wasm'; import { kaynat } from '../src/cad/ag.js'; import { sacBul } from '../src/cad/sac.js'; import { ba, sekiller } from './sekil.mjs';
const k = await OcctKernel.init(); let ok = 0, bad = 0; const { box, cyl, cut, fuse, sag, lprofil, uprofil, tepsi, zprofil } = sekiller(k);
const D = [
  ['duz plaka 3 mm, 4 delik', () => cut(box(200, 100, 3), ...[[10, 10], [190, 10], [10, 90], [190, 90]].map(([x, y]) => cyl(3.4, 9, x, y, -3))), { t: 3, b: 0, flat: [200, 100], kes: 600 + 4 * Math.PI * 6.8, d: 5 }],
  ['L bukum 3 mm R3', () => cut(lprofil(60, 40, 3, 3, 200), cyl(4.25, 20, 30, 35, -5), cyl(4.25, 20, 170, 35, -5)), { t: 3, b: 1, flat: [200, 54 + 34 + ba(3, 3)], kes: 2 * (200 + 54 + 34 + ba(3, 3)) + 2 * Math.PI * 8.5, d: 3, r: 3, aci: 90, boy: 200 }],
  ['U bukum 2 mm R2', () => uprofil(80, 50, 2, 2, 300), { t: 2, b: 2, flat: [300, 72 + 2 * 46 + 2 * ba(2, 2)], d: 1, r: 2, aci: 90, boy: 300 }],
  ['tepsi 2 mm', () => tepsi(2, 2), { t: 2, b: 4, flat: [192 + 2 * (26 + ba(2, 2)), 142 + 2 * (26 + ba(2, 2))], d: 1, r: 2, aci: 90 }], ['Z profil 3 mm', zprofil, { t: 3, b: 2, flat: [150, 54 + 48 + 24 + 2 * ba(3, 3)], d: 1, r: 3, aci: 90, boy: 150 }], ['havsali plaka 4 mm', () => cut(box(120, 80, 4), ...[[20, 20], [100, 60]].flatMap(([x, y]) => [cyl(2.75, 9, x, y, -2), k.translate(k.makeCone(2.75, 5.5, 2.75), x, y, 1.26)])), { t: 4, b: 0, flat: [120, 80], d: 3 }],
  ['kalin plaka 12 mm', () => box(300, 200, 12), { t: 12, b: 0, flat: [300, 200], kes: 1000, d: 1 }], ['disk 5 mm', () => cut(cyl(60, 5), cyl(20, 9, 0, 0, -2)), { t: 5, b: 0, flat: [120, 120], kes: Math.PI * 160, d: 2 }],
  ['keskin L 6 mm', () => fuse(box(60, 40, 6), box(60, 6, 45)), { t: 6, b: 1, keskin: true, r: 0, aci: 90, boy: 60 }],
  ['blok', () => cut(box(80, 60, 40), cyl(8, 60, 30, 30, -1)), null], ['boru', () => cut(cyl(20, 200), cyl(17, 210, 0, 0, -1)), null], ['kutu profil', () => cut(box(200, 40, 40), box(210, 34, 34, -5, 3, 3)), null], ['cepli plaka', () => cut(box(200, 100, 10), box(150, 60, 6, 25, 20, 4)), null], ['mil', () => cyl(10, 100), null],
];
const cepte = (m) => { const o = []; for (const i of m.indices) o.push(m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]); return new Float32Array(o); }, c = Math.cos(0.6), s = Math.sin(0.6), don = (r) => { const o = new Float32Array(r.length); for (let i = 0; i < r.length; i += 3) { const [x, y, z] = [r[i], r[i + 1], r[i + 2]], y1 = c * y - s * z, z1 = s * y + c * z; o[i] = c * x + s * z1 + 40; o[i + 1] = y1 - 7; o[i + 2] = -s * x + c * z1; } return o; };
const dir = process.argv[2]; if (dir) mkdirSync(dir, { recursive: true });
for (const [ad, f, bek] of D) {
  const sh = sag(f()); if (dir) writeFileSync(`${dir}/${ad.replace(/\W+/g, '-')}.step`, k.exportStep(sh));
  for (const [tur, aci, M] of [['ince', 0.1, (x) => x], ['kaba', 0.3, (x) => x], ['egik', 0.12, don]]) {
    const m = k.meshShape(sh, { linearDeflection: tur === 'kaba' ? 0.1 : 0.03, angularDeflection: aci }), r = sacBul(kaynat(M(cepte(m)))); let h = [];
    if (!bek) { if (r) h.push('sac sanıldı'); } else if (!r) h.push('bulunamadı'); else { const y = (a, b, e, n) => { if (b !== undefined && !(Math.abs(a - b) <= e)) h.push(`${n}: ${a} / ${b}`); }; y(r.t, bek.t, 0.02, 't'); y(r.bend_count, bek.b, 0, 'bukum'); if (bek.flat) { y(r.flat[0], Math.max(...bek.flat), 0.6, 'en'); y(r.flat[1], Math.min(...bek.flat), 0.6, 'boy'); } y(r.cut_len, bek.kes, (bek.kes || 0) * 0.02, 'kesim'); y(r.pierces, bek.d, 0, 'delme'); y(r.bends[0]?.r, bek.r, 0.1, 'r'); y(r.bends[0]?.angle, bek.aci, 1, 'aci'); y(r.bends[0]?.len, bek.boy, 0.5, 'boy'); if (!!bek.keskin !== !!r.keskin) h.push('keskin'); if (!r.cizim) h.push('cizim yok'); }
    if (h.length) { bad++; console.log('FARK', ad, tur, h.join('; '), r && JSON.stringify({ ...r, cizim: undefined })); } else ok++;
  } k.releaseAll();
}
const ornek = JSON.parse((await import('node:fs')).readFileSync('server/ornek/parcalar.json')), zlib = await import('node:zlib'); for (const p of ornek) { const m = k.meshShape(k.importStep(zlib.gunzipSync(Buffer.from(p.step, 'base64'))), { linearDeflection: 0.03, angularDeflection: 0.1 }), r = sacBul(kaynat(cepte(m))), b = { 'PLK-120': 12, 'PLK-126': 12, 'BRK-040': 6, 'BRK-044': 6, 'SAC-210': 3, 'SAC-215': 3, 'KPN-400': 1.5 }[p.code]; if ((r?.t ?? undefined) === b) ok++; else { bad++; console.log('FARK ornek', p.code, r?.t, r?.bends); } k.releaseAll(); }
console.log(`${ok} gecti, ${bad} fark`); process.exit(bad ? 1 : 0);
