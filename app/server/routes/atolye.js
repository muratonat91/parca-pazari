// Atolye tarafi: makine parki, is panosu, teklif verme
import { Router } from 'express';
import { db, tx } from '../db.js';
import { Fail, atolye, bugun, gunOf, int, ip, kimlik, limit, must, sayi, str, tutar } from '../lib.js';
import { ad, gizliMi, iletisimsiz, maskele, taninan } from '../gizli.js';
import { PARCALAR, kademeOku, kalemYaz, listeAl, listeBos, listeKaydet, listeyleHesapla, teklifYaz } from '../teklif.js';
import { hesap, temizListe } from '../core/liste.js';
import { islemler } from '../core/islem.js';
import { feature } from '../settings.js';
import { notifyCo } from '../messaging.js';
import { GRUPLAR, tahmin, uyarilar } from '../core/maliyet.js';
import { MAKINELER, atolyeUyumu, donelMi, kesimMi } from '../core/uyum.js';
import { enBenzer } from '../core/benzer.js';
import { beklenen } from '../core/fiyat.js';
import { duz, parcaGor, parcaIs, temizSpec } from '../parca.js';
import { maliyetAyar } from '../settings.js';
import { GORUR, makineler, onayli, talepAl } from '../pazar.js';

const r = Router(); r.use(['/machines', '/jobs', '/liste'], atolye);
function makine(b) {
  const kind = Object.hasOwn(MAKINELER, str(b.kind, 20)) ? str(b.kind, 20) : null; must(kind, 'Makine türünü seçin'); const d = donelMi(kind), sac = kesimMi(kind), ab = kind === 'abkant', mm = (v, ad) => must(sayi(v, 1, 50000), `${ad} değerini mm olarak girin`);
  return [must(str(b.name, 80), 'Makineye bir ad verin (ör. Haas VF-2)'), kind, d || ab ? null : mm(b.x, sac ? 'Tabla boyu' : 'X (en uzun parça)'), d || ab ? null : mm(b.y, sac ? 'Tabla eni' : 'Y'), d || ab || sac ? null : mm(b.z, 'Z'), d ? mm(b.max_dia, 'En büyük çap') : null, d || ab ? mm(b.max_len, ab ? 'En uzun büküm' : 'En uzun boy') : null, must(sayi(b.tolerance, 0.001, 2), 'Tutulabilen toleransı girin (ör. 0,02)'), sayi(b.max_kg, 0.1, 1e5), int(b.qty || 1, 1, 500) || 1, int(b.year, 1950, 2100), JSON.stringify((Array.isArray(b.materials) ? b.materials : []).filter((x) => typeof x === 'string' && Object.hasOwn(GRUPLAR, x))), b.active !== false, JSON.stringify(sac || ab ? Object.fromEntries(['celik', 'paslanmaz', 'aluminyum', 'bakir'].map((k) => [k, sayi(b.limits?.[k], 0, 500)]).filter(([, v]) => v !== null)) : {}), ab ? must(sayi(b.ton, 1, 5000), 'Abkantın basma kuvvetini ton olarak girin') : null];
}
r.get('/machines', async (req, res) => res.json(await makineler(req.user.company_id)));
r.post('/machines', async (req, res) => { if ((await db.one('SELECT COUNT(*) n FROM machines WHERE company_id = $1', [req.user.company_id])).n >= 300) throw new Fail('En çok 300 makine eklenebilir'); res.json(await db.one('INSERT INTO machines (company_id, name, kind, x, y, z, max_dia, max_len, tolerance, max_kg, qty, year, materials, active, limits, ton) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id', [req.user.company_id, ...makine(req.body || {})])); });
r.put('/machines/:id', async (req, res) => { must(await db.one('UPDATE machines SET name=$3, kind=$4, x=$5, y=$6, z=$7, max_dia=$8, max_len=$9, tolerance=$10, max_kg=$11, qty=$12, year=$13, materials=$14, active=$15, limits=$16, ton=$17 WHERE id = $1 AND company_id = $2 RETURNING id', [kimlik(req), req.user.company_id, ...makine(req.body || {})]), 'Makine bulunamadı', 404); res.json({ ok: true }); });
r.delete('/machines/:id', async (req, res) => { must(await db.one('DELETE FROM machines WHERE id = $1 AND company_id = $2 RETURNING id', [kimlik(req), req.user.company_id]), 'Makine bulunamadı', 404); res.json({ ok: true }); });

// Fiyat listesi: parca fiyati buradan cikar
r.get('/liste', async (req, res) => { const l = await listeAl(req.user.company_id) || listeBos(); res.json({ rules: l.rules, mode: l.mode, max_total: l.max_total, min_total: l.min_total, lead_days: l.lead_days, valid_days: l.valid_days, nda: !!l.nda, yeni: !!l.yeni, varsayilan: listeBos().rules }); });
r.put('/liste', async (req, res) => { await listeKaydet(req.user.co, req.body || {}, { user_id: req.user.id, ip: ip(req) }); res.json({ ok: true }); });
/** Kaydetmeden deneme: verilen liste ile bir ornek veya acik is parcasi kac lira cikar? */
r.post('/liste/dene', async (req, res) => { const b = req.body || {}, l = temizListe(b.rules, maliyetAyar()), q = int(b.qty, 1, 1e7) || 100, s = temizSpec(b.spec); res.json({ ...hesap(s, q, l, maliyetAyar()), piyasa: tahmin(s, q, maliyetAyar()), islemler: islemler(s) }); });
r.get('/jobs', async (req, res) => {
  const co = req.user.co; if (co.supplier !== 'onayli') return res.json({ durum: co.supplier, not: co.supplier_note, rows: [], makine: (await makineler(co.id)).length });
  const [m, list] = await Promise.all([makineler(co.id), db.q(`SELECT q.id, q.title, q.deadline, q.need_by, q.city, q.nda, q.certs, q.visibility, q.published_at, b.city buyer_city, (SELECT COUNT(*) FROM quotes WHERE rfq_id = q.id AND status <> 'geri_cekildi') teklif, (SELECT status FROM quotes WHERE rfq_id = q.id AND company_id = $1) benim FROM rfqs q JOIN companies b ON b.id = q.company_id WHERE q.status = 'acik' AND q.deadline >= $3 AND ($4 OR q.visibility <> 'pazar') AND ${GORUR} ORDER BY q.published_at DESC LIMIT 300`, [co.id, co.demo_group, bugun(), feature('pazar')])]);
  const items = list.length ? await db.q(PARCALAR, [list.map((q) => q.id)]) : [], ayar = maliyetAyar();
  const rows = list.map((q) => { const p = items.filter((i) => i.rfq_id === q.id).map((i) => { const s = duz(i), u = atolyeUyumu(s, m), t = tahmin(s, i.qty, ayar); return { ...kisa(i), qty: i.qty, uygun: u.uygun, neden: u.neden, tutar: t ? t.birim * i.qty : null }; }); const eksik = (q.certs || []).filter((c) => !co.certs.includes(c)); return { ...q, parts: p.slice(0, 6), parca: p.length, uygun: p.filter((x) => x.uygun).length, tutar: p.reduce((s, x) => s + (x.tutar || 0), 0), eksik_sertifika: eksik }; });
  res.json({ durum: 'onayli', makine: m.length, rows: rows.sort((a, b) => (b.uygun > 0) - (a.uygun > 0) || (b.visibility === 'ozel') - (a.visibility === 'ozel')) });
});
const kisa = (p) => { const x = parcaGor(p); return { id: x.id, name: x.name, code: x.code, thumb: x.thumb, shape: x.shape, dims: x.dims, dia: x.dia, length: x.length, material: x.material, hole_count: x.hole_count, tolerance: x.tolerance, sac: x.sac, sheet: x.sheet, islem: islemler(p.spec).filter((i) => !i.dahil).slice(0, 8) }; };
r.get('/jobs/teklifler', async (req, res) => res.json(await db.q('SELECT t.id, t.rfq_id, t.status, t.lead_days, t.valid_until, t.updated_at, q.title, q.deadline, q.status talep, (SELECT SUM(x.unit * i.qty) FROM quote_items x JOIN rfq_items i ON i.id = x.rfq_item_id WHERE x.quote_id = t.id) toplam, (SELECT COUNT(*) FROM quote_items WHERE quote_id = t.id) parca, (SELECT id FROM orders WHERE quote_id = t.id ORDER BY id DESC LIMIT 1) order_id FROM quotes t JOIN rfqs q ON q.id = t.rfq_id WHERE t.company_id = $1 ORDER BY t.updated_at DESC LIMIT 300', [req.user.company_id])));
/** Atolyenin kendi teklif gecmisi: benzer parcaya daha once ne vermisti? */
async function kendiGecmisim(co, haricTalep) {
  const rows = await db.q(`SELECT x.unit, i.qty, t.updated_at, t.rfq_id, t.status, p.id part_id, p.name, p.spec, (SELECT f.id FROM files f WHERE f.part_id = p.id AND f.kind = 'kucuk' ORDER BY f.id DESC LIMIT 1) thumb FROM quote_items x JOIN quotes t ON t.id = x.quote_id JOIN rfq_items i ON i.id = x.rfq_item_id JOIN parts p ON p.id = i.part_id WHERE t.company_id = $1 AND t.rfq_id <> $2 ORDER BY t.updated_at DESC LIMIT 3000`, [co.id, haricTalep]);
  const parts = new Map(), by = new Map(); for (const x of rows) { parts.set(x.part_id, { ...x.spec, id: x.part_id, name: x.name, _t: x.thumb }); if (!by.has(x.part_id)) by.set(x.part_id, []); by.get(x.part_id).push({ unit_try: x.unit, qty: x.qty, day: x.updated_at.toISOString().slice(0, 10), currency: 'TRY', kind: ['kabul', 'kismi'].includes(x.status) ? 'alim' : 'teklif', kazandi: ['kabul', 'kismi'].includes(x.status) }); }
  return { parts: [...parts.values()], by };
}
r.get('/jobs/:id', async (req, res) => {
  const co = req.user.co, { q, teklif, acik, nda } = await talepAl(kimlik(req), co), [m, items, g] = await Promise.all([makineler(co.id), db.q(PARCALAR, [[q.id]]), kendiGecmisim(co, q.id)]), ayar = maliyetAyar(), bilinen = await taninan(co.id), L = nda && acik ? await listeAl(co.id) : null, oneri = L && listeyleHesapla(items, L, m), gz = gizliMi() && !bilinen.has(q.company_id), temiz = (s) => (gz ? maskele(s) : s);
  const [files, mine, orders] = await Promise.all([db.q("SELECT f.id, f.part_id, f.kind, f.name, f.size FROM files f JOIN parts p ON p.id = f.part_id AND p.rev = f.rev WHERE f.part_id = ANY($1) AND f.kind IN ('model','cizim','ag') ORDER BY f.id", [items.map((i) => i.id)]), teklif ? db.q('SELECT rfq_item_id, unit, kademe FROM quote_items WHERE quote_id = $1', [teklif.id]) : [], db.q('SELECT id, no, status FROM orders WHERE rfq_id = $1 AND supplier_id = $2', [q.id, co.id])]);
  res.json({ id: q.id, title: q.title, status: q.status, acik, deadline: q.deadline, need_by: q.need_by, city: q.city || q.buyer_city, certs: q.certs, nda: q.nda, nda_onay: nda, note: nda ? temiz(q.note) : null, kalite: q.kalite, gizli: gz, davetli: q.visibility === 'ozel', eksik_sertifika: q.certs.filter((c) => !co.certs.includes(c)), alici: ad(bilinen, q.company_id, q.buyer_name, 'alici'), liste: L && { mode: L.mode, lead_days: L.lead_days, valid_days: L.valid_days, toplam: oneri.toplam }, orders,
    teklif: teklif && { status: teklif.status, lead_days: teklif.lead_days, valid_until: teklif.valid_until, note: teklif.note, revision: teklif.revision, otomatik: teklif.otomatik, karsi: teklif.karsi, kademe: Object.fromEntries(mine.map((x) => [x.rfq_item_id, x.kademe])), prices: Object.fromEntries(mine.map((x) => [x.rfq_item_id, x.unit])) },
    items: items.map((i) => {
      const s = duz(i), u = atolyeUyumu(s, m), t = tahmin(s, i.qty, ayar), b = g.parts.length ? beklenen(s, i.qty, enBenzer({ ...s, id: null }, g.parts, { en: 75, limit: 15 }).map((x) => ({ part: x.part, puan: x.puan, kayitlar: g.by.get(x.part.id) })), { ayar, yillik: co.yearly_rate }) : null;
      const o = oneri?.kalem.find((x) => x.i.item_id === i.item_id), g1 = parcaGor(i);
      return { item_id: i.item_id, qty: i.qty, kademe: i.kademe, ...(nda ? (({ sorular: _, ...x }) => x)(parcaIs(s)) : { islemler: islemler(s) }), oneri: o && u.uygun ? { birim: o.birim, ara: o.ara, kalemler: o.kalemler, eksik: o.eksik, kademe: o.kademe, suphe: o.suphe } : null, part: nda ? { ...g1, note: temiz(g1.note), cevap: undefined } : { ...kisa(i), thumb: null }, uygun: u.uygun, neden: u.neden, makineler: u.makineler, files: nda ? files.filter((f) => f.part_id === i.id && f.kind !== 'ag') : [], ag: nda ? files.find((f) => f.part_id === i.id && f.kind === 'ag')?.id : null, uyarilar: nda ? uyarilar(s) : [], sure: t && { dakika: t.dakika, kg: t.kg, setup: t.setup }, tahmin: t && { birim: t.birim, alt: t.alt, ust: t.ust },
        gecmisim: b && { birim: b.birim, alt: b.alt, ust: b.ust, adet: b.adet, dayanak: b.dayanak.slice(0, 5).map((x) => ({ unit: x.kayit.unit_try, qty: x.kayit.qty, day: x.kayit.day, kazandi: x.kayit.kazandi, puan: x.puan, bugun: x.birim, name: x.part.name })) } };
    }) });
});
r.post('/jobs/:id/gizlilik', async (req, res) => { const { q } = await talepAl(kimlik(req), req.user.co); must(req.body?.kabul === true, 'Gizlilik koşullarını onaylayın'); await db.q('INSERT INTO ndas (rfq_id, company_id, user_id, ip) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [q.id, req.user.company_id, req.user.id, ip(req)]); res.json({ ok: true }); });
r.put('/jobs/:id/teklif', async (req, res) => {
  limit(`teklif:${req.user.company_id}`, 200, 60); const co = req.user.co, { q, acik, nda } = await talepAl(kimlik(req), co), b = req.body || {}; if (!acik) throw new Fail('Bu iş teklife kapandı', 409); if (!nda) throw new Fail('Önce gizlilik koşullarını onaylayın', 403);
  const eksik = q.certs.filter((c) => !co.certs.includes(c)); if (eksik.length) throw new Fail(`Alıcı bu sertifikayı istiyor: ${eksik.join(', ')}. Varsa Atölye bilgilerinize ekleyin.`, 403);
  const gun = must(int(b.lead_days, 1, 730), 'Teslim süresini gün olarak yazın'), valid = b.valid_until ? must(gunOf(b.valid_until), 'Geçerlilik tarihini seçin') : null; if (valid && valid < q.deadline) throw new Fail('Teklif en az son teklif gününe kadar geçerli olmalı');
  const [m, items, bilinen] = await Promise.all([makineler(co.id), db.q(PARCALAR, [[q.id]]), taninan(co.id)]), fiyat = [], note = iletisimsiz(str(b.note, 1000) || null, bilinen.has(q.company_id));
  for (const i of items) { const v = b.prices && typeof b.prices === 'object' ? b.prices[i.item_id] : null, isim = i.name || i.code; if (v === undefined || v === null || v === '') continue; const unit = must(tutar(v), `${isim}: birim fiyatı kontrol edin`), u = atolyeUyumu(duz(i), m); if (!u.uygun) throw new Fail(`${isim} makine parkınıza uymuyor. ${u.neden[0] || ''}`, 409); fiyat.push({ i, unit, kademe: kademeOku(i.kademe, b.kademe?.[i.item_id], isim) }); }
  must(fiyat.length, 'En az bir parçaya birim fiyat yazın');
  const k = await teklifYaz({ q, co, fiyat, gun, valid, note }); res.json({ ok: true, revision: k.revision });
});
// Alicinin karsi teklifine yanit
r.post('/jobs/:id/karsi', async (req, res) => {
  const co = req.user.co, { q } = await talepAl(kimlik(req), co), kabul = req.body?.kabul === true;
  await tx(async (t) => {
    must(await t.one("SELECT id FROM rfqs WHERE id = $1 AND status IN ('acik','kapandi') FOR UPDATE", [q.id]), 'Bu iş sonuçlandı', 409); const k = must(await t.one("SELECT * FROM quotes WHERE rfq_id = $1 AND company_id = $2 AND status = 'gonderildi' AND karsi->>'durum' = 'bekliyor' FOR UPDATE", [q.id, co.id]), 'Yanıt bekleyen karşı teklif yok', 409);
    if (kabul) { const items = await t.q(PARCALAR, [[q.id]]), eski = await t.q('SELECT * FROM quote_items WHERE quote_id = $1', [k.id]), fiyat = eski.map((x) => { const y = k.karsi.prices[x.rfq_item_id], o = y ? y / x.unit : 1; return { i: items.find((i) => i.item_id === x.rfq_item_id), unit: y || x.unit, kademe: Object.fromEntries(Object.entries(x.kademe || {}).map(([a, u]) => [a, Math.round(u * o * 1e4) / 1e4])) }; }); await kalemYaz(t, { q, k, co, isim: k.supplier_name, key: k.supplier_key, fiyat }); }
    await t.q('UPDATE quotes SET karsi = karsi || $2, lead_days = $3, revision = revision + $4, updated_at = now() WHERE id = $1', [k.id, { durum: kabul ? 'kabul' : 'red', yanit: iletisimsiz(str(req.body?.note, 500) || null) }, kabul && k.karsi.lead_days ? k.karsi.lead_days : k.lead_days, kabul ? 1 : 0]);
    await notifyCo(t, q.company_id, kabul ? 'Karşı teklifiniz kabul edildi' : 'Karşı teklifiniz kabul edilmedi', `${k.supplier_name}: ${q.title}`, `/talep/${q.id}`);
  }); res.json({ ok: true });
});
r.delete('/jobs/:id/teklif', async (req, res) => {
  const { q } = await talepAl(kimlik(req), req.user.co); await tx(async (t) => { const k = must(await t.one("UPDATE quotes SET status = 'geri_cekildi', updated_at = now() WHERE rfq_id = $1 AND company_id = $2 AND status = 'gonderildi' RETURNING id, supplier_name", [q.id, req.user.company_id]), 'Geri çekilecek teklif yok', 409); await t.q('DELETE FROM prices WHERE company_id = $1 AND quote_item_id IN (SELECT id FROM quote_items WHERE quote_id = $2)', [q.company_id, k.id]); await notifyCo(t, q.company_id, 'Bir teklif geri çekildi', `${k.supplier_name}: ${q.title}`, `/talep/${q.id}`, { mail: false }); }); res.json({ ok: true });
});
export { onayli };
export default r;
