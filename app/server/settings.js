// Yonetim panelindeki ayarlar burada tanimlanir. secret alanlar disariya yalnizca son 4 haneyle gider.
import { db } from './db.js';
import { Fail, seal, unseal, str } from './lib.js';

const T = (key, label, extra = {}) => ({ key, label, ...extra }), S = (key, label, extra) => T(key, label, { secret: true, ...extra });
export const MODULES = {
  genel: { title: 'Genel', group: 'Site', always: true, fields: [T('ad', 'Site adı', { def: 'Parça Pazarı' }), T('adres', 'Sitenin tam adresi (e-posta ve ödeme dönüşü için)', { ph: 'https://ornek.com/' }), T('eposta', 'İletişim e-postası'), T('telefon', 'İletişim telefonu'), T('unvan', 'Ticari unvan (sözleşme ve sayfa altı için)')] },
  ucret: { title: 'Komisyon ve KDV', group: 'Ödeme', always: true, help: 'Komisyon, atölyeye aktarılacak tutardan düşülür. Alıcı ek ücret ödemez.', fields: [T('komisyon', 'Komisyon (%)', { def: '8', num: 1 }), T('kdv', 'KDV (%)', { def: '20', num: 1 })] },
  iyzico: { title: 'iyzico (kredi kartı)', group: 'Ödeme', test: true, help: 'Deneme için sandbox-merchant.iyzipay.com, gerçek satış için merchant.iyzipay.com üzerinden hesap açıp Ayarlar > API anahtarlarını girin. Pazaryeri modu için iyzico hesabınızın pazaryeri olarak tanımlanması gerekir.', fields: [T('url', 'API adresi', { def: 'https://sandbox-api.iyzipay.com', opts: ['https://sandbox-api.iyzipay.com', 'https://api.iyzipay.com'] }), S('anahtar', 'API anahtarı'), S('gizli', 'Gizli anahtar'), T('pazaryeri', 'Pazaryeri modu: para satıcıya iyzico üzerinden aktarılsın', { bool: 1 }), T('taksit', 'Taksit seçenekleri', { def: '2,3' })] },
  havale: { title: 'Havale / EFT', group: 'Ödeme', help: 'Sipariş, ödemeyi yönetimdeki Siparişler sayfasından onaylayınca üretime başlar.', fields: [T('iban', 'IBAN'), T('alici', 'Hesap sahibi'), T('banka', 'Banka')] },
  eposta: { title: 'E-posta (SMTP)', group: 'Bildirim', test: true, help: 'Hosting, Brevo, Amazon SES veya Gmail uygulama şifresi gibi her SMTP hesabı olur.', fields: [T('sunucu', 'SMTP sunucusu', { ph: 'smtp.ornek.com' }), T('port', 'Port', { def: '587', num: 1 }), T('kullanici', 'Kullanıcı adı'), S('sifre', 'Şifre'), T('gonderen', 'Gönderen', { ph: 'Site Adı <bilgi@ornek.com>' })] },
  netgsm: { title: 'SMS: Netgsm', group: 'Bildirim', test: true, fields: [T('kullanici', 'Kullanıcı kodu'), S('sifre', 'API şifresi'), T('baslik', 'Onaylı mesaj başlığı')] },
  smsapi: { title: 'SMS: başka firma (API adresiyle)', group: 'Bildirim', test: true, help: 'Metinlerde {telefon} ve {mesaj} yazan yerler doldurulur. Netgsm açıksa önce o kullanılır.', fields: [T('url', 'API adresi (https)', { ph: 'https://api.firma.com/send' }), S('baslik', 'Yetki başlığı (Authorization)', { ph: 'Bearer ...' }), T('govde', 'Gönderilecek JSON', { long: 1, def: '{"to":"{telefon}","text":"{mesaj}"}' })] },
  yapayzeka: { title: 'Yapay zekâ ile çizim okuma', group: 'Yapay zekâ', test: true, help: 'Taranmış çizimleri okur ve belirsiz yerler için soru önerir. Yalnızca üye, dosyayı yüklerken izin verirse çizim sayfası ve ölçü özeti bu servise gönderilir. Ücretsiz planlar gönderilen veriyi eğitimde kullanabilir; ücretli anahtar girin. OpenAI uyumlu her adres olur.', fields: [T('url', 'API adresi', { def: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions' }), S('anahtar', 'API anahtarı'), T('model', 'Model adı', { ph: 'gemini-2.5-flash' }), T('gunluk', 'Günlük en çok çizim', { def: '50', num: 1 }), T('uye_gunluk', 'Üye başına günlük en çok', { def: '10', num: 1 })] },
  ozellikler: { title: 'Site özellikleri', group: 'Site', always: true, fields: [['kayit', 'Yeni üyelik açık'], ['atolye_onayi', 'Atölyeler iş görmeden önce yönetici onaylasın'], ['pazar', 'Pazar yeri (kapalıyken yalnızca satınalma programı çalışır)'], ['gizli_kimlik', 'Alıcı ve atölye sipariş verilene kadar birbirinin adını görmesin'], ['otomatik_teklif', 'Atölyeler fiyat listesiyle otomatik teklif verebilsin'], ['ornek', 'Üye olmadan örnek hesapla deneme'], ['bakim', 'Bakım modu (yalnızca yönetici görür)', false]].map(([k, l, d = true]) => T(k, l, { bool: 1, def: d })) },
};
export const oranlar = () => { const n = (v, d) => { const x = Number(v); return v !== '' && Number.isFinite(x) && x >= 0 && x <= 60 ? x : d; }, u = mod('ucret'); return { komisyon: n(u.komisyon, 8), kdv: n(u.kdv, 20) }; };
/** Maliyet tahmininin birim degerleri (malzeme TL/kg, makine TL/saat) */
export const maliyetAyar = () => cache.maliyet || {};
export async function saveMaliyet(v) { await db.q('INSERT INTO settings VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = excluded.value', ['maliyet', v]); cache.maliyet = v; }
let cache = {};
export async function loadSettings() { cache = Object.fromEntries((await db.q('SELECT key, value FROM settings')).map((r) => [r.key, r.value])); }
export function mod(name) {
  const m = MODULES[name], v = cache[name] || {}, out = { on: m.always || (v.on ?? !!m.on) };
  for (const f of m.fields) { const x = v[f.key]; out[f.key] = x === undefined || (x === '' && f.opts) ? f.def ?? '' : f.secret ? unseal(x) : x; }
  return out;
}
export const feature = (k) => mod('ozellikler')[k] === true;
export const need = (k) => { if (!feature(k)) throw new Fail('Bu özellik kapalı', 403); };
const LOCAL = /^https?:\/\/(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i;
export function adminView() {
  return Object.entries(MODULES).map(([name, m]) => { const v = mod(name); return { name, title: m.title, group: m.group, help: m.help, always: !!m.always, test: !!m.test, on: v.on, fields: m.fields.map(({ def, ...f }) => (f.secret ? { ...f, value: '', hint: v[f.key] ? `Kayıtlı: ••••${v[f.key].slice(-4)}` : '' } : { ...f, value: v[f.key] })) }; });
}
export async function saveModule(name, body) {
  const m = Object.hasOwn(MODULES, name) && MODULES[name]; if (!m) throw new Fail('Ayar yok', 404);
  const next = { ...(cache[name] || {}) };
  if (!m.always) next.on = body.on === true;
  for (const f of m.fields) {
    if (!(f.key in (body.values || {}))) continue;
    const raw = body.values[f.key];
    if (f.bool) { next[f.key] = raw === true; continue; }
    const v = str(raw, f.long ? (f.key === 'ek' ? 60000 : 5000) : 500);
    if (f.secret) { if (v) next[f.key] = seal(v); continue; } // bos birakilan sifre degismez
    if (f.opts && !f.opts.includes(v)) throw new Fail(`${f.label}: geçersiz seçim`);
    if (f.num && v && !/^\d+$/.test(v)) throw new Fail(`${f.label}: yalnızca rakam yazın`);
    if (['url', 'link', 'baseUrl', 'adres'].includes(f.key) && v && (!/^https?:\/\/[^\s"<>]+$/i.test(v) || (f.key !== 'adres' && LOCAL.test(v)))) throw new Fail(`${f.label}: geçerli bir internet adresi yazın`);
    next[f.key] = v;
  }
  if (name === 'genel' && next.adres && !next.adres.endsWith('/')) next.adres += '/';
  await db.q('INSERT INTO settings VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [name, next]);
  cache[name] = next;
}
