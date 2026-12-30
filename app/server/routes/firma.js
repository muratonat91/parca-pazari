// Acik uclar, firma bilgileri, tedarikci karnesi, mesajlar, dosya indirme
import { Router } from 'express';
import { db } from '../db.js';
import { Fail, alici, auth, email, firma, iban, imza, int, ip, kimlik, limit, link, must, phone, sahip, same, sayi, str } from '../lib.js';
import { feature, maliyetAyar, mod, oranlar } from '../settings.js';
import { notifyCo } from '../messaging.js';
import { GRUPLAR, MALZEMELER, YUZEYLER, tahmin, uyarilar } from '../core/maliyet.js';
import { MAKINELER } from '../core/uyum.js';
import { SERTIFIKALAR, dosyaGorur, talepAl } from '../pazar.js';
import { eslestir } from '../core/fiyat.js';
import { hafiza, temizSpec } from '../parca.js';
import { BIRIMLER, kurlar } from '../market.js';
import { DURUM } from '../isler.js';
import { kargolar, sorunNeden } from './siparis.js';
import { ad, gizliMi, iletisimsiz, maskele, taninan } from '../gizli.js';
import { yzAcik } from '../yz.js';
import { parcaIs } from '../parca.js';
import { DIS } from '../core/islem.js';

const r = Router();
r.get('/config', async (_req, res) => { const g = mod('genel'), n = await db.one("SELECT (SELECT COUNT(*) FROM companies WHERE supplier = 'onayli' AND demo_group IS NULL) atolye, (SELECT COALESCE(SUM(m.qty),0) FROM machines m JOIN companies c ON c.id = m.company_id WHERE c.supplier = 'onayli' AND c.demo_group IS NULL AND m.active) makine"); res.json({ ad: g.ad, eposta: g.eposta, telefon: g.telefon, unvan: g.unvan, kayit: feature('kayit'), pazar: feature('pazar'), ornek: feature('ornek'), gizli: gizliMi(), yz: yzAcik(), disler: Object.keys(DIS), sorunlar: sorunNeden, komisyon: oranlar().komisyon, ...n, kdv: oranlar().kdv, malzemeler: Object.fromEntries(Object.entries(MALZEMELER).map(([k, m]) => [k, [m[0], m[1]]])), gruplar: GRUPLAR, yuzeyler: Object.fromEntries(Object.entries(YUZEYLER).map(([k, y]) => [k, y[0]])), makineler: MAKINELER, sertifikalar: SERTIFIKALAR, durumlar: DURUM, kargolar, birimler: BIRIMLER, kurlar: kurlar() }); });
// Uye olmadan deneme: dosya tarayicida okunur, buraya yalnizca olculer gelir ve saklanmaz
r.post('/tahmin', async (req, res) => { limit(`tahmin:${ip(req)}`, 60, 10); const s = temizSpec(req.body?.spec), q = int(req.body?.qty, 1, 1e8) || 100; res.json({ ...parcaIs(s), yontem: s.yontem, tahmin: tahmin(s, q, maliyetAyar()), kademe: [1, 10, 100, 1000].map((x) => ({ q: x, birim: tahmin(s, x, maliyetAyar())?.birim })), uyarilar: uyarilar(s) }); });
r.get('/kucuk/:id', async (req, res) => { const id = kimlik(req); if (!same(str(req.query.i, 40), imza(id))) throw new Fail('Bulunamadı', 404); const f = must(await db.one("SELECT data FROM files WHERE id = $1 AND kind = 'kucuk' AND NOT gz", [id]), 'Bulunamadı', 404); res.set({ 'Cache-Control': 'private, max-age=604800, immutable', 'Content-Type': f.data[0] === 0xff ? 'image/jpeg' : 'image/png' }).send(f.data); });
r.get('/files/:id', auth, async (req, res) => {
  const f = await db.one('SELECT * FROM files WHERE id = $1', [kimlik(req)]); if (!f || !(await dosyaGorur(f, req.user))) throw new Fail('Dosya bulunamadı', 404);
  if (['model', 'cizim'].includes(f.kind) && req.user.company_id && f.company_id !== req.user.company_id) await db.q('INSERT INTO file_views (file_id, company_id, user_id) VALUES ($1,$2,$3)', [f.id, req.user.company_id, req.user.id]);
  res.set({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`, ...(f.gz ? { 'Content-Encoding': 'gzip' } : {}) }).send(f.data);
});
r.get('/company', firma, async (req, res) => { const { submerchant_key, demo_group, supplier_note, ...c } = req.user.co; res.json({ ...c, iban: req.user.co_role === 'sahip' ? c.iban : c.iban && `••••${c.iban.slice(-4)}`, demo: !!demo_group, not: supplier_note, benim: req.user.co_role }); });
r.put('/company', firma, async (req, res) => {
  sahip(req); const b = req.body || {}, c = req.user.co, tel = b.phone ? must(phone(b.phone), 'Geçerli bir telefon yazın') : null, ib = b.iban ? must(iban(b.iban), 'IBAN hatalı') : null, site = b.website ? must(link(b.website), 'Web adresi https:// ile başlamalı') : null, tn = str(b.tax_no, 11).replace(/\D/g, ''); if (tn && ![10, 11].includes(tn.length)) throw new Fail('Vergi no 10, T.C. kimlik no 11 haneli olmalı');
  const kind = ['LIMITED_OR_JOINT_STOCK_COMPANY', 'PRIVATE_COMPANY', 'PERSONAL'].includes(b.kind) ? b.kind : c.kind, rate = b.yearly_rate === undefined || b.yearly_rate === '' ? c.yearly_rate : sayi(b.yearly_rate, 0, 200); if (rate === null) throw new Fail('Yıllık fiyat artışı %0 ile %200 arasında olmalı');
  const lim = b.approve_limit === undefined ? c.approve_limit : b.approve_limit === '' || b.approve_limit === null ? null : Math.round(must(sayi(b.approve_limit, 1, 2e7), 'Onay sınırını TL olarak yazın') * 100);
  const degisti = [tn, ib, kind].join() !== [c.tax_no || '', c.iban, c.kind].join();
  await db.q(`UPDATE companies SET name=$2, kind=$3, legal_name=$4, tax_office=$5, tax_no=$6, city=$7, district=$8, address=$9, phone=$10, email=$11, website=$12, iban=$13, about=$14, certs=$15, yearly_rate=$16, approve_limit=$17${degisti ? ', submerchant_key=NULL' : ''} WHERE id=$1`, [c.id, must(str(b.name, 120), 'Firma adını yazın'), kind, str(b.legal_name, 200) || null, str(b.tax_office, 80) || null, tn || null, str(b.city, 40) || null, str(b.district, 40) || null, str(b.address, 300) || null, tel, b.email ? must(email(b.email), 'Geçerli bir e-posta yazın') : null, site, ib, str(b.about, 1500) || null, JSON.stringify(SERTIFIKALAR.filter((x) => Array.isArray(b.certs) && b.certs.includes(x))), rate, lim]); res.json({ ok: true });
});
// Ayni firma hem parca yaptirabilir hem uretebilir
r.post('/company/taraf', firma, async (req, res) => { sahip(req); if (req.body?.side === 'atolye') await db.q("UPDATE companies SET supplier = $2 WHERE id = $1 AND supplier IN ('yok','red')", [req.user.company_id, feature('atolye_onayi') && !req.user.co.demo_group ? 'bekliyor' : 'onayli']); else if (req.body?.side === 'alici') await db.q('UPDATE companies SET is_buyer = true WHERE id = $1', [req.user.company_id]); else throw new Fail('Seçim hatalı'); res.json({ ok: true }); });
r.get('/notifications', auth, async (req, res) => res.json(await db.q('SELECT id, title, body, link, read, created_at FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 60', [req.user.id])));
r.post('/notifications/okundu', auth, async (req, res) => { await db.q('UPDATE notifications SET read = true WHERE user_id = $1 AND NOT read', [req.user.id]); res.json({ ok: true }); });

// Tedarikci karnesi: firmanin kendi kayitlarindan
r.get('/suppliers', alici, async (req, res) => {
  const h = await hafiza(req.user.co), e = eslestir(h.records), g = new Map(); for (const x of h.records) { const s = g.get(x.supplier_key) || g.set(x.supplier_key, { key: x.supplier_key, name: x.supplier_name, company_id: x.supplier_company_id, teklif: 0, alim: 0, ciro: 0, son: x.day, parca: new Set() }).get(x.supplier_key); s[x.kind]++; s.parca.add(x.part_id); if (x.kind === 'alim') s.ciro += x.unit_try * x.qty; if (x.supplier_company_id) s.company_id = x.supplier_company_id; }
  for (const x of e) { const s = g.get(x.alim.supplier_key); if (x.fark !== null) (s.fark ||= []).push(x.fark); if (x.durum === 'teklif_ustu') s.ust = (s.ust || 0) + 1; }
  const o = await db.q("SELECT supplier_id, COUNT(*) FILTER (WHERE shipped_at IS NOT NULL) gonderi, COUNT(*) FILTER (WHERE shipped_at::date <= due) zamaninda, COUNT(*) FILTER (WHERE problem IS NOT NULL) sorun FROM orders WHERE buyer_id = $1 AND supplier_id IS NOT NULL GROUP BY 1", [req.user.company_id]);
  res.json([...g.values()].map(({ parca, fark, ...s }) => ({ ...s, parca: parca.size, sapma: fark?.length ? fark.reduce((a, b) => a + b, 0) / fark.length : null, ust: s.ust || 0, siparis: o.find((x) => x.supplier_id === s.company_id) || null })).sort((a, b) => b.ciro - a.ciro || b.teklif - a.teklif).slice(0, 300));
});
// Atolye tanitim sayfasi (makine parki ve degerlendirmeler)
r.get('/atolye/:id', firma, async (req, res) => {
  const c = must(await db.one("SELECT id, name, city, district, about, website, certs, created_at FROM companies WHERE id = $1 AND (supplier = 'onayli' OR id = $2) AND demo_group IS NOT DISTINCT FROM $3::uuid", [kimlik(req), req.user.company_id, req.user.co.demo_group]), 'Atölye bulunamadı', 404);
  const [m, y, s] = await Promise.all([db.q('SELECT name, kind, x, y, z, max_dia, max_len, tolerance, qty, year, materials FROM machines WHERE company_id = $1 AND active ORDER BY id', [c.id]), db.q('SELECT quality, delivery, contact, text, created_at FROM reviews WHERE supplier_id = $1 ORDER BY created_at DESC LIMIT 30', [c.id]), db.one("SELECT COUNT(*) FILTER (WHERE status = 'tamam') tamam, COUNT(*) FILTER (WHERE shipped_at IS NOT NULL) gonderi, COUNT(*) FILTER (WHERE shipped_at::date <= due) zamaninda FROM orders WHERE supplier_id = $1", [c.id])]), gz = gizliMi() && c.id !== req.user.company_id && !(await taninan(req.user.company_id)).has(c.id); if (gz) Object.assign(c, { name: ad(new Set(), c.id, c.name), website: null, district: null, about: maskele(c.about)?.replaceAll(c.name, 'Atölye'), gizli: true });
  res.json({ ...c, makineler: m, yorumlar: y, ...s });
});

// Mesajlar: talep + atolye basina tek konusma
async function konusma(req) {
  const id = kimlik(req), co = req.user.co, q = await db.one('SELECT id, title, company_id FROM rfqs WHERE id = $1', [id]);
  if (q && q.company_id === co.id) { const s = must(int(req.params.atolye, 1), 'Atölye bulunamadı', 404); must(await db.one('SELECT 1 FROM messages WHERE rfq_id = $1 AND supplier_id = $2 UNION ALL SELECT 1 FROM quotes WHERE rfq_id = $1 AND company_id = $2 LIMIT 1', [id, s]), 'Konuşma bulunamadı', 404); return { q, s, buyer: true }; }
  if (co.supplier === 'yok') throw new Fail('Konuşma bulunamadı', 404); await talepAl(id, co); return { q, s: co.id, buyer: false };
}
r.get('/mesaj/:id/:atolye', firma, async (req, res) => { const { q, s, buyer } = await konusma(req); await db.q('UPDATE messages SET read = true WHERE rfq_id = $1 AND supplier_id = $2 AND from_buyer <> $3 AND NOT read', [q.id, s, buyer]); res.json(await db.q('SELECT m.id, m.text, m.from_buyer = $3 benim, m.created_at, u.name FROM messages m LEFT JOIN users u ON u.id = m.user_id AND m.from_buyer = $3 WHERE rfq_id = $1 AND supplier_id = $2 ORDER BY m.id LIMIT 500', [q.id, s, buyer])); });
r.post('/mesaj/:id/:atolye', firma, async (req, res) => {
  limit(`mesaj:${req.user.id}`, 60, 10); const { q, s, buyer } = await konusma(req), text = iletisimsiz(must(str(req.body?.text, 2000), 'Mesaj yazın'), (await taninan(req.user.company_id)).has(buyer ? s : q.company_id)); await db.q('INSERT INTO messages (rfq_id, supplier_id, user_id, from_buyer, text) VALUES ($1,$2,$3,$4,$5)', [q.id, s, req.user.id, buyer, text]);
  await notifyCo(db, buyer ? s : q.company_id, `Yeni mesaj: ${q.title}`, text.slice(0, 200), buyer ? `/is/${q.id}` : `/talep/${q.id}`); res.json({ ok: true });
});
export default r;
