// Kimlik gizleme: alici ile atolye, siparis uretime girene kadar birbirinin adini ve iletisim bilgisini gormez.
import { db } from './db.js';
import { Fail, imza } from './lib.js';
import { feature } from './settings.js';
export const gizliMi = () => feature('gizli_kimlik');
const kod = (id) => 1000 + (parseInt(imza(`firma${id}`).slice(0, 8), 16) % 9000);
export const takma = (id, taraf = 'atolye') => `${taraf === 'atolye' ? 'Atölye' : 'Alıcı'} ${kod(id)}`;
/** Bu firmayla daha once uretime giren siparisi olan karsi firmalar: adlari aciktir */
export async function taninan(coId, t = db) { return new Set((await t.q("SELECT DISTINCT CASE WHEN buyer_id = $1 THEN supplier_id ELSE buyer_id END id FROM orders WHERE (buyer_id = $1 OR supplier_id = $1) AND supplier_id IS NOT NULL AND (status NOT IN ('odeme','iptal') OR paid_at IS NOT NULL)", [coId])).map((x) => x.id)); }
export const ad = (set, id, isim, taraf = 'atolye') => (!id || !gizliMi() || set.has(id) ? isim : takma(id, taraf));
const ILETISIM = [/[^\s@]+@[^\s@]+\.[a-z]{2,}/gi, /(?<!\d)(?:\+?90|0)[\s.\-/]*\(?[2-5]\d{2}\)?[\s.\-/]*\d{3}[\s.\-/]*\d{2}[\s.\-/]*\d{2}(?!\d)/g, /(?<![\d.,])\(?5\d{2}\)?[\s.\-]?\d{3}[\s.\-]?\d{2}[\s.\-]?\d{2}(?![\d.,]*\d)/g, /\b(?:https?:\/\/|www\.)\S+/gi, /\b[a-z0-9-]+\.(?:com|net|org|biz|info|shop|site|online|tr|io)(?:\.tr)?\b/gi, /\bTR\s?\d{2}(?:\s?\d{4}){5}\s?\d{2}\b/gi, /\b(?:whats?app|vatsap|telegram|instagram|linkedin)\b/gi];
export const maskele = (s) => (s ? ILETISIM.reduce((t, r) => t.replace(r, '[gizli]'), String(s)) : s);
export const iletisimsiz = (s, acik = false) => { if (s && !acik && gizliMi() && maskele(s) !== String(s)) throw new Fail('Telefon, e-posta, web adresi gibi iletişim bilgileri sipariş verilene kadar paylaşılamaz. Bunları silip yeniden gönderin.'); return s; };
/** Siparis uretime girince o alicidaki kayitlar gercek ada cevrilir */
export async function adiAc(t, buyerId, supplierId, isim, key) {
  await t.q('UPDATE prices SET supplier_name = $3, supplier_key = $4 WHERE company_id = $1 AND supplier_company_id = $2', [buyerId, supplierId, isim, key]);
  await t.q('UPDATE quotes SET supplier_name = $3, supplier_key = $4 WHERE company_id = $2 AND rfq_id IN (SELECT id FROM rfqs WHERE company_id = $1)', [buyerId, supplierId, isim, key]); await t.q('UPDATE orders SET supplier_name = $3 WHERE buyer_id = $1 AND supplier_id = $2', [buyerId, supplierId, isim]);
}
