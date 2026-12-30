// Denemelerde ve ornek parcalarda kullanilan sac sekilleri. k = OcctKernel
export function sekiller(k) {
  const box = (x, y, z, a = 0, b = 0, c = 0) => k.translate(k.makeBox(x, y, z), a, b, c), cyl = (r, h, a = 0, b = 0, c = 0) => k.translate(k.makeCylinder(r, h), a, b, c), cut = (s, ...l) => l.reduce((a, t) => k.cut(a, t), s), fuse = (...l) => l.reduce((a, t) => k.fuse(a, t));
  const yatay = (r, h, y, z, x = 0) => k.translate(k.rotate(k.makeCylinder(r, h), { point: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 1, z: 0 } }, Math.PI / 2), x, y, z), sag = (s) => k.getSubShapes(k.unifySameDomain ? k.unifySameDomain(s) : s, 'solid')[0];
  // L profil: taban ve dik kanat, ic yaricap r, kalinlik t, boy L (x yonunde)
  const kose = (t, r, L, y, z, kes) => cut(yatay(r + t, L, y, z), yatay(r, L + 2, y, z, -1), ...kes);
  const lprofil = (a, b, t, r, L) => fuse(box(L, a - t - r, t, 0, t + r, 0), box(L, t, b - t - r, 0, 0, t + r), kose(t, r, L, t + r, t + r, [box(L + 2, 500, 500, -1, t + r, -250), box(L + 2, 500, 500, -1, -250, t + r)]));
  const uprofil = (a, b, t, r, L) => fuse(lprofil(a / 2, b, t, r, L), k.mirror(lprofil(a / 2, b, t, r, L), { x: 0, y: a / 2, z: 0 }, { x: 0, y: 1, z: 0 }));
  // Tepsi: 200x150 taban, dort kenarda 30 mm kanat; Z profil: ters yone ikinci bukum
  const don90 = (s, a, x, y) => k.translate(k.rotate(s, { point: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 1 } }, a), x, y, 0), kanat = (L, h, t, r) => fuse(box(L, 2, t, 0, t + r, 0), box(L, t, h - t - r, 0, 0, t + r), kose(t, r, L, t + r, t + r, [box(L + 2, 500, 500, -1, t + r, -250), box(L + 2, 500, 500, -1, -250, t + r)]));
  const tepsi = (t, r) => { const e = t + r, A = 200, B = 150; return fuse(box(A - 2 * e, B - 2 * e, t, e, e, 0), k.translate(kanat(160, 30, t, r), 20, 0, 0), don90(kanat(160, 30, t, r), Math.PI, 180, B), don90(kanat(110, 30, t, r), Math.PI / 2, A, 20), don90(kanat(110, 30, t, r), -Math.PI / 2, 0, 130)); };
  const zprofil = () => fuse(lprofil(60, 40, 3, 3, 150), k.translate(k.rotate(lprofil(30, 20, 3, 3, 150), { point: { x: 0, y: 0, z: 0 }, direction: { x: 1, y: 0, z: 0 } }, Math.PI), 0, 3, 60));
  return { box, cyl, cut, fuse, sag, lprofil, uprofil, tepsi, zprofil, don90 };
}
export const ba = (r, t, th = Math.PI / 2) => th * (r + (r / t < 1 ? 0.35 : r / t < 3 ? 0.4 : 0.45) * t);
