// Alici ile atolye arasindaki gorunurluk kurallari tek yerde: kim hangi talebi ve dosyayi gorebilir
import { db } from './db.js';
import { Fail, bugun, must } from './lib.js';
import { feature } from './settings.js';
import { atolyeUyumu } from './core/uyum.js';
import { ad, taninan } from './gizli.js';
export const SERTIFIKALAR = ['ISO 9001', 'ISO 14001', 'AS 9100', 'IATF 16949', 'ISO 13485', 'EN 1090', 'ISO 3834'];
// $1: atolye firma no, $2: ornek grup (gercek firmada null)
export const GORUR = "q.company_id <> $1 AND b.demo_group IS NOT DISTINCT FROM $2::uuid AND ((q.visibility = 'pazar') OR EXISTS (SELECT 1 FROM rfq_invites v WHERE v.rfq_id = q.id AND v.company_id = $1))";
export const makineler = (id) => db.q('SELECT * FROM machines WHERE company_id = $1 ORDER BY id', [id]);
export const onayli = (co) => { if (co.supplier !== 'onayli') throw new Fail(co.supplier === 'bekliyor' ? 'Atölyeniz onay bekliyor. Onaylanınca iş panosu açılır.' : co.supplier === 'red' ? `Atölye başvurunuz onaylanmadı${co.supplier_note ? `: ${co.supplier_note}` : ''}` : 'Atölye hesabınız askıda', 403); };
/** Atolyenin talebi gorme hakki. Kapanan talebi yalnizca teklif vermis olan gorur. */
export async function talepAl(id, co) {
  onayli(co); const q = must(await db.one(`SELECT q.*, b.city buyer_city, b.name buyer_name FROM rfqs q JOIN companies b ON b.id = q.company_id WHERE q.id = $3 AND q.status <> 'taslak' AND ${GORUR}`, [co.id, co.demo_group, id]), 'İş bulunamadı', 404);
  const teklif = await db.one('SELECT * FROM quotes WHERE rfq_id = $1 AND company_id = $2', [id, co.id]);
  const acik = q.status === 'acik' && q.deadline >= bugun() && (feature('pazar') || q.visibility !== 'pazar'); if (!acik && !teklif) throw new Fail('Bu iş teklife kapandı', 404);
  const nda = !q.nda || !!(await db.one('SELECT 1 FROM ndas WHERE rfq_id = $1 AND company_id = $2', [id, co.id]));
  return { q, teklif, acik, nda };
}
export async function dosyaGorur(f, user) {
  const co = user.co; if (user.role === 'admin') return true; if (!co) return false; if (f.company_id === co.id) return true;
  if (f.order_id) return !!(await db.one('SELECT 1 FROM orders WHERE id = $1 AND (buyer_id = $2 OR supplier_id = $2)', [f.order_id, co.id]));
  if (!f.part_id || co.supplier !== 'onayli') return false;
  if (await db.one("SELECT 1 FROM order_items i JOIN orders o ON o.id = i.order_id WHERE i.part_id = $1 AND o.supplier_id = $2 AND o.status <> 'iptal' AND i.rev = $3", [f.part_id, co.id, f.rev])) return true;
  const list = await db.q(`SELECT q.id FROM rfq_items i JOIN rfqs q ON q.id = i.rfq_id JOIN companies b ON b.id = q.company_id WHERE i.part_id = $3 AND i.rev = $4 AND q.status <> 'taslak' AND ${GORUR} ORDER BY q.id DESC LIMIT 20`, [co.id, co.demo_group, f.part_id, f.rev]);
  for (const x of list) { const t = await talepAl(x.id, co).catch(() => null); if (t?.nda && (t.acik || !['geri_cekildi', 'red'].includes(t.teklif?.status))) return true; }
  return false;
}
/** Verilen parcalari isleyebilen onayli atolyeler */
export async function uygunAtolyeler(specs, co, certs = []) {
  const list = await db.q("SELECT c.id, c.name, c.city, c.certs, c.about, (SELECT jsonb_agg(m) FROM machines m WHERE m.company_id = c.id AND m.active) m, (SELECT AVG((quality + delivery + contact) / 3.0) FROM reviews WHERE supplier_id = c.id) puan, (SELECT COUNT(*) FROM reviews WHERE supplier_id = c.id) yorum FROM companies c WHERE c.supplier = 'onayli' AND c.id <> $1 AND c.demo_group IS NOT DISTINCT FROM $2::uuid LIMIT 2000", [co.id, co.demo_group]);
  const t = await taninan(co.id);
  return list.map(({ m, about, ...c }) => ({ ...c, name: ad(t, c.id, c.name), tanidik: t.has(c.id), makine: (m || []).length, uygun: specs.filter((s) => atolyeUyumu(s, m || []).uygun).length, sertifika: certs.every((x) => c.certs.includes(x)) })).filter((c) => c.uygun && c.sertifika).sort((a, b) => b.uygun - a.uygun || (b.puan || 0) - (a.puan || 0));
}
