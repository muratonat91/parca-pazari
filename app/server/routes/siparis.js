// Siparisler: iki tarafin da gordugu surec, belge, sorun bildirimi, odeme, degerlendirme
import { Router, urlencoded } from 'express';
import { db, tx } from '../db.js';
import { Fail, firma, int, ip, kimlik, limit, must, str, tutar } from '../lib.js';
import { mod } from '../settings.js';
import { notifyCo, siteUrl } from '../messaging.js';
import { createSubMerchant, startPayment } from '../iyzico.js';
import { indirimYap, iptalEt, olay, odendi, sor, tamamla, yontemler } from '../isler.js';
import { PARCA, parcaGor, parcaIs } from '../parca.js';
import { ad, taninan, takma, gizliMi } from '../gizli.js';
import { dosyaKaydet } from './parca.js';

const r = Router();
// iyzico tarayiciyi buraya gonderir. Gelen bilgiye guvenilmez, sonuc iyzico'ya sorulur.
r.all('/odeme/donus', urlencoded({ extended: false }), async (req, res) => { const token = str(req.body?.token || req.query?.token, 200), o = token && await db.one('SELECT * FROM orders WHERE pay_token = $1', [token]); if (o) await sor(o).catch((e) => console.error('odeme donus', o.no, e.message)); res.redirect(303, `../../#/${o ? `siparis/${o.id}` : 'siparisler'}`); });
r.use('/orders', firma);
const al = async (req, t = db, kilit = '') => { const o = must(await t.one(`SELECT * FROM orders WHERE id = $1 AND (buyer_id = $2 OR supplier_id = $2)${kilit ? ' FOR UPDATE' : ''}`, [kimlik(req), req.user.company_id]), 'Sipariş bulunamadı', 404); return { o, taraf: o.buyer_id === req.user.company_id ? 'alici' : 'atolye' }; };
const karsi = (o, taraf) => (taraf === 'alici' ? o.supplier_id : o.buyer_id);
r.get('/orders', async (req, res) => { const bil = await taninan(req.user.company_id), l = await db.q("SELECT o.id, o.no, o.buyer_id, o.status, o.total, o.subtotal, o.due, o.created_at, o.buyer_id = $1 alici, CASE WHEN o.buyer_id = $1 THEN o.supplier_name ELSE b.name END karsi, (SELECT string_agg(COALESCE(NULLIF(p.name, ''), p.code), ', ' ORDER BY i.id) FROM order_items i JOIN parts p ON p.id = i.part_id WHERE i.order_id = o.id) icerik FROM orders o JOIN companies b ON b.id = o.buyer_id WHERE o.buyer_id = $1 OR o.supplier_id = $1 ORDER BY o.id DESC LIMIT 500", [req.user.company_id]); res.json(l.map(({ buyer_id, ...o }) => ({ ...o, karsi: o.alici ? o.karsi : ad(bil, buyer_id, o.karsi, 'alici') }))); });
r.get('/orders/:id', async (req, res) => {
  let { o, taraf } = await al(req); if (taraf === 'alici') o = await sor(o).catch(() => o);
  const [items, events, files, b, s, yorum, pf] = await Promise.all([db.q(`SELECT i.id item_id, i.qty, i.unit, i.total, i.rev irev, i.spec ispec, x.* FROM order_items i JOIN (${PARCA}) x ON x.id = i.part_id WHERE i.order_id = $1 ORDER BY i.id`, [o.id]), db.q('SELECT text, by_side, created_at FROM order_events WHERE order_id = $1 ORDER BY id', [o.id]), db.q("SELECT id, name, size, etiket, company_id = $2 benim, created_at FROM files WHERE order_id = $1 ORDER BY id", [o.id, req.user.company_id]), db.one('SELECT name, legal_name, tax_office, tax_no, phone, email FROM companies WHERE id = $1', [o.buyer_id]), o.supplier_id ? db.one('SELECT name, city, phone, email FROM companies WHERE id = $1', [o.supplier_id]) : null, db.one('SELECT quality, delivery, contact, text FROM reviews WHERE order_id = $1', [o.id]), db.q("SELECT f.id, f.part_id, f.name, f.size FROM files f JOIN order_items i ON i.part_id = f.part_id AND i.rev = f.rev WHERE i.order_id = $1 AND f.kind IN ('model','cizim') ORDER BY f.id", [o.id])]);
  const { pay_token, payment_id, pay_ref, commission, payout_at, ...g } = o, h = mod('havale'), gz = gizliMi() && o.supplier_id && !(await taninan(req.user.company_id)).has(karsi(o, taraf)), sorunlar = await db.q('SELECT * FROM disputes WHERE order_id = $1 ORDER BY id DESC', [o.id]);
  if (gz && taraf === 'atolye') g.address = { city: o.address.city };
  res.json({ ...g, taraf, dis: !o.supplier_id, items: items.map((i) => ({ item_id: i.item_id, qty: i.qty, unit: i.unit, total: i.total, rev: i.irev, ...parcaIs(i.ispec || i.spec), sorular: undefined, part: parcaGor({ ...i, spec: i.ispec || i.spec }), files: pf.filter((f) => f.part_id === i.id) })), events, files, gizli: gz, alici: gz && taraf === 'atolye' ? { name: takma(o.buyer_id, 'alici') } : b, atolye: gz && taraf === 'alici' ? { name: o.supplier_name, city: s?.city } : s || { name: o.supplier_name }, sorunlar, eksik_belge: eksikBelge(o, files), yorum, yontemler: taraf === 'alici' && o.status === 'odeme' ? yontemler() : [], havale: taraf === 'alici' && o.provider === 'havale' && o.status === 'odeme' ? { iban: h.iban, alici: h.alici, banka: h.banka } : null, ...(taraf === 'atolye' ? { commission, payout_at, net: o.total - o.indirim - commission } : {}) });
});
const eksikBelge = (o, files) => [...(o.kalite?.numune && o.numune !== 'onay' ? ['numune'] : []), ...['olcum', 'sertifika'].filter((k) => o.kalite?.[k] && !files.some((f) => f.etiket === k))];
const BELGE = { numune: 'numune onayı', olcum: 'ölçüm raporu', sertifika: 'malzeme sertifikası' };
const base = (req) => siteUrl() || must(URL.canParse(str(req.body?.base, 300)) && new URL(str(req.body.base, 300)).host === req.get('host') && /^https?:/.test(str(req.body.base, 300)) ? str(req.body.base, 300) : '', 'Ödeme dönüş adresi belirlenemedi; yönetimden site adresini girin', 503);
r.post('/orders/:id/ode', async (req, res) => {
  limit(`ode:${req.user.id}`, 20, 60); const { o, taraf } = await al(req), p = str(req.body?.provider, 20); if (taraf !== 'alici' || o.status !== 'odeme') throw new Fail('Bu sipariş ödeme beklemiyor', 409); if (!yontemler().includes(p)) throw new Fail('Ödeme yöntemini seçin');
  if (p === 'havale') { await db.q("UPDATE orders SET provider = 'havale' WHERE id = $1 AND status = 'odeme'", [o.id]); return res.json({ next: 'havale' }); }
  const s = await sor(o); if (s.status !== 'odeme') return res.json({ next: 'tamam' }); // onceki odeme sonuclanmis olabilir
  let co = await db.one('SELECT * FROM companies WHERE id = $1', [o.supplier_id]);
  if (mod('iyzico').pazaryeri === true && !co.submerchant_key) { for (const [k, ad] of [['tax_no', 'vergi no'], ['iban', 'IBAN'], ['address', 'adres'], ['phone', 'telefon'], ['email', 'e-posta']]) if (!co[k]) throw new Fail(`Atölyenin ödeme bilgisi eksik (${ad}). Atölyeye haber verildi.`, 409); const key = await createSubMerchant(co); await db.q('UPDATE companies SET submerchant_key = $2 WHERE id = $1', [co.id, key]); co = { ...co, submerchant_key: key }; }
  const mp = mod('iyzico').pazaryeri === true, a = o.address, x = await startPayment({ order: { no: o.no, total: o.total, address: { ...a, phone: a.phone.replace(/\D/g, '').slice(-10) } }, items: [{ id: o.id, title: `Sipariş ${o.no}`, category: 'Talaşlı imalat', charged: o.total, gateway_amount: mp ? o.total - o.commission : 0, submerchant_key: co.submerchant_key }], user: req.user, callbackUrl: `${base(req)}api/odeme/donus`, clientIp: ip(req) });
  await db.q("UPDATE orders SET provider = 'iyzico', pay_token = $2 WHERE id = $1 AND status = 'odeme'", [o.id, x.token]); res.json({ next: 'git', url: x.url });
});
const KARGO = { yurtici: ['Yurtiçi Kargo', 'https://www.yurticikargo.com/tr/online-servisler/gonderi-sorgula?code='], aras: ['Aras Kargo', 'https://kargotakip.araskargo.com.tr/mainpage.aspx?code='], mng: ['DHL eCommerce (MNG)', 'https://www.dhlecommerce.com.tr/gonderitakip?gonderino='], ptt: ['PTT Kargo', 'https://gonderitakip.ptt.gov.tr/Track/Verify?q='], surat: ['Sürat Kargo', 'https://www.suratkargo.com.tr/KargoTakip/?kargotakipno='], ups: ['UPS', 'https://www.ups.com/track?loc=tr_TR&tracknum='], ambar: ['Ambar / nakliye', ''], elden: ['Elden teslim', ''] };
export const kargolar = Object.fromEntries(Object.entries(KARGO).map(([k, v]) => [k, { ad: v[0], link: v[1] }]));
r.post('/orders/:id/durum', async (req, res) => {
  const b = req.body || {}, yeni = str(b.status, 20); let is = '';
  await tx(async (t) => {
    const { o, taraf } = await al(req, t, 'kilit'), yapan = taraf === 'atolye' || !o.supplier_id, gec = (from, to, text) => { if (!from.includes(o.status)) throw new Fail('Siparişin şu anki durumunda bu yapılamaz', 409); is = text; return t.q('UPDATE orders SET status = $2 WHERE id = $1', [o.id, to]); };
    const eksik = ['kalite', 'kargoda'].includes(yeni) ? eksikBelge(o, await t.q('SELECT etiket FROM files WHERE order_id = $1', [o.id])).filter((k) => yeni === 'kargoda' || k === 'numune') : []; if (eksik.length && yapan) throw new Fail(`Önce şunlar gerekiyor: ${eksik.map((k) => BELGE[k]).join(', ')}`, 409);
    if (yeni === 'kalite' && yapan) await gec(['uretim'], 'kalite', 'Üretim bitti, kalite kontrolde');
    else if (yeni === 'kargoda' && yapan) { const c = must(Object.hasOwn(KARGO, str(b.carrier, 20)) && str(b.carrier, 20), 'Kargo firmasını seçin'), no = str(b.tracking_no, 60); if (KARGO[c][1] && !/^[\w-]{5,40}$/.test(no)) throw new Fail('Takip numarasını yazın'); await gec(['uretim', 'kalite'], 'kargoda', `${KARGO[c][0]} ile gönderildi${no ? ` (${no})` : ''}`); await t.q('UPDATE orders SET carrier = $2, tracking_no = $3, shipped_at = now() WHERE id = $1', [o.id, c, no || null]); }
    else if (yeni === 'teslim' && taraf === 'alici') { await gec(['kargoda'], 'teslim', 'Teslim alındı'); await t.q('UPDATE orders SET delivered_at = now() WHERE id = $1', [o.id]); }
    else if (yeni === 'numune' && yapan) { if (!o.kalite?.numune || ['gonderildi', 'onay'].includes(o.numune)) throw new Fail('Bu siparişte numune adımı beklenmiyor', 409); await gec(['uretim'], 'uretim', 'Numune onaya sunuldu'); await t.q("UPDATE orders SET numune = 'gonderildi' WHERE id = $1", [o.id]); }
    else if (['numune_onay', 'numune_red'].includes(yeni) && taraf === 'alici') { if (o.numune !== 'gonderildi') throw new Fail('Onay bekleyen numune yok', 409); const n = yeni === 'numune_red' ? must(str(b.text, 500), 'Numunede neyin düzelmesi gerektiğini yazın') : ''; await gec(['uretim'], 'uretim', yeni === 'numune_onay' ? 'Numune onaylandı' : `Numune reddedildi: ${n}`); await t.q('UPDATE orders SET numune = $2 WHERE id = $1', [o.id, yeni === 'numune_onay' ? 'onay' : 'red']); }
    else if (yeni !== 'tamam' || taraf !== 'alici') throw new Fail('Bu işlem için yetkiniz yok', 403);
    if (is) { await olay(t, o.id, is, taraf); if (karsi(o, taraf)) await notifyCo(t, karsi(o, taraf), `Sipariş ${o.no}`, is, `/siparis/${o.id}`); }
  });
  if (yeni === 'tamam') await tamamla(kimlik(req), 'alici'); res.json({ ok: true });
});
r.post('/orders/:id/iptal', async (req, res) => { const { o, taraf } = await al(req); if (taraf !== 'alici' || !(o.status === 'odeme' || (!o.supplier_id && ['uretim', 'kalite', 'sorun'].includes(o.status)))) throw new Fail('Üretime giren sipariş buradan iptal edilemez. "Sorun bildir" ile site yönetimine iletin.', 409); const s = await sor(o); if (s.status !== o.status) throw new Fail('Ödeme az önce tamamlandı, sayfayı yenileyin', 409); await iptalEt(o.id, str(req.body?.reason, 200) || 'Alıcı vazgeçti', 'alici'); res.json({ ok: true }); });
r.post('/orders/:id/dosya', async (req, res) => { limit(`belge:${req.user.company_id}`, 60, 60); const { o, taraf } = await al(req); if ((await db.one('SELECT COUNT(*) n FROM files WHERE order_id = $1', [o.id])).n >= 30) throw new Fail('Siparişe en çok 30 belge eklenebilir'); const et = ['numune', 'olcum', 'sertifika', 'sorun'].includes(req.body?.etiket) ? req.body.etiket : null; const id = await dosyaKaydet({ ...(req.body || {}), kind: 'olcum' }, { companyId: req.user.company_id, orderId: o.id, izin: ['olcum'], demo: req.user.co.demo_group }); if (et) await db.q('UPDATE files SET etiket = $2 WHERE id = $1', [id, et]); await olay(db, o.id, `Belge eklendi: ${str(req.body?.name, 100)}`, taraf); res.json({ id }); });
r.post('/orders/:id/yorum', async (req, res) => { const { o, taraf } = await al(req), b = req.body || {}, p = (v) => must(int(v, 1, 5), 'Her başlığa 1 ile 5 arasında puan verin'); if (taraf !== 'alici' || o.status !== 'tamam' || !o.supplier_id) throw new Fail('Yalnızca tamamlanan sipariş değerlendirilir', 409); await db.q('INSERT INTO reviews (order_id, supplier_id, quality, delivery, contact, text) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (order_id) DO UPDATE SET quality = $3, delivery = $4, contact = $5, text = $6', [o.id, o.supplier_id, p(b.quality), p(b.delivery), p(b.contact), str(b.text, 1000) || null]); res.json({ ok: true }); });
// Anlasmazlik: alici istegini yazar, atolye kabul eder veya oneri verir, anlasilmazsa site yonetimi karar verir
const NEDEN = { olcu: 'Ölçü tutmuyor', yuzey: 'Yüzey veya kaplama hatalı', adet: 'Eksik adet', hasar: 'Hasarlı geldi', malzeme: 'Yanlış malzeme', gecikme: 'Gecikti', diger: 'Diğer' }, ISTEK = { yeniden: 'yeniden üretim', indirim: 'indirim', iade: 'iptal ve iade', hakem: 'site yönetiminin karar vermesi' };
export { NEDEN as sorunNeden };
const yonetim = async (t, req, o, metin) => { if (!req.user.co.demo_group) for (const a of await t.q("SELECT id FROM users WHERE role = 'admin'")) await t.q('INSERT INTO notifications (user_id, title, body, link) VALUES ($1,$2,$3,$4)', [a.id, 'Anlaşmazlık karar bekliyor', `${o.no}: ${metin}`.slice(0, 500), '/yonetim/siparisler']); };
const kurus = (v, o) => { const n = Math.round(must(tutar(v), 'İndirim tutarını yazın') * 100); if (n >= o.total) throw new Fail('İndirim, sipariş tutarından küçük olmalı'); return n; };
r.post('/orders/:id/sorun', async (req, res) => {
  const b = req.body || {}, neden = must(Object.hasOwn(NEDEN, str(b.neden, 20)) && str(b.neden, 20), 'Sorunun türünü seçin'), metin = must(str(b.text, 1500), 'Sorunu kısaca yazın');
  await tx(async (t) => {
    const { o, taraf } = await al(req, t, 'kilit'); if (!['uretim', 'kalite', 'kargoda', 'teslim'].includes(o.status)) throw new Fail('Siparişin şu anki durumunda sorun bildirilemez', 409); const istek = taraf === 'atolye' || !o.supplier_id ? 'hakem' : must(Object.hasOwn(ISTEK, str(b.istek, 20)) && str(b.istek, 20), 'Ne istediğinizi seçin'), tut = istek === 'indirim' ? kurus(b.tutar, o) : null;
    await t.q('INSERT INTO disputes (order_id, acan, onceki, neden, istek, tutar, metin, durum) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [o.id, taraf, o.status, neden, istek, tut, metin, istek === 'hakem' && o.supplier_id ? 'hakem' : 'acik']); await t.q("UPDATE orders SET status = 'sorun', problem = $2 WHERE id = $1", [o.id, `${NEDEN[neden]}: ${metin}`]);
    const m = `Sorun bildirildi (${NEDEN[neden]}), istenen: ${ISTEK[istek]}`; await olay(t, o.id, m, taraf); if (karsi(o, taraf)) await notifyCo(t, karsi(o, taraf), `Sipariş ${o.no}: sorun bildirildi`, m, `/siparis/${o.id}`); if (istek === 'hakem') await yonetim(t, req, o, metin);
  }); res.json({ ok: true });
});
r.post('/orders/:id/sorun/yanit', async (req, res) => {
  const b = req.body || {}, k = str(b.karar, 20); let son = null;
  await tx(async (t) => {
    const { o, taraf } = await al(req, t, 'kilit'), d = must(await t.one("SELECT * FROM disputes WHERE order_id = $1 AND durum IN ('acik','oneri') FOR UPDATE", [o.id]), 'Yanıt bekleyen sorun yok', 409), haber = async (m) => { await olay(t, o.id, m, taraf); await notifyCo(t, karsi(o, taraf), `Sipariş ${o.no}`, m, `/siparis/${o.id}`); };
    const yeniden = async () => { await t.q("UPDATE orders SET status = 'uretim', shipped_at = NULL, delivered_at = NULL WHERE id = $1", [o.id]); await t.q("UPDATE disputes SET durum = 'kapandi', sonuc = 'Yeniden üretim', closed_at = now() WHERE id = $1", [d.id]); };
    if (k === 'hakem') { await t.q("UPDATE disputes SET durum = 'hakem', yanit = COALESCE(yanit, $2) WHERE id = $1", [d.id, str(b.text, 1500) || null]); await haber('Karar için site yönetimine iletildi'); return yonetim(t, req, o, d.metin); }
    if (taraf === 'atolye' && d.durum === 'acik') {
      const metin = str(b.text, 1500) || null; if (k === 'kabul') { if (d.istek === 'yeniden') { await yeniden(); return haber('Atölye yeniden üretmeyi kabul etti'); } son = { d, istek: d.istek, tutar: d.tutar }; return haber(`Atölye ${ISTEK[d.istek]} isteğini kabul etti`); }
      if (k === 'oneri') { const on = must(['yeniden', 'indirim'].includes(b.oneri) && b.oneri, 'Önerinizi seçin'); await t.q("UPDATE disputes SET durum = 'oneri', yanit = $2, oneri = $3, oneri_tutar = $4 WHERE id = $1", [d.id, must(metin, 'Kısa bir açıklama yazın'), on, on === 'indirim' ? kurus(b.tutar, o) : null]); return haber(`Atölye başka bir çözüm önerdi: ${ISTEK[on]}`); }
    }
    if (taraf === 'alici' && d.durum === 'oneri' && k === 'kabul') { if (d.oneri === 'yeniden') { await yeniden(); return haber('Alıcı yeniden üretim önerisini kabul etti'); } son = { d, istek: 'indirim', tutar: d.oneri_tutar }; return haber('Alıcı indirim önerisini kabul etti'); }
    if (taraf === 'alici' && k === 'vazgec') { await t.q("UPDATE disputes SET durum = 'kapandi', sonuc = 'Alıcı vazgeçti', closed_at = now() WHERE id = $1", [d.id]); await t.q('UPDATE orders SET status = $2, problem = NULL WHERE id = $1', [o.id, d.onceki]); return haber('Alıcı sorunu geri aldı'); }
    throw new Fail('Bu işlem için yetkiniz yok', 403);
  });
  if (son) await cozum(kimlik(req), son.d, son.istek, son.tutar); res.json({ ok: true });
});
/** Para gerektiren cozumler: indirimde siparis tamamlanir, iadede iptal edilir */
export async function cozum(orderId, d, istek, tut, by = 'sistem') { if (istek === 'indirim') { await indirimYap(orderId, tut); await db.q("UPDATE disputes SET durum = 'kapandi', sonuc = 'İndirim yapıldı', closed_at = now() WHERE id = $1", [d.id]); await tamamla(orderId, by === 'sistem' ? 'alici' : by); } else await iptalEt(orderId, 'Anlaşmayla iptal ve iade', by); }
export { odendi };
export default r;
