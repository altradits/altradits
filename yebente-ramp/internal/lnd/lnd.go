// Package lnd wraps the node's Lightning operations the ramp needs:
// hold invoices (off-ramp escrow), payments (on-ramp payout), invoice
// subscription, and balance reads for liquidity + reconciliation.
//
// The node is reached with a SCOPED macaroon only — permissions:
// invoices:read, invoices:write, offchain:read, offchain:write,
// info:read. Admin macaroons are refused at startup (see New/MacaroonGuard
// in rest.go and README). Every call carries a context timeout and maps
// failures to the ramp's stable codes (docs/error_codes.md).
package lnd

import (
	"context"
	"fmt"
	"time"
)

// InvoiceState mirrors LND's InvoiceState enum.
type InvoiceState string

const (
	InvoiceOpen     InvoiceState = "OPEN"
	InvoiceAccepted InvoiceState = "ACCEPTED" // hold invoice paid, funds escrowed
	InvoiceSettled  InvoiceState = "SETTLED"
	InvoiceCanceled InvoiceState = "CANCELED"
)

// InvoiceUpdate is one SubscribeSingleInvoice event.
type InvoiceUpdate struct {
	State       InvoiceState
	PaymentHash string // hex
	AmountSats  int64
	PreimageHex string // only on SETTLED, from LND (never needed by us)
	Err         error
}

// HoldInvoice is the result of AddHoldInvoice.
type HoldInvoice struct {
	Bolt11      string
	PaymentHash string // hex
	Preimage    []byte // 32 bytes; stored AES-256-GCM encrypted by caller
}

// PaymentResult is a successful SendPaymentV2.
type PaymentResult struct {
	PaymentHash string
	FeeSats     int64
}

// APIError maps an LND failure to a stable ramp code.
type APIError struct {
	Code    string // no_route|invalid_bolt11|invoice_expired|liquidity_unavailable|lnd_unavailable|internal_error
	Reason  string // raw LND failure_reason, for logs
	Message string
}

func (e *APIError) Error() string {
	return fmt.Sprintf("lnd error %s (%s): %s", e.Code, e.Reason, e.Message)
}

// MapFailureReason is the deterministic LND->ramp mapping (error_codes.md).
func MapFailureReason(reason, msg string) *APIError {
	e := &APIError{Reason: reason, Message: msg}
	switch reason {
	case "FAILURE_REASON_NO_ROUTE":
		e.Code = "no_route"
	case "FAILURE_REASON_INCORRECT_PAYMENT_DETAILS":
		e.Code = "invalid_bolt11"
	case "FAILURE_REASON_TIMEOUT":
		e.Code = "invoice_expired"
	case "FAILURE_REASON_INSUFFICIENT_BALANCE":
		e.Code = "liquidity_unavailable"
	default:
		e.Code = "internal_error"
	}
	return e
}

func Unavailable(msg string) *APIError {
	return &APIError{Code: "lnd_unavailable", Message: msg}
}

// API is the LND surface the service depends on. Live (REST or gRPC) and
// Fake both implement it.
type API interface {
	AddHoldInvoice(ctx context.Context, valueSats int64, paymentHash []byte, cltvExpiry int32, memo string) (*HoldInvoice, error)
	SettleInvoice(ctx context.Context, preimage []byte) error
	CancelInvoice(ctx context.Context, paymentHash []byte) error
	// SubscribeSingleInvoice streams state updates until ctx ends.
	// ACCEPTED is delivered exactly when a hold invoice is paid into escrow.
	SubscribeSingleInvoice(ctx context.Context, paymentHash []byte) (<-chan InvoiceUpdate, error)
	// SendPaymentV2 pays a BOLT11 invoice. amountSats is used only when
	// the invoice carries no amount (any-amount invoices).
	SendPaymentV2(ctx context.Context, bolt11 string, amountSats, feeLimitSats int64, timeout time.Duration) (*PaymentResult, error)
	LookupInvoice(ctx context.Context, paymentHash []byte) (InvoiceState, int64, error)
	ListInvoices(ctx context.Context, numMax uint64) ([]string, error)
	ChannelBalance(ctx context.Context) (localSats, remoteSats int64, err error)
}
