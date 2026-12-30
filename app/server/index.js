import { readFileSync } from 'node:fs';
import express from 'express';
import { db, migrate } from './db.js';
import { Fail, ip, loadUser } from './lib.js';
import { feature, loadSettings, mod } from './settings.js';
import { flushOutbox } from './messaging.js';
import { gunluk, odemeSor, temizle } from './isler.js';
import { loadRates } from './market.js';
import { guvenlik } from './guvenlik/index.js';
import auth from './routes/auth.js';
import parca from './routes/parca.js';
import talep from './routes/talep.js';
import atolye from './routes/atolye.js';
import siparis from './routes/siparis.js';
import firma from './routes/firma.js';
import admin from './routes/admin.js';

const { PORT = 5100, FACTORY_ANALYTICS_URL, PROJECT_CODE } = process.env;
await migrate(); await loadSettings();
const app = express();
// CAD dosyasi tarayicida WebAssembly ile okunur; script-src'ye yalnizca bunun izni eklenir
guvenlik(app, { istek: 1500, yazma: 400, json: { '/api/parts': '11mb', '/api/orders': '11mb', '/api/prices/ice': '8mb' }, formKabul: ['/api/odeme/donus'], csp: { 'script-src': ["'wasm-unsafe-eval'"] } }); // rotalardan once kalmali
app.get('/api/health', async (_req, res) => { await db.one('SELECT 1'); res.json({ ok: true, db: 'postgres' }); });
app.use('/api', loadUser);
app.use('/api/auth', auth);
app.use('/api/admin', admin);
app.use('/api', (req, _res, next) => next(feature('bakim') && req.user?.role !== 'admin' && !/^\/(config|odeme)/.test(req.path) ? new Fail('Sitemiz kısa süreliğine bakımda', 503) : undefined));
app.use('/api', firma);
app.use('/api', parca);
app.use('/api', talep);
app.use('/api', atolye);
app.use('/api', siparis);
app.use('/api', (_req, _res, next) => next(new Fail('Bulunamadı', 404)));
app.use((req, _res, next) => {
  if (FACTORY_ANALYTICS_URL && req.method === 'GET' && req.path === '/' && !/HealthCheck|HeadlessChrome/.test(req.get('user-agent') || ''))
    fetch(FACTORY_ANALYTICS_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Real-IP': ip(req), 'User-Agent': req.get('user-agent') || '' }, body: JSON.stringify({ project_code: PROJECT_CODE }) }).catch(() => {});
  next();
});
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
let html = ''; const page = () => { html ||= readFileSync('dist/index.html', 'utf8'); return html.replace(/<title>.*?<\/title>/, () => `<title>${esc(mod('genel').ad)}</title>`); };
app.use('/assets', express.static('dist/assets', { immutable: true, maxAge: '1y', index: false }));
app.use(express.static('dist', { index: false }));
app.use((req, res) => { if (/^admin\./.test(req.hostname)) res.set({ 'X-Robots-Tag': 'noindex', 'X-Frame-Options': 'DENY' }); res.set('Cache-Control', 'no-cache').type('html').send(page()); });
app.use((err, _req, res, _next) => {
  // Istek surerken bagli kayit silinmis (or. firma hesabini kapatmis): sunucu hatasi degil
  if (err?.code === '23503') err = new Fail('Bu kayıt artık yok. Sayfayı yenileyin.', 409);
  if (!(err instanceof Fail) && !(err.status < 500)) console.error(err);
  res.status(err.status || 500).json({ error: err instanceof Fail ? err.message : err.status === 413 ? 'Dosya çok büyük (sıkıştırılmış hâli en çok 8 MB)' : err.status < 500 ? 'Geçersiz istek' : 'Sunucu hatası' });
});
app.listen(Number(PORT), '127.0.0.1', () => console.log(`dinleniyor 127.0.0.1:${PORT}`));

const every = (sec, fn) => { let busy = false; setInterval(async () => { if (busy) return; busy = true; try { await fn(); } catch (e) { console.error(fn.name, e.message); } busy = false; }, sec * 1000); };
every(10, flushOutbox); every(60, odemeSor); every(300, gunluk); every(1800, temizle); every(3600, loadRates);
loadRates().catch((e) => console.error('kur', e.message)); gunluk().catch((e) => console.error('gunluk', e.message));
