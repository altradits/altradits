-- 0001_init.sql: Ye₿ente Ramp initial schema.
-- Money rules: BIGINT minor units everywhere (KES cents, satoshis).
-- NUMERIC is audit-only (quote rate). Runtime math is integer-only in Go.
-- Run: psql "$DATABASE_URL" -f migrations/0001_init.sql
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------- api_keys
-- key_hash is SHA-256 hex of the secret. key_prefix is the public part
-- shown to callers (sk_test_… / rk_live_…). Plaintext secrets never stored.
CREATE TABLE api_keys (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key_hash    TEXT NOT NULL UNIQUE,
    key_prefix  TEXT NOT NULL,
    label       TEXT NOT NULL DEFAULT '',
    scopes      TEXT[] NOT NULL DEFAULT '{}',
    is_live     BOOLEAN NOT NULL DEFAULT FALSE,
    revoked_at  TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX api_keys_active_idx ON api_keys (key_hash) WHERE revoked_at IS NULL;
COMMENT ON COLUMN api_keys.scopes IS 'Subset of {quotes:read, ramp:initiate, ramp:read, webhooks:manage}';

-- ------------------------------------------------------------------- quotes
CREATE TABLE quotes (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    api_key_id      UUID REFERENCES api_keys(id),
    direction       TEXT NOT NULL CHECK (direction IN ('onramp','offramp_phone','offramp_till','offramp_paybill')),
    kes_amount_cents BIGINT NOT NULL CHECK (kes_amount_cents > 0),
    sats_amount     BIGINT NOT NULL CHECK (sats_amount > 0),
    btc_kes_rate    NUMERIC(20,8) NOT NULL,          -- KES per BTC, audit only
    spread_bps      INTEGER NOT NULL CHECK (spread_bps >= 0),
    fee_bps         INTEGER NOT NULL DEFAULT 0 CHECK (fee_bps >= 0),
    fee_sats        BIGINT NOT NULL DEFAULT 0 CHECK (fee_sats >= 0),
    fee_kes_cents   BIGINT NOT NULL DEFAULT 0 CHECK (fee_kes_cents >= 0),
    expires_at      TIMESTAMPTZ NOT NULL,
    consumed_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX quotes_expires_idx ON quotes (expires_at) WHERE consumed_at IS NULL;

-- ------------------------------------------------------------------ orders
CREATE TABLE orders (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quote_id                    UUID NOT NULL REFERENCES quotes(id),
    api_key_id                  UUID REFERENCES api_keys(id),
    direction                   TEXT NOT NULL CHECK (direction IN ('onramp','offramp_phone','offramp_till','offramp_paybill')),
    state                       TEXT NOT NULL DEFAULT 'quoted'
                                CHECK (state IN ('quoted','pending_payment','funded','settling','settled','failed','refunding','refunded','expired')),
    kes_amount_cents            BIGINT NOT NULL CHECK (kes_amount_cents > 0),
    sats_amount                 BIGINT NOT NULL CHECK (sats_amount > 0),
    fee_sats                    BIGINT NOT NULL DEFAULT 0 CHECK (fee_sats >= 0),
    fee_kes_cents               BIGINT NOT NULL DEFAULT 0 CHECK (fee_kes_cents >= 0),
    phone_number                TEXT,                -- MSISDN, 2547… form
    bolt11_invoice              TEXT,                -- on-ramp payout target (bolt11)
    lightning_address           TEXT,                -- on-ramp payout target (user@domain)
    payment_hash                TEXT,                -- hex SHA-256, hold invoices
    preimage_encrypted          BYTEA,               -- AES-256-GCM, see internal/crypto
    till_number                 TEXT,
    paybill_number              TEXT,
    account_ref                 TEXT,
    daraja_checkout_request_id  TEXT,
    daraja_conversation_id      TEXT,
    daraja_transaction_id       TEXT,
    lnd_payment_id              TEXT,
    failure_code                TEXT,
    failure_reason              TEXT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    funded_at                   TIMESTAMPTZ,
    settled_at                  TIMESTAMPTZ,
    failed_at                   TIMESTAMPTZ
);
CREATE UNIQUE INDEX orders_payment_hash_idx ON orders (payment_hash) WHERE payment_hash IS NOT NULL;
CREATE INDEX orders_state_updated_idx ON orders (state, updated_at);
CREATE INDEX orders_phone_idx ON orders (phone_number);
CREATE INDEX orders_daraja_checkout_idx ON orders (daraja_checkout_request_id) WHERE daraja_checkout_request_id IS NOT NULL;
CREATE INDEX orders_daraja_conversation_idx ON orders (daraja_conversation_id) WHERE daraja_conversation_id IS NOT NULL;

-- --------------------------------------------------- order_state_transitions
-- Append-only audit. Every FSM move writes one row, actor says who moved it.
CREATE TABLE order_state_transitions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id    UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    from_state  TEXT,
    to_state    TEXT NOT NULL,
    reason      TEXT NOT NULL DEFAULT '',
    actor       TEXT NOT NULL CHECK (actor IN ('api','callback','worker','reconciliation','system')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX order_state_transitions_order_idx ON order_state_transitions (order_id, created_at);
-- Append-only: block UPDATE/DELETE for non-superuser application roles.
REVOKE UPDATE, DELETE ON order_state_transitions FROM PUBLIC;

-- ------------------------------------------------------------------- ledger
-- Double-entry: every posting group (one posting_group UUID) balances per
-- asset. Invariant enforced in application code inside one transaction and
-- asserted by the reconciliation worker. amount is always positive;
-- direction carries the sign.
CREATE TABLE ledger_accounts (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name        TEXT NOT NULL UNIQUE,
    asset       TEXT NOT NULL CHECK (asset IN ('KES','SATS')),
    type        TEXT NOT NULL CHECK (type IN ('asset','liability','revenue','equity')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO ledger_accounts (name, asset, type) VALUES
    ('mpesa_float_kes',    'KES',  'asset'),
    ('daraja_in_transit_kes','KES','asset'),
    ('user_kes_liability', 'KES',  'liability'),
    ('merchant_kes_liability','KES','liability'),
    ('revenue_fees_kes',   'KES',  'revenue'),
    ('suspense_kes',       'KES',  'asset'),
    ('conversion_kes',     'KES',  'equity'),
    ('lnd_outbound_sats',  'SATS', 'asset'),
    ('lnd_inbound_sats',   'SATS', 'asset'),
    ('user_sats_liability','SATS', 'liability'),
    ('revenue_fees_sats',  'SATS', 'revenue'),
    ('suspense_sats',      'SATS', 'asset'),
    ('conversion_sats',    'SATS', 'equity');

CREATE TABLE ledger_entries (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    posting_group   UUID NOT NULL,               -- one balanced group per money move
    order_id        UUID REFERENCES orders(id),
    account_id      UUID NOT NULL REFERENCES ledger_accounts(id),
    asset           TEXT NOT NULL CHECK (asset IN ('KES','SATS')),
    direction       TEXT NOT NULL CHECK (direction IN ('debit','credit')),
    amount          BIGINT NOT NULL CHECK (amount > 0),
    idempotency_key TEXT NOT NULL,               -- unique per posting group
    memo            TEXT NOT NULL DEFAULT '',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (posting_group, account_id, direction, idempotency_key)
);
CREATE INDEX ledger_entries_order_idx ON ledger_entries (order_id, created_at);
CREATE INDEX ledger_entries_group_idx ON ledger_entries (posting_group);
CREATE INDEX ledger_entries_account_idx ON ledger_entries (account_id, created_at);
REVOKE UPDATE, DELETE ON ledger_entries FROM PUBLIC;

CREATE VIEW ledger_balances AS
SELECT a.id AS account_id, a.name, a.asset, a.type,
       COALESCE(SUM(CASE WHEN e.direction = 'debit' THEN e.amount ELSE -e.amount END), 0) AS balance
FROM ledger_accounts a
LEFT JOIN ledger_entries e ON e.account_id = a.id
GROUP BY a.id, a.name, a.asset, a.type;

-- --------------------------------------------------------- idempotency_keys
CREATE TABLE idempotency_keys (
    key             TEXT NOT NULL,               -- client Idempotency-Key (UUID text)
    api_key_id      UUID NOT NULL REFERENCES api_keys(id),
    endpoint        TEXT NOT NULL,
    request_hash    TEXT NOT NULL,               -- SHA-256 of canonical method+path+body
    response_status INTEGER NOT NULL,
    response_body   JSONB NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at      TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '24 hours'),
    PRIMARY KEY (api_key_id, key)
);
CREATE INDEX idempotency_keys_expiry_idx ON idempotency_keys (expires_at);

-- -------------------------------------------------------------- webhooks
-- secret_encrypted: AES-256-GCM of the endpoint secret (shown once, at create).
CREATE TABLE webhook_endpoints (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    api_key_id       UUID NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
    url              TEXT NOT NULL,
    secret_encrypted BYTEA NOT NULL,
    events           TEXT[] NOT NULL DEFAULT '{}',
    is_active        BOOLEAN NOT NULL DEFAULT TRUE,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE webhook_deliveries (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    endpoint_id    UUID NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
    event_type     TEXT NOT NULL,
    order_id       UUID REFERENCES orders(id),
    payload        JSONB NOT NULL,
    signature      TEXT NOT NULL DEFAULT '',
    attempt_count  INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_status_code INTEGER,
    last_error     TEXT NOT NULL DEFAULT '',
    delivered_at   TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX webhook_deliveries_due_idx ON webhook_deliveries (next_attempt_at)
    WHERE delivered_at IS NULL;

-- ------------------------------------------------------- daraja_callbacks
-- Raw callback audit log. Written before any processing so dropped or
-- replayed callbacks can be reconstructed. Never updated after insert.
CREATE TABLE daraja_callbacks (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kind            TEXT NOT NULL CHECK (kind IN ('stk','b2c_result','b2c_timeout','b2b_result','b2b_timeout','status','unknown')),
    order_id        UUID REFERENCES orders(id),
    checkout_request_id TEXT,
    originator_conversation_id TEXT,
    conversation_id TEXT,
    daraja_transaction_id TEXT,
    result_code     INTEGER,
    raw_body        JSONB NOT NULL,
    source_ip       TEXT NOT NULL DEFAULT '',
    processed_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX daraja_callbacks_order_idx ON daraja_callbacks (order_id, created_at);
CREATE INDEX daraja_callbacks_checkout_idx ON daraja_callbacks (checkout_request_id);
REVOKE UPDATE, DELETE ON daraja_callbacks FROM PUBLIC;

-- --------------------------------------------------------- liquidity pool
-- mpesa_float is the operator-maintained Daraja float mirror (reconciliation
-- refreshes it from TransactionStatus/B2C balances where available).
CREATE TABLE mpesa_float (
    id              INTEGER PRIMARY KEY CHECK (id = 1),
    balance_cents   BIGINT NOT NULL DEFAULT 0,
    updated_by      TEXT NOT NULL DEFAULT 'system',
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO mpesa_float (id, balance_cents) VALUES (1, 0);

CREATE TABLE liquidity_snapshots (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mpesa_float_kes_cents BIGINT NOT NULL DEFAULT 0,
    lnd_outbound_sats    BIGINT NOT NULL DEFAULT 0,
    lnd_inbound_sats     BIGINT NOT NULL DEFAULT 0,
    captured_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX liquidity_snapshots_captured_idx ON liquidity_snapshots (captured_at DESC);

-- --------------------------------------------------------------------- jobs
-- Transactional outbox: state transition + ledger posting + job enqueue in
-- one DB transaction. Workers claim due jobs with FOR UPDATE SKIP LOCKED.
CREATE TABLE jobs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id        UUID REFERENCES orders(id) ON DELETE CASCADE,
    kind            TEXT NOT NULL CHECK (kind IN (
                        'onramp_payout','offramp_disburse','refund_b2c',
                        'settle_hold_invoice','cancel_hold_invoice',
                        'webhook_deliver','reconciliation_probe')),
    payload         JSONB NOT NULL DEFAULT '{}',
    status          TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','running','done','failed')),
    attempts        INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_error      TEXT NOT NULL DEFAULT '',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX jobs_due_idx ON jobs (next_attempt_at) WHERE status = 'pending';

-- No keys are seeded by migration. In sandbox mode the server creates its
-- documented sk_test_ demo key in memory; live keys are minted by operators
-- outside migrations and only their SHA-256 hashes are stored.

COMMIT;

