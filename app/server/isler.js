// Siparis yasam dongusu ve odeme
import crypto from 'node:crypto';
import { db, tx } from './db.js';
import { Fail, bugun, must } from './lib.js';
import { mod, oranlar } from './settings.js';
import { notifyCo } from './messaging.js';
import { approve, checkPayment, refund } from './iyzico.js';
import { firmaAdi } from './core/fiyat.js';
import { adiAc } from './gizli.js';

export const DURUM = { odeme: 'Ödeme bekleniyor', uretim: 'Üretimde', kalite: 'Kalite kontrolde', kargoda: 'Kargoda', teslim: 'Teslim edildi', tamam: 'Tamamlandı', sorun: 'Sorun bildirildi', iptal: 'İptal edildi' };
export const yontemler = () => [...(mod('iyzico').on ? ['iyzico'] : []), ...(mod('havale').on && mod('havale').iban ? ['havale'] : [])];
export const olay = (t, orderId, text, by) => t.q('INSERT INTO order_events (order_id, text, by_side) VALUES ($1,$2,$3)', [orderId, text, by]);
const siparisNo = () => `S${bugun().slice(2).replaceAll('-', '')}-${crypto.randomInt(100000, 1000000)}`;

/** Siparis uretime girince alim kaydi fiyat hafizasina yazilir */
export async function uretimeAl(t, o) {
  await t.q("UPDATE orders SET status = 'uretim' WHERE id = $1", [o.id]);
  if (o.supplier_id) { const isim = (await t.one('SELECT name FROM companies WHERE id = $1', [o.supplier_id])).name; if (isim !== o.supplier_name) { await adiAc(t, o.buyer_id, o.supplier_id, isim, firmaAdi(isim)); o.supplier_name = isim; } }
  await t.q(`INSERT INTO prices (company_id, part_id, kind, supplier_name, supplier_key, supplier_company_id, qty, unit, unit_try, day, doc, source, quote_id)
    SELECT $2, i.part_id, 'alim', $3, $4, $5, i.qty, i.unit, i.unit, $6, $7, 'pazar', (SELECT z.id FROM prices z JOIN quote_items qi ON qi.id = z.quote_item_id JOIN rfq_items ri ON ri.id = qi.rfq_item_id WHERE qi.quote_id = $8 AND z.part_id = i.part_id AND ri.qty = i.qty ORDER BY z.id DESC LIMIT 1) FROM order_items i WHERE i.order_id = $1`, [o.id, o.buyer_id, o.supplier_name, firmaAdi(o.supplier_name), o.supplier_id, bugun(), o.no, o.quote_id]);
}
export async function siparisAc(t, { rfq, quote, items, buyer, address }) {
  const { komisyon, kdv } = oranlar(), sub = items.reduce((s, i) => s + Math.round(i.unit * i.qty * 100), 0), vat = Math.round((sub * kdv) / 100), odemeli = !!quote.company_id && !buyer.demo_group && yontemler().length > 0;
  const due = new Date(Date.now() + quote.lead_days * 864e5).toISOString().slice(0, 10), kom = odemeli ? Math.round(sub * (komisyon / 100) * (1 + kdv / 100)) : 0;
  const o = await t.one('INSERT INTO orders (no, rfq_id, quote_id, buyer_id, supplier_id, supplier_name, status, subtotal, vat, total, commission, provider, address, due, kalite) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *', [siparisNo(), rfq.id, quote.id, buyer.id, quote.company_id, quote.supplier_name, 'odeme', sub, vat, sub + vat, kom, odemeli ? 'secilmedi' : 'dogrudan', address, due, quote.company_id ? rfq.kalite || {} : {}]);
  for (const i of items) { await t.q('INSERT INTO order_items (order_id, part_id, qty, unit, total, rev, spec) SELECT $1, p.id, $3, $4, $5, p.rev, p.spec FROM parts p WHERE p.id = $2', [o.id, i.part_id, i.qty, i.unit, Math.round(i.unit * i.qty * 100)]); await t.q('UPDATE rfq_items SET order_id = $2 WHERE id = $1', [i.id, o.id]); }
  await olay(t, o.id, 'Sipariş oluşturuldu', 'alici'); if (!odemeli) await uretimeAl(t, o);
  if (quote.company_id) await notifyCo(t, quote.company_id, odemeli ? 'Teklifiniz kabul edildi' : 'Yeni siparişiniz var', `${rfq.title}: ${o.no}.${odemeli ? ' Alıcı ödemeyi yapınca üretime başlayabilirsiniz.' : ' Üretime başlayabilirsiniz.'}`, `/siparis/${o.id}`);
  return o;
}
export async function odendi(orderId, { paymentId = null, ref = null, test = false } = {}) {
  return tx(async (t) => {
    const o = await t.one("SELECT * FROM orders WHERE id = $1 AND status = 'odeme' FOR UPDATE", [orderId]); if (!o) return false;
    await t.q('UPDATE orders SET paid_at = now(), payment_id = $2, pay_ref = $3, test_mode = $4 WHERE id = $1', [o.id, paymentId, ref, test]); await uretimeAl(t, o); await olay(t, o.id, 'Ödeme alındı, üretim başladı', 'sistem');
    if (o.supplier_id) await notifyCo(t, o.supplier_id, 'Ödeme alındı, üretime başlayın', `${o.no} numaralı siparişin ödemesi tamamlandı.`, `/siparis/${o.id}`); await notifyCo(t, o.buyer_id, 'Ödemeniz alındı', `${o.no} üretime girdi.`, `/siparis/${o.id}`); return true;
  });
}
/** Sonuc tarayicidan degil iyzico'dan sorulur. */
export async function sor(o) {
  if (o.status !== 'odeme' || o.provider !== 'iyzico' || !o.pay_token) return o;
  const s = await checkPayment(o); if (s.state === 'paid') await odendi(o.id, { paymentId: s.paymentId, ref: s.items[0]?.ref, test: /sandbox/.test(mod('iyzico').url) }); else if (s.state === 'failed') await db.q("UPDATE orders SET pay_token = NULL, provider = 'secilmedi' WHERE id = $1 AND status = 'odeme'", [o.id]);
  return { ...(await db.one('SELECT * FROM orders WHERE id = $1', [o.id])), odeme_hata: s.state === 'failed' ? s.error || 'Ödeme reddedildi' : undefined };
}
export async function tamamla(orderId, by) {
  const o = await tx(async (t) => {
    const o = must(await t.one("UPDATE orders SET status = 'tamam', done_at = now(), delivered_at = COALESCE(delivered_at, now()) WHERE id = $1 AND status IN ('teslim','sorun','kargoda','uretim','kalite') RETURNING *", [orderId]), 'Bu sipariş tamamlanamaz', 409); await t.q("UPDATE disputes SET durum = 'kapandi', sonuc = COALESCE(sonuc, 'Sipariş tamamlandı sayıldı'), closed_at = now() WHERE order_id = $1 AND durum <> 'kapandi'", [o.id]);
    await olay(t, o.id, by === 'sistem' ? 'Teslimden 7 gün sonra kendiliğinden tamamlandı' : 'Sipariş tamamlandı', by); if (o.supplier_id) await notifyCo(t, o.supplier_id, 'Sipariş tamamlandı', `${o.no} onaylandı.`, `/siparis/${o.id}`); return o;
  });
  if (o.provider === 'iyzico' && o.pay_ref && mod('iyzico').pazaryeri === true) await approve(o.pay_ref).then(() => db.q('UPDATE orders SET payout_at = now() WHERE id = $1', [o.id])).catch((e) => console.error('iyzico onay', o.no, e.message));
  return o;
}
/** Anlasilan indirim: komisyon ve hakedis yeni tutara gore duser; iyzico odemesinde fark aliciya iade edilir */
export async function indirimYap(orderId, tutar) {
  const o = must(await db.one("SELECT * FROM orders WHERE id = $1 AND status NOT IN ('iptal','odeme')", [orderId]), 'Sipariş bulunamadı', 409); if (o.indirim > 0) throw new Fail('Bu siparişte daha önce indirim yapılmış', 409); if (!(tutar > 0 && tutar < o.total)) throw new Fail('İndirim, sipariş tutarından küçük olmalı');
  let iade = false; if (o.paid_at && o.provider === 'iyzico') { await refund(must(o.pay_ref, 'iyzico ödeme kaydı eksik, iadeyi iyzico panelinden yapın'), tutar, o.no); iade = true; }
  await db.q('UPDATE orders SET indirim = $2::bigint, indirim_iade = $3, commission = round(commission * (1 - $2::bigint::numeric / total)) WHERE id = $1', [o.id, tutar, iade]); return { iade };
}
export async function iptalEt(orderId, neden, by) {
  const o = must(await db.one("SELECT * FROM orders WHERE id = $1 AND status NOT IN ('tamam','iptal')", [orderId]), 'Bu sipariş iptal edilemez', 409);
  let iade = false; if (o.paid_at && o.provider === 'iyzico' && !o.refunded_at) { await refund(must(o.pay_ref, 'iyzico ödeme kaydı eksik, iadeyi iyzico panelinden yapın'), o.total - (o.indirim_iade ? o.indirim : 0), o.no); await db.q('UPDATE orders SET refunded_at = now() WHERE id = $1', [o.id]); iade = true; }
  await tx(async (t) => {
    const x = await t.one("UPDATE orders SET status = 'iptal', problem = $2 WHERE id = $1 AND status NOT IN ('tamam','iptal') RETURNING id", [o.id, neden]); if (!x) throw new Fail('Bu sipariş iptal edilemez', 409);
    await t.q("DELETE FROM prices WHERE company_id = $1 AND doc = $2 AND kind = 'alim' AND source = 'pazar'", [o.buyer_id, o.no]); // gerceklesmeyen alim gecmiste kalmaz
    await t.q('UPDATE rfq_items SET order_id = NULL WHERE order_id = $1', [o.id]); await t.q("UPDATE rfqs SET status = 'kapandi' WHERE id = $1 AND status = 'sonuclandi'", [o.rfq_id]); await t.q("UPDATE quotes SET status = 'gonderildi' WHERE rfq_id = $1 AND status IN ('kabul','kismi','red')", [o.rfq_id]);
    await olay(t, o.id, `Sipariş iptal edildi${neden ? `: ${neden}` : ''}`, by); for (const c of [o.buyer_id, o.supplier_id]) if (c) await notifyCo(t, c, 'Sipariş iptal edildi', `${o.no}${neden ? `: ${neden}` : ''}`, `/siparis/${o.id}`);
  });
  await db.q("UPDATE disputes SET durum = 'kapandi', sonuc = 'Sipariş iptal edildi', closed_at = now() WHERE order_id = $1 AND durum <> 'kapandi'", [o.id]); return { iade, elle_iade: !!o.paid_at && !iade };
}
// ---- Zamanlanmis isler
export async function gunluk() {
  for (const q of await db.q("UPDATE rfqs SET status = 'kapandi' WHERE status = 'acik' AND deadline < $1 RETURNING *", [bugun()])) await notifyCo(db, q.company_id, 'Teklif süresi doldu', `${q.title}: gelen teklifleri karşılaştırıp siparişi verebilirsiniz.`, `/talep/${q.id}`);
  for (const o of await db.q("SELECT id FROM orders WHERE status = 'teslim' AND delivered_at < now() - interval '7 days' LIMIT 50")) await tamamla(o.id, 'sistem').catch((e) => console.error('tamamla', o.id, e.message));
  const gecikme = await db.q("SELECT o.* FROM orders o WHERE status IN ('uretim','kalite') AND due = $1 AND NOT EXISTS (SELECT 1 FROM order_events e WHERE e.order_id = o.id AND e.text = 'Termin günü geldi')", [bugun()]);
  for (const o of gecikme) { await olay(db, o.id, 'Termin günü geldi', 'sistem'); if (o.supplier_id) await notifyCo(db, o.supplier_id, 'Bugün termin günü', `${o.no} bugün kargoya verilmeli.`, `/siparis/${o.id}`); }
}
export async function odemeSor() { for (const o of await db.q("SELECT * FROM orders WHERE status = 'odeme' AND provider = 'iyzico' AND pay_token IS NOT NULL AND created_at > now() - interval '3 days' LIMIT 20")) await sor(o).catch((e) => console.error('odeme', o.no, e.message)); }
export async function temizle() {
  const g = (await db.q("SELECT DISTINCT demo_group FROM companies WHERE demo_group IS NOT NULL AND created_at < now() - interval '24 hours'")).map((x) => x.demo_group);
  for (const x of g) await ornekSil(x);
  await db.q('DELETE FROM sessions WHERE expires_at < now()'); await db.q('DELETE FROM tokens WHERE expires_at < now()'); await db.q('DELETE FROM invites WHERE expires_at < now()'); await db.q("DELETE FROM outbox WHERE created_at < now() - interval '60 days'"); await db.q("DELETE FROM logins WHERE created_at < now() - interval '180 days'");
}
export const ornekSil = (g) => tx(async (t) => { const ids = (await t.q('SELECT id FROM companies WHERE demo_group = $1', [g])).map((x) => x.id); if (!ids.length) return; await t.q('DELETE FROM orders WHERE buyer_id = ANY($1)', [ids]); await t.q('DELETE FROM rfqs WHERE company_id = ANY($1)', [ids]); await t.q('DELETE FROM companies WHERE id = ANY($1)', [ids]); });
