// Teklif yazma tek yerde: atolyenin elle verdigi, fiyat listesinden cikan ve pazarlikla degisen teklifler ayni yoldan gecer
import { db, tx } from './db.js';
import { Fail, bugun, int, must, tutar } from './lib.js';
import { feature, maliyetAyar } from './settings.js';
import { notifyCo } from './messaging.js';
import { firmaAdi } from './core/fiyat.js';
import { atolyeUyumu } from './core/uyum.js';
import { baslangic, hesap, suphe, temizListe } from './core/liste.js';
import { sorular } from './core/islem.js';
import { ad, taninan } from './gizli.js';
import { PARCA, duz } from './parca.js';
export const PARCALAR = `SELECT i.id item_id, i.rfq_id, i.qty, i.kademe, x.* FROM rfq_items i JOIN (${PARCA}) x ON x.id = i.part_id WHERE i.rfq_id = ANY($1) ORDER BY i.id`;
export const listeAl = async (id, t = db) => { const r = await t.one('SELECT * FROM price_lists WHERE company_id = $1', [id]); return r && { ...r, rules: temizListe(r.rules, maliyetAyar()) }; };
export const listeBos = () => ({ rules: baslangic(maliyetAyar()), mode: 'kapali', max_total: null, min_total: null, lead_days: 10, valid_days: 15, yeni: true });
const gunSonra = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

/** fiyat: [{ i (PARCALAR satiri), unit, kademe: { adet: birim } }] */
export async function teklifYaz({ q, co, fiyat, gun, valid, note, otomatik = false }) {
  const isim = ad(await taninan(q.company_id), co.id, co.name), key = firmaAdi(isim);
  return tx(async (t) => {
    must(await t.one("SELECT id FROM rfqs WHERE id = $1 AND status = 'acik' FOR UPDATE", [q.id]), 'Bu iş teklife kapandı', 409);
    const eski = await t.one('SELECT id, status FROM quotes WHERE rfq_id = $1 AND company_id = $2 FOR UPDATE', [q.id, co.id]); if (eski && ['kabul', 'kismi', 'red'].includes(eski.status)) throw new Fail('Teklifiniz sonuçlandığı için değiştirilemez', 409); if (eski && otomatik) return null;
    const k = eski ? await t.one("UPDATE quotes SET status = 'gonderildi', lead_days = $2, valid_until = $3, note = $4, supplier_name = $5, supplier_key = $6, revision = revision + 1, otomatik = false, karsi = NULL, updated_at = now() WHERE id = $1 RETURNING id, revision", [eski.id, gun, valid, note, isim, key]) : await t.one('INSERT INTO quotes (rfq_id, company_id, supplier_name, supplier_key, lead_days, valid_until, note, otomatik) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, revision', [q.id, co.id, isim, key, gun, valid, note, otomatik]);
    await kalemYaz(t, { q, k, co, isim, key, fiyat });
    await notifyCo(t, q.company_id, k.revision > 1 ? 'Teklif güncellendi' : 'Yeni teklif geldi', `${isim}, "${q.title}" için ${fiyat.length} parçaya fiyat verdi.`, `/talep/${q.id}`); return k;
  });
}
export async function kalemYaz(t, { q, k, co, isim, key, fiyat }) {
  await t.q('DELETE FROM prices WHERE company_id = $1 AND quote_item_id IN (SELECT id FROM quote_items WHERE quote_id = $2)', [q.company_id, k.id]); await t.q('DELETE FROM quote_items WHERE quote_id = $1', [k.id]);
  for (const x of fiyat) {
    const y = await t.one('INSERT INTO quote_items (quote_id, rfq_item_id, unit, kademe) VALUES ($1,$2,$3,$4) RETURNING id', [k.id, x.i.item_id, x.unit, x.kademe || {}]);
    for (const [adet, unit] of [[x.i.qty, x.unit], ...Object.entries(x.kademe || {})]) await t.q("INSERT INTO prices (company_id, part_id, kind, supplier_name, supplier_key, supplier_company_id, qty, unit, unit_try, day, doc, source, quote_item_id) VALUES ($1,$2,'teklif',$3,$4,$5,$6,$7,$7,$8,$9,'pazar',$10)", [q.company_id, x.i.id, isim, key, co.id, Number(adet), unit, bugun(), `Talep ${q.id}`, y.id]);
  }
}
/** Formdan gelen kademe fiyatlari: yalnizca alicinin istedigi adetler */
export const kademeOku = (istenen, v, isim) => { const o = {}; for (const a of istenen || []) { const x = v && typeof v === 'object' ? v[a] : null; if (x === undefined || x === null || x === '') continue; o[a] = must(tutar(x), `${isim}: ${a} adet fiyatını kontrol edin`); } return o; };
/** Fiyat listesine gore bir talebin karsiligi */
export function listeyleHesapla(items, L, makineler) {
  const ayar = maliyetAyar(), l = items.map((i) => { const s = duz(i), u = atolyeUyumu(s, makineler), h = hesap(s, i.qty, L.rules, ayar), kademe = Object.fromEntries((i.kademe || []).map((a) => [a, hesap(s, a, L.rules, ayar).birim]).filter(([, b]) => b)); return { i, s, uygun: u.uygun, ...h, kademe, suphe: [...suphe(s), ...(sorular(s).length ? ['Yanıtlanmamış soru var'] : [])] }; });
  return { kalem: l, toplam: l.reduce((a, x) => a + (x.uygun && x.birim ? x.birim * x.i.qty : 0), 0) };
}
/** Talep yayinlaninca: fiyat listesi acik atolyelere otomatik teklif veya hazir taslak */
export async function otomatikTeklif(q, atolyeler) {
  const out = { gonderilen: [], hazir: [] }; if (!atolyeler.length || !feature('otomatik_teklif')) return out;
  const L = await db.q("SELECT c.*, to_jsonb(p) liste FROM price_lists p JOIN companies c ON c.id = p.company_id WHERE p.mode <> 'kapali' AND p.company_id = ANY($1) AND c.supplier = 'onayli'", [atolyeler]); if (!L.length) return out;
  const items = await db.q(PARCALAR, [[q.id]]);
  for (const { liste, ...co } of L) try {
    const makine = await db.q('SELECT * FROM machines WHERE company_id = $1', [co.id]), l = { ...liste, rules: temizListe(liste.rules, maliyetAyar()) }, h = listeyleHesapla(items, l, makine), tam = h.kalem.every((x) => x.uygun && x.birim && !x.suphe.length); if (!h.kalem.some((x) => x.uygun && x.birim)) continue;
    const gun = Math.max(1, l.lead_days), sinirda = (!l.max_total || h.toplam <= l.max_total) && (!l.min_total || h.toplam >= l.min_total), sert = q.certs.every((c) => co.certs.includes(c)), yetisir = !q.need_by || gunSonra(gun) <= q.need_by, valid = [gunSonra(l.valid_days), q.deadline].sort().at(-1);
    if (l.mode === 'otomatik' && tam && sinirda && sert && yetisir && (!q.nda || l.nda)) { if (q.nda) await db.q('INSERT INTO ndas (rfq_id, company_id, user_id, ip) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [q.id, co.id, l.nda.user_id, l.nda.ip]); const k = await teklifYaz({ q, co, gun, valid, note: null, otomatik: true, fiyat: h.kalem.map((x) => ({ i: x.i, unit: x.birim, kademe: x.kademe })) }); if (k) { out.gonderilen.push(co.id); await notifyCo(db, co.id, 'Otomatik teklifiniz gönderildi', `${q.title}: toplam ${Math.round(h.toplam).toLocaleString('tr-TR')} TL. Dilerseniz değiştirebilir veya geri çekebilirsiniz.`, `/is/${q.id}`); } }
    else { const neden = l.mode === 'onay' ? '' : q.nda && !l.nda ? ' Gizlilik onayı gerektiği için kendiliğinden gönderilmedi.' : !sinirda ? ' Tutar sınırınızın dışında.' : !yetisir ? ' Termininiz istenen güne yetişmiyor.' : !sert ? ' İstenen sertifika kayıtlı değil.' : ' Bazı parçalara gözle bakmanız gerekiyor.'; out.hazir.push(co.id); await notifyCo(db, co.id, 'Fiyat listenizle teklif hazır', `${q.title}: yaklaşık ${Math.round(h.toplam).toLocaleString('tr-TR')} TL.${neden} Bakıp onaylayın.`, `/is/${q.id}`); }
  } catch (e) { console.error('otomatik teklif', co.id, e.message); }
  return out;
}
// nda: atolye, otomatik teklif verdigi islerin gizlilik kosulunu bastan kabul eder (kim, ne zaman, hangi adresten saklanir)
export const listeKaydet = async (co, b, kim) => {
  const mode = ['kapali', 'onay', 'otomatik'].includes(b.mode) ? b.mode : 'kapali', say = (v, ad) => (v === '' || v === null || v === undefined ? null : must(int(v, 1, 2e7), `${ad} tutarını kontrol edin`)), rules = temizListe(b.rules, maliyetAyar()), ust = say(b.max_total, 'Üst sınır'), alt = say(b.min_total, 'Alt sınır'); if (mode === 'otomatik') must(ust, 'Otomatik gönderim için bir üst tutar sınırı yazın'); if (ust && alt && alt > ust) throw new Fail('Alt sınır üst sınırdan büyük olamaz');
  await db.q('INSERT INTO price_lists (company_id, rules, mode, max_total, min_total, lead_days, valid_days, nda) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (company_id) DO UPDATE SET rules = $2, mode = $3, max_total = $4, min_total = $5, lead_days = $6, valid_days = $7, nda = $8, updated_at = now()', [co.id, rules, mode, ust, alt, must(int(b.lead_days, 1, 365), 'Teslim süresini gün olarak yazın'), must(int(b.valid_days, 1, 180), 'Geçerlilik süresini gün olarak yazın'), b.nda === true ? { ...kim, at: new Date().toISOString() } : null]);
};
