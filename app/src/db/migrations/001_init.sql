-- All money columns are BIGINT paise. See docs/decisions.md.

CREATE TABLE users (
  id            SERIAL PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  failed_logins INT NOT NULL DEFAULT 0,
  locked_at     TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per user. Every order that touches money locks this row with SELECT ... FOR UPDATE.
CREATE TABLE funds (
  user_id         INT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  available_paise BIGINT NOT NULL CHECK (available_paise >= 0),
  blocked_paise   BIGINT NOT NULL DEFAULT 0 CHECK (blocked_paise >= 0),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Circuit limits are derived from prev_close_paise (+/-20%), so they are not stored.
CREATE TABLE instruments (
  symbol           TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  tick_size_paise  INT NOT NULL DEFAULT 5 CHECK (tick_size_paise > 0),
  prev_close_paise BIGINT NOT NULL CHECK (prev_close_paise > 0)
);

-- Latest price only. History lives in the WebSocket stream, not the DB.
CREATE TABLE prices (
  symbol     TEXT PRIMARY KEY REFERENCES instruments (symbol),
  ltp_paise  BIGINT NOT NULL CHECK (ltp_paise > 0),
  seq        BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE orders (
  id                  BIGSERIAL PRIMARY KEY,
  user_id             INT NOT NULL REFERENCES users (id),
  symbol              TEXT NOT NULL REFERENCES instruments (symbol),
  side                TEXT NOT NULL CHECK (side IN ('BUY', 'SELL')),
  type                TEXT NOT NULL CHECK (type IN ('MARKET', 'LIMIT', 'SL')),
  qty                 INT NOT NULL CHECK (qty > 0),
  price_paise         BIGINT,
  trigger_price_paise BIGINT,
  status              TEXT NOT NULL
    CHECK (status IN ('TRIGGER_PENDING', 'OPEN', 'EXECUTED', 'CANCELLED', 'REJECTED')),
  reject_reason       TEXT,
  -- What this order has blocked, so cancel releases exactly this amount.
  blocked_paise       BIGINT NOT NULL DEFAULT 0 CHECK (blocked_paise >= 0),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (type = 'MARKET' OR price_paise IS NOT NULL),
  CHECK (type = 'SL' OR trigger_price_paise IS NULL)
);

-- The matching engine scans live orders per symbol on every tick.
CREATE INDEX orders_live_by_symbol ON orders (symbol)
  WHERE status IN ('OPEN', 'TRIGGER_PENDING');
CREATE INDEX orders_by_user ON orders (user_id, created_at DESC);

-- from_status is NULL for the first event (order created).
CREATE TABLE order_events (
  id          BIGSERIAL PRIMARY KEY,
  order_id    BIGINT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  from_status TEXT,
  to_status   TEXT NOT NULL,
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX order_events_by_order ON order_events (order_id, id);

-- The row stays at qty 0 after a full sell so realized P&L is kept.
CREATE TABLE holdings (
  user_id            INT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  symbol             TEXT NOT NULL REFERENCES instruments (symbol),
  qty                INT NOT NULL CHECK (qty >= 0),
  avg_price_paise    BIGINT NOT NULL CHECK (avg_price_paise >= 0),
  realized_pnl_paise BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, symbol)
);

-- No partial fills, so one order has at most one trade. UNIQUE stops a double execution.
CREATE TABLE trades (
  id          BIGSERIAL PRIMARY KEY,
  order_id    BIGINT NOT NULL UNIQUE REFERENCES orders (id),
  qty         INT NOT NULL CHECK (qty > 0),
  price_paise BIGINT NOT NULL CHECK (price_paise > 0),
  executed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
