-- Siparis tutarlari kurus (tam sayi), birim fiyatlar TL (NUMERIC, 4 hane) tutulur.
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value JSONB NOT NULL);
CREATE TABLE IF NOT EXISTS companies (id SERIAL PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'LIMITED_OR_JOINT_STOCK_COMPANY', legal_name TEXT, tax_office TEXT, tax_no TEXT, city TEXT, district TEXT, address TEXT, phone TEXT, email TEXT, website TEXT, iban TEXT, about TEXT, certs JSONB NOT NULL DEFAULT '[]', processes JSONB NOT NULL DEFAULT '[]',
  is_buyer BOOLEAN NOT NULL DEFAULT false, supplier TEXT NOT NULL DEFAULT 'yok' CHECK (supplier IN ('yok','bekliyor','onayli','red','askida')), supplier_note TEXT, yearly_rate REAL NOT NULL DEFAULT 30, approve_limit INT, submerchant_key TEXT, demo_group UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, phone TEXT, pass TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', company_id INT REFERENCES companies ON DELETE CASCADE, co_role TEXT NOT NULL DEFAULT 'uye',
  email_ok BOOLEAN NOT NULL DEFAULT false, phone_ok BOOLEAN NOT NULL DEFAULT false, blocked BOOLEAN NOT NULL DEFAULT false, totp TEXT, totp_step BIGINT NOT NULL DEFAULT 0, last_seen TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS users_company ON users (company_id);
CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id INT NOT NULL REFERENCES users ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL, ip TEXT, agent TEXT, mfa BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS logins (id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users ON DELETE CASCADE, ok BOOLEAN NOT NULL, ip TEXT, agent TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS tokens (id SERIAL PRIMARY KEY, kind TEXT NOT NULL, user_id INT NOT NULL REFERENCES users ON DELETE CASCADE, hash TEXT NOT NULL, data TEXT, attempts INT NOT NULL DEFAULT 0, expires_at TIMESTAMPTZ NOT NULL);
CREATE TABLE IF NOT EXISTS invites (hash TEXT PRIMARY KEY, company_id INT NOT NULL REFERENCES companies ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL);
CREATE TABLE IF NOT EXISTS notifications (id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users ON DELETE CASCADE, title TEXT NOT NULL, body TEXT, link TEXT, read BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS outbox (id SERIAL PRIMARY KEY, channel TEXT NOT NULL, recipient TEXT NOT NULL, subject TEXT, body TEXT NOT NULL, secret BOOLEAN NOT NULL DEFAULT false, status TEXT NOT NULL DEFAULT 'queued', attempts INT NOT NULL DEFAULT 0, error TEXT, next_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS audit (id SERIAL PRIMARY KEY, user_id INT, action TEXT NOT NULL, detail TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS machines (id SERIAL PRIMARY KEY, company_id INT NOT NULL REFERENCES companies ON DELETE CASCADE, name TEXT NOT NULL, kind TEXT NOT NULL, x REAL, y REAL, z REAL, max_dia REAL, max_len REAL, tolerance REAL, max_kg REAL, qty INT NOT NULL DEFAULT 1, year INT, materials JSONB NOT NULL DEFAULT '[]', active BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS machines_company ON machines (company_id);
CREATE TABLE IF NOT EXISTS parts (id SERIAL PRIMARY KEY, company_id INT NOT NULL REFERENCES companies ON DELETE CASCADE, code TEXT NOT NULL, code_key TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', note TEXT, spec JSONB NOT NULL DEFAULT '{}', archived BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (company_id, code_key));
CREATE TABLE IF NOT EXISTS files (id SERIAL PRIMARY KEY, company_id INT NOT NULL REFERENCES companies ON DELETE CASCADE, part_id INT REFERENCES parts ON DELETE CASCADE, order_id INT, kind TEXT NOT NULL, name TEXT NOT NULL, size INT NOT NULL, sha TEXT NOT NULL, gz BOOLEAN NOT NULL DEFAULT false, data BYTEA NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS files_part ON files (part_id);
CREATE INDEX IF NOT EXISTS files_order ON files (order_id);
CREATE INDEX IF NOT EXISTS files_company ON files (company_id);
CREATE TABLE IF NOT EXISTS prices (id SERIAL PRIMARY KEY, company_id INT NOT NULL REFERENCES companies ON DELETE CASCADE, part_id INT NOT NULL REFERENCES parts ON DELETE CASCADE, kind TEXT NOT NULL CHECK (kind IN ('teklif','alim')), supplier_name TEXT NOT NULL, supplier_key TEXT NOT NULL, supplier_company_id INT REFERENCES companies ON DELETE SET NULL,
  qty INT NOT NULL CHECK (qty > 0), unit NUMERIC(16,4) NOT NULL CHECK (unit > 0), currency TEXT NOT NULL DEFAULT 'TRY', rate NUMERIC(14,6) NOT NULL DEFAULT 1, unit_try NUMERIC(18,4) NOT NULL CHECK (unit_try > 0), day DATE NOT NULL, doc TEXT, source TEXT NOT NULL DEFAULT 'elle', quote_item_id INT, quote_id INT, reviewed BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS prices_part ON prices (part_id);
CREATE INDEX IF NOT EXISTS prices_company ON prices (company_id, day);
CREATE TABLE IF NOT EXISTS rfqs (id SERIAL PRIMARY KEY, company_id INT NOT NULL REFERENCES companies ON DELETE CASCADE, title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'taslak' CHECK (status IN ('taslak','acik','kapandi','sonuclandi','iptal')), visibility TEXT NOT NULL DEFAULT 'pazar', nda BOOLEAN NOT NULL DEFAULT false, deadline DATE NOT NULL, need_by DATE, city TEXT, certs JSONB NOT NULL DEFAULT '[]', note TEXT, published_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS rfqs_status ON rfqs (status, deadline);
CREATE TABLE IF NOT EXISTS rfq_items (id SERIAL PRIMARY KEY, rfq_id INT NOT NULL REFERENCES rfqs ON DELETE CASCADE, part_id INT NOT NULL REFERENCES parts, qty INT NOT NULL CHECK (qty > 0), order_id INT);
CREATE INDEX IF NOT EXISTS rfq_items_rfq ON rfq_items (rfq_id);
CREATE INDEX IF NOT EXISTS rfq_items_part ON rfq_items (part_id);
CREATE TABLE IF NOT EXISTS rfq_invites (rfq_id INT NOT NULL REFERENCES rfqs ON DELETE CASCADE, company_id INT NOT NULL REFERENCES companies ON DELETE CASCADE, PRIMARY KEY (rfq_id, company_id));
CREATE TABLE IF NOT EXISTS ndas (rfq_id INT NOT NULL REFERENCES rfqs ON DELETE CASCADE, company_id INT NOT NULL REFERENCES companies ON DELETE CASCADE, user_id INT, ip TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (rfq_id, company_id));
CREATE TABLE IF NOT EXISTS file_views (id SERIAL PRIMARY KEY, file_id INT NOT NULL REFERENCES files ON DELETE CASCADE, company_id INT NOT NULL REFERENCES companies ON DELETE CASCADE, user_id INT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS quotes (id SERIAL PRIMARY KEY, rfq_id INT NOT NULL REFERENCES rfqs ON DELETE CASCADE, company_id INT REFERENCES companies ON DELETE CASCADE, supplier_name TEXT NOT NULL, supplier_key TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'gonderildi' CHECK (status IN ('gonderildi','geri_cekildi','kabul','kismi','red')), lead_days INT NOT NULL, valid_until DATE, note TEXT, revision INT NOT NULL DEFAULT 1, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS quotes_one ON quotes (rfq_id, company_id) WHERE company_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS quote_items (id SERIAL PRIMARY KEY, quote_id INT NOT NULL REFERENCES quotes ON DELETE CASCADE, rfq_item_id INT NOT NULL REFERENCES rfq_items ON DELETE CASCADE, unit NUMERIC(16,4) NOT NULL CHECK (unit > 0), UNIQUE (quote_id, rfq_item_id));
CREATE TABLE IF NOT EXISTS orders (id SERIAL PRIMARY KEY, no TEXT UNIQUE NOT NULL, rfq_id INT NOT NULL REFERENCES rfqs ON DELETE CASCADE, quote_id INT NOT NULL REFERENCES quotes ON DELETE CASCADE, buyer_id INT NOT NULL REFERENCES companies ON DELETE CASCADE, supplier_id INT REFERENCES companies ON DELETE CASCADE, supplier_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'odeme' CHECK (status IN ('odeme','uretim','kalite','kargoda','teslim','tamam','sorun','iptal')), subtotal BIGINT NOT NULL, vat BIGINT NOT NULL, total BIGINT NOT NULL, commission BIGINT NOT NULL DEFAULT 0, provider TEXT NOT NULL DEFAULT 'dogrudan', pay_token TEXT, payment_id TEXT, pay_ref TEXT, test_mode BOOLEAN NOT NULL DEFAULT false, paid_at TIMESTAMPTZ, refunded_at TIMESTAMPTZ, payout_at TIMESTAMPTZ,
  address JSONB NOT NULL, due DATE, carrier TEXT, tracking_no TEXT, shipped_at TIMESTAMPTZ, delivered_at TIMESTAMPTZ, done_at TIMESTAMPTZ, problem TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS orders_token ON orders (pay_token) WHERE pay_token IS NOT NULL;
CREATE INDEX IF NOT EXISTS orders_buyer ON orders (buyer_id);
CREATE INDEX IF NOT EXISTS orders_supplier ON orders (supplier_id);
CREATE TABLE IF NOT EXISTS order_items (id SERIAL PRIMARY KEY, order_id INT NOT NULL REFERENCES orders ON DELETE CASCADE, part_id INT NOT NULL REFERENCES parts, qty INT NOT NULL, unit NUMERIC(16,4) NOT NULL, total BIGINT NOT NULL);
CREATE INDEX IF NOT EXISTS order_items_order ON order_items (order_id);
CREATE INDEX IF NOT EXISTS order_items_part ON order_items (part_id);
CREATE TABLE IF NOT EXISTS order_events (id SERIAL PRIMARY KEY, order_id INT NOT NULL REFERENCES orders ON DELETE CASCADE, text TEXT NOT NULL, by_side TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS messages (id SERIAL PRIMARY KEY, rfq_id INT NOT NULL REFERENCES rfqs ON DELETE CASCADE, supplier_id INT NOT NULL REFERENCES companies ON DELETE CASCADE, user_id INT REFERENCES users ON DELETE SET NULL, from_buyer BOOLEAN NOT NULL, text TEXT NOT NULL, read BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS messages_thread ON messages (rfq_id, supplier_id);
CREATE TABLE IF NOT EXISTS reviews (order_id INT PRIMARY KEY REFERENCES orders ON DELETE CASCADE, supplier_id INT NOT NULL REFERENCES companies ON DELETE CASCADE, quality INT NOT NULL CHECK (quality BETWEEN 1 AND 5), delivery INT NOT NULL CHECK (delivery BETWEEN 1 AND 5), contact INT NOT NULL CHECK (contact BETWEEN 1 AND 5), text TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS rates (code TEXT NOT NULL, month TEXT NOT NULL, rate NUMERIC(14,6) NOT NULL, PRIMARY KEY (code, month));

-- Sac isleme, fiyat listesi, adet kademesi, karsi teklif, revizyon, kalite ve anlasmazlik
ALTER TABLE machines ADD COLUMN IF NOT EXISTS limits JSONB NOT NULL DEFAULT '{}';
ALTER TABLE machines ADD COLUMN IF NOT EXISTS ton REAL;
ALTER TABLE parts ADD COLUMN IF NOT EXISTS rev INT NOT NULL DEFAULT 1;
ALTER TABLE files ADD COLUMN IF NOT EXISTS rev INT NOT NULL DEFAULT 1;
ALTER TABLE files ADD COLUMN IF NOT EXISTS etiket TEXT;
CREATE TABLE IF NOT EXISTS part_revs (part_id INT NOT NULL REFERENCES parts ON DELETE CASCADE, rev INT NOT NULL, spec JSONB NOT NULL, note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (part_id, rev));
ALTER TABLE rfqs ADD COLUMN IF NOT EXISTS kalite JSONB NOT NULL DEFAULT '{}';
ALTER TABLE rfq_items ADD COLUMN IF NOT EXISTS kademe JSONB NOT NULL DEFAULT '[]';
ALTER TABLE rfq_items ADD COLUMN IF NOT EXISTS rev INT NOT NULL DEFAULT 1;
ALTER TABLE quote_items ADD COLUMN IF NOT EXISTS kademe JSONB NOT NULL DEFAULT '{}';
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS otomatik BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS karsi JSONB;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS karsi_say INT NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS kalite JSONB NOT NULL DEFAULT '{}';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS numune TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS indirim BIGINT NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS indirim_iade BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS rev INT NOT NULL DEFAULT 1;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS spec JSONB;
CREATE TABLE IF NOT EXISTS price_lists (company_id INT PRIMARY KEY REFERENCES companies ON DELETE CASCADE, rules JSONB NOT NULL, mode TEXT NOT NULL DEFAULT 'kapali' CHECK (mode IN ('kapali','onay','otomatik')), max_total INT, min_total INT, lead_days INT NOT NULL DEFAULT 10, valid_days INT NOT NULL DEFAULT 15, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
ALTER TABLE price_lists ADD COLUMN IF NOT EXISTS nda JSONB;
CREATE TABLE IF NOT EXISTS disputes (id SERIAL PRIMARY KEY, order_id INT NOT NULL REFERENCES orders ON DELETE CASCADE, acan TEXT NOT NULL, onceki TEXT NOT NULL, neden TEXT NOT NULL, istek TEXT NOT NULL, tutar BIGINT, metin TEXT NOT NULL, yanit TEXT, oneri TEXT, oneri_tutar BIGINT, durum TEXT NOT NULL DEFAULT 'acik' CHECK (durum IN ('acik','oneri','hakem','kapandi')), sonuc TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), closed_at TIMESTAMPTZ);
CREATE UNIQUE INDEX IF NOT EXISTS disputes_acik ON disputes (order_id) WHERE durum <> 'kapandi';
CREATE TABLE IF NOT EXISTS yz_kullanim (id SERIAL PRIMARY KEY, company_id INT REFERENCES companies ON DELETE CASCADE, user_id INT, ok BOOLEAN NOT NULL, girdi INT NOT NULL DEFAULT 0, cikti INT NOT NULL DEFAULT 0, hata TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS yz_gun ON yz_kullanim (created_at);
