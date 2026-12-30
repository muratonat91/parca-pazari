// Alicinin teklif talepleri: olusturma, karsilastirma, siparis verme
import { Router } from 'express';
import { db, tx } from '../db.js';
import { Fail, alici, bugun, gunOf, int, kimlik, limit, lira, must, str, tutar } from '../lib.js';
import { feature } from '../settings.js';
import { ad, iletisimsiz, taninan } from '../gizli.js';
import { otomatikTeklif } from '../teklif.js';
import { eksikSoru } from '../core/islem.js';
import { notifyCo } from '../messaging.js';
import { tahmin } from '../core/maliyet.js';
import { firmaAdi, hukum } from '../core/fiyat.js';
import { PARCA, beklenenGor, duz, gecmisten, hafiza, parcaGor, temizSpec } from '../parca.js';
import { SERTIFIKALAR, uygunAtolyeler } from '../pazar.js';
import { siparisAc, yontemler } from '../isler.js';

const r = Router(); r.use('/rfqs', alici);
const benim = async (req, t = db, kilit = '') => must(await t.one(`SELECT * FROM rfqs WHERE id = $1 AND company_id = $2${kilit ? ' FOR UPDATE' : ''}`, [kimlik(req), req.user.company_id]), 'Talep bulunamadı', 404);
const GUN = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
async function oku(req, b) {
  const items = new Map(); for (const x of Array.isArray(b.items) ? b.items.slice(0, 100) : []) { const p = must(int(x?.part_id, 1), 'Parçayı seçin'), q = must(int(x?.qty, 1, 1e8), 'Adetleri tam sayı olarak girin'); const k = [...new Set((Array.isArray(x?.kademe) ? x.kademe.slice(0, 5) : []).map((v) => int(v, 1, 1e8)).filter((v) => v && v !== q))].sort((a, c) => a - c).slice(0, 4); items.set(`${p}:${q}`, { part_id: p, qty: q, kademe: k }); }
  const list = [...items.values()]; must(list.length, 'En az bir parça ekleyin');
  const parts = await db.q(`${PARCA} WHERE p.company_id = $1 AND p.id = ANY($2) AND NOT p.archived`, [req.user.company_id, list.map((x) => x.part_id)]); if (new Set(list.map((x) => x.part_id)).size !== parts.length) throw new Fail('Parça bulunamadı', 404);
  for (const p of parts) if (!p.spec.dims || !p.spec.material) throw new Fail(`${p.code}: önce ölçüleri ve malzemeyi tamamlayın`);
  const deadline = must(gunOf(b.deadline), 'Son teklif gününü seçin'), need = b.need_by ? must(gunOf(b.need_by), 'Teslim tarihini seçin') : null;
  if (deadline < bugun() || deadline > GUN(120)) throw new Fail('Son teklif günü bugün ile 120 gün sonrası arasında olmalı'); if (need && need < deadline) throw new Fail('İstenen teslim tarihi, son teklif gününden önce olamaz');
  const vis = b.visibility === 'ozel' ? 'ozel' : 'pazar', certs = SERTIFIKALAR.filter((c) => Array.isArray(b.certs) && b.certs.includes(c)), invites = [...new Set((Array.isArray(b.invites) ? b.invites.slice(0, 50) : []).map((x) => int(x, 1)).filter(Boolean))];
  const rev = new Map(parts.map((p) => [p.id, p.rev])), kalite = Object.fromEntries(['numune', 'olcum', 'sertifika'].map((k) => [k, b.kalite?.[k] === true])); for (const i of list) i.rev = rev.get(i.part_id);
  return { list, parts, v: [iletisimsiz(must(str(b.title, 140), 'Talebe bir ad verin')), vis, b.nda === true, deadline, need, str(b.city, 40) || req.user.co.city || null, JSON.stringify(certs), iletisimsiz(str(b.note, 3000) || null), kalite], invites, certs, vis };
}
const davetYaz = async (t, id, co, invites) => { await t.q('DELETE FROM rfq_invites WHERE rfq_id = $1', [id]); await t.q("INSERT INTO rfq_invites SELECT $1, id FROM companies WHERE id = ANY($2) AND supplier = 'onayli' AND id <> $3 AND demo_group IS NOT DISTINCT FROM $4::uuid", [id, invites, co.id, co.demo_group]); };
async function yayinla(id, co) {
  const q = must(await db.one("SELECT * FROM rfqs WHERE id = $1 AND company_id = $2 AND status = 'taslak'", [id, co.id]), 'Bu talep zaten yayında', 409); if (q.deadline < bugun()) throw new Fail('Son teklif günü geçmiş, güncelleyin');
  if (q.visibility === 'pazar' && !feature('pazar')) throw new Fail('Pazar yeri şu an kapalı; talebi davetli olarak açın', 403);
  if (q.visibility === 'ozel' && !(await db.one('SELECT 1 FROM rfq_invites WHERE rfq_id = $1', [id]))) throw new Fail('Davetli talep için en az bir atölye seçin (dışarıdan aldığınız teklifleri taslakta da ekleyebilirsiniz)');
  const parts = await db.q('SELECT p.* FROM rfq_items i JOIN parts p ON p.id = i.part_id WHERE i.rfq_id = $1', [id]); for (const p of parts) { const e = eksikSoru(p.spec); if (e.length) throw new Fail(`${p.code}: ${e.length} soru yanıt bekliyor. İlki: ${e[0].soru}`, 409); }
  await db.q('UPDATE rfq_items i SET rev = p.rev FROM parts p WHERE p.id = i.part_id AND i.rfq_id = $1', [id]); await db.q("UPDATE rfqs SET status = 'acik', published_at = now() WHERE id = $1", [id]);
  const specs = parts.map(duz), dav = new Set((await db.q('SELECT company_id FROM rfq_invites WHERE rfq_id = $1', [id])).map((x) => x.company_id));
  const list = q.visibility === 'pazar' ? (await uygunAtolyeler(specs, co, q.certs)).map((x) => x.id) : []; const hedef = new Set([...list, ...dav]);
  const oto = await otomatikTeklif({ ...q, status: 'acik' }, [...hedef]); for (const c of hedef) if (!oto.gonderilen.includes(c) && !oto.hazir.includes(c)) await notifyCo(db, c, dav.has(c) ? 'Bir alıcı sizi teklife davet etti' : 'Makinelerinize uygun yeni iş', `${q.title}. Son teklif: ${q.deadline.split('-').reverse().join('.')}`, `/is/${id}`); return { haber: hedef.size, otomatik: oto.gonderilen.length };
}
r.get('/rfqs', async (req, res) => res.json(await db.q(`SELECT q.id, q.title, q.status, q.visibility, q.deadline, q.created_at, (SELECT COUNT(*) FROM rfq_items WHERE rfq_id = q.id) parca, (SELECT COUNT(*) FROM quotes WHERE rfq_id = q.id AND status <> 'geri_cekildi') teklif, (SELECT COUNT(*) FROM messages WHERE rfq_id = q.id AND NOT from_buyer AND NOT read) mesaj FROM rfqs q WHERE company_id = $1 ORDER BY q.id DESC LIMIT 300`, [req.user.company_id])));
// Kac atolye yapabilir? Kayitli parcalar (parts) ve henuz kaydedilmemis taslaklar (specs) birlikte sorulabilir
r.post('/rfqs/uygun', async (req, res) => { const b = req.body || {}, ids = (Array.isArray(b.parts) ? b.parts.slice(0, 100) : []).map((x) => int(x, 1)).filter(Boolean), parts = [...(await db.q('SELECT * FROM parts WHERE company_id = $1 AND id = ANY($2)', [req.user.company_id, ids])).map(duz), ...(Array.isArray(b.specs) ? b.specs.slice(0, 60) : []).map(temizSpec)]; res.json({ parca: parts.length, atolyeler: feature('pazar') && parts.length ? await uygunAtolyeler(parts, req.user.co, SERTIFIKALAR.filter((c) => Array.isArray(b.certs) && b.certs.includes(c))) : [] }); });
r.post('/rfqs', async (req, res) => {
  limit(`talep:${req.user.company_id}`, 60, 60); const o = await oku(req, req.body || {}), co = req.user.co;
  const id = await tx(async (t) => { const q = await t.one('INSERT INTO rfqs (company_id, title, visibility, nda, deadline, need_by, city, certs, note, kalite) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id', [co.id, ...o.v]); for (const i of o.list) await t.q('INSERT INTO rfq_items (rfq_id, part_id, qty, kademe, rev) VALUES ($1,$2,$3,$4,$5)', [q.id, i.part_id, i.qty, JSON.stringify(i.kademe), i.rev]); await davetYaz(t, q.id, co, o.invites); return q.id; });
  let y = { haber: null }, uyari; if (req.body.publish === true) try { y = await yayinla(id, co); } catch (e) { if (!(e instanceof Fail)) throw e; uyari = e.message; } res.json({ id, ...y, uyari });
});
r.put('/rfqs/:id', async (req, res) => {
  const q = await benim(req), o = await oku(req, req.body || {}); if (q.status !== 'taslak' || await db.one('SELECT 1 FROM quotes WHERE rfq_id = $1', [q.id])) throw new Fail('Yayınlanan veya teklif girilen talebin içeriği değiştirilemez', 409);
  await tx(async (t) => { await t.q('UPDATE rfqs SET title = $3, visibility = $4, nda = $5, deadline = $6, need_by = $7, city = $8, certs = $9, note = $10, kalite = $11 WHERE id = $1 AND company_id = $2', [q.id, req.user.company_id, ...o.v]); await t.q('DELETE FROM rfq_items WHERE rfq_id = $1', [q.id]); for (const i of o.list) await t.q('INSERT INTO rfq_items (rfq_id, part_id, qty, kademe, rev) VALUES ($1,$2,$3,$4,$5)', [q.id, i.part_id, i.qty, JSON.stringify(i.kademe), i.rev]); await davetYaz(t, q.id, req.user.co, o.invites); }); res.json({ id: q.id });
});
r.post('/rfqs/:id/yayinla', async (req, res) => { await benim(req); res.json(await yayinla(kimlik(req), req.user.co)); });
r.post('/rfqs/:id/sure', async (req, res) => { const q = await benim(req), d = must(gunOf(req.body?.deadline), 'Tarih seçin'); if (!['acik', 'kapandi'].includes(q.status)) throw new Fail('Bu talebin süresi değiştirilemez', 409); if (d < bugun() || d > GUN(120)) throw new Fail('Tarih bugün ile 120 gün sonrası arasında olmalı'); await db.q("UPDATE rfqs SET deadline = $2, status = CASE WHEN published_at IS NULL THEN status ELSE 'acik' END WHERE id = $1", [q.id, d]); res.json({ ok: true }); });
r.post('/rfqs/:id/kapat', async (req, res) => { const q = await benim(req); must(await db.one("UPDATE rfqs SET status = 'kapandi' WHERE id = $1 AND status = 'acik' RETURNING id", [q.id]), 'Talep açık değil', 409); res.json({ ok: true }); });
r.post('/rfqs/:id/iptal', async (req, res) => {
  const q = await benim(req); if (await db.one("SELECT 1 FROM orders WHERE rfq_id = $1 AND status <> 'iptal'", [q.id])) throw new Fail('Siparişe dönüşmüş talep iptal edilemez', 409);
  must(await db.one("UPDATE rfqs SET status = 'iptal' WHERE id = $1 AND status IN ('taslak','acik','kapandi') RETURNING id", [q.id]), 'Bu talep iptal edilemez', 409);
  for (const t of await db.q("UPDATE quotes SET status = 'red' WHERE rfq_id = $1 AND status = 'gonderildi' RETURNING company_id", [q.id])) if (t.company_id) await notifyCo(db, t.company_id, 'Talep iptal edildi', q.title, `/is/${q.id}`); res.json({ ok: true });
});
r.get('/rfqs/:id', async (req, res) => {
  const q = await benim(req), co = req.user.co, h = await hafiza(co), bil = await taninan(co.id);
  const [items, quotes, qi, orders, mesaj, dav, bakan] = await Promise.all([
    db.q(`SELECT i.id item_id, i.qty, i.kademe, i.order_id, x.* FROM rfq_items i JOIN (${PARCA} WHERE p.company_id = $2) x ON x.id = i.part_id WHERE i.rfq_id = $1 ORDER BY i.id`, [q.id, co.id]),
    db.q("SELECT t.*, c.city, c.certs, (SELECT AVG((quality + delivery + contact) / 3.0) FROM reviews WHERE supplier_id = t.company_id) puan, (SELECT COUNT(*) FROM reviews WHERE supplier_id = t.company_id) yorum FROM quotes t LEFT JOIN companies c ON c.id = t.company_id WHERE t.rfq_id = $1 AND t.status <> 'geri_cekildi' ORDER BY t.id", [q.id]),
    db.q('SELECT x.* FROM quote_items x JOIN quotes t ON t.id = x.quote_id WHERE t.rfq_id = $1', [q.id]), db.q('SELECT id, no, status, supplier_name, total FROM orders WHERE rfq_id = $1 ORDER BY id', [q.id]),
    db.q('SELECT m.supplier_id, c.name, COUNT(*) n, COUNT(*) FILTER (WHERE NOT m.from_buyer AND NOT m.read) yeni FROM messages m JOIN companies c ON c.id = m.supplier_id WHERE m.rfq_id = $1 GROUP BY 1, 2', [q.id]), db.q('SELECT v.company_id id, c.name FROM rfq_invites v JOIN companies c ON c.id = v.company_id WHERE v.rfq_id = $1', [q.id]),
    db.q('SELECT DISTINCT ON (v.company_id, f.id) c.id cid, c.name, f.name dosya, v.created_at FROM file_views v JOIN files f ON f.id = v.file_id JOIN companies c ON c.id = v.company_id JOIN rfq_items i ON i.part_id = f.part_id WHERE i.rfq_id = $1 AND v.company_id <> $2 ORDER BY v.company_id, f.id, v.created_at DESC LIMIT 100', [q.id, co.id])]);
  const own = new Set(qi.map((x) => x.id)), haric = (x) => own.has(x.quote_item_id) || (x.source === 'pazar' && orders.some((o) => o.no === x.doc));
  const satir = items.map((i) => {
    const spec = duz(i), b = gecmisten(h, spec, i.qty, { partId: i.id, haric }), t = tahmin(spec, i.qty, h.secenek.ayar), teklifler = {};
    for (const x of qi.filter((x) => x.rfq_item_id === i.item_id)) {
      const k = quotes.find((k) => k.id === x.quote_id); if (!k) continue; const eski = b?.dayanak.filter((d) => d.kayit.supplier_key === k.supplier_key).sort((a, c) => c.puan - a.puan || new Date(c.kayit.day) - new Date(a.kayit.day))[0];
      teklifler[x.quote_id] = { unit: x.unit, kademe: x.kademe, hukum: hukum(x.unit, b), eski: eski && { unit: eski.kayit.unit_try, qty: eski.kayit.qty, day: eski.kayit.day, puan: eski.puan, bugun: eski.birim, code: eski.part.code, part_id: eski.part.id, fark: (x.unit / eski.birim - 1) * 100 } };
    }
    return { item_id: i.item_id, qty: i.qty, kademe: i.kademe, order_id: i.order_id, part: parcaGor(i), tahmin: t && { birim: t.birim, alt: t.alt, ust: t.ust }, beklenen: beklenenGor(b, h), teklifler };
  });
  res.json({ ...q, items: satir, quotes: quotes.map((k) => ({ id: k.id, company_id: k.company_id, supplier_name: k.supplier_name, status: k.status, lead_days: k.lead_days, valid_until: k.valid_until, note: k.note, revision: k.revision, otomatik: k.otomatik, karsi: k.karsi, karsi_say: k.karsi_say, tanidik: !k.company_id || bil.has(k.company_id), city: k.city, certs: k.certs || [], puan: k.puan, yorum: k.yorum, created_at: k.created_at })), orders, mesaj: mesaj.map((m) => ({ ...m, name: ad(bil, m.supplier_id, m.name) })), davetli: dav.map((d) => ({ ...d, name: ad(bil, d.id, d.name) })), bakan: bakan.map(({ cid, ...b }) => ({ ...b, name: ad(bil, cid, b.name) })), yontemler: yontemler(), limit: co.approve_limit, address: { name: req.user.name, phone: co.phone, city: co.city, district: co.district, line: co.address } });
});
// Pazar yeri disindan (e-posta, telefon) gelen teklif elle eklenir, ayni tabloda karsilastirilir
r.post('/rfqs/:id/quotes', async (req, res) => {
  const q = await benim(req), b = req.body || {}, ad = must(str(b.supplier_name, 120), 'Tedarikçi adını yazın'), gun = must(int(b.lead_days, 1, 730), 'Teslim süresini gün olarak yazın'), valid = b.valid_until ? must(gunOf(b.valid_until), 'Geçerlilik tarihini seçin') : null; if (!['taslak', 'acik', 'kapandi'].includes(q.status)) throw new Fail('Bu talebe teklif eklenemez', 409);
  const items = await db.q('SELECT * FROM rfq_items WHERE rfq_id = $1', [q.id]), fiyat = items.map((i) => ({ i, unit: b.prices && typeof b.prices === 'object' && b.prices[i.id] ? must(tutar(b.prices[i.id]), 'Birim fiyatları kontrol edin') : null })).filter((x) => x.unit); must(fiyat.length, 'En az bir parçaya fiyat yazın');
  const id = await tx(async (t) => { const k = await t.one('INSERT INTO quotes (rfq_id, supplier_name, supplier_key, lead_days, valid_until, note) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [q.id, ad, firmaAdi(ad), gun, valid, str(b.note, 1000) || null]); for (const x of fiyat) { const y = await t.one('INSERT INTO quote_items (quote_id, rfq_item_id, unit) VALUES ($1,$2,$3) RETURNING id', [k.id, x.i.id, x.unit]); await t.q("INSERT INTO prices (company_id, part_id, kind, supplier_name, supplier_key, qty, unit, unit_try, day, doc, source, quote_item_id) VALUES ($1,$2,'teklif',$3,$4,$5,$6,$6,$7,$8,'talep',$9)", [q.company_id, x.i.part_id, ad, firmaAdi(ad), x.i.qty, x.unit, bugun(), `Talep ${q.id}`, y.id]); } return k.id; }); res.json({ id });
});
r.delete('/rfqs/:id/quotes/:quote', async (req, res) => {
  const q = await benim(req), k = kimlik(req, 'quote'); if (await db.one('SELECT 1 FROM orders WHERE quote_id = $1', [k])) throw new Fail('Siparişe dönüşmüş teklif silinemez', 409);
  await tx(async (t) => { must(await t.one('SELECT id FROM quotes WHERE id = $1 AND rfq_id = $2 AND company_id IS NULL', [k, q.id]), 'Teklif bulunamadı', 404); await t.q('DELETE FROM prices WHERE company_id = $1 AND quote_item_id IN (SELECT id FROM quote_items WHERE quote_id = $2)', [q.company_id, k]); await t.q('DELETE FROM quotes WHERE id = $1', [k]); }); res.json({ ok: true });
});
// Pazarlik: alici birim fiyat veya termin onerir, atolye kabul eder ya da etmez
r.post('/rfqs/:id/quotes/:quote/karsi', async (req, res) => {
  const q = await benim(req), b = req.body || {}, kid = kimlik(req, 'quote'); if (!['acik', 'kapandi'].includes(q.status)) throw new Fail('Bu talep sonuçlanmış', 409);
  const gun = b.lead_days ? must(int(b.lead_days, 1, 730), 'Teslim süresini gün olarak yazın') : null, note = iletisimsiz(str(b.note, 500) || null, (await taninan(q.company_id)).has((await db.one('SELECT company_id FROM quotes WHERE id = $1', [kid]))?.company_id));
  await tx(async (t) => {
    const k = must(await t.one("SELECT * FROM quotes WHERE id = $1 AND rfq_id = $2 AND company_id IS NOT NULL AND status = 'gonderildi' FOR UPDATE", [kid, q.id]), 'Bu teklife karşı teklif verilemez', 409); if (k.karsi?.durum === 'bekliyor') throw new Fail('Önceki karşı teklifiniz yanıt bekliyor', 409); if (k.karsi_say >= 3) throw new Fail('Bir teklife en çok 3 karşı teklif verilebilir', 409);
    const prices = {}; for (const x of await t.q('SELECT rfq_item_id, unit FROM quote_items WHERE quote_id = $1', [k.id])) { const v = b.prices?.[x.rfq_item_id]; if (v === undefined || v === null || v === '') continue; const u = must(tutar(v), 'Birim fiyatı kontrol edin'); if (u >= x.unit) throw new Fail('Önerdiğiniz fiyat, verilen fiyattan düşük olmalı'); if (u < x.unit * 0.5) throw new Fail('Önerdiğiniz fiyat, teklifin yarısından az olamaz'); prices[x.rfq_item_id] = u; }
    if (!Object.keys(prices).length && !(gun && gun < k.lead_days)) throw new Fail('Daha düşük bir fiyat veya daha kısa bir termin yazın'); await t.q('UPDATE quotes SET karsi = $2, karsi_say = karsi_say + 1 WHERE id = $1', [k.id, { durum: 'bekliyor', prices, lead_days: gun && gun !== k.lead_days ? gun : null, note, at: new Date().toISOString() }]);
    await notifyCo(t, k.company_id, 'Alıcı karşı teklif verdi', `${q.title}: önerisini kabul edebilir veya reddedebilirsiniz.`, `/is/${q.id}`);
  }); res.json({ ok: true });
});
// Her parca icin ayri atolye secilebilir; her atolyeye ayri siparis acilir
r.post('/rfqs/:id/siparis', async (req, res) => {
  const b = req.body || {}, sec = b.choices && typeof b.choices === 'object' && !Array.isArray(b.choices) ? b.choices : {}, adetler = b.qtys && typeof b.qtys === 'object' && !Array.isArray(b.qtys) ? b.qtys : {}, co = req.user.co, ad = b.address || {};
  const address = { name: must(str(ad.name, 100), 'Teslim alacak kişiyi yazın'), phone: must(str(ad.phone, 20), 'Telefon yazın'), city: must(str(ad.city, 40), 'İl yazın'), district: must(str(ad.district, 40), 'İlçe yazın'), line: must(str(ad.line, 300), 'Açık adresi yazın') };
  const out = await tx(async (t) => {
    const q = await benim(req, t, 'kilit'); if (!['taslak', 'acik', 'kapandi'].includes(q.status)) throw new Fail('Bu talep sonuçlanmış', 409);
    const items = await t.q('SELECT * FROM rfq_items WHERE rfq_id = $1', [q.id]), g = new Map();
    for (const i of items) { const k = sec[i.id] === undefined || sec[i.id] === null || sec[i.id] === '' ? null : must(int(sec[i.id], 1), 'Teklif seçimi hatalı'); if (!k) continue; if (i.order_id) throw new Fail('Seçilen parçalardan biri zaten sipariş edilmiş', 409); const x = must(await t.one('SELECT unit, kademe FROM quote_items WHERE quote_id = $1 AND rfq_item_id = $2', [k, i.id]), 'Seçilen atölye bu parçaya fiyat vermemiş'), adet = adetler[i.id] ? must(int(adetler[i.id], 1, 1e8), 'Adet seçimi hatalı') : i.qty, unit = adet === i.qty ? x.unit : must(Object.hasOwn(x.kademe || {}, String(adet)) && x.kademe[adet], `Atölye ${adet} adet için fiyat vermemiş`); if (!g.has(k)) g.set(k, []); g.get(k).push({ ...i, qty: adet, unit }); }
    must(g.size, 'Sipariş için en az bir teklif seçin'); const toplam = [...g.values()].flat().reduce((s, i) => s + Math.round(i.unit * i.qty * 100), 0);
    if (co.approve_limit && toplam > co.approve_limit && req.user.co_role !== 'sahip') throw new Fail(`Bu sipariş ${lira(toplam)}. ${lira(co.approve_limit)} üzerini yalnızca firma yöneticisi verebilir.`, 403);
    const orders = []; for (const [k, list] of g) { const quote = must(await t.one("SELECT * FROM quotes WHERE id = $1 AND rfq_id = $2 AND status IN ('gonderildi','kismi') FOR UPDATE", [k, q.id]), 'Seçilen teklif geri çekilmiş', 409); if (quote.valid_until && quote.valid_until < bugun()) throw new Fail(`${quote.supplier_name} teklifinin geçerlilik süresi dolmuş`, 409); orders.push(await siparisAc(t, { rfq: q, quote, items: list, buyer: co, address })); const kalan = await t.one('SELECT 1 FROM quote_items x JOIN rfq_items i ON i.id = x.rfq_item_id WHERE x.quote_id = $1 AND i.order_id IS NULL', [k]); await t.q("UPDATE quotes SET status = $2, karsi = CASE WHEN karsi->>'durum' = 'bekliyor' THEN NULL ELSE karsi END WHERE id = $1", [k, kalan ? 'kismi' : 'kabul']); }
    if (b.bitir === true || !(await t.one('SELECT 1 FROM rfq_items WHERE rfq_id = $1 AND order_id IS NULL', [q.id]))) { await t.q("UPDATE rfqs SET status = 'sonuclandi' WHERE id = $1", [q.id]); await t.q("UPDATE quotes SET status = 'kabul' WHERE rfq_id = $1 AND status = 'kismi'", [q.id]); for (const x of await t.q("UPDATE quotes SET status = 'red' WHERE rfq_id = $1 AND status = 'gonderildi' RETURNING company_id", [q.id])) if (x.company_id) await notifyCo(t, x.company_id, 'Talep sonuçlandı', `${q.title}: bu kez başka bir teklif seçildi.`, `/is/${q.id}`); }
    return orders;
  });
  res.json({ orders: out.map((o) => ({ id: o.id, no: o.no, odeme: o.provider === 'secilmedi' })) });
});
export default r;
