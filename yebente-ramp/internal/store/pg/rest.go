//go:build postgres

package pg

import (
	"context"
	"database/sql"
	"strings"
	"time"

	"github.com/altradits/yebente-ramp/internal/crypto"
	"github.com/altradits/yebente-ramp/internal/ledger"
	"github.com/altradits/yebente-ramp/internal/orders"
	"github.com/altradits/yebente-ramp/internal/quotes"
	"github.com/altradits/yebente-ramp/internal/store"
)

// --- Idempotency --------------------------------------------------------------

func (p *PG) GetIdempotency(ctx context.Context, apiKeyID, key string) (*store.IdemRecord, error) {
	var r store.IdemRecord
	err := p.db.QueryRowContext(ctx, `
		SELECT key, api_key_id, endpoint, request_hash, response_status, response_body, expires_at
		FROM idempotency_keys WHERE api_key_id=$1 AND key=$2`, apiKeyID, key).
		Scan(&r.Key, &r.APIKeyID, &r.Endpoint, &r.RequestHash, &r.Status, &r.Body, &r.ExpiresAt)
	if err != nil {
		return nil, extendNotFound(err)
	}
	if time.Now().UTC().After(r.ExpiresAt) {
		return nil, store.ErrNotFound
	}
	return &r, nil
}

func (p *PG) PutIdempotency(ctx context.Context, r *store.IdemRecord) error {
	if len(r.Body) == 0 {
		r.Body = []byte("{}")
	}
	_, err := p.db.ExecContext(ctx, `
		INSERT INTO idempotency_keys (key, api_key_id, endpoint, request_hash, response_status, response_body, expires_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7)`,
		r.Key, r.APIKeyID, r.Endpoint, r.RequestHash, r.Status, r.Body, r.ExpiresAt)
	if err != nil && strings.Contains(err.Error(), "duplicate") {
		return store.ErrConflict
	}
	return err
}

func (p *PG) UpdateIdempotency(ctx context.Context, r *store.IdemRecord) error {
	res, err := p.db.ExecContext(ctx, `
		UPDATE idempotency_keys SET response_status=$3, response_body=$4, expires_at=$5
		WHERE api_key_id=$1 AND key=$2`, r.APIKeyID, r.Key, r.Status, r.Body, r.ExpiresAt)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return store.ErrNotFound
	}
	return nil
}

// --- Webhooks -----------------------------------------------------------------

func (p *PG) CreateWebhookEndpoint(ctx context.Context, e *store.WebhookEndpoint) error {
	if e.ID == "" {
		e.ID = crypto.NewUUID()
	}
	if e.CreatedAt.IsZero() {
		e.CreatedAt = time.Now().UTC()
	}
	_, err := p.db.ExecContext(ctx, `
		INSERT INTO webhook_endpoints (id, api_key_id, url, secret_encrypted, events, is_active, created_at)
		VALUES ($1,$2,$3,$4,string_to_array($5,','),$6,$7)`,
		e.ID, e.APIKeyID, e.URL, e.SecretEncrypted, joinCSV(e.Events), e.IsActive, e.CreatedAt)
	return err
}

func scanEndpoint(row interface{ Scan(...any) error }) (*store.WebhookEndpoint, error) {
	var e store.WebhookEndpoint
	var events string
	if err := row.Scan(&e.ID, &e.APIKeyID, &e.URL, &e.SecretEncrypted, &events, &e.IsActive, &e.CreatedAt); err != nil {
		return nil, extendNotFound(err)
	}
	e.Events = splitCSV(events)
	return &e, nil
}

const endpointCols = `id, api_key_id, url, secret_encrypted, array_to_string(events, ','), is_active, created_at`

func (p *PG) ListWebhookEndpoints(ctx context.Context, apiKeyID string) ([]*store.WebhookEndpoint, error) {
	rows, err := p.db.QueryContext(ctx, `SELECT `+endpointCols+` FROM webhook_endpoints WHERE api_key_id=$1`, apiKeyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*store.WebhookEndpoint
	for rows.Next() {
		e, err := scanEndpoint(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

func (p *PG) GetWebhookEndpoint(ctx context.Context, id string) (*store.WebhookEndpoint, error) {
	return scanEndpoint(p.db.QueryRowContext(ctx, `SELECT `+endpointCols+` FROM webhook_endpoints WHERE id=$1`, id))
}

func insertDelivery(ctx context.Context, ex execer, d *store.WebhookDelivery) error {
	if len(d.PayloadJSON) == 0 {
		d.PayloadJSON = []byte("{}")
	}
	if d.ID == "" {
		d.ID = crypto.NewUUID()
	}
	if d.NextAttemptAt.IsZero() {
		d.NextAttemptAt = time.Now().UTC()
	}
	if d.CreatedAt.IsZero() {
		d.CreatedAt = time.Now().UTC()
	}
	var orderID any
	if d.OrderID != "" {
		orderID = d.OrderID
	}
	_, err := ex.ExecContext(ctx, `
		INSERT INTO webhook_deliveries (id, endpoint_id, event_type, order_id, payload, signature,
			attempt_count, next_attempt_at, last_status_code, last_error, delivered_at, created_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
		d.ID, d.EndpointID, d.EventType, orderID, d.PayloadJSON, d.Signature,
		d.AttemptCount, d.NextAttemptAt, nullInt(d.LastStatus), d.LastError, d.DeliveredAt, d.CreatedAt)
	return err
}

func nullInt(n int) any {
	if n == 0 {
		return nil
	}
	return n
}

func (p *PG) EnqueueWebhookDelivery(ctx context.Context, d *store.WebhookDelivery) error {
	return insertDelivery(ctx, p.db, d)
}

func scanDelivery(row interface{ Scan(...any) error }) (*store.WebhookDelivery, error) {
	var d store.WebhookDelivery
	var orderID sql.NullString
	var lastStatus sql.NullInt64
	if err := row.Scan(&d.ID, &d.EndpointID, &d.EventType, &orderID, &d.PayloadJSON, &d.Signature,
		&d.AttemptCount, &d.NextAttemptAt, &lastStatus, &d.LastError, &d.DeliveredAt, &d.CreatedAt); err != nil {
		return nil, extendNotFound(err)
	}
	d.OrderID = orderID.String
	d.LastStatus = int(lastStatus.Int64)
	return &d, nil
}

const deliveryCols = `id, endpoint_id, event_type, order_id, payload, signature, attempt_count, next_attempt_at, last_status_code, last_error, delivered_at, created_at`

func (p *PG) DueWebhookDeliveries(ctx context.Context, now time.Time, limit int) ([]*store.WebhookDelivery, error) {
	if limit <= 0 {
		limit = 50
	}
	rows, err := p.db.QueryContext(ctx, `SELECT `+deliveryCols+` FROM webhook_deliveries
		WHERE delivered_at IS NULL AND next_attempt_at <= $1 ORDER BY next_attempt_at LIMIT $2`, now, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*store.WebhookDelivery
	for rows.Next() {
		d, err := scanDelivery(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func (p *PG) GetWebhookDelivery(ctx context.Context, id string) (*store.WebhookDelivery, error) {
	return scanDelivery(p.db.QueryRowContext(ctx, `SELECT `+deliveryCols+` FROM webhook_deliveries WHERE id=$1`, id))
}

func (p *PG) UpdateWebhookDelivery(ctx context.Context, d *store.WebhookDelivery) error {
	res, err := p.db.ExecContext(ctx, `
		UPDATE webhook_deliveries SET signature=$2, attempt_count=$3, next_attempt_at=$4,
			last_status_code=$5, last_error=$6, delivered_at=$7 WHERE id=$1`,
		d.ID, d.Signature, d.AttemptCount, d.NextAttemptAt, nullInt(d.LastStatus), d.LastError, d.DeliveredAt)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return store.ErrNotFound
	}
	return nil
}

// --- Callbacks ------------------------------------------------------------------

func (p *PG) RecordCallback(ctx context.Context, c *store.CallbackRecord) error {
	if c.ID == "" {
		c.ID = crypto.NewUUID()
	}
	if c.CreatedAt.IsZero() {
		c.CreatedAt = time.Now().UTC()
	}
	var orderID, checkout, orig, conv, txID any
	if c.OrderID != "" {
		orderID = c.OrderID
	}
	if c.CheckoutReqID != "" {
		checkout = c.CheckoutReqID
	}
	if c.OrigConvID != "" {
		orig = c.OrigConvID
	}
	if c.ConvID != "" {
		conv = c.ConvID
	}
	if c.TransactionID != "" {
		txID = c.TransactionID
	}
	_, err := p.db.ExecContext(ctx, `
		INSERT INTO daraja_callbacks (id, kind, order_id, checkout_request_id, originator_conversation_id,
			conversation_id, daraja_transaction_id, result_code, raw_body, source_ip, processed_at, created_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
		c.ID, c.Kind, orderID, checkout, orig, conv, txID, nullIntPtr(c.ResultCode), c.RawJSON, c.SourceIP, c.ProcessedAt, c.CreatedAt)
	return err
}

func nullIntPtr(n *int) any {
	if n == nil {
		return nil
	}
	return *n
}

func (p *PG) MarkCallbackProcessed(ctx context.Context, id string, at time.Time) error {
	_, err := p.db.ExecContext(ctx, "UPDATE daraja_callbacks SET processed_at=$2 WHERE id=$1", id, at)
	return err
}

// --- Jobs -----------------------------------------------------------------------

func insertJob(ctx context.Context, ex execer, j *store.Job) error {
	if len(j.PayloadJSON) == 0 {
		j.PayloadJSON = []byte("{}")
	}
	if j.ID == "" {
		j.ID = crypto.NewUUID()
	}
	now := time.Now().UTC()
	if j.Status == "" {
		j.Status = "pending"
	}
	if j.NextAttemptAt.IsZero() {
		j.NextAttemptAt = now
	}
	j.CreatedAt, j.UpdatedAt = now, now
	var orderID any
	if j.OrderID != "" {
		orderID = j.OrderID
	}
	_, err := ex.ExecContext(ctx, `
		INSERT INTO jobs (id, order_id, kind, payload, status, attempts, next_attempt_at, last_error, created_at, updated_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
		j.ID, orderID, string(j.Kind), j.PayloadJSON, j.Status, j.Attempts, j.NextAttemptAt, j.LastError, j.CreatedAt, j.UpdatedAt)
	return err
}

func (p *PG) EnqueueJob(ctx context.Context, j *store.Job) error { return insertJob(ctx, p.db, j) }

func scanJob(row interface{ Scan(...any) error }) (*store.Job, error) {
	var j store.Job
	var orderID sql.NullString
	var kind string
	if err := row.Scan(&j.ID, &orderID, &kind, &j.PayloadJSON, &j.Status, &j.Attempts, &j.NextAttemptAt, &j.LastError, &j.CreatedAt, &j.UpdatedAt); err != nil {
		return nil, extendNotFound(err)
	}
	j.OrderID = orderID.String
	j.Kind = store.JobKind(kind)
	return &j, nil
}

func (p *PG) ClaimDueJobs(ctx context.Context, now time.Time, limit int) ([]*store.Job, error) {
	if limit <= 0 {
		limit = 20
	}
	rows, err := p.db.QueryContext(ctx, `
		UPDATE jobs SET status='running', attempts=attempts+1, updated_at=$2
		WHERE id IN (SELECT id FROM jobs WHERE status='pending' AND next_attempt_at <= $2
			ORDER BY next_attempt_at LIMIT $1 FOR UPDATE SKIP LOCKED)
		RETURNING id, order_id, kind, payload, status, attempts, next_attempt_at, last_error, created_at, updated_at`, limit, now)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*store.Job
	for rows.Next() {
		j, err := scanJob(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, j)
	}
	return out, rows.Err()
}

func (p *PG) CompleteJob(ctx context.Context, id string) error {
	_, err := p.db.ExecContext(ctx, "UPDATE jobs SET status='done', updated_at=now() WHERE id=$1", id)
	return err
}

func (p *PG) FailJob(ctx context.Context, id string, nextAt time.Time, errText string) error {
	// Bounded: attempts already incremented at claim; >=8 terminal.
	_, err := p.db.ExecContext(ctx, `
		UPDATE jobs SET status = CASE WHEN attempts >= 8 THEN 'failed' ELSE 'pending' END,
			next_attempt_at=$2, last_error=$3, updated_at=now() WHERE id=$1`, id, nextAt, errText)
	return err
}

// --- Liquidity --------------------------------------------------------------------

func (p *PG) MpesaFloatKesCents(ctx context.Context) (int64, error) {
	var cents int64
	err := p.db.QueryRowContext(ctx, "SELECT balance_cents FROM mpesa_float WHERE id=1").Scan(&cents)
	return cents, err
}

func (p *PG) SetMpesaFloatKesCents(ctx context.Context, cents int64, by string) error {
	_, err := p.db.ExecContext(ctx, `
		UPDATE mpesa_float SET balance_cents=$1, updated_by=$2, updated_at=now() WHERE id=1`, cents, by)
	return err
}

func (p *PG) RecordLiquiditySnapshot(ctx context.Context, s *store.LiquiditySnapshot) error {
	if s.ID == "" {
		s.ID = crypto.NewUUID()
	}
	if s.CapturedAt.IsZero() {
		s.CapturedAt = time.Now().UTC()
	}
	_, err := p.db.ExecContext(ctx, `
		INSERT INTO liquidity_snapshots (id, mpesa_float_kes_cents, lnd_outbound_sats, lnd_inbound_sats, captured_at)
		VALUES ($1,$2,$3,$4,$5)`, s.ID, s.MpesaFloatKesCents, s.LNDOutboundSats, s.LNDInboundSats, s.CapturedAt)
	return err
}

// --- Transactions -------------------------------------------------------------------

type pgTx struct {
	tx *sql.Tx
	pg *PG
}

func (p *PG) WithTx(ctx context.Context, fn func(store.Tx) error) error {
	tx, err := p.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	if err := fn(&pgTx{tx: tx, pg: p}); err != nil {
		_ = tx.Rollback()
		return err
	}
	return tx.Commit()
}

func (t *pgTx) CreateOrder(ctx context.Context, o *orders.Order) error {
	return insertOrder(ctx, t.tx, o)
}

func (t *pgTx) UpdateOrder(ctx context.Context, o *orders.Order) error {
	return updateOrderRow(ctx, t.tx, o)
}

func (t *pgTx) AppendTransition(ctx context.Context, id, orderID string, from *orders.State, to orders.State, reason string, actor orders.Actor) error {
	return appendTransitionRow(ctx, t.tx, id, orderID, from, to, reason, actor)
}

func (t *pgTx) PostGroup(ctx context.Context, g ledger.Group) error {
	if err := g.Validate(); err != nil {
		return err
	}
	if g.ID == "" {
		g.ID = crypto.NewUUID()
	}
	var exists bool
	if err := t.tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM ledger_entries WHERE posting_group=$1)", g.ID).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return nil
	}
	return postGroupTx(ctx, t.tx, t.pg, g)
}

func (t *pgTx) EnqueueJob(ctx context.Context, j *store.Job) error { return insertJob(ctx, t.tx, j) }

func (t *pgTx) EnqueueWebhookDelivery(ctx context.Context, d *store.WebhookDelivery) error {
	return insertDelivery(ctx, t.tx, d)
}

func (t *pgTx) ConsumeQuote(ctx context.Context, id string, now time.Time) error {
	res, err := t.tx.ExecContext(ctx, `
		UPDATE quotes SET consumed_at=$2 WHERE id=$1 AND consumed_at IS NULL AND expires_at > $2`, id, now)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 1 {
		return nil
	}
	var consumedAt sql.NullTime
	var expiresAt time.Time
	err = t.tx.QueryRowContext(ctx, "SELECT consumed_at, expires_at FROM quotes WHERE id=$1", id).Scan(&consumedAt, &expiresAt)
	if err != nil {
		return extendNotFound(err)
	}
	q := &quotes.Quote{ExpiresAt: expiresAt}
	if consumedAt.Valid {
		q.ConsumedAt = &consumedAt.Time
	}
	return q.CheckUsable(now)
}
