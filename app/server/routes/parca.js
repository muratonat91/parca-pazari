// Parcalar, dosyalari ve fiyat hafizasi (alici tarafi)
import { gunzip } from 'node:zlib';
import { promisify } from 'node:util';
import { Router } from 'express';
import { db, tx } from '../db.js';
import { Fail, alici, bugun, gunOf, imza, int, kimlik, limit, must, sayi, sha, str, tutar } from '../lib.js';
import { MALZEMELER } from '../core/maliyet.js';
import { eslestir, firmaAdi, hukum, kodSade, sade, tutarsizlik } from '../core/fiyat.js';
import { cevapla } from '../core/islem.js';
import { iletisimsiz } from '../gizli.js';
import { cizimIncele } from '../yz.js';
import { AG, PARCA, analiz, beklenenGor, duz, gecmisten, hafiza, kayitGor, kodCek, parcaAl, parcaGor, parcaIs, temizIstek, temizSpec } from '../parca.js';
import { BIRIMLER, kur } from '../market.js';
import { tablo } from '../xlsx.js';

const r = Router(); r.use(['/parts', '/prices'], alici);
// Elle yazilan delik sayisi dosyadan bulunandan farkliysa eski delik listesi gecersizdir
const delikDuzelt = (s, n) => { const y = n.hole_count === undefined || n.hole_count === '' || Number(n.hole_count) === s.hole_count; return temizSpec({ ...s, ...temizIstek({ ...s, ...n }), ...(y ? {} : { hole_count: n.hole_count, holes: (s.holes || []).filter((h) => h.center), hole_dirs: Number(n.hole_count) ? Math.max(1, s.hole_dirs || 0) : 0 }) }); };
const acik = async (id) => { if (await db.one("SELECT 1 FROM rfq_items i JOIN rfqs q ON q.id = i.rfq_id WHERE i.part_id = $1 AND q.status IN ('acik','kapandi')", [id])) throw new Fail('Bu parça açık bir teklif talebinde. Atölyeler aynı parçayı görsün diye talep bitene kadar değiştirilemez.', 409); };

r.get('/parts', async (req, res) => {
  const q = str(req.query.q, 80), key = `%${sade(q).replace(/[\\%_]/g, '\\$&')}%`, page = int(req.query.sayfa || 1, 1, 10000) || 1, arsiv = req.query.arsiv === '1';
  const w = "p.company_id = $1 AND p.archived = $2 AND ($3 = '%%' OR p.code_key LIKE $3 OR lower(p.name) LIKE $4 OR lower(p.code) LIKE $4)", args = [req.user.company_id, arsiv, key, `%${q.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`];
  const [rows, n] = await Promise.all([db.q(`SELECT x.*, (SELECT row_to_json(z) FROM (SELECT unit_try, qty, supplier_name, day, kind FROM prices WHERE part_id = x.id ORDER BY day DESC, id DESC LIMIT 1) z) son, (SELECT COUNT(*) FROM prices WHERE part_id = x.id) kayit FROM (${PARCA} WHERE ${w} ORDER BY p.id DESC LIMIT 40 OFFSET $5) x ORDER BY x.id DESC`, [...args, (page - 1) * 40]), db.one(`SELECT COUNT(*) n FROM parts p WHERE ${w}`, args)]);
  res.json({ rows: rows.map((p) => ({ ...parcaGor(p), son: p.son, kayit: p.kayit })), toplam: n.n, sayfa: page, sayfalar: Math.max(1, Math.ceil(n.n / 40)) });
});
r.post('/parts', async (req, res) => {
  limit(`parca:${req.user.company_id}`, 600, 60);
  const b = req.body || {}, code = kodCek(b.code), spec = temizSpec(b.spec);
  const p = must(await db.one('INSERT INTO parts (company_id, code, code_key, name, note, spec) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (company_id, code_key) DO NOTHING RETURNING id', [req.user.company_id, code, kodSade(code), str(b.name, 120), str(b.note, 2000) || null, spec]), `"${code}" kodlu parça zaten var`, 409);
  res.json({ id: p.id });
});
// Kaydetmeden once: benzer parca, beklenen fiyat, maliyet
r.post('/parts/analiz', async (req, res) => { const h = await hafiza(req.user.co), s = temizSpec(req.body?.spec); res.json({ ...parcaIs(s), ...analiz(h, s, int(req.body?.qty, 1, 1e8) || 100, null) }); });
r.get('/parts/:id', async (req, res) => {
  const p = await parcaAl(kimlik(req), req.user.company_id), adet = int(req.query.adet, 1, 1e8) || null;
  const [revs, files, h, talepler, siparis] = await Promise.all([db.q('SELECT rev, note, created_at FROM part_revs WHERE part_id = $1 ORDER BY rev DESC LIMIT 30', [p.id]), db.q("SELECT id, kind, name, size, rev, created_at FROM files WHERE part_id = $1 AND kind IN ('model','cizim','ag') ORDER BY id", [p.id]), hafiza(req.user.co), db.q('SELECT q.id, q.title, q.status, i.qty, q.deadline FROM rfq_items i JOIN rfqs q ON q.id = i.rfq_id WHERE i.part_id = $1 ORDER BY q.id DESC LIMIT 20', [p.id]), db.q("SELECT o.id, o.no, o.status, o.supplier_name, i.qty, i.unit FROM order_items i JOIN orders o ON o.id = i.order_id WHERE i.part_id = $1 ORDER BY o.id DESC LIMIT 20", [p.id])]);
  const kayitlar = h.byPart.get(p.id) || [], q = adet || kayitlar[0]?.qty || 100, spec = duz(p);
  const degerli = kayitlar.map((k) => { const b = gecmisten(h, spec, k.qty, { partId: p.id, haric: (x) => x.id === k.id, tarih: new Date(k.day).getTime() }); return { ...kayitGor(k), hukum: hukum(k.unit_try, b), beklenen: b?.birim ?? null }; });
  res.json({ part: parcaGor(p), adet: q, ...parcaIs(p.spec), files: files.filter((f) => f.kind !== 'ag' && f.rev === p.rev), eski: revs.map((v) => ({ ...v, files: files.filter((f) => f.kind !== 'ag' && f.rev === v.rev) })), ag: files.find((f) => f.kind === 'ag' && f.rev === p.rev)?.id || null, kayitlar: degerli, talepler, siparisler: siparis, ...analiz(h, spec, q, p.id) });
});
r.patch('/parts/:id', async (req, res) => {
  const p = await parcaAl(kimlik(req), req.user.company_id), b = req.body || {}, code = b.code === undefined ? p.code : kodCek(b.code);
  let spec = p.spec, rev = p.rev;
  if (b.spec) { await acik(p.id); const n = b.spec; spec = b.yeni_model === true || p.spec.source === 'elle' ? temizSpec({ ...(b.yeni_model === true ? {} : { ...p.spec, sheet: n.dims || n.dia ? null : p.spec.sheet }), ...n }) : AG.includes(p.spec.source) ? delikDuzelt(p.spec, n) : { ...p.spec, ...temizIstek({ ...p.spec, ...n }) };
    if (n.material && spec.cevap?.malzeme === undefined) spec.malzeme_celiski = [];
    if (b.yeni_model !== true && Array.isArray(n.yz_soru)) { const v = p.spec.yz_soru || [], son = Math.max(0, ...v.map((q) => Number(q.id.slice(2)) || 0)); spec = temizSpec({ ...spec, yz_soru: [...v, ...n.yz_soru.slice(0, 4).map((q, i) => ({ ...q, id: `yz${son + i + 1}` }))] }); }
    // Teklife veya siparise girmis parcanin yeni modeli yeni revizyondur; eskisi dosyalariyla saklanir
    if (b.yeni_model === true && await db.one('SELECT 1 FROM rfq_items WHERE part_id = $1 UNION ALL SELECT 1 FROM order_items WHERE part_id = $1 LIMIT 1', [p.id])) { rev = p.rev + 1; await db.q('INSERT INTO part_revs (part_id, rev, spec, note) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [p.id, p.rev, p.spec, str(b.rev_note, 300) || null]); } else if (b.yeni_model === true) await db.q("DELETE FROM files WHERE part_id = $1 AND rev = $2 AND kind IN ('model','ag','kucuk')", [p.id, p.rev]);
  }
  if (code !== p.code && await db.one('SELECT 1 FROM parts WHERE company_id = $1 AND code_key = $2 AND id <> $3', [req.user.company_id, kodSade(code), p.id])) throw new Fail(`"${code}" kodlu parça zaten var`, 409);
  await db.q('UPDATE parts SET code = $3, code_key = $4, name = $5, note = $6, spec = $7, archived = $8, rev = $9 WHERE id = $1 AND company_id = $2', [p.id, req.user.company_id, code, kodSade(code), b.name === undefined ? p.name : str(b.name, 120), b.note === undefined ? p.note : str(b.note, 2000) || null, spec, typeof b.archived === 'boolean' ? b.archived : p.archived, rev]);
  res.json({ ok: true, rev });
});
// Dosyada gorulen belirsizlige yanit
r.post('/parts/:id/cevap', async (req, res) => { const p = await parcaAl(kimlik(req), req.user.company_id); await acik(p.id); const v = iletisimsiz(str(req.body?.deger, 300)), n = must(cevapla(p.spec, str(req.body?.id, 24), v), 'Bu yanıt yeni bir dosya gerektiriyor veya geçersiz', 409); await db.q('UPDATE parts SET spec = $3 WHERE id = $1 AND company_id = $2', [p.id, req.user.company_id, temizSpec(n)]); res.json(parcaIs(temizSpec(n))); });
// Taranmis cizimi yapay zekaya okutma: yalnizca uye izin verirse
r.post('/parts/oku', async (req, res) => { limit(`yz:${req.user.id}`, 20, 60); if (req.user.co.demo_group) throw new Fail('Örnek hesapta yapay zekâ kapalıdır, üye olunca kullanabilirsiniz', 403); must(req.body?.izin === true, 'Çizimin yapay zekâ servisine gönderilmesine izin verin'); res.json(await cizimIncele(req.user, req.body)); });
r.delete('/parts/:id', async (req, res) => {
  const p = await parcaAl(kimlik(req), req.user.company_id);
  if (await db.one('SELECT 1 FROM rfq_items WHERE part_id = $1 UNION ALL SELECT 1 FROM order_items WHERE part_id = $1 LIMIT 1', [p.id])) throw new Fail('Talep veya siparişte kullanılan parça silinemez, arşivleyebilirsiniz', 409);
  await db.q('DELETE FROM parts WHERE id = $1 AND company_id = $2', [p.id, req.user.company_id]); res.json({ ok: true });
});

// ---- Dosyalar. Icerik uzantisina gore denetlenir; sunucu CAD dosyasini islemez, yalnizca saklar.
const ac = promisify(gunzip), HAM = 45e6;
const TUR = { step: 'model', stp: 'model', stl: 'model', igs: 'model', iges: 'model', brep: 'model', brp: 'model', pdf: 'cizim', png: 'cizim', jpg: 'cizim', jpeg: 'cizim', dxf: 'cizim', dwg: 'cizim' };
const bas = (b, s) => b.subarray(0, s.length).toString('latin1') === s;
const gecerli = { step: (b) => b.subarray(0, 400).toString('latin1').includes('ISO-10303-21'), stl: (b) => /^\s*solid/i.test(b.subarray(0, 80).toString('latin1')) || (b.length >= 84 && 84 + b.readUInt32LE(80) * 50 === b.length), igs: (b) => b.length > 80 && /^.{72}S\s*0*1\s*[\r\n]/.test(b.subarray(0, 90).toString('latin1')), brep: (b) => /CASCADE Topology|DBRep_DrawableShape/.test(b.subarray(0, 300).toString('latin1')), pdf: (b) => b.subarray(0, 1024).toString('latin1').includes('%PDF-'), png: (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47, jpg: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8, dxf: (b) => /SECTION|AutoCAD Binary DXF/.test(b.subarray(0, 4000).toString('latin1')), dwg: (b) => bas(b, 'AC10') };
gecerli.stp = gecerli.step; gecerli.iges = gecerli.igs; gecerli.brp = gecerli.brep; gecerli.jpeg = gecerli.jpg;
const agGecerli = (b) => { if (b.length < 12 || !bas(b, 'AG01')) return false; const v = b.readUInt32LE(4), t = b.readUInt32LE(8); return v > 2 && t > 0 && v <= 4e5 && t <= 2e5 && b.length === 12 + v * 12 + t * 12; };
export async function dosyaKaydet(b, { companyId, partId = null, orderId = null, izin, demo, rev = 1 }) {
  const kind = str(b.kind, 10), name = str(b.name, 140).replace(/[\\/:*?"<>|\r\n]/g, '_') || 'dosya', ext = /\.([a-z0-9]{2,5})$/i.exec(name)?.[1].toLowerCase(), gz = b.gz === true; must(izin.includes(kind), 'Bu dosya türü kabul edilmiyor');
  if (typeof b.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(b.data)) throw new Fail('Dosya içeriği okunamadı');
  const data = Buffer.from(b.data, 'base64'); let raw = data;
  if (gz) { try { raw = await ac(data, { maxOutputLength: HAM }); } catch { throw new Fail('Dosya bozuk veya 45 MB sınırını aşıyor'); } }
  const ok = kind === 'ag' ? agGecerli(raw) : kind === 'kucuk' ? raw.length < 250000 && (gecerli.png(raw) || gecerli.jpg(raw)) : ext && gecerli[ext]?.(raw) && (kind === 'olcum' ? TUR[ext] === 'cizim' : TUR[ext] === kind);
  if (!ok) throw new Fail(ext && TUR[ext] ? `Dosyanın içi .${ext} biçimiyle uyuşmuyor` : 'Yalnızca STEP, STL, IGES, BREP, PDF, DXF, DWG, PNG veya JPG yüklenebilir');
  const used = (await db.one('SELECT COALESCE(SUM(length(data)),0)::bigint n FROM files WHERE company_id = $1', [companyId])).n; if (used + data.length > (demo ? 40e6 : 1e9)) throw new Fail(demo ? 'Örnek hesabın dosya alanı doldu, üye olarak sürdürün' : 'Firmanızın 1 GB dosya alanı doldu', 413);
  return tx(async (t) => {
    if (['ag', 'kucuk'].includes(kind)) await t.q('DELETE FROM files WHERE part_id = $1 AND kind = $2 AND rev = $3', [partId, kind, rev]);
    if (kind === 'model') { const e = { stp: 'step', iges: 'igs', brp: 'brep' }, son = (n) => { const x = /\.([a-z0-9]+)$/i.exec(n)?.[1].toLowerCase(); return e[x] || x; }; for (const f of await t.q("SELECT id, name FROM files WHERE part_id = $1 AND kind = 'model' AND rev = $2", [partId, rev])) if (son(f.name) === son(name)) await t.q('DELETE FROM files WHERE id = $1', [f.id]); }
    return (await t.one('INSERT INTO files (company_id, part_id, order_id, kind, name, size, sha, gz, data, rev) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id', [companyId, partId, orderId, kind, name, raw.length, sha(raw), gz, data, rev])).id;
  });
}
r.post('/parts/:id/files', async (req, res) => {
  limit(`dosya:${req.user.company_id}`, 400, 60); const p = await parcaAl(kimlik(req), req.user.company_id), b = req.body || {};
  if (['model', 'cizim'].includes(b.kind)) await acik(p.id);
  const id = await dosyaKaydet(b, { companyId: req.user.company_id, partId: p.id, izin: ['model', 'cizim', 'ag', 'kucuk'], demo: req.user.co.demo_group, rev: p.rev }); res.json({ id, thumb: b.kind === 'kucuk' ? `api/kucuk/${id}?i=${imza(id)}` : undefined });
});
r.delete('/parts/:id/files/:file', async (req, res) => { const p = await parcaAl(kimlik(req), req.user.company_id); await acik(p.id); const f = must(await db.one("DELETE FROM files WHERE id = $1 AND part_id = $2 AND rev = (SELECT rev FROM parts WHERE id = $2) AND (kind = 'cizim' OR (kind = 'model' AND (SELECT COUNT(*) FROM files WHERE part_id = $2 AND kind = 'model' AND rev = (SELECT rev FROM parts WHERE id = $2)) > 1)) RETURNING id, name", [kimlik(req, 'file'), p.id]), 'Dosya bulunamadı veya parçanın tek modeli silinemez', 404); if (p.spec.farklar?.some((x) => x.dosya === f.name)) await db.q('UPDATE parts SET spec = $2 WHERE id = $1', [p.id, { ...p.spec, farklar: p.spec.farklar.filter((x) => x.dosya !== f.name) }]); res.json({ ok: true }); });

// ---- Fiyat kayitlari
async function fiyatYaz(t, companyId, b, partId) {
  const kind = b.kind === 'alim' ? 'alim' : 'teklif', ad = must(str(b.supplier_name, 120), 'Tedarikçi adını yazın'), qty = must(int(b.qty, 1, 1e8), 'Adet 1 veya daha büyük tam sayı olmalı'), unit = must(tutar(b.unit), 'Birim fiyatı yazın (ör. 3,25)'), cur = str(b.currency, 3).toUpperCase() || 'TRY', day = must(gunOf(b.day), 'Tarihi gün.ay.yıl olarak yazın');
  if (day > bugun() || day < '2000-01-01') throw new Fail('Tarih bugünden ileri olamaz');
  const rate = cur === 'TRY' ? 1 : (b.rate ? must(sayi(b.rate, 0.0001, 100000), 'Kur hatalı') : await kur(cur, day)); must(BIRIMLER.includes(cur), 'Para birimi TRY, USD, EUR veya GBP olmalı');
  return t.one('INSERT INTO prices (company_id, part_id, kind, supplier_name, supplier_key, qty, unit, currency, rate, unit_try, day, doc, source) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *', [companyId, partId, kind, ad, firmaAdi(ad), qty, unit, cur, rate, Math.max(0.0001, unit * rate), day, str(b.doc, 60) || null, b.source === 'excel' ? 'excel' : 'elle']);
}
r.get('/prices', async (req, res) => {
  const q = sade(str(req.query.q, 80)).replace(/[\\%_]/g, '\\$&'), kind = ['teklif', 'alim'].includes(req.query.kind) ? req.query.kind : '', page = int(req.query.sayfa || 1, 1, 10000) || 1;
  const w = "z.company_id = $1 AND ($2 = '' OR z.kind = $2) AND ($3 = '%%' OR p.code_key LIKE $3 OR z.supplier_key LIKE $3 OR lower(p.name) LIKE $3)", a = [req.user.company_id, kind, `%${q}%`];
  const [rows, n] = await Promise.all([db.q(`SELECT z.*, p.code, p.name part_name FROM prices z JOIN parts p ON p.id = z.part_id WHERE ${w} ORDER BY z.day DESC, z.id DESC LIMIT 50 OFFSET $4`, [...a, (page - 1) * 50]), db.one(`SELECT COUNT(*) n FROM prices z JOIN parts p ON p.id = z.part_id WHERE ${w}`, a)]);
  res.json({ rows: rows.map((x) => ({ ...kayitGor(x), part_id: x.part_id, code: x.code, part_name: x.part_name })), toplam: n.n, sayfa: page, sayfalar: Math.max(1, Math.ceil(n.n / 50)) });
});
r.post('/prices', async (req, res) => {
  const b = req.body || {}, p = await parcaAl(must(int(b.part_id, 1), 'Parçayı seçin'), req.user.company_id), k = await fiyatYaz(db, req.user.company_id, b, p.id), h = await hafiza(req.user.co);
  const e = gecmisten(h, duz(p), k.qty, { partId: p.id, haric: (x) => x.id === k.id, tarih: new Date(k.day).getTime() }); res.json({ id: k.id, hukum: hukum(k.unit_try, e), beklenen: beklenenGor(e, h) });
});
r.delete('/prices/:id', async (req, res) => { const x = must(await db.one('SELECT source FROM prices WHERE id = $1 AND company_id = $2', [kimlik(req), req.user.company_id]), 'Kayıt bulunamadı', 404); if (x.source === 'pazar') throw new Fail('Pazar yerinden gelen kayıt silinemez', 409); await db.q('DELETE FROM prices WHERE id = $1 AND company_id = $2', [kimlik(req), req.user.company_id]); res.json({ ok: true }); });
r.post('/prices/:id/baktim', async (req, res) => { must(await db.one('UPDATE prices SET reviewed = $3 WHERE id = $1 AND company_id = $2 RETURNING id', [kimlik(req), req.user.company_id, req.body?.reviewed !== false]), 'Kayıt bulunamadı', 404); res.json({ ok: true }); });
r.get('/prices/uyarilar', async (req, res) => {
  const h = await hafiza(req.user.co), l = await tutarsizlik(h.parts, h.records, { ...h.secenek, en: Math.max(60, int(req.query.benzerlik, 60, 100) || 75), esik: int(req.query.fark, 10, 500) || 25 }), hepsi = req.query.hepsi === '1', g = l.filter((x) => hepsi || !x.sonra.reviewed);
  const pp = (p) => { const x = parcaGor(h.rows.get(p.id)); return { id: x.id, code: x.code, name: x.name, thumb: x.thumb, dims: x.dims, shape: x.shape, dia: x.dia, length: x.length, hole_count: x.hole_count, material: x.material }; };
  res.json({ toplam: g.length, kayip: g.reduce((s, x) => s + Math.max(0, x.kayip), 0), gizli: l.length - g.length, yillik: h.secenek.yillik, rows: g.slice(0, 100).map((x) => ({ once: kayitGor(x.once), sonra: { ...kayitGor(x.sonra), reviewed: x.sonra.reviewed }, once_part: pp(x.once_part), sonra_part: pp(x.sonra_part), puan: x.puan, beklenen: x.beklenen, fark: x.fark, ayni: x.ayni, kayip: x.kayip })) });
});
r.get('/prices/eslesme', async (req, res) => {
  const h = await hafiza(req.user.co), l = eslestir(h.records), d = {}; for (const x of l) d[x.durum] = (d[x.durum] || 0) + 1; const f = str(req.query.durum, 20), g = l.filter((x) => !f || (f === 'ucuz' ? x.ucuz : x.durum === f));
  const ad = new Map((await db.q('SELECT id, code, name FROM parts WHERE company_id = $1', [req.user.company_id])).map((p) => [p.id, p]));
  res.json({ toplam: l.length, ozet: { ...d, ucuz: l.filter((x) => x.ucuz).length }, kayip: l.reduce((s, x) => s + x.kayip, 0), rows: g.slice(0, 200).map((x) => ({ part: ad.get(x.alim.part_id), alim: kayitGor(x.alim), teklif: x.teklif && kayitGor(x.teklif), ucuz: x.ucuz && kayitGor(x.ucuz), fark: x.fark, adet_farkli: x.adet_farkli, durum: x.durum, kayip: x.kayip })) });
});
r.get('/prices/disa', async (req, res) => {
  const c = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s) && !/^-?[\d.,]+$/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; }, rows = await db.q('SELECT z.*, p.code, p.name part_name, p.spec FROM prices z JOIN parts p ON p.id = z.part_id WHERE z.company_id = $1 ORDER BY z.day, z.id LIMIT 50000', [req.user.company_id]), n = (v) => (v ?? '') === '' ? '' : String(v).replace('.', ',');
  res.type('text/csv').attachment('fiyat-kayitlari.csv').send('\ufeff' + [KOLON.map((k) => c(k[1])), ...rows.map((x) => { const s = x.spec, don = s.shape === 'donel'; return [x.code, x.part_name, x.kind === 'alim' ? 'Alım' : 'Teklif', x.supplier_name, x.qty, n(x.unit), x.currency, x.day, x.doc, MALZEMELER[s.material]?.[0], don ? '' : n(s.dims?.[0]), don ? '' : n(s.dims?.[1]), don ? '' : n(s.dims?.[2]), don ? n(s.dia) : '', don ? n(s.length) : '', s.hole_count, n(s.tolerance)].map(c); })].map((x) => x.join(';')).join('\r\n'));
});

// ---- Excel / CSV aktarimi
const KOLON = [['code', 'Parça kodu', /^(parca ?(kodu|no)|stok ?kodu|malzeme ?kodu|urun ?kodu|kod|part ?(no|number)|code)/], ['name', 'Parça adı', /^(parca ?adi|stok ?adi|urun ?adi|aciklama|tanim|name|description|ad$)/], ['kind', 'Tür', /^(tur$|kayit ?turu|islem|type)/], ['supplier_name', 'Tedarikçi', /^(tedarikci|firma|cari|satici|supplier|vendor)/], ['qty', 'Adet', /^(adet|miktar|qty|quantity)/], ['unit', 'Birim fiyat', /^(birim ?fiyat|fiyat|b ?fiyat|unit ?price|price)/], ['currency', 'Para birimi', /^(para ?birimi|doviz|pb$|currency|kur ?turu)/], ['day', 'Tarih', /^(tarih|date|siparis ?tarihi|fatura ?tarihi|teklif ?tarihi)/], ['doc', 'Belge no', /^(belge|fatura ?no|siparis ?no|teklif ?no|evrak|doc)/], ['material', 'Malzeme', /^(malzeme$|malzeme ?(cinsi|turu|adi)|hammadde|material)/], ['en', 'En', /^(en$|en ?mm|uzunluk|x$|length)/], ['boy2', 'Boy', /^(genislik|boy$|boy ?mm|y$|width)/], ['yuk', 'Yükseklik', /^(yukseklik|kalinlik|z$|height|thickness)/], ['dia', 'Çap', /^(cap$|cap ?mm|dis ?cap|diameter)/], ['length', 'Mil boyu', /^(mil ?boyu|tam ?boy|toplam ?boy)/], ['hole_count', 'Delik sayısı', /^(delik)/], ['tolerance', 'Tolerans', /^(tolerans|tolerance)/]];
const norm = (s) => sade(s).replace(/[^a-z0-9]+/g, ' ').trim();
const MATS = Object.entries(MALZEMELER).map(([k, m]) => [k, norm(m[0])]);
const ELE = { al6061: /6061|6082|6060|6063/, al7075: /7075/, al5083: /5083|5754/, st37: /st ?37|s235|1 ?0037|a36/, c1040: /1040|c45|ck45|1 ?0503|1 ?1191/, c4140: /4140|42crmo4|1 ?7225/, c1_2379: /2379|d2$/, hardox: /hardox/, ss304: /304|1 ?4301/, ss316: /316|1 ?440[14]/, ti5: /titan|ti ?6al/, pirinc: /pirinc|ms ?58|brass/, bronz: /bronz|cusn/, bakir: /^bakir|copper|e ?cu/, ggg40: /ggg|sfero/, gg25: /gg ?2|pik/, pom: /pom|delrin/, pa6: /pa ?6|kestamid|poliamid/, pe1000: /pe ?1000|polietilen/, ptfe: /ptfe|teflon/, peek: /peek/ };
export const malzemeBul = (v) => { const n = norm(v); if (!n) return null; return MATS.find(([k, a]) => a === n || k === n)?.[0] || Object.entries(ELE).find(([, re]) => re.test(n))?.[0] || (/^al(uminyum)?$/.test(n) ? 'al6061' : /^celik$/.test(n) ? 'st37' : /paslanmaz|inox/.test(n) ? 'ss304' : null); };
r.post('/prices/ice', async (req, res) => {
  limit(`ice:${req.user.company_id}`, 30, 60); const b = req.body || {}; if (typeof b.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(b.data)) throw new Fail('Dosya okunamadı');
  const t = tablo(Buffer.from(b.data, 'base64')); if (t.length < 2) throw new Fail('Dosyada başlık satırı ve en az bir kayıt olmalı'); if (t.length > 5001) throw new Fail('Tek seferde en çok 5.000 satır yükleyin');
  let hi = 0, best = 0; t.slice(0, 10).forEach((x, i) => { const n = x.filter((c) => KOLON.some((k) => k[2].test(norm(c)))).length; if (n > best) { best = n; hi = i; } });
  const map = {}; t[hi].forEach((c, i) => { const k = KOLON.find((k) => !(k[0] in map) && k[2].test(norm(c))); if (k) map[k[0]] = i; });
  for (const k of ['code', 'supplier_name', 'qty', 'unit', 'day']) if (!(k in map)) throw new Fail(`"${KOLON.find((x) => x[0] === k)[1]}" sütunu bulunamadı. Örnek dosyadaki başlıkları kullanın.`);
  const al = (row, k) => (k in map ? row[map[k]] ?? '' : ''), dene = b.dene === true, hatalar = [], uyari = [], kod = new Map((await db.q('SELECT id, code_key, spec FROM parts WHERE company_id = $1', [req.user.company_id])).map((p) => [p.code_key, p])); let eklenen = 0, yeni = 0, ayni = 0; const kurs = new Map();
  await tx(async (q) => {
    for (const [i, row] of t.slice(hi + 1).entries()) {
      const no = hi + 2 + i;
      try {
        const code = kodCek(al(row, 'code')), key = kodSade(code), cur = (al(row, 'currency') || 'TRY').toUpperCase().replace(/^(TL|₺|TRL)$/, 'TRY').replace(/^\$$/, 'USD').replace(/^(€|EURO)$/, 'EUR'), day = must(gunOf(al(row, 'day')), 'Tarih okunamadı'), rec = { kind: /al[ıi]m|fatura|sipari|satin|sat[ıi]n|purchase/i.test(al(row, 'kind')) ? 'alim' : 'teklif', supplier_name: al(row, 'supplier_name'), qty: tutar(al(row, 'qty')), unit: al(row, 'unit'), currency: cur, day, doc: al(row, 'doc'), source: 'excel' };
        if (cur !== 'TRY') { const kk = `${cur}${day.slice(0, 7)}`; if (!kurs.has(kk)) { if (kurs.size > 80) throw new Fail('Çok fazla farklı döviz ayı var; dosyayı bölün'); kurs.set(kk, await kur(cur, day)); } rec.rate = kurs.get(kk); }
        let p = kod.get(key);
        if (!p) {
          const n = (k) => sayi(al(row, k), 0.05, 20000), mat = malzemeBul(al(row, 'material')), hc = int(al(row, 'hole_count') || 0, 0, 5000) ?? 0, ist = { material: mat, tolerance: sayi(String(al(row, 'tolerance')).replace(/[±+\-\s]/g, ''), 0.001, 5), hole_count: hc }; let spec = null;
          if (n('dia') && (n('length') || n('en') || n('boy2'))) spec = temizSpec({ ...ist, shape: 'donel', dia: n('dia'), length: n('length') || n('en') || n('boy2') }); else if (n('en') && n('boy2') && n('yuk')) spec = temizSpec({ ...ist, shape: 'prizmatik', dims: [n('en'), n('boy2'), n('yuk')] });
          if (!spec) { spec = { source: 'elle', ...temizIstek(ist) }; uyari.push(`${no}. satır: ${code} için ölçü yok, benzer parça aramasına girmez`); } if (al(row, 'material') && !mat) uyari.push(`${no}. satır: "${str(al(row, 'material'), 40)}" malzemesi listede yok, boş bırakıldı`);
          p = await q.one('INSERT INTO parts (company_id, code, code_key, name, spec) VALUES ($1,$2,$3,$4,$5) RETURNING id, code_key, spec', [req.user.company_id, code, key, str(al(row, 'name'), 120), spec]); kod.set(key, p); yeni++;
        }
        const u = must(tutar(rec.unit), 'Birim fiyat okunamadı'), a = must(int(rec.qty, 1, 1e8), 'Adet okunamadı');
        if (await q.one('SELECT 1 FROM prices WHERE company_id = $1 AND part_id = $2 AND kind = $3 AND supplier_key = $4 AND qty = $5 AND unit = $6 AND day = $7 AND currency = $8', [req.user.company_id, p.id, rec.kind, firmaAdi(rec.supplier_name), a, u, day, cur])) { ayni++; continue; }
        await fiyatYaz(q, req.user.company_id, { ...rec, qty: a }, p.id); eklenen++;
      } catch (e) { if (!(e instanceof Fail)) throw e; hatalar.push(`${no}. satır: ${e.message}`); if (hatalar.length > 200) throw new Fail(`Çok fazla hatalı satır var. İlki: ${hatalar[0]}`); }
    }
    if (dene) throw Object.assign(new Error('dene'), { dene: true });
  }).catch((e) => { if (!e.dene) throw e; });
  res.json({ dene, eklenen, yeni_parca: yeni, ayni, hatalar: hatalar.slice(0, 50), hata_sayisi: hatalar.length, uyarilar: uyari.slice(0, 50), uyari_sayisi: uyari.length, sutunlar: Object.fromEntries(Object.entries(map).map(([k, i]) => [KOLON.find((x) => x[0] === k)[1], t[hi][i]])) });
});
export default r;
