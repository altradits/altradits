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
	"github.com/altradits/yebente-ramp/internal/store"
)

const orderCols = `id, quote_id, api_key_id, direction, state, kes_amount_cents, sats_amount,
	fee_sats, fee_kes_cents, phone_number, bolt11_invoice, lightning_address, payment_hash,
	preimage_encrypted, till_number, paybill_number, account_ref, daraja_checkout_request_id,
	daraja_conversation_id, daraja_transaction_id, lnd_payment_id, failure_code, failure_reason,
	created_at, updated_at, funded_at, settled_at, failed_at`

func scanOrder(row interface{ Scan(...any) error }) (*orders.Order, error) {
	var o orders.Order
	var dir, st string
	var quoteID, apiKeyID sql.NullString
	var phone, bolt11, lnAddr, payHash, till, paybill, acctRef sql.NullString
	var checkout, conv, darTx, lndID, failCode, failReason sql.NullString
	var funded, settled, failed sql.NullTime
	if err := row.Scan(&o.ID, &quoteID, &apiKeyID, &dir, &st, &o.KesAmountCents, &o.SatsAmount,
		&o.FeeSats, &o.FeeKesCents, &phone, &bolt11, &lnAddr, &payHash,
		&o.PreimageEncrypted, &till, &paybill, &acctRef, &checkout,
		&conv, &darTx, &lndID, &failCode, &failReason,
		&o.CreatedAt, &o.UpdatedAt, &funded, &settled, &failed); err != nil {
		return nil, extendNotFound(err)
	}
	o.Direction = orders.Direction(dir)
	o.State = orders.State(st)
	o.QuoteID = quoteID.String
	o.APIKeyID = apiKeyID.String
	o.PhoneNumber = phone.String
	o.Bolt11Invoice = bolt11.String
	o.LightningAddress = lnAddr.String
	o.PaymentHash = payHash.String
	o.TillNumber = till.String
	o.PaybillNumber = paybill.String
	o.AccountRef = acctRef.String
	o.DarajaCheckoutRequestID = checkout.String
	o.DarajaConversationID = conv.String
	o.DarajaTransactionID = darTx.String
	o.LNDPaymentID = lndID.String
	o.FailureCode = failCode.String
	o.FailureReason = failReason.String
	if funded.Valid {
		o.FundedAt = &funded.Time
	}
	if settled.Valid {
		o.SettledAt = &settled.Time
	}
	if failed.Valid {
		o.FailedAt = &failed.Time
	}
	return &o, nil
}

type execer interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
}

func insertOrder(ctx context.Context, ex execer, o *orders.Order) error {
	if o.ID == "" {
		o.ID = crypto.NewUUID()
	}
	_, err := ex.ExecContext(ctx, `
		INSERT INTO orders (id, quote_id, api_key_id, direction, state, kes_amount_cents, sats_amount,
			fee_sats, fee_kes_cents, phone_number, bolt11_invoice, lightning_address, payment_hash,
			preimage_encrypted, till_number, paybill_number, account_ref, daraja_checkout_request_id,
			daraja_conversation_id, daraja_transaction_id, lnd_payment_id, failure_code, failure_reason,
			created_at, updated_at, funded_at, settled_at, failed_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28)`,
		o.ID, o.QuoteID, nullStr(o.APIKeyID), string(o.Direction), string(o.State),
		o.KesAmountCents, o.SatsAmount, o.FeeSats, o.FeeKesCents,
		nullStr(o.PhoneNumber), nullStr(o.Bolt11Invoice), nullStr(o.LightningAddress), nullStr(o.PaymentHash),
		o.PreimageEncrypted, nullStr(o.TillNumber), nullStr(o.PaybillNumber), nullStr(o.AccountRef),
		nullStr(o.DarajaCheckoutRequestID), nullStr(o.DarajaConversationID), nullStr(o.DarajaTransactionID),
		nullStr(o.LNDPaymentID), nullStr(o.FailureCode), nullStr(o.FailureReason),
		o.CreatedAt, o.UpdatedAt, o.FundedAt, o.SettledAt, o.FailedAt)
	if err != nil && strings.Contains(err.Error(), "duplicate") {
		return store.ErrConflict
	}
	return err
}

func updateOrderRow(ctx context.Context, ex execer, o *orders.Order) error {
	res, err := ex.ExecContext(ctx, `
		UPDATE orders SET state=$2, phone_number=$3, bolt11_invoice=$4, lightning_address=$5,
			payment_hash=$6, preimage_encrypted=$7, till_number=$8, paybill_number=$9, account_ref=$10,
			daraja_checkout_request_id=$11, daraja_conversation_id=$12, daraja_transaction_id=$13,
			lnd_payment_id=$14, failure_code=$15, failure_reason=$16, updated_at=$17,
			funded_at=$18, settled_at=$19, failed_at=$20
		WHERE id=$1`,
		o.ID, string(o.State), nullStr(o.PhoneNumber), nullStr(o.Bolt11Invoice), nullStr(o.LightningAddress),
		nullStr(o.PaymentHash), o.PreimageEncrypted, nullStr(o.TillNumber), nullStr(o.PaybillNumber), nullStr(o.AccountRef),
		nullStr(o.DarajaCheckoutRequestID), nullStr(o.DarajaConversationID), nullStr(o.DarajaTransactionID),
		nullStr(o.LNDPaymentID), nullStr(o.FailureCode), nullStr(o.FailureReason), o.UpdatedAt,
		o.FundedAt, o.SettledAt, o.FailedAt)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return store.ErrNotFound
	}
	return nil
}

func appendTransitionRow(ctx context.Context, ex execer, id, orderID string, from *orders.State, to orders.State, reason string, actor orders.Actor) error {
	if id == "" {
		id = crypto.NewUUID()
	}
	var fromStr any
	if from != nil {
		fromStr = string(*from)
	}
	_, err := ex.ExecContext(ctx, `
		INSERT INTO order_state_transitions (id, order_id, from_state, to_state, reason, actor)
		VALUES ($1,$2,$3,$4,$5,$6)`, id, orderID, fromStr, string(to), reason, string(actor))
	return err
}

func (p *PG) CreateOrder(ctx context.Context, o *orders.Order) error {
	return insertOrder(ctx, p.db, o)
}

func (p *PG) GetOrder(ctx context.Context, id string) (*orders.Order, error) {
	return scanOrder(p.db.QueryRowContext(ctx, `SELECT `+orderCols+` FROM orders WHERE id=$1`, id))
}

func (p *PG) FindOrderByCheckout(ctx context.Context, checkout string) (*orders.Order, error) {
	if checkout == "" {
		return nil, store.ErrNotFound
	}
	return scanOrder(p.db.QueryRowContext(ctx, `SELECT `+orderCols+` FROM orders WHERE daraja_checkout_request_id=$1`, checkout))
}

func (p *PG) FindOrderByConversation(ctx context.Context, conv string) (*orders.Order, error) {
	if conv == "" {
		return nil, store.ErrNotFound
	}
	// Conversation id OR order id (we send order id as originator).
	if o, err := p.GetOrder(ctx, conv); err == nil {
		return o, nil
	}
	return scanOrder(p.db.QueryRowContext(ctx, `SELECT `+orderCols+` FROM orders WHERE daraja_conversation_id=$1`, conv))
}

func (p *PG) FindOrderByPaymentHash(ctx context.Context, hash string) (*orders.Order, error) {
	if hash == "" {
		return nil, store.ErrNotFound
	}
	return scanOrder(p.db.QueryRowContext(ctx, `SELECT `+orderCols+` FROM orders WHERE payment_hash=$1`, hash))
}

func (p *PG) ListOrdersByState(ctx context.Context, states []orders.State, limit int) ([]*orders.Order, error) {
	names := make([]string, len(states))
	for i, s := range states {
		names[i] = string(s)
	}
	if limit <= 0 {
		limit = 100
	}
	rows, err := p.db.QueryContext(ctx, `SELECT `+orderCols+` FROM orders
		WHERE state = ANY(string_to_array($1, ',')) ORDER BY updated_at LIMIT $2`, joinCSV(names), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*orders.Order
	for rows.Next() {
		o, err := scanOrder(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, o)
	}
	return out, rows.Err()
}

func (p *PG) UpdateOrder(ctx context.Context, o *orders.Order) error {
	return updateOrderRow(ctx, p.db, o)
}

func (p *PG) AppendTransition(ctx context.Context, id, orderID string, from *orders.State, to orders.State, reason string, actor orders.Actor) error {
	return appendTransitionRow(ctx, p.db, id, orderID, from, to, reason, actor)
}

func (p *PG) ListTransitions(ctx context.Context, orderID string) ([]orders.Transition, error) {
	rows, err := p.db.QueryContext(ctx, `
		SELECT id, order_id, from_state, to_state, reason, actor, created_at
		FROM order_state_transitions WHERE order_id=$1 ORDER BY created_at`, orderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []orders.Transition
	for rows.Next() {
		var tr orders.Transition
		var from, to, actor string
		var fromNull sql.NullString
		if err := rows.Scan(&tr.ID, &tr.OrderID, &fromNull, &to, &tr.Reason, &actor, &tr.CreatedAt); err != nil {
			return nil, err
		}
		_ = from
		tr.ToState = orders.State(to)
		tr.Actor = orders.Actor(actor)
		if fromNull.Valid {
			s := orders.State(fromNull.String)
			tr.FromState = &s
		}
		out = append(out, tr)
	}
	return out, rows.Err()
}

// --- Ledger -----------------------------------------------------------------

func postGroup(ctx context.Context, ex execer, p *PG, g ledger.Group) error {
	if err := g.Validate(); err != nil {
		return err
	}
	if g.ID == "" {
		g.ID = crypto.NewUUID()
	}
	// Idempotent on group id.
	var exists bool
	// execer may be *sql.Tx which lacks QueryRowContext in this helper;
	// the PG wrapper methods pass a querier-capable pair instead.
	_ = exists
	return postGroupTx(ctx, ex, p, g)
}

func (p *PG) PostGroup(ctx context.Context, g ledger.Group) error {
	if err := g.Validate(); err != nil {
		return err
	}
	if g.ID == "" {
		g.ID = crypto.NewUUID()
	}
	var exists bool
	err := p.db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM ledger_entries WHERE posting_group=$1)", g.ID).Scan(&exists)
	if err != nil {
		return err
	}
	if exists {
		return nil
	}
	return postGroupTx(ctx, p.db, p, g)
}

func postGroupTx(ctx context.Context, ex execer, p *PG, g ledger.Group) error {
	if g.CreatedAt.IsZero() {
		g.CreatedAt = time.Now().UTC()
	}
	for _, e := range g.Entries {
		acctID, err := p.accountID(ctx, e.Account)
		if err != nil {
			return err
		}
		var orderID any
		if g.OrderID != "" {
			orderID = g.OrderID
		}
		_, err = ex.ExecContext(ctx, `
			INSERT INTO ledger_entries (posting_group, order_id, account_id, asset, direction, amount, idempotency_key, memo, created_at)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
			ON CONFLICT DO NOTHING`,
			g.ID, orderID, acctID, string(e.Asset), string(e.Direction), e.Amount,
			g.ID+":"+e.Account+":"+string(e.Direction), e.Memo, g.CreatedAt)
		if err != nil {
			return err
		}
	}
	return nil
}

func (p *PG) GroupExists(ctx context.Context, groupID string) (bool, error) {
	var exists bool
	err := p.db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM ledger_entries WHERE posting_group=$1)", groupID).Scan(&exists)
	return exists, err
}

func (p *PG) ListEntries(ctx context.Context, orderID string) ([]ledger.Entry, error) {
	rows, err := p.db.QueryContext(ctx, `
		SELECT a.name, e.asset, e.direction, e.amount, e.memo
		FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
		WHERE e.order_id = $1 ORDER BY e.created_at`, orderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ledger.Entry
	for rows.Next() {
		var e ledger.Entry
		var asset, dir string
		if err := rows.Scan(&e.Account, &asset, &dir, &e.Amount, &e.Memo); err != nil {
			return nil, err
		}
		e.Asset = ledger.Asset(asset)
		e.Direction = ledger.Direction(dir)
		out = append(out, e)
	}
	return out, rows.Err()
}

func (p *PG) AccountBalance(ctx context.Context, account string) (int64, error) {
	var bal sql.NullInt64
	err := p.db.QueryRowContext(ctx, `
		SELECT COALESCE(SUM(CASE WHEN e.direction='debit' THEN e.amount ELSE -e.amount END),0)
		FROM ledger_entries e JOIN ledger_accounts a ON a.id=e.account_id WHERE a.name=$1`, account).Scan(&bal)
	if err != nil {
		return 0, err
	}
	return bal.Int64, nil
}

func (p *PG) LedgerTotalsPerAsset(ctx context.Context) (map[ledger.Asset][2]int64, error) {
	rows, err := p.db.QueryContext(ctx, `
		SELECT asset,
			COALESCE(SUM(amount) FILTER (WHERE direction='debit'),0),
			COALESCE(SUM(amount) FILTER (WHERE direction='credit'),0)
		FROM ledger_entries GROUP BY asset`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[ledger.Asset][2]int64{}
	for rows.Next() {
		var asset string
		var d, c int64
		if err := rows.Scan(&asset, &d, &c); err != nil {
			return nil, err
		}
		out[ledger.Asset(asset)] = [2]int64{d, c}
	}
	return out, rows.Err()
}
