import crypto from 'node:crypto';
import { adres } from './guvenlik/index.js';
import { db } from './db.js';

export class Fail extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
export const must = (v, message, status) => { if (!v) throw new Fail(message, status); return v; };
export const str = (v, max = 200) => (typeof v === 'string' || typeof v === 'number' ? String(v).replaceAll('\0', '').trim().slice(0, max) : '');
export const int = (v, min = 0, max = 2e9) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
export const lira = (k) => (k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' TL';
const FOLD = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
export const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
export const fold = (s) => str(s, 5000).toLocaleLowerCase('tr').replace(/[çğıöşüâîû]/g, (c) => FOLD[c]);
export const slugify = (s) => fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'x';
export const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
export const same = (a, b) => crypto.timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));
export const email = (v) => { const e = str(v, 200).toLowerCase(); return /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(e) ? e : null; };
export const phone = (v) => { const d = str(v, 30).replace(/\D/g, '').replace(/^(00)?90/, '').replace(/^0/, ''); return /^[2-5]\d{9}$/.test(d) ? d : null; };
export const iban = (v) => { const s = str(v, 40).replace(/\s/g, '').toUpperCase(); if (!/^TR\d{24}$/.test(s)) return null; let r = 0; for (const ch of `${s.slice(4)}2927${s.slice(2, 4)}`) r = (r * 10 + Number(ch)) % 97; return r === 1 ? s : null; };
export const tckn = (v) => { const s = str(v, 11); if (!/^[1-9]\d{10}$/.test(s)) return null; const d = [...s].map(Number), odd = d[0] + d[2] + d[4] + d[6] + d[8], even = d[1] + d[3] + d[5] + d[7]; return (((odd * 7 - even) % 10) + 10) % 10 === d[9] && d.slice(0, 10).reduce((a, b) => a + b) % 10 === d[10] ? s : null; };
export const link = (v) => { const s = str(v, 500); return /^https?:\/\/[^\s"<>]+$/i.test(s) ? s : null; };

export { sifrele as hashPass, sifreDogru as checkPass, sifreEski as oldPass } from './guvenlik/index.js';
export async function newSession(userId, req) {
  const token = crypto.randomBytes(32).toString('hex');
  const from = ip(req), agent = str(req.get('user-agent'), 300);
  await db.q("INSERT INTO sessions (hash, user_id, expires_at, ip, agent) VALUES ($1,$2,now() + interval '30 days',$3,$4)", [sha(token), userId, from, agent]);
  await db.q('INSERT INTO logins (user_id, ok, ip, agent) VALUES ($1,true,$2,$3)', [userId, from, agent]);
  return token;
}
export async function loadUser(req, _res, next) {
  const t = (req.get('authorization') || '').replace(/^Bearer /, '');
  if (/^[a-f0-9]{64}$/.test(t)) {
    req.user = await db.one('SELECT u.*, s.mfa session_mfa, to_jsonb(c) co FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN companies c ON c.id = u.company_id WHERE s.hash = $1 AND s.expires_at > now() AND NOT u.blocked', [sha(t)]);
    req.sessionHash = sha(t);
    if (req.user && !(Date.now() - req.user.last_seen < 6e5)) db.q('UPDATE users SET last_seen = now() WHERE id = $1', [req.user.id]).catch(() => {});
  }
  next();
}
export const auth = (req, _res, next) => next(req.user ? undefined : new Fail('Önce giriş yapın', 401));
export const needsCode = (u) => u.role === 'admin' && !!u.totp && !u.session_mfa;
export const admin = (req, _res, next) => next(req.user?.role !== 'admin' ? new Fail('Yetkiniz yok', req.user ? 403 : 401) : needsCode(req.user) ? new Fail('Önce telefonunuzdaki doğrulama kodunu girin', 403) : undefined);

const hits = new Map();
setInterval(() => { const t = Date.now(); for (const [k, v] of hits) if (v.until < t) hits.delete(k); }, 60000).unref();
export const ip = (req) => adres(req);
export function limit(key, max, minutes) {
  let h = hits.get(key);
  if (!h || h.until < Date.now()) hits.set(key, h = { n: 0, until: Date.now() + minutes * 60000 });
  if (++h.n > max) throw new Fail('Çok fazla deneme yaptınız, biraz sonra tekrar deneyin', 429);
}
// Entegrasyon sifreleri veritabaninda sifreli durur
const KEY = crypto.createHash('sha256').update(`ayar:${process.env.ADMIN_KEY || process.env.DATABASE_URL}`).digest();
export function seal(text) { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', KEY, iv), d = Buffer.concat([c.update(text, 'utf8'), c.final()]); return `enc:${Buffer.concat([iv, c.getAuthTag(), d]).toString('base64')}`; }
export function unseal(v) {
  if (!String(v).startsWith('enc:')) return v;
  try { const b = Buffer.from(v.slice(4), 'base64'), d = crypto.createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return d.update(b.subarray(28), undefined, 'utf8') + d.final('utf8'); } catch { return ''; }
}
export const audit = (req, action, detail = '') => db.q('INSERT INTO audit (user_id, action, detail) VALUES ($1,$2,$3)', [req.user?.id, action, str(detail, 500)]);
// Firma tarafi: alici islemleri ve atolye islemleri ayri yetkilerdir
export const alici = (req, _res, next) => next(!req.user ? new Fail('Önce giriş yapın', 401) : !req.user.co ? new Fail('Önce firma bilgilerinizi girin', 403) : !req.user.co.is_buyer ? new Fail('Bu bölüm alıcı hesapları içindir', 403) : undefined);
export const atolye = (req, _res, next) => next(!req.user ? new Fail('Önce giriş yapın', 401) : !req.user.co || req.user.co.supplier === 'yok' ? new Fail('Bu bölüm atölye hesapları içindir', 403) : undefined);
export const firma = (req, _res, next) => next(!req.user ? new Fail('Önce giriş yapın', 401) : !req.user.co ? new Fail('Önce firma bilgilerinizi girin', 403) : undefined);
export const sahip = (req) => { if (req.user.co_role !== 'sahip') throw new Fail('Bunu yalnızca firma yöneticisi yapabilir', 403); };
export const kimlik = (req, ad = 'id') => must(int(req.params[ad], 1), 'Kayıt bulunamadı', 404);
// "1.299,90" / 1299.9 -> 1299.9 ; birim fiyatlar 4 haneye kadar
export const tutar = (v) => { let s = str(v, 24).replace(/\s|TL|₺|€|\$/gi, ''); if (!/^[\d.,]+$/.test(s)) return null; if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, ''); else if (s.includes(',')) s = s.replace(',', '.'); const n = Number(s); return Number.isFinite(n) && n > 0 && n < 1e9 ? Math.round(n * 1e4) / 1e4 : null; };
export const sayi = (v, min = 0, max = 1e6) => { if (v === '' || v === null || v === undefined || typeof v === 'boolean' || typeof v === 'object') return null; const n = Number(String(v).trim().replace(',', '.')); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
export const gunOf = (v) => { const s = str(v, 40); if (isDay(s)) return s; const m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(s), d = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''; return isDay(d) ? d : null; };
export const bugun = () => new Date().toLocaleDateString('sv', { timeZone: 'Europe/Istanbul' });
// Kucuk resimler <img> ile acildigi icin oturum yerine tahmin edilemez imza tasir
export const imza = (id) => crypto.createHmac('sha256', KEY).update(`resim:${id}`).digest('hex').slice(0, 24);
