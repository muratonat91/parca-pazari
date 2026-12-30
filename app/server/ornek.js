// Uye olmadan deneme: her ziyaretciye kendi ornek firmasi ve atolyeleri kurulur, 24 saat sonra silinir (isler.js temizle).
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { tx } from './db.js';
import { bugun, sha } from './lib.js';
import { maliyetAyar } from './settings.js';
import { tahmin } from './core/maliyet.js';
import { firmaAdi, kodSade } from './core/fiyat.js';
import { baslangic } from './core/liste.js';

let P; const parcalar = () => (P ||= JSON.parse(readFileSync(new URL('./ornek/parcalar.json', import.meta.url), 'utf8')).map((p) => ({ ...p, step: Buffer.from(p.step, 'base64'), ag: Buffer.from(p.ag, 'base64'), kucuk: Buffer.from(p.kucuk, 'base64') })));
const once = (g) => new Date(Date.parse(bugun()) - g * 864e5).toISOString().slice(0, 10), an = (g) => new Date(Date.now() - g * 864e5);
const T = 'torna', F = 'freze3';
const ATOLYE = {
  kuzey: ['Örnek Kuzey CNC', 'İstanbul', 'Tuzla', ['ISO 9001'], 'Prototip ve küçük seri freze işleri.', [['Haas VF-2', F, 760, 400, 500, null, null, 0.02, ['aluminyum', 'celik', 'plastik', 'bakir']], ['DMU 50', 'freze5', 500, 450, 400, null, null, 0.01, []]]],
  anka: ['Örnek Anka Torna', 'Bursa', 'Nilüfer', ['ISO 9001', 'IATF 16949'], 'Seri torna ve otomat işleri.', [['Doosan Puma 2600', T, null, null, null, 376, 760, 0.01, []], ['Citizen L20', 'kayar', null, null, null, 20, 200, 0.01, ['bakir', 'celik', 'paslanmaz']], ['Mazak QTN-250 MY', 'tornafreze', null, null, null, 300, 1000, 0.01, []]]],
  mert: ['Örnek Mert Makina', 'Konya', 'Selçuklu', ['ISO 9001'], 'Freze ve torna, 12 kişilik ekip.', [['Hartford 850', F, 850, 550, 560, null, null, 0.02, []], ['Goodway GLS-200', T, null, null, null, 350, 560, 0.01, []]]],
  ege: ['Örnek Ege Sac', 'Manisa', 'Yunusemre', ['ISO 9001', 'ISO 3834'], 'Lazer kesim, abkant büküm ve küçük montaj işleri.', [['Trumpf 3030 lazer', 'lazer', 3000, 1500, null, null, null, 0.1, [], { celik: 20, paslanmaz: 12, aluminyum: 12, bakir: 5 }, null], ['Durma AD-R 30175', 'abkant', null, null, null, null, 3050, 0.2, [], { celik: 10 }, 175]]],
};
// parca: [kac gun once, tedarikci, tur, adet, maliyet tahminine gore katsayi]
const DIS = 'Örnek Yıldız Metal', GECMIS = {
  'BRC-016': [[410, 'anka', 'teklif', 1000, 0.92], [402, 'anka', 'alim', 1000, 0.92], [395, DIS, 'teklif', 1000, 1.02]],
  'FLN-120': [[375, 'anka', 'alim', 50, 1.09], [378, 'mert', 'teklif', 50, 0.93], [120, 'mert', 'teklif', 50, 0.97], [112, 'mert', 'alim', 50, 0.97]],
  'PLK-120': [[300, 'kuzey', 'teklif', 200, 0.95], [292, 'kuzey', 'alim', 200, 0.95], [298, DIS, 'teklif', 200, 1.12], [140, DIS, 'teklif', 200, 1.05]],
  'BRK-040': [[260, 'kuzey', 'teklif', 100, 0.98], [251, 'kuzey', 'alim', 100, 0.98], [255, 'mert', 'teklif', 100, 0.9]],
  'BRK-044': [[45, 'kuzey', 'teklif', 100, 1.62], [36, 'kuzey', 'alim', 100, 1.62]],
  'MIL-170': [[330, 'anka', 'teklif', 40, 0.96], [321, 'anka', 'alim', 40, 0.96], [90, 'mert', 'teklif', 40, 0.94]],
  'MIL-182': [[60, 'anka', 'teklif', 40, 0.99], [52, 'anka', 'alim', 40, 0.99], [58, 'mert', 'teklif', 40, 0.95]],
  'BLK-080': [[210, 'kuzey', 'teklif', 10, 1.03], [200, 'kuzey', 'alim', 10, 1.03]],
  'GVD-100': [[170, 'kuzey', 'teklif', 50, 1.0], [165, 'mert', 'teklif', 50, 0.91], [158, 'mert', 'alim', 50, 0.91]],
  'KPK-090': [[240, 'anka', 'teklif', 30, 1.01], [233, 'anka', 'alim', 30, 1.01], [30, DIS, 'alim', 30, 1.24]],
  'SAC-210': [[200, 'ege', 'teklif', 250, 0.97], [192, 'ege', 'alim', 250, 0.97], [196, DIS, 'teklif', 250, 1.16]],
  'KLV-032': [[150, 'mert', 'teklif', 500, 0.97], [143, 'mert', 'alim', 500, 0.97]],
};
export async function ornekKur() {
  const list = parcalar(), g = crypto.randomUUID(), ayar = maliyetAyar(), yil = 30;
  const yuvar = (x) => (x < 100 ? Math.round(x * 20) / 20 : Math.round(x * 2) / 2);
  return tx(async (t) => {
    const uye = async (co, ad, i) => (await t.one("INSERT INTO users (email, name, pass, company_id, co_role, email_ok) VALUES ($1,$2,'ornek',$3,'sahip',true) RETURNING id", [`ornek-${i}-${g}@ornek.invalid`, ad, co])).id;
    const al = (await t.one("INSERT INTO companies (name, is_buyer, city, district, address, phone, yearly_rate, demo_group) VALUES ('Örnek Makina Sanayi',true,'Kocaeli','Gebze','Örnek OSB 1. Cadde No: 5','2620000000',$1,$2) RETURNING id", [yil, g])).id, alici = await uye(al, 'Örnek Alıcı', 'alici');
    const at = {}; for (const [k, a] of Object.entries(ATOLYE)) { at[k] = { ad: a[0], id: (await t.one("INSERT INTO companies (name, supplier, city, district, certs, about, demo_group) VALUES ($1,'onayli',$2,$3,$4,$5,$6) RETURNING id", [a[0], a[1], a[2], JSON.stringify(a[3]), a[4], g])).id }; for (const m of a[5]) await t.q('INSERT INTO machines (company_id, name, kind, x, y, z, max_dia, max_len, tolerance, materials, limits, ton) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)', [at[k].id, ...m.slice(0, 8), JSON.stringify(m[8]), m[9] || {}, m[10] || null]); }
    const atolye = await uye(at.mert.id, 'Örnek Atölye', 'atolye'), id = {};
    for (const p of list) {
      id[p.code] = (await t.one('INSERT INTO parts (company_id, code, code_key, name, spec) VALUES ($1,$2,$3,$4,$5) RETURNING id', [al, p.code, kodSade(p.code), p.name, p.spec])).id;
      for (const [kind, name, size, gz, data] of [['model', `${p.code}.step`, p.step_size, true, p.step], ['ag', 'ag', p.ag.length, true, p.ag], ['kucuk', 'resim.png', p.kucuk.length, false, p.kucuk]]) await t.q('INSERT INTO files (company_id, part_id, kind, name, size, sha, gz, data) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [al, id[p.code], kind, name, size, sha(data.length), gz, data]);
    }
    const fiyat = (kod, adet, gun, kat) => yuvar((tahmin(list.find((p) => p.code === kod).spec, adet, ayar).birim * kat) / (1 + yil / 100) ** (gun / 365.25));
    const kayit = (kod, gun, kim, kind, adet, birim, ek = {}) => { const a = at[kim]?.ad || kim; return t.q('INSERT INTO prices (company_id, part_id, kind, supplier_name, supplier_key, supplier_company_id, qty, unit, unit_try, day, doc, source, quote_item_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,$9,$10,$11,$12)', [al, id[kod], kind, a, firmaAdi(a), at[kim]?.id || null, adet, birim, once(gun), ek.doc || null, ek.source || 'elle', ek.qi || null]); };
    let no = 1040; for (const [kod, l] of Object.entries(GECMIS)) for (const [gun, kim, kind, adet, kat] of l) await kayit(kod, gun, kim, kind, adet, fiyat(kod, adet, gun, kat), { doc: `${kind === 'alim' ? 'FTR' : 'TKL'}-${no++}` });
    const talep = async (title, durum, gun, son, items, ek = {}) => { const q = (await t.one('INSERT INTO rfqs (company_id, title, status, nda, deadline, need_by, city, note, published_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) RETURNING id', [al, title, durum, !!ek.nda, once(son), ek.need ? once(ek.need) : null, 'Kocaeli', ek.note || null, an(gun)])).id, m = {}; for (const [kod, adet, kademe = []] of items) m[kod] = { id: (await t.one('INSERT INTO rfq_items (rfq_id, part_id, qty, kademe) VALUES ($1,$2,$3,$4) RETURNING id', [q, id[kod], adet, JSON.stringify(kademe)])).id, adet, kademe }; return { q, m, title }; };
    const teklif = async (r, kim, gun, sure, durum, f, note = null) => {
      const a = at[kim]?.ad || kim, k = (await t.one('INSERT INTO quotes (rfq_id, company_id, supplier_name, supplier_key, status, lead_days, note, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING id', [r.q, at[kim]?.id || null, a, firmaAdi(a), durum, sure, note, an(gun)])).id, b = {};
      for (const [kod, kat] of Object.entries(f)) { b[kod] = fiyat(kod, r.m[kod].adet, gun, kat); const kd = Object.fromEntries((r.m[kod].kademe || []).map((a) => [a, fiyat(kod, a, gun, kat)])), qi = (await t.one('INSERT INTO quote_items (quote_id, rfq_item_id, unit, kademe) VALUES ($1,$2,$3,$4) RETURNING id', [k, r.m[kod].id, b[kod], kd])).id; await kayit(kod, gun, kim, 'teklif', r.m[kod].adet, b[kod], { doc: `Talep ${r.q}`, source: at[kim] ? 'pazar' : 'talep', qi }); }
      return { k, b };
    };
    const siparis = async (r, kim, k, gun, durum, sure, bitti) => {
      const top = Object.entries(k.b).reduce((s, [kod, b]) => s + Math.round(b * r.m[kod].adet * 100), 0), kdv = Math.round(top * 0.2), n = `S${once(gun).slice(2).replaceAll('-', '')}-${crypto.randomInt(100000, 1000000)}`;
      const o = (await t.one("INSERT INTO orders (no, rfq_id, quote_id, buyer_id, supplier_id, supplier_name, status, subtotal, vat, total, provider, address, due, carrier, tracking_no, shipped_at, delivered_at, done_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'dogrudan',$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id", [n, r.q, k.k, al, at[kim].id, at[kim].ad, durum, top, kdv, top + kdv, { name: 'Örnek Alıcı', phone: '2620000000', city: 'Kocaeli', district: 'Gebze', line: 'Örnek OSB 1. Cadde No: 5' }, once(gun - sure), bitti ? 'ambar' : null, null, bitti ? an(bitti + 2) : null, bitti ? an(bitti) : null, bitti ? an(bitti) : null, an(gun)])).id;
      for (const [kod, b] of Object.entries(k.b)) { await t.q('INSERT INTO order_items (order_id, part_id, qty, unit, total) VALUES ($1,$2,$3,$4,$5)', [o, id[kod], r.m[kod].adet, b, Math.round(b * r.m[kod].adet * 100)]); await t.q('UPDATE rfq_items SET order_id = $2 WHERE id = $1', [r.m[kod].id, o]); await kayit(kod, gun, kim, 'alim', r.m[kod].adet, b, { doc: n, source: 'pazar' }); }
      for (const [x, taraf, d] of [['Sipariş oluşturuldu', 'alici', gun], ...(bitti ? [['Üretim bitti, kalite kontrolde', 'atolye', bitti + 3], ['Ambar / nakliye ile gönderildi', 'atolye', bitti + 2], ['Teslim alındı', 'alici', bitti], ['Sipariş tamamlandı', 'alici', bitti]] : [])]) await t.q('INSERT INTO order_events (order_id, text, by_side, created_at) VALUES ($1,$2,$3,$4)', [o, x, taraf, an(d)]);
      return o;
    };
    const r1 = await talep('Makara ve kılavuz burcu', 'sonuclandi', 190, 180, [['BRC-016', 1000], ['KLV-032', 500]]);
    await teklif(r1, 'anka', 186, 15, 'red', { 'BRC-016': 0.96 }); const k1 = await teklif(r1, 'mert', 184, 18, 'kabul', { 'BRC-016': 0.9, 'KLV-032': 0.93 }), o1 = await siparis(r1, 'mert', k1, 178, 'tamam', 20, 156);
    await t.q("INSERT INTO reviews (order_id, supplier_id, quality, delivery, contact, text, created_at) VALUES ($1,$2,5,4,5,'Ölçüler tuttu, paketleme düzgündü. (Örnek değerlendirme)',$3)", [o1, at.mert.id, an(155)]);
    const r2 = await talep('Bağlantı plakası yenileme', 'sonuclandi', 24, 14, [['PLK-120', 200]]); await teklif(r2, 'mert', 20, 20, 'red', { 'PLK-120': 1.02 }); await siparis(r2, 'kuzey', await teklif(r2, 'kuzey', 19, 16, 'kabul', { 'PLK-120': 0.96 }), 12, 'uretim', 16);
    const r0 = await talep('Mil flanşı', 'sonuclandi', 382, 374, [['FLN-120', 50]]); await siparis(r0, 'anka', await teklif(r0, 'anka', 380, 15, 'kabul', { 'FLN-120': 1.0 }), 371, 'tamam', 18, 350);
    // Ayni atolye, benzer burca iki kati fiyat veriyor: programin yakalamasi gereken durum
    const r3 = await talep('2. seri: burç, flanş, plaka', 'acik', 4, -6, [['BRC-018', 1000], ['FLN-125', 50], ['PLK-126', 200]], { need: -35, note: 'Burçlar çapaksız teslim edilmeli. Parti başı ölçüm raporu istiyoruz.' });
    await teklif(r3, 'anka', 2, 14, 'gonderildi', { 'BRC-018': 1.88, 'FLN-125': 1.01 }, 'Malzeme bizden, sevkiyat haftalık.'); await teklif(r3, 'kuzey', 1, 18, 'gonderildi', { 'PLK-126': 0.99 }); await teklif(r3, DIS, 1, 25, 'gonderildi', { 'BRC-018': 1.04, 'FLN-125': 1.31, 'PLK-126': 1.12 }, 'E-postayla gelen teklif');
    const r4 = await talep('Valf bloğu ve gövde prototipi', 'acik', 1, -10, [['BLK-080', 5], ['GVD-100', 20]], { nda: true, note: 'Önce 5 adet prototip, sonra yılda yaklaşık 400 adet.' }); await teklif(r4, 'kuzey', 0, 12, 'gonderildi', { 'BLK-080': 1.02, 'GVD-100': 0.97 });
    const r5 = await talep('Motor bağlantı sacı ve pano kapağı', 'acik', 2, -8, [['SAC-215', 250, [500, 1000]], ['KPN-400', 40]], { need: -30, note: 'Galvaniz sonrası diş temizliği yapılsın.' }); const k5 = await teklif(r5, 'ege', 1, 12, 'gonderildi', { 'SAC-215': 0.98, 'KPN-400': 1.03 }, 'Sac stoktan, sevkiyat haftada iki gün.'); await t.q('UPDATE quotes SET otomatik = true WHERE id = $1', [k5.k]);
    const liste = baslangic(ayar); for (const k of ['mert', 'ege']) await t.q("INSERT INTO price_lists (company_id, rules, mode, max_total, lead_days, valid_days) VALUES ($1,$2,$3,250000,14,20)", [at[k].id, liste, k === 'ege' ? 'otomatik' : 'onay']);
    await t.q("INSERT INTO messages (rfq_id, supplier_id, user_id, from_buyer, text) VALUES ($1,$2,NULL,false,'Merhaba, burçlarda iç çap toleransı H7 mi olacak?')", [r3.q, at.anka.id]);
    await t.q('INSERT INTO notifications (user_id, title, body, link) VALUES ($1,$2,$3,$4)', [alici, 'Benzer parçaya iki katı fiyat', `${at.anka.ad}, kılavuz burcunun uzun olanına öncekinin yaklaşık iki katını yazdı.`, `/talep/${r3.q}`]);
    return { alici, atolye };
  });
}
