CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(60) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  display_name VARCHAR(120) NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'keyer' CHECK (role IN ('admin', 'keyer', 'agent')),
  discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE lottery_markets (
  id SERIAL PRIMARY KEY,
  code VARCHAR(40) UNIQUE NOT NULL,
  category VARCHAR(20) NOT NULL CHECK (category IN ('govt', 'lao', 'hanoi', 'stock')),
  name VARCHAR(120) NOT NULL,
  round_label VARCHAR(60),
  default_close_time TIME,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE bet_types (
  id SERIAL PRIMARY KEY,
  code VARCHAR(30) UNIQUE NOT NULL,
  name VARCHAR(80) NOT NULL,
  digit_length INT NOT NULL,
  default_payout NUMERIC(10,2) NOT NULL,
  allow_discount BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE draws (
  id SERIAL PRIMARY KEY,
  market_id INT NOT NULL REFERENCES lottery_markets(id),
  draw_code VARCHAR(80) UNIQUE NOT NULL,
  draw_name VARCHAR(150) NOT NULL,
  draw_date DATE NOT NULL,
  open_at TIMESTAMPTZ NOT NULL,
  close_at TIMESTAMPTZ NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'settled', 'cancelled')),
  result_3_top VARCHAR(3),
  result_2_down VARCHAR(2),
  result_3_front TEXT,
  result_3_back TEXT,
  settled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_draws_market_date ON draws(market_id, draw_date);
CREATE INDEX idx_draws_status ON draws(status);

CREATE TABLE number_rules (
  id SERIAL PRIMARY KEY,
  draw_id INT NOT NULL REFERENCES draws(id) ON DELETE CASCADE,
  bet_type_code VARCHAR(30) NOT NULL,
  number VARCHAR(3) NOT NULL,
  rule_type VARCHAR(20) NOT NULL CHECK (rule_type IN ('closed', 'half_pay', 'custom_rate')),
  custom_payout NUMERIC(10,2),
  no_discount BOOLEAN NOT NULL DEFAULT FALSE,
  max_amount NUMERIC(12,2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (draw_id, bet_type_code, number)
);

CREATE INDEX idx_number_rules_draw_num ON number_rules(draw_id, number);

CREATE TABLE slips (
  id BIGSERIAL PRIMARY KEY,
  slip_no VARCHAR(40) UNIQUE NOT NULL,
  draw_id INT NOT NULL REFERENCES draws(id),
  user_id INT NOT NULL REFERENCES users(id),
  customer_note VARCHAR(150),
  raw_text TEXT NOT NULL,
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_discount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  net_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_win NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_slips_draw_user ON slips(draw_id, user_id);

CREATE TABLE slip_items (
  id BIGSERIAL PRIMARY KEY,
  slip_id BIGINT NOT NULL REFERENCES slips(id) ON DELETE CASCADE,
  draw_id INT NOT NULL REFERENCES draws(id),
  bet_type_code VARCHAR(30) NOT NULL REFERENCES bet_types(code),
  number VARCHAR(3) NOT NULL,
  amount NUMERIC(10,2) NOT NULL,
  discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  discount_amount NUMERIC(10,2) NOT NULL DEFAULT 0.00,
  net_amount NUMERIC(10,2) NOT NULL,
  payout_rate NUMERIC(10,2) NOT NULL,
  is_blocked_rate BOOLEAN NOT NULL DEFAULT FALSE,
  is_win BOOLEAN,
  win_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_slip_items_draw_type_num ON slip_items(draw_id, bet_type_code, number);
CREATE INDEX idx_slip_items_slip_id ON slip_items(slip_id);

INSERT INTO bet_types (code, name, digit_length, default_payout, allow_discount) VALUES
  ('3_top',    '3 ตัวบน (เต็ง)',  3, 900.00, TRUE),
  ('3_tod',    '3 ตัวโต๊ด',        3, 150.00, TRUE),
  ('3_front',  '3 ตัวหน้า',        3, 450.00, TRUE),
  ('3_back',   '3 ตัวล่าง',        3, 450.00, TRUE),
  ('2_top',    '2 ตัวบน',          2,  95.00, TRUE),
  ('2_down',   '2 ตัวล่าง',        2,  95.00, TRUE),
  ('run_top',  'วิ่งบน',           1,   3.20, TRUE),
  ('run_down', 'วิ่งล่าง',         1,   4.20, TRUE);

INSERT INTO lottery_markets (code, category, name, round_label, default_close_time) VALUES
  ('thai_govt',        'govt',  'หวยรัฐบาลไทย',         'งวดวันที่ 1 และ 16',   '15:20:00'),
  ('lao_pathana',      'lao',   'หวยลาวพัฒนา',          'รอบค่ำ 20:30 น.',       '20:10:00'),
  ('hanoi_special',    'hanoi', 'หวยฮานอยพิเศษ',        'รอบเย็น 17:30 น.',      '17:10:00'),
  ('hanoi_normal',     'hanoi', 'หวยฮานอยปกติ',         'รอบค่ำ 18:30 น.',      '18:10:00'),
  ('hanoi_vip',        'hanoi', 'หวยฮานอย VIP',         'รอบดึก 19:30 น.',      '19:10:00'),
  ('stock_th_morning', 'stock', 'หุ้นไทยรอบเช้า',        'ปิดตลาดเช้า',          '09:50:00'),
  ('stock_th_noon',    'stock', 'หุ้นไทยรอบเที่ยง',      'ปิดตลาดเที่ยง',        '12:20:00'),
  ('stock_th_after',   'stock', 'หุ้นไทยรอบบ่าย',        'ปิดตลาดบ่าย',          '14:20:00'),
  ('stock_th_evening', 'stock', 'หุ้นไทยรอบเย็น',        'ปิดตลาดเย็น',          '16:25:00'),
  ('stock_nikkei_m',   'stock', 'หุ้นนิเคอิรอบเช้า',     'ปิดตลาดเช้า',          '09:20:00'),
  ('stock_hangseng_m', 'stock', 'หุ้นฮั่งเส็งรอบเช้า',    'ปิดตลาดเช้า',          '10:50:00');
