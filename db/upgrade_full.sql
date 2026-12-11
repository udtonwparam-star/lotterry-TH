ALTER TABLE users
  ADD COLUMN IF NOT EXISTS credit_limit NUMERIC(12,2) NOT NULL DEFAULT 100000.00,
  ADD COLUMN IF NOT EXISTS current_balance NUMERIC(12,2) NOT NULL DEFAULT 0.00;

CREATE TABLE IF NOT EXISTS chat_bindings (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform VARCHAR(20) NOT NULL CHECK (platform IN ('telegram', 'line')),
  chat_id VARCHAR(120) UNIQUE NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS overflow_items (
  id BIGSERIAL PRIMARY KEY,
  draw_id INT NOT NULL REFERENCES draws(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id),
  bet_type_code VARCHAR(30) NOT NULL REFERENCES bet_types(code),
  number VARCHAR(3) NOT NULL,
  overflow_amount NUMERIC(12,2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'forwarded', 'kept')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ledger_transactions (
  id BIGSERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id),
  draw_id INT REFERENCES draws(id),
  tx_type VARCHAR(20) NOT NULL CHECK (tx_type IN ('bet_net', 'payout_win', 'settlement_pay', 'adjustment')),
  amount NUMERIC(12,2) NOT NULL,
  note VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_user_created ON ledger_transactions(user_id, created_at DESC);
