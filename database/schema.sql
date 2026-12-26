-- Skema Inti Web PPOB (PostgreSQL)
-- Menggunakan NUMERIC(14,2) untuk seluruh nominal uang agar bebas galat floating-point.

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(254) UNIQUE NOT NULL,
  phone VARCHAR(30),
  role VARCHAR(20) NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'reseller', 'admin', 'mod', 'owner', 'developer', 'finance')),
  password_hash VARCHAR(160),
  early_access BOOLEAN NOT NULL DEFAULT FALSE,
  session_version INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash VARCHAR(160);
ALTER TABLE users ADD COLUMN IF NOT EXISTS early_access BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ALTER COLUMN email TYPE VARCHAR(254);
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
UPDATE users SET role = 'user' WHERE role = 'member';
ALTER TABLE users ALTER COLUMN role SET DEFAULT 'user';
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('user', 'reseller', 'admin', 'mod', 'owner', 'developer', 'finance'));

CREATE TABLE IF NOT EXISTS wallets (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  balance NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wallet_mutations (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  ref_id VARCHAR(80) NOT NULL,
  type VARCHAR(20) NOT NULL CHECK (type IN ('deposit', 'debit', 'refund')),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  balance_before NUMERIC(14, 2) NOT NULL,
  balance_after NUMERIC(14, 2) NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_mutations_user_created
  ON wallet_mutations (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS products (
  buyer_sku_code VARCHAR(64) PRIMARY KEY,
  product_name VARCHAR(180) NOT NULL,
  category VARCHAR(80) NOT NULL,
  brand VARCHAR(80) NOT NULL,
  product_type VARCHAR(20) NOT NULL CHECK (product_type IN ('prepaid', 'postpaid')),
  seller_name VARCHAR(120),
  base_price NUMERIC(14, 2) NOT NULL DEFAULT 0,
  markup_price NUMERIC(14, 2) NOT NULL DEFAULT 1500,
  sell_price NUMERIC(14, 2) GENERATED ALWAYS AS (base_price + markup_price) STORED,
  buyer_product_status BOOLEAN NOT NULL DEFAULT TRUE,
  seller_product_status BOOLEAN NOT NULL DEFAULT TRUE,
  description TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_type_category
  ON products (product_type, category, brand);

CREATE TABLE IF NOT EXISTS transactions (
  id BIGSERIAL PRIMARY KEY,
  ref_id VARCHAR(80) UNIQUE NOT NULL,
  user_id BIGINT REFERENCES users(id),
  buyer_sku_code VARCHAR(64) NOT NULL REFERENCES products(buyer_sku_code),
  product_type VARCHAR(20) NOT NULL CHECK (product_type IN ('prepaid', 'postpaid')),
  customer_no VARCHAR(80) NOT NULL,
  customer_name VARCHAR(160),
  base_price NUMERIC(14, 2) NOT NULL DEFAULT 0,
  admin_fee NUMERIC(14, 2) NOT NULL DEFAULT 0,
  sell_price NUMERIC(14, 2) NOT NULL DEFAULT 0,
  payment_method VARCHAR(30) NOT NULL DEFAULT 'direct' CHECK (payment_method IN ('wallet', 'direct')),
  status VARCHAR(24) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('unpaid', 'pending', 'processing', 'success', 'failed', 'refunded')),
  sn TEXT,
  provider_rc VARCHAR(16),
  provider_message TEXT,
  inquiry_payload JSONB,
  provider_response JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Kepemilikan pesanan dan bukti pembayaran. ALTER dipakai agar aman untuk database yang sudah ada.
-- Transaksi lama tanpa owner_hash tidak dapat dibuka lewat API publik.
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS user_id BIGINT REFERENCES users(id);
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS owner_hash CHAR(64);
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS payment_ref VARCHAR(120);
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;

-- Batas modal, jadwal cek ulang, dan penanda untuk petugas
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS max_cost NUMERIC(14, 2);
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS check_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS next_check_at TIMESTAMPTZ;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS review_at TIMESTAMPTZ;
-- Hanya diisi bila hasil pemasok bertentangan dengan status yang sudah tercatat
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS review_note TEXT;

-- Dana yang disetujui admin untuk dikembalikan dari pesanan yang tercatat berhasil. Kosong setelah diputuskan
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS refund_amount NUMERIC(14, 2);

ALTER TABLE products ADD COLUMN IF NOT EXISTS supplier VARCHAR(20) NOT NULL DEFAULT 'legacy';
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS supplier VARCHAR(20) NOT NULL DEFAULT 'legacy';

-- Pilihan admin untuk menjual produk ini. Sinkronisasi pemasok tidak pernah menimpanya
ALTER TABLE products ADD COLUMN IF NOT EXISTS shop_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE products ALTER COLUMN supplier DROP DEFAULT;
ALTER TABLE transactions ALTER COLUMN supplier DROP DEFAULT;
UPDATE transactions SET next_check_at = NULL, review_at = COALESCE(review_at, NOW())
WHERE (supplier NOT IN ('vipayment','premiumkita') OR product_type <> 'prepaid')
  AND paid_at IS NOT NULL AND status IN ('pending','processing') AND next_check_at IS NOT NULL;
UPDATE products SET shop_active = FALSE WHERE supplier NOT IN ('vipayment','premiumkita') OR product_type <> 'prepaid';

-- Pengaturan dari dashboard admin: whatsapp, premium_markup
CREATE TABLE IF NOT EXISTS settings (
  key VARCHAR(60) PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transactions_next_check
  ON transactions (next_check_at) WHERE status = 'processing';

-- Satu pembayaran hanya boleh melunasi satu pesanan
CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_payment_ref
  ON transactions (payment_ref);

CREATE INDEX IF NOT EXISTS idx_transactions_status_created
  ON transactions (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_user_created
  ON transactions (user_id, created_at DESC) WHERE user_id IS NOT NULL;

-- Tagihan QRIS di MeldaPay. Satu pesanan bisa punya beberapa tagihan, tetapi hanya satu yang terbuka.
-- provider_id adalah invoice_id MeldaPay, satu-satunya penghubung antara uang yang masuk dan pesanan.
CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY,
  ref_id VARCHAR(80) NOT NULL REFERENCES transactions(ref_id),
  provider_id VARCHAR(120) UNIQUE,
  livemode BOOLEAN NOT NULL,
  amount INTEGER NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'creating'
    CHECK (status IN ('creating', 'pending', 'succeeded', 'expired', 'failed', 'canceled', 'rejected')),
  qr_string TEXT,
  fee INTEGER,
  expires_at TIMESTAMPTZ,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  next_check_at TIMESTAMPTZ,
  review_at TIMESTAMPTZ,
  review_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE payments ADD COLUMN IF NOT EXISTS qr_string TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS fee INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_one_open
  ON payments (ref_id) WHERE status IN ('creating', 'pending');
CREATE INDEX IF NOT EXISTS idx_payments_next_check
  ON payments (next_check_at) WHERE next_check_at IS NOT NULL;

-- Keputusan admin atas pesanan bermasalah. Hanya ditambah, tidak pernah diubah.
-- payment_id diisi bila keputusannya tentang satu pembayaran, misalnya uang yang masuk dua kali.
CREATE TABLE IF NOT EXISTS order_resolutions (
  id BIGSERIAL PRIMARY KEY,
  ref_id VARCHAR(80) NOT NULL REFERENCES transactions(ref_id),
  payment_id UUID REFERENCES payments(id),
  action VARCHAR(20) NOT NULL CHECK (action IN ('refunded', 'delivered', 'dismissed')),
  amount NUMERIC(14, 2) NOT NULL,
  status_before VARCHAR(24) NOT NULL,
  note TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Rekening yang dipakai, disamarkan
ALTER TABLE order_resolutions ADD COLUMN IF NOT EXISTS target VARCHAR(80);
CREATE INDEX IF NOT EXISTS idx_order_resolutions_ref
  ON order_resolutions (ref_id);

-- Rekening tujuan pengembalian dana, diisi pembeli di invoice. Dihapus setelah pengembaliannya dicatat
CREATE TABLE IF NOT EXISTS refund_targets (
  ref_id VARCHAR(80) PRIMARY KEY REFERENCES transactions(ref_id),
  bank VARCHAR(40) NOT NULL,
  account VARCHAR(30) NOT NULL,
  holder VARCHAR(80) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS webhook_logs (
  id BIGSERIAL PRIMARY KEY,
  source VARCHAR(40) NOT NULL,
  event_name VARCHAR(60),
  user_agent VARCHAR(120),
  signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
  ref_id VARCHAR(80),
  payload JSONB NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Early Access: akun hanya dapat dibuat lewat undangan admin, tanpa batas jumlah akun.
CREATE TABLE IF NOT EXISTS early_access_accounts (
  id BIGSERIAL PRIMARY KEY,
  email VARCHAR(254) UNIQUE,
  password_hash VARCHAR(160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS early_access_invites (
  id BIGSERIAL PRIMARY KEY,
  token_hash CHAR(64) UNIQUE NOT NULL,
  label VARCHAR(80) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  redeemed_at TIMESTAMPTZ,
  email VARCHAR(254),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO users (name, email, password_hash, role, early_access)
SELECT LEFT(SPLIT_PART(email, '@', 1), 120), email, password_hash, 'user', TRUE
FROM early_access_accounts
WHERE email IS NOT NULL AND password_hash IS NOT NULL
ON CONFLICT (email) DO NOTHING;

INSERT INTO wallets (user_id)
SELECT id FROM users
ON CONFLICT (user_id) DO NOTHING;

-- Niskala team access

CREATE TABLE IF NOT EXISTS team_members (
 user_id BIGINT PRIMARY KEY REFERENCES users(id),
 role VARCHAR(20) NOT NULL CHECK (role IN ('owner','admin','mod','developer','finance')),
 invite_hash TEXT, expires_at TIMESTAMPTZ,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE team_members DROP COLUMN IF EXISTS secret;
ALTER TABLE team_members DROP COLUMN IF EXISTS last_step;
ALTER TABLE team_members DROP COLUMN IF EXISTS recovery_hash;
CREATE UNIQUE INDEX IF NOT EXISTS team_one_owner ON team_members(role) WHERE role='owner';
CREATE TABLE IF NOT EXISTS team_sessions (
 digest TEXT PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES team_members(user_id) ON DELETE CASCADE,
 version INTEGER NOT NULL, expires_at TIMESTAMPTZ NOT NULL, touched TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS team_session_user ON team_sessions(user_id);
CREATE TABLE IF NOT EXISTS team_events (
 id BIGSERIAL PRIMARY KEY, actor BIGINT, role VARCHAR(20) NOT NULL, action TEXT NOT NULL,
 target TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS team_refunds (
 id BIGSERIAL PRIMARY KEY, ref_id VARCHAR(80) NOT NULL, amount INTEGER NOT NULL CHECK (amount > 0),
 note TEXT NOT NULL, requester BIGINT NOT NULL, reviewer BIGINT, decision TEXT CHECK (decision IN ('approved','rejected')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), decided_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS team_one_pending ON team_refunds(ref_id) WHERE decision IS NULL;
CREATE TABLE IF NOT EXISTS request_limits (
 digest TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS request_limit_expiry ON request_limits(expires_at);

CREATE TABLE IF NOT EXISTS team_adjustments (
  id BIGSERIAL PRIMARY KEY,
  customer BIGINT NOT NULL REFERENCES users(id),
  requester BIGINT NOT NULL,
  reviewer BIGINT,
  delta INTEGER NOT NULL CHECK (delta<>0),
  balance_before NUMERIC(14,2) NOT NULL,
  note TEXT NOT NULL,
  decision TEXT CHECK (decision IN ('approved','rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS team_one_adjustment ON team_adjustments(customer) WHERE decision IS NULL;
