import crypto from 'node:crypto';
import { Router } from 'express';
import { db, tx } from '../db.js';
import { Fail, audit, auth, checkPass, email, firma, hashPass, ip, limit, must, needsCode, newSession, oldPass, phone, sahip, same, sha, str } from '../lib.js';
import { feature, mod, saveModule } from '../settings.js';
import { notify, notifyCo, queue, siteUrl, smsOn } from '../messaging.js';
import { checkCode } from '../totp.js';
import { ornekKur } from '../ornek.js';

const r = Router();
const coGor = (c) => c && { id: c.id, name: c.name, is_buyer: c.is_buyer, supplier: c.supplier, supplier_note: c.supplier_note, demo: !!c.demo_group, yearly_rate: c.yearly_rate };
export const me = (u) => ({ id: u.id, email: u.email, name: u.name, phone: u.phone, role: u.role, email_ok: u.email_ok, phone_ok: u.phone_ok, co_role: u.co_role, company: coGor(u.co), ...(u.role === 'admin' ? { totp: !!u.totp, need_code: needsCode(u) } : {}) });
const full = (id) => db.one('SELECT u.*, to_jsonb(c) co FROM users u LEFT JOIN companies c ON c.id = u.company_id WHERE u.id = $1', [id]);
const pass = (v) => { if (typeof v !== 'string' || v.length < 8 || v.length > 200) throw new Fail('Şifre en az 8 karakter olmalı'); return v; };
async function code(kind, user, minutes) {
  const c = String(crypto.randomInt(100000, 1000000));
  await db.q('DELETE FROM tokens WHERE kind = $1 AND user_id = $2', [kind, user.id]);
  await db.q("INSERT INTO tokens (kind, user_id, hash, data, expires_at) VALUES ($1,$2,$3,$4, now() + interval '1 minute' * $5)", [kind, user.id, sha(c), kind === 'phone' ? user.phone : user.email, minutes]);
  return c;
}
async function useCode(kind, userId, value) {
  const t = await db.one('UPDATE tokens SET attempts = attempts + 1 WHERE kind = $1 AND user_id = $2 AND expires_at > now() AND attempts < 5 RETURNING *', [kind, userId]);
  if (!t || !same(t.hash, sha(str(value, 10)))) throw new Fail('Kod hatalı veya süresi dolmuş');
  await db.q('DELETE FROM tokens WHERE id = $1', [t.id]);
  return t;
}
const sendVerify = async (u) => queue(db, 'email', u.email, 'E-posta onay kodunuz', `Onay kodunuz: ${await code('email', u, 60)}\nKod 1 saat geçerlidir.`, true);
const davetli = async (t, kod) => kod ? must(await t.one('DELETE FROM invites WHERE hash = $1 AND expires_at > now() RETURNING company_id', [sha(kod)]), 'Davet bağlantısı geçersiz veya süresi dolmuş') : null;

r.post('/register', async (req, res) => {
  limit(`kayit:${ip(req)}`, 8, 60);
  const b = req.body || {}, davet = str(b.davet, 80), name = must(str(b.name, 100), 'Adınızı yazın'), mail = must(email(b.email), 'Geçerli bir e-posta yazın'), tel = b.phone ? must(phone(b.phone), 'Geçerli bir telefon yazın') : null;
  if (!davet && !feature('kayit')) throw new Fail('Yeni üyelik şu an kapalı', 403);
  pass(b.password); must(b.terms === true, 'Üyelik sözleşmesini onaylayın');
  const side = b.side === 'atolye' ? 'atolye' : 'alici', sahis = b.tur === 'sahis', coName = davet ? '' : sahis ? name : str(b.company, 120) || name, h = await hashPass(b.password);
  const id = await tx(async (t) => {
    const d = await davetli(t, davet);
    const co = d ? d.company_id : (await t.one('INSERT INTO companies (name, is_buyer, supplier, phone, email, kind) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [coName, side === 'alici', side === 'atolye' ? (feature('atolye_onayi') ? 'bekliyor' : 'onayli') : 'yok', tel, mail, sahis ? 'PERSONAL' : 'LIMITED_OR_JOINT_STOCK_COMPANY'])).id;
    const u = await t.one('INSERT INTO users (email, name, phone, pass, company_id, co_role) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (email) DO NOTHING RETURNING id', [mail, name, tel, h, co, d ? 'uye' : 'sahip']);
    return must(u, 'Bu e-posta zaten kayıtlı, giriş yapın', 409).id;
  });
  const u = await full(id); await sendVerify(u);
  if (davet) await notifyCo(db, u.company_id, 'Ekibinize biri katıldı', `${name} davetinizi kabul etti.`, '/firma/ekip', { mail: false });
  res.json({ token: await newSession(id, req), user: me(u) });
});
r.post('/login', async (req, res) => {
  const mail = str(req.body?.email).toLowerCase();
  limit(`giris:${ip(req)}`, 30, 15); limit(`giris:${mail}`, 10, 15);
  const u = await db.one('SELECT * FROM users WHERE email = $1', [mail]);
  if (!(await checkPass(str(req.body?.password, 200), u?.pass)) || !u) { if (u) await db.q('INSERT INTO logins (user_id, ok, ip, agent) VALUES ($1,false,$2,$3)', [u.id, ip(req), str(req.get('user-agent'), 300)]); throw new Fail('E-posta veya şifre hatalı', 401); }
  if (u.blocked) throw new Fail('Hesabınız kapatılmış, site yönetimiyle görüşün', 403);
  if (oldPass(u.pass)) await db.q('UPDATE users SET pass = $2 WHERE id = $1', [u.id, await hashPass(req.body.password)]);
  if (u.role === 'admin' && await db.one('SELECT 1 FROM logins WHERE user_id = $1 AND ok', [u.id]) && !(await db.one('SELECT 1 FROM logins WHERE user_id = $1 AND ok AND ip = $2', [u.id, ip(req)]))) await notify(db, u.id, 'Yönetim hesabınıza yeni bir yerden girildi', `IP: ${ip(req)}. Siz değilseniz şifrenizi hemen değiştirin.`, '/hesap');
  res.json({ token: await newSession(u.id, req), user: me(await full(u.id)) });
});
// Uye olmadan deneme: ziyaretciye ozel, 24 saat sonra silinen ornek firma ve atolyeler
r.post('/ornek', async (req, res) => {
  if (!feature('ornek')) throw new Fail('Örnek hesap kapalı', 403); limit(`ornek:${ip(req)}`, 6, 60); limit('ornek', 60, 60);
  const k = await ornekKur(); res.json({ token: await newSession(req.body?.side === 'atolye' ? k.atolye : k.alici, req), user: me(await full(req.body?.side === 'atolye' ? k.atolye : k.alici)) });
});
r.post('/ornek-gecis', firma, async (req, res) => {
  const g = must(req.user.co.demo_group, 'Yalnızca örnek hesapta kullanılır', 403), u = must(await db.one("SELECT u.id FROM users u JOIN companies c ON c.id = u.company_id WHERE c.demo_group = $1 AND u.id <> $2 AND c.is_buyer <> $3 AND u.pass <> 'x:x' ORDER BY u.id LIMIT 1", [g, req.user.id, req.user.co.is_buyer]), 'Örnek hesap bulunamadı', 404);
  await db.q('DELETE FROM sessions WHERE hash = $1', [req.sessionHash]); res.json({ token: await newSession(u.id, req), user: me(await full(u.id)) });
});
r.post('/logout', auth, async (req, res) => { await db.q('DELETE FROM sessions WHERE hash = $1', [req.sessionHash]); res.json({ ok: true }); });
r.get('/me', auth, async (req, res) => {
  const n = await db.one('SELECT (SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND NOT read) unread', [req.user.id]);
  res.json({ ...me(req.user), ...n, sms: smsOn(), mail: mod('eposta').on });
});
r.post('/forgot', async (req, res) => {
  const mail = str(req.body?.email).toLowerCase(); limit(`unut:${ip(req)}`, 10, 60); limit(`unut:${mail}`, 4, 60);
  if (!mod('eposta').on) throw new Fail(`Şifre sıfırlama e-postası şu an gönderilemiyor. ${mod('genel').eposta ? `${mod('genel').eposta} adresine yazın.` : 'Site yönetimiyle görüşün.'}`, 503);
  const u = await db.one('SELECT * FROM users WHERE email = $1 AND NOT blocked', [mail]);
  if (u) await queue(db, 'email', u.email, 'Şifre sıfırlama kodunuz', `Kodunuz: ${await code('reset', u, 20)}\nGiriş sayfasındaki “Şifremi unuttum” bölümüne yazın. Kod 20 dakika geçerlidir. Bu isteği siz yapmadıysanız dikkate almayın.`, true);
  res.json({ ok: true }); // hesap var mi yok mu belli edilmez
});
r.post('/reset', async (req, res) => {
  limit(`sifirla:${ip(req)}`, 15, 60); pass(req.body?.password);
  const u = await db.one('SELECT * FROM users WHERE email = $1 AND NOT blocked', [str(req.body?.email).toLowerCase()]);
  if (!u) throw new Fail('Kod hatalı veya süresi dolmuş');
  await useCode('reset', u.id, req.body?.code);
  await db.q('UPDATE users SET pass = $2, email_ok = true WHERE id = $1', [u.id, await hashPass(req.body.password)]);
  await db.q('DELETE FROM sessions WHERE user_id = $1', [u.id]);
  res.json({ token: await newSession(u.id, req), user: me(await full(u.id)) });
});
r.post('/verify-send', auth, async (req, res) => { limit(`kod:${req.user.id}`, 5, 60); if (!mod('eposta').on) throw new Fail('E-posta gönderimi kapalı', 503); await sendVerify(req.user); res.json({ ok: true }); });
r.post('/verify', auth, async (req, res) => { const t = await useCode('email', req.user.id, req.body?.code); if (t.data !== req.user.email) throw new Fail('Bilginiz değişmiş, yeni kod isteyin'); await db.q('UPDATE users SET email_ok = true WHERE id = $1', [req.user.id]); res.json({ ok: true }); });
r.put('/profile', auth, async (req, res) => {
  const b = req.body || {}, tel = b.phone ? must(phone(b.phone), 'Geçerli bir telefon yazın') : null;
  await db.q('UPDATE users SET name = $2, phone = $3 WHERE id = $1', [req.user.id, must(str(b.name, 100), 'Adınızı yazın'), tel]); res.json(me(await full(req.user.id)));
});
r.put('/password', auth, async (req, res) => {
  limit(`sifre:${req.user.id}`, 8, 60); if (req.user.co?.demo_group) throw new Fail('Örnek hesapta şifre değiştirilemez', 403); pass(req.body?.password);
  if (!(await checkPass(str(req.body?.old, 200), req.user.pass))) throw new Fail('Mevcut şifre hatalı');
  await db.q('UPDATE users SET pass = $2 WHERE id = $1', [req.user.id, await hashPass(req.body.password)]);
  await db.q('DELETE FROM sessions WHERE user_id = $1 AND hash <> $2', [req.user.id, req.sessionHash]);
  await notify(db, req.user.id, 'Şifreniz değiştirildi', 'Bu işlemi siz yapmadıysanız hemen site yönetimiyle görüşün.', '/hesap'); res.json({ ok: true });
});
// Hesap silme: kisisel bilgiler temizlenir; firmada baska uye yoksa parcalar ve dosyalar da silinir
r.post('/delete', auth, async (req, res) => {
  limit(`sil:${req.user.id}`, 5, 60); const u = req.user;
  if (!(await checkPass(str(req.body?.password, 200), u.pass))) throw new Fail('Şifre hatalı');
  if (u.role === 'admin') throw new Fail('Yönetici hesabı buradan silinemez');
  if (u.company_id && await db.one("SELECT 1 FROM orders WHERE (buyer_id = $1 OR supplier_id = $1) AND status NOT IN ('tamam','iptal')", [u.company_id])) throw new Fail('Firmanızın devam eden siparişi var, önce tamamlanmalı', 409);
  await tx(async (t) => {
    const son = u.company_id && !(await t.one('SELECT 1 FROM users WHERE company_id = $1 AND id <> $2 AND NOT blocked', [u.company_id, u.id]));
    if (u.co_role === 'sahip' && u.company_id && !son && !(await t.one("SELECT 1 FROM users WHERE company_id = $1 AND id <> $2 AND co_role = 'sahip' AND NOT blocked", [u.company_id, u.id]))) throw new Fail('Önce Ekip sayfasından başka birini firma yöneticisi yapın', 409);
    for (const x of ['sessions', 'tokens', 'logins', 'notifications']) await t.q(`DELETE FROM ${x} WHERE user_id = $1`, [u.id]);
    // Tamamlanan siparis kayitlari yasal olarak saklanir; siparisi olmayan firma butunuyle silinir
    if (son && !(await t.one('SELECT 1 FROM orders WHERE buyer_id = $1 OR supplier_id = $1', [u.company_id]))) { await t.q('DELETE FROM rfqs WHERE company_id = $1', [u.company_id]); await t.q('DELETE FROM users WHERE id = $1', [u.id]); await t.q('DELETE FROM companies WHERE id = $1', [u.company_id]); return; }
    if (son) { await t.q("DELETE FROM files WHERE company_id = $1 AND order_id IS NULL", [u.company_id]); await t.q("UPDATE rfqs SET status = 'iptal' WHERE company_id = $1 AND status IN ('acik','taslak','kapandi')", [u.company_id]); await t.q("UPDATE companies SET supplier = CASE WHEN supplier = 'yok' THEN 'yok' ELSE 'askida' END, iban = NULL, phone = NULL, email = NULL, about = NULL WHERE id = $1", [u.company_id]); }
    await t.q("UPDATE users SET email = 'silindi-' || id || '@silindi.invalid', name = 'Silinmiş üye', phone = NULL, pass = 'x:x', blocked = true, company_id = NULL WHERE id = $1", [u.id]);
  });
  res.json({ ok: true });
});
// Yonetici olma: kurulumla gelen anahtari bilen kisi yetkili olur. Telefonunu kaybeden yonetici de dogrulamayi bununla sifirlar.
const checkKey = (req) => { limit(`yonetici:${ip(req)}`, 8, 60); if (!process.env.ADMIN_KEY || !same(str(req.body?.key, 200), process.env.ADMIN_KEY)) throw new Fail('Anahtar hatalı', 403); };
r.post('/admin-setup', async (req, res) => {
  checkKey(req); const b = req.body || {}, mail = must(email(b.email), 'Geçerli bir e-posta yazın'); pass(b.password);
  let u = await db.one('SELECT * FROM users WHERE email = $1', [mail]);
  if (u && (u.blocked || !(await checkPass(b.password, u.pass)))) throw new Fail('Bu e-posta zaten üye; o hesabın şifresini yazın', 401);
  if (!u) u = await db.one('INSERT INTO users (email, name, pass) VALUES ($1,$2,$3) RETURNING *', [mail, must(str(b.name, 100), 'Adınızı yazın'), await hashPass(b.password)]);
  await db.q("UPDATE users SET role = 'admin', totp = NULL WHERE id = $1", [u.id]);
  const base = str(b.base, 300); if (!siteUrl() && URL.canParse(base) && new URL(base).host === String(req.get('host')).replace(/^admin\./, '')) await saveModule('genel', { values: { adres: base } });
  req.user = u; await audit(req, 'Yönetici yetkisi alındı'); res.json({ token: await newSession(u.id, req), user: me(await full(u.id)) });
});
r.post('/admin-code', auth, async (req, res) => { limit(`dogrulama:${req.user.id}`, 10, 15); if (req.user.role !== 'admin' || !req.user.totp || !(await checkCode(req.user, req.body?.code))) throw new Fail('Kod hatalı', 400); await db.q('UPDATE sessions SET mfa = true WHERE hash = $1', [req.sessionHash]); res.json({ ok: true }); });
// Ekip
r.get('/ekip', firma, async (req, res) => res.json(await db.q('SELECT id, name, email, co_role, blocked, last_seen FROM users WHERE company_id = $1 ORDER BY id', [req.user.company_id])));
r.post('/davet', firma, async (req, res) => { sahip(req); limit(`davet:${req.user.company_id}`, 20, 60); const k = crypto.randomBytes(20).toString('hex'); await db.q("INSERT INTO invites VALUES ($1,$2, now() + interval '7 days')", [sha(k), req.user.company_id]); res.json({ kod: k }); });
r.put('/ekip/:id', firma, async (req, res) => {
  sahip(req); const id = Number(req.params.id); must(Number.isSafeInteger(id) && id > 0 && id < 2e9 && id !== req.user.id, 'Bu üye değiştirilemez', 404);
  const rol = req.body?.co_role === 'sahip' ? 'sahip' : 'uye', kapali = req.body?.blocked === true;
  must(await db.one("UPDATE users SET co_role = $3, blocked = $4 WHERE id = $1 AND company_id = $2 AND role <> 'admin' RETURNING id", [id, req.user.company_id, rol, kapali]), 'Üye bulunamadı', 404);
  if (kapali) await db.q('DELETE FROM sessions WHERE user_id = $1', [id]); res.json({ ok: true });
});
export default r;
