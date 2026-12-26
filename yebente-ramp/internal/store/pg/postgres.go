//go:build postgres

// Package pg is the durable Postgres store behind the `postgres` build
// tag. It is the ONLY place a third-party module appears (pgx's stdlib
// driver for database/sql — the standard library ships no Postgres
// driver), keeping the default sandbox/test build zero-dependency per
// the stdlib-only rule. Build with: go build -tags postgres ./...
package pg

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"

	"github.com/altradits/yebente-ramp/internal/crypto"
	"github.com/altradits/yebente-ramp/internal/orders"
	"github.com/altradits/yebente-ramp/internal/quotes"
	"github.com/altradits/yebente-ramp/internal/store"
)

type PG struct {
	db       *sql.DB
	accounts map[string]string // name -> id, lazily loaded
}

func New(dsn string) (*PG, error) {
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(10)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		return nil, fmt.Errorf("postgres ping: %w", err)
	}
	return &PG{db: db, accounts: map[string]string{}}, nil
}

var _ store.Store = (*PG)(nil)

func (p *PG) accountID(ctx context.Context, name string) (string, error) {
	// DB is safe for concurrent map reads after first load under no lock
	// worry here: sql.DB calls serialise; map race is benign-duplicate
	// loads. Use a plain query each posting group instead of caching
	// complexity: one indexed lookup per entry is fine at ramp scale.
	var id string
	err := p.db.QueryRowContext(ctx, "SELECT id FROM ledger_accounts WHERE name=$1", name).Scan(&id)
	if err != nil {
		return "", extendNotFound(err)
	}
	return id, nil
}

func extendNotFound(err error) error {
	if errors.Is(err, sql.ErrNoRows) {
		return store.ErrNotFound
	}
	return err
}

func joinCSV(v []string) string { return strings.Join(v, ",") }

func splitCSV(s string) []string {
	if s == "" {
		return nil
	}
	return strings.Split(s, ",")
}

// --- API keys ---------------------------------------------------------------

func (p *PG) CreateAPIKey(ctx context.Context, k *store.APIKey) error {
	if k.ID == "" {
		k.ID = crypto.NewUUID()
	}
	_, err := p.db.ExecContext(ctx, `
		INSERT INTO api_keys (id, key_hash, key_prefix, label, scopes, is_live, revoked_at, created_at)
		VALUES ($1,$2,$3,$4,string_to_array($5,','),$6,$7,$8)`,
		k.ID, k.KeyHash, k.KeyPrefix, k.Label, joinCSV(k.Scopes), k.IsLive, k.RevokedAt, k.CreatedAt)
	if err != nil && strings.Contains(err.Error(), "duplicate") {
		return store.ErrConflict
	}
	return err
}

func scanAPIKey(row interface{ Scan(...any) error }) (*store.APIKey, error) {
	var k store.APIKey
	var scopes string
	var revoked sql.NullTime
	if err := row.Scan(&k.ID, &k.KeyHash, &k.KeyPrefix, &k.Label, &scopes, &k.IsLive, &revoked, &k.CreatedAt); err != nil {
		return nil, extendNotFound(err)
	}
	k.Scopes = splitCSV(scopes)
	if revoked.Valid {
		k.RevokedAt = &revoked.Time
	}
	return &k, nil
}

const apiKeyCols = `id, key_hash, key_prefix, label, array_to_string(scopes, ','), is_live, revoked_at, created_at`

func (p *PG) GetAPIKeyByHash(ctx context.Context, hash string) (*store.APIKey, error) {
	return scanAPIKey(p.db.QueryRowContext(ctx, `SELECT `+apiKeyCols+` FROM api_keys WHERE key_hash=$1`, hash))
}

func (p *PG) GetAPIKey(ctx context.Context, id string) (*store.APIKey, error) {
	return scanAPIKey(p.db.QueryRowContext(ctx, `SELECT `+apiKeyCols+` FROM api_keys WHERE id=$1`, id))
}

// --- Quotes -----------------------------------------------------------------

func (p *PG) CreateQuote(ctx context.Context, q *quotes.Quote) error {
	if q.ID == "" {
		q.ID = crypto.NewUUID()
	}
	_, err := p.db.ExecContext(ctx, `
		INSERT INTO quotes (id, api_key_id, direction, kes_amount_cents, sats_amount, btc_kes_rate,
			spread_bps, fee_bps, fee_sats, fee_kes_cents, expires_at, consumed_at, created_at)
		VALUES ($1,$2,$3,$4,$5,($6::numeric/10000),$7,$8,$9,$10,$11,$12,$13)`,
		q.ID, nullStr(q.APIKeyID), string(q.Direction), q.KesAmountCents, q.SatsAmount, rateMicro(q.RateCentsPerBTC),
		q.SpreadBPS, q.FeeBPS, q.FeeSats, q.FeeKesCents, q.ExpiresAt, q.ConsumedAt, q.CreatedAt)
	return err
}

// rateMicro stores cents-per-BTC scaled so NUMERIC(20,8) holds KES/BTC:
// value passed is cents*100 (KES*10000) then /10000 in SQL => KES/BTC with
// 2dp precision from integer cents. Audit only.
func rateMicro(centsPerBTC int64) int64 { return centsPerBTC * 100 }

func scanQuote(row interface{ Scan(...any) error }) (*quotes.Quote, error) {
	var q quotes.Quote
	var dir string
	var apiKeyID sql.NullString
	var rate float64
	var consumed sql.NullTime
	if err := row.Scan(&q.ID, &apiKeyID, &dir, &q.KesAmountCents, &q.SatsAmount, &rate,
		&q.SpreadBPS, &q.FeeBPS, &q.FeeSats, &q.FeeKesCents, &q.ExpiresAt, &consumed, &q.CreatedAt); err != nil {
		return nil, extendNotFound(err)
	}
	q.Direction = orders.Direction(dir)
	if apiKeyID.Valid {
		q.APIKeyID = apiKeyID.String
	}
	q.RateCentsPerBTC = int64(rate*10000+0.5) / 100
	// rate stored as KES/BTC numeric from cents*100/10000 = cents/100 KES.
	// Recover cents: KES * 100.
	q.RateCentsPerBTC = int64(rate * 100)
	if consumed.Valid {
		q.ConsumedAt = &consumed.Time
	}
	return &q, nil
}

const quoteCols = `id, api_key_id, direction, kes_amount_cents, sats_amount, btc_kes_rate::float8, spread_bps, fee_bps, fee_sats, fee_kes_cents, expires_at, consumed_at, created_at`

func (p *PG) GetQuote(ctx context.Context, id string) (*quotes.Quote, error) {
	return scanQuote(p.db.QueryRowContext(ctx, `SELECT `+quoteCols+` FROM quotes WHERE id=$1`, id))
}

func (p *PG) ConsumeQuote(ctx context.Context, id string, now time.Time) error {
	res, err := p.db.ExecContext(ctx, `
		UPDATE quotes SET consumed_at=$2 WHERE id=$1 AND consumed_at IS NULL AND expires_at > $2`, id, now)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 1 {
		return nil
	}
	q, err := p.GetQuote(ctx, id)
	if err != nil {
		return err
	}
	return q.CheckUsable(now)
}

func nullStr(s string) any {
	if s == "" {
		return nil
	}
	return s
}
