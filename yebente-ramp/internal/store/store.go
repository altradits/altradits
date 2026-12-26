// Package store is the persistence boundary. The in-memory implementation
// powers sandbox mode and all tests (zero dependencies, deterministic).
// The Postgres implementation (build tag `postgres`, internal/store/pg)
// applies migrations/0001_init.sql and wraps every state transition +
// ledger posting + outbox enqueue in ONE SQL transaction. Service code
// only ever sees this interface.
package store

import (
	"context"
	"errors"
	"time"

	"github.com/altradits/yebente-ramp/internal/ledger"
	"github.com/altradits/yebente-ramp/internal/orders"
	"github.com/altradits/yebente-ramp/internal/quotes"
)

var (
	ErrNotFound = errors.New("not_found")
	ErrConflict = errors.New("conflict")
	ErrLocked   = errors.New("locked")
)

// API key scopes (api_keys.scopes).
const (
	ScopeQuotesRead     = "quotes:read"
	ScopeRampInitiate   = "ramp:initiate"
	ScopeRampRead       = "ramp:read"
	ScopeWebhooksManage = "webhooks:manage"
)

type APIKey struct {
	ID        string
	KeyHash   string // SHA-256 hex of secret
	KeyPrefix string // e.g. sk_test_ab12cd (public)
	Label     string
	Scopes    []string
	IsLive    bool
	RevokedAt *time.Time
	CreatedAt time.Time
}

func (k *APIKey) HasScope(s string) bool {
	for _, x := range k.Scopes {
		if x == s {
			return true
		}
	}
	return false
}

type IdemRecord struct {
	Key         string
	APIKeyID    string
	Endpoint    string
	RequestHash string
	Status      int
	Body        []byte
	ExpiresAt   time.Time
}

type WebhookEndpoint struct {
	ID              string
	APIKeyID        string
	URL             string
	SecretEncrypted []byte
	Events          []string
	IsActive        bool
	CreatedAt       time.Time
}

type WebhookDelivery struct {
	ID            string
	EndpointID    string
	EventType     string
	OrderID       string
	PayloadJSON   []byte
	Signature     string
	AttemptCount  int
	NextAttemptAt time.Time
	LastStatus    int
	LastError     string
	DeliveredAt   *time.Time
	CreatedAt     time.Time
}

type CallbackRecord struct {
	ID            string
	Kind          string // stk|b2c_result|b2c_timeout|b2b_result|b2b_timeout|status|unknown
	OrderID       string
	CheckoutReqID string
	OrigConvID    string
	ConvID        string
	TransactionID string
	ResultCode    *int
	RawJSON       []byte
	SourceIP      string
	ProcessedAt   *time.Time
	CreatedAt     time.Time
}

type JobKind string

const (
	JobOnRampPayout    JobKind = "onramp_payout"
	JobOffRampDisburse JobKind = "offramp_disburse"
	JobRefundB2C       JobKind = "refund_b2c"
	JobSettleHold      JobKind = "settle_hold_invoice"
	JobCancelHold      JobKind = "cancel_hold_invoice"
	JobWebhookDeliver  JobKind = "webhook_deliver"
	JobReconciliation  JobKind = "reconciliation_probe"
)

type Job struct {
	ID            string
	OrderID       string
	Kind          JobKind
	PayloadJSON   []byte
	Status        string // pending|running|done|failed
	Attempts      int
	NextAttemptAt time.Time
	LastError     string
	CreatedAt     time.Time
	UpdatedAt     time.Time
}

type LiquiditySnapshot struct {
	ID                 string
	MpesaFloatKesCents int64
	LNDOutboundSats    int64
	LNDInboundSats     int64
	CapturedAt         time.Time
}

// Store is the full persistence surface used by api/worker code.
type Store interface {
	// API keys
	CreateAPIKey(ctx context.Context, k *APIKey) error
	GetAPIKeyByHash(ctx context.Context, hash string) (*APIKey, error)
	GetAPIKey(ctx context.Context, id string) (*APIKey, error)

	// Quotes
	CreateQuote(ctx context.Context, q *quotes.Quote) error
	GetQuote(ctx context.Context, id string) (*quotes.Quote, error)
	// ConsumeQuote atomically marks a quote consumed iff unused+unexpired.
	ConsumeQuote(ctx context.Context, id string, now time.Time) error

	// Orders + transitions (use WithTx for multi-write atomicity)
	CreateOrder(ctx context.Context, o *orders.Order) error
	GetOrder(ctx context.Context, id string) (*orders.Order, error)
	FindOrderByCheckout(ctx context.Context, checkoutRequestID string) (*orders.Order, error)
	FindOrderByConversation(ctx context.Context, conversationID string) (*orders.Order, error)
	FindOrderByPaymentHash(ctx context.Context, paymentHash string) (*orders.Order, error)
	ListOrdersByState(ctx context.Context, states []orders.State, limit int) ([]*orders.Order, error)
	UpdateOrder(ctx context.Context, o *orders.Order) error
	AppendTransition(ctx context.Context, id string, orderID string, from *orders.State, to orders.State, reason string, actor orders.Actor) error
	ListTransitions(ctx context.Context, orderID string) ([]orders.Transition, error)

	// Ledger (PostGroup idempotent on group ID)
	PostGroup(ctx context.Context, g ledger.Group) error
	GroupExists(ctx context.Context, groupID string) (bool, error)
	ListEntries(ctx context.Context, orderID string) ([]ledger.Entry, error)
	AccountBalance(ctx context.Context, account string) (int64, error)
	LedgerTotalsPerAsset(ctx context.Context) (map[ledger.Asset][2]int64, error)

	// Idempotency
	GetIdempotency(ctx context.Context, apiKeyID, key string) (*IdemRecord, error)
	PutIdempotency(ctx context.Context, r *IdemRecord) error
	UpdateIdempotency(ctx context.Context, r *IdemRecord) error

	// Webhooks
	CreateWebhookEndpoint(ctx context.Context, e *WebhookEndpoint) error
	ListWebhookEndpoints(ctx context.Context, apiKeyID string) ([]*WebhookEndpoint, error)
	GetWebhookEndpoint(ctx context.Context, id string) (*WebhookEndpoint, error)
	EnqueueWebhookDelivery(ctx context.Context, d *WebhookDelivery) error
	DueWebhookDeliveries(ctx context.Context, now time.Time, limit int) ([]*WebhookDelivery, error)
	GetWebhookDelivery(ctx context.Context, id string) (*WebhookDelivery, error)
	UpdateWebhookDelivery(ctx context.Context, d *WebhookDelivery) error

	// Daraja callback audit (raw-first, processed later)
	RecordCallback(ctx context.Context, c *CallbackRecord) error
	MarkCallbackProcessed(ctx context.Context, id string, at time.Time) error

	// Outbox jobs
	EnqueueJob(ctx context.Context, j *Job) error
	ClaimDueJobs(ctx context.Context, now time.Time, limit int) ([]*Job, error)
	CompleteJob(ctx context.Context, id string) error
	FailJob(ctx context.Context, id string, nextAt time.Time, errText string) error

	// Liquidity
	MpesaFloatKesCents(ctx context.Context) (int64, error)
	SetMpesaFloatKesCents(ctx context.Context, cents int64, by string) error
	RecordLiquiditySnapshot(ctx context.Context, s *LiquiditySnapshot) error

	// WithTx runs fn with writes applied atomically where the backend
	// supports it (Postgres: real SQL transaction. Memory: held lock,
	// callers validate before mutating).
	WithTx(ctx context.Context, fn func(Tx) error) error
}

// Tx is the write surface inside WithTx.
type Tx interface {
	CreateOrder(ctx context.Context, o *orders.Order) error
	UpdateOrder(ctx context.Context, o *orders.Order) error
	AppendTransition(ctx context.Context, id string, orderID string, from *orders.State, to orders.State, reason string, actor orders.Actor) error
	PostGroup(ctx context.Context, g ledger.Group) error
	EnqueueJob(ctx context.Context, j *Job) error
	EnqueueWebhookDelivery(ctx context.Context, d *WebhookDelivery) error
	ConsumeQuote(ctx context.Context, id string, now time.Time) error
}
