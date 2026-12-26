-- Exclusive to the test shop. No FK or jobs pointing to real orders.
CREATE TABLE IF NOT EXISTS ns_test_orders (
  invoice TEXT PRIMARY KEY,
  owner_hash TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('local','sandbox')),
  intent UUID NOT NULL UNIQUE,
  amount INTEGER NOT NULL CHECK (amount = 21000),
  provider_id TEXT UNIQUE,
  checkout_url TEXT,
  status TEXT NOT NULL CHECK (status IN ('creating','pending','succeeded','failed','expired','canceled','review')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ns_orders_owner ON ns_test_orders(owner_hash,mode,created_at DESC);
CREATE TABLE IF NOT EXISTS ns_test_events (
  event_id TEXT PRIMARY KEY,
  invoice TEXT NOT NULL REFERENCES ns_test_orders(invoice),
  received_status TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ns_test_receipts (
  invoice TEXT PRIMARY KEY REFERENCES ns_test_orders(invoice),
  provider_id TEXT NOT NULL UNIQUE,
  amount INTEGER NOT NULL CHECK(amount=21000),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
