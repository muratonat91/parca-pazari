// Parca hangi makinede islenir? Olcu, malzeme, tolerans ve eksen denetlenir; uymuyorsa nedeni soylenir.
import { GRUPLAR, MALZEMELER, geometri } from './maliyet.js';
export const MAKINELER = { freze3: '3 eksen CNC freze', freze4: '4 eksen CNC freze', freze5: '5 eksen CNC freze', torna: 'CNC torna', tornafreze: 'CNC torna-freze (C/Y eksen)', kayar: 'Kayar otomat', erozyon: 'Tel erozyon', taslama: 'Taşlama', lazer: 'Lazer kesim', plazma: 'Plazma kesim', sujeti: 'Su jeti', abkant: 'Abkant pres' };
export const kesimMi = (k) => ['lazer', 'plazma', 'sujeti'].includes(k);
/** Kesilebilen en buyuk kalinlik girilmemisse makine turunun alisilmis siniri */
export const KALINLIK = { lazer: { celik: 20, paslanmaz: 12, aluminyum: 12, bakir: 6 }, plazma: { celik: 40, paslanmaz: 30, aluminyum: 30, bakir: 0 }, sujeti: { celik: 100, paslanmaz: 100, aluminyum: 120, bakir: 80 } };
export const sacGrup = (g) => ({ celik: 'celik', takim: 'celik', paslanmaz: 'paslanmaz', titanyum: 'paslanmaz', aluminyum: 'aluminyum', bakir: 'bakir' })[g] || null;
const CEKME = { aluminyum: 290, celik: 420, takim: 1250, paslanmaz: 620, titanyum: 950, bakir: 380 };
/** Havada bukum kuvveti (ton): V kanali 8t */
export const bukumTon = (grup, t, boy) => (1.42 * (CEKME[grup] || 420) * t * t * (boy / 1000)) / (8 * t) / 9.81;
export const donelMi = (k) => ['torna', 'tornafreze', 'kayar'].includes(k);
const mm = (n) => `${Number(n).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} mm`;
export function ihtiyac(p) {
  const g = geometri(p); if (p.yontem === 'sac' && p.sheet) return ['lazer', 'plazma', 'sujeti'];
  if (g.donel) return p.side_mill ? ['tornafreze', 'kayar', 'torna+freze'] : ['torna', 'tornafreze', 'kayar'];
  if ((p.surface?.free || 0) > 0.25 && (p.hole_dirs || 0) > 1) return ['freze5'];
  return ['freze3', 'freze4', 'freze5'];
}
export function makineUyumu(p, m) {
  const neden = [], g = geometri(p), mat = MALZEMELER[p.material]?.[1];
  if (kesimMi(m.kind)) {
    if (!p.sheet) return { uygun: false, neden: ['Parça sac değil'] }; const k = sacGrup(mat), t = p.sheet.t, enc = Number(m.limits?.[k] ?? KALINLIK[m.kind][k] ?? 0), [a, b] = [...p.sheet.flat].sort((x, y) => y - x), [X, Y] = [m.x, m.y].sort((x, y) => y - x);
    if (mat && !k && m.kind !== 'sujeti') neden.push(`${GRUPLAR[mat]} kesemiyor`); else if (k && t > enc) neden.push(`${mm(t)} sac, makine en çok ${mm(enc)}`); if (a > X || b > Y) neden.push(`Açınım ${mm(a)} × ${mm(b)}, tabla ${mm(X)} × ${mm(Y)}`);
    if (mat && m.materials?.length && !m.materials.includes(mat)) neden.push(`${GRUPLAR[mat]} işlemiyor`); if (p.tolerance && m.tolerance && p.tolerance < m.tolerance) neden.push(`±${mm(p.tolerance)} isteniyor, makine ±${mm(m.tolerance)}`); return { uygun: !neden.length, neden };
  }
  if (m.kind === 'abkant') {
    const B = p.sheet?.bends || [], boy = Math.max(0, ...B.map((b) => b.len)), ton = bukumTon(mat, p.sheet?.t || 0, boy); if (boy > m.max_len) neden.push(`Büküm boyu ${mm(boy)}, abkant en çok ${mm(m.max_len)}`); if (m.ton && ton > m.ton) neden.push(`Büküm için yaklaşık ${Math.ceil(ton)} ton gerekir, abkant ${m.ton} ton`);
    const enc = Number(m.limits?.[sacGrup(mat)] || 0); if (enc && p.sheet.t > enc) neden.push(`${mm(p.sheet.t)} sac, abkant en çok ${mm(enc)}`); if (mat && m.materials?.length && !m.materials.includes(mat)) neden.push(`${GRUPLAR[mat]} işlemiyor`); return { uygun: !neden.length, neden };
  }
  if (donelMi(m.kind)) {
    if (!g.donel) return { uygun: false, neden: ['Parça dönel değil, freze gerekir'] };
    if (g.dia > m.max_dia) neden.push(`Çap ${mm(g.dia)}, makine en çok ${mm(m.max_dia)}`); if (g.len > m.max_len) neden.push(`Boy ${mm(g.len)}, makine en çok ${mm(m.max_len)}`);
  } else {
    const M = [m.x, m.y, m.z], sirali = (a) => [...a].sort((x, y) => y - x), P = sirali(p.dims), S = sirali(M);
    P.forEach((v, i) => { if (v > S[i]) neden.push(`${['En uzun', 'Orta', 'En kısa'][i]} kenar ${mm(v)}, makine en çok ${mm(S[i])}`); });
  }
  if (mat && m.materials?.length && !m.materials.includes(mat)) neden.push(`${GRUPLAR[mat]} işlemiyor`);
  if (p.tolerance && m.tolerance && p.tolerance < m.tolerance) neden.push(`±${mm(p.tolerance)} isteniyor, makine ±${mm(m.tolerance)}`);
  const kg = p.volume && MALZEMELER[p.material] ? ((g.donel ? g.env : p.dims[0] * p.dims[1] * p.dims[2]) / 1e6) * MALZEMELER[p.material][2] : 0;
  if (kg && m.max_kg && kg > m.max_kg) neden.push(`Kütük ${Math.round(kg)} kg, makine en çok ${m.max_kg} kg`);
  return { uygun: !neden.length, neden };
}
/** Atolyenin butun makineleriyle parcanin uyumu */
export function atolyeUyumu(p, makineler) {
  if (!p.dims) return { uygun: false, makineler: [], neden: ['Parçanın ölçüleri girilmemiş'] };
  const need = ihtiyac(p), act = makineler.filter((m) => m.active !== false), fit = (kinds) => act.filter((m) => kinds.includes(m.kind)).map((m) => ({ m, ...makineUyumu(p, m) }));
  let list = fit(need), ok = list.filter((x) => x.uygun);
  if (p.yontem === 'sac' && p.sheet?.bends?.length) { // bukumlu sac: kesim makinesi + abkant birlikte gerekir
    const a = fit(['abkant']), A = a.filter((x) => x.uygun); if (!a.length && ok.length) return { uygun: false, makineler: [], neden: ['Abkant pres yok, parçada büküm var'] }; if (ok.length && !A.length) { list = a; ok = []; } else if (ok.length) ok = [...ok, ...A];
  }
  if (!ok.length && need.includes('torna+freze')) { // yandan islemeli donel parca: torna + ayri freze de yapar
    const t = fit(['torna']), f = act.filter((m) => /^freze/.test(m.kind)).map((m) => ({ m, ...makineUyumu({ ...p, shape: 'prizmatik' }, m) })); list = [...list, ...t, ...f];
    if (t.some((x) => x.uygun) && f.some((x) => x.uygun)) ok = [t.find((x) => x.uygun), f.find((x) => x.uygun)];
  }
  if (ok.length) return { uygun: true, makineler: ok.map((x) => ({ id: x.m.id, ad: x.m.name, kind: x.m.kind })), neden: [] };
  const kisa = list.filter((x) => !x.uygun).sort((a, b) => a.neden.length - b.neden.length)[0];
  return { uygun: false, makineler: [], neden: kisa ? [`${kisa.m.name}: ${kisa.neden.join('; ')}`] : [`Gereken makine yok: ${need.filter((k) => MAKINELER[k]).map((k) => MAKINELER[k]).join(' veya ')}`] };
}
