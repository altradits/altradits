package lnd

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
	"sync"
	"time"
)

// Fake is the sandbox LND: in-memory hold invoices and payments, no node.
// Tests and sandbox mode drive the user side with AcceptPayment (the
// payer paying the hold invoice into escrow). Scriptable failures:
//   - SendFailure: LND failure_reason returned by SendPaymentV2
//   - HoldExpires: if true, new hold invoices start CANCELED
type Fake struct {
	OutboundSats int64
	InboundSats  int64
	SendFailure  string // e.g. "FAILURE_REASON_NO_ROUTE"; empty = success
	FeeSats      int64  // fee reported on successful sends (default 0)

	mu          sync.Mutex
	invoices    map[string]*fakeInvoice // hex hash -> invoice
	subscribers map[string][]chan InvoiceUpdate
	calls       []string
}

type fakeInvoice struct {
	state    InvoiceState
	amount   int64
	preimage []byte
}

func NewFake() *Fake {
	return &Fake{
		OutboundSats: 10_000_000,
		InboundSats:  1_000_000,
		invoices:     map[string]*fakeInvoice{},
		subscribers:  map[string][]chan InvoiceUpdate{},
	}
}

func (f *Fake) record(s string) {
	f.mu.Lock()
	f.calls = append(f.calls, s)
	f.mu.Unlock()
}

// Calls returns the recorded call log.
func (f *Fake) Calls() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.calls...)
}

func (f *Fake) notify(hash string, up InvoiceUpdate) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, ch := range f.subscribers[hash] {
		select {
		case ch <- up:
		default: // slow consumer: drop, LookupInvoice polling still sees state
		}
	}
}

func (f *Fake) AddHoldInvoice(_ context.Context, valueSats int64, paymentHash []byte, _ int32, memo string) (*HoldInvoice, error) {
	f.record(fmt.Sprintf("add_hold_invoice sats=%d memo=%s", valueSats, memo))
	if len(paymentHash) != 32 {
		return nil, &APIError{Code: "internal_error", Message: "payment_hash must be 32 bytes"}
	}
	hashHex := hex.EncodeToString(paymentHash)
	// The service normally supplies its own preimage+hash; if it only gave
	// a hash we cannot settle without the preimage, so tests pass both via
	// NewHoldInvoiceWithPreimage below. Here we keep a placeholder preimage
	// whose hash EQUALS the supplied hash only if caller used that helper.
	f.mu.Lock()
	inv, ok := f.invoices[hashHex]
	if !ok {
		inv = &fakeInvoice{state: InvoiceOpen, amount: valueSats}
		f.invoices[hashHex] = inv
	}
	f.mu.Unlock()
	bolt11 := fmt.Sprintf("lnbcs%du1fake%s", valueSats/1000, hashHex[:16])
	return &HoldInvoice{Bolt11: bolt11, PaymentHash: hashHex, Preimage: inv.preimage}, nil
}

// RegisterHold lets the service register the preimage it generated so
// SettleInvoice(hash-preimage) can verify sha256(preimage)==hash.
func (f *Fake) RegisterHold(paymentHashHex string, preimage []byte, sats int64) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.invoices[paymentHashHex] = &fakeInvoice{state: InvoiceOpen, amount: sats, preimage: append([]byte(nil), preimage...)}
}

// AcceptPayment simulates the payer paying the hold invoice (escrow).
// Sandbox demo calls this; tests call this. Real life: the payer's wallet.
func (f *Fake) AcceptPayment(paymentHashHex string) error {
	f.mu.Lock()
	inv, ok := f.invoices[paymentHashHex]
	if !ok {
		f.mu.Unlock()
		return fmt.Errorf("fake: unknown hash %s", paymentHashHex)
	}
	inv.state = InvoiceAccepted
	amt := inv.amount
	f.mu.Unlock()
	f.notify(paymentHashHex, InvoiceUpdate{State: InvoiceAccepted, PaymentHash: paymentHashHex, AmountSats: amt})
	return nil
}

func (f *Fake) SettleInvoice(_ context.Context, preimage []byte) error {
	sum := sha256.Sum256(preimage)
	hashHex := hex.EncodeToString(sum[:])
	f.record("settle_invoice hash=" + hashHex[:12])
	f.mu.Lock()
	defer f.mu.Unlock()
	inv, ok := f.invoices[hashHex]
	if !ok {
		// sha256(preimage)==hash is the proof; the invoice was registered
		// by that hash at AddHoldInvoice time, preimage or not.
		return &APIError{Code: "internal_error", Message: "fake: unknown preimage"}
	}
	inv.state = InvoiceSettled
	f.InboundSats -= inv.amount
	f.OutboundSats += inv.amount
	return nil
}

func (f *Fake) CancelInvoice(_ context.Context, paymentHash []byte) error {
	hashHex := hex.EncodeToString(paymentHash)
	f.record("cancel_invoice hash=" + hashHex[:12])
	f.mu.Lock()
	defer f.mu.Unlock()
	if inv, ok := f.invoices[hashHex]; ok {
		inv.state = InvoiceCanceled
	}
	return nil
}

func (f *Fake) SubscribeSingleInvoice(_ context.Context, paymentHash []byte) (<-chan InvoiceUpdate, error) {
	hashHex := hex.EncodeToString(paymentHash)
	ch := make(chan InvoiceUpdate, 8)
	f.mu.Lock()
	f.subscribers[hashHex] = append(f.subscribers[hashHex], ch)
	if inv, ok := f.invoices[hashHex]; ok {
		// Replay current state immediately so late subscribers still learn.
		go func() { ch <- InvoiceUpdate{State: inv.state, PaymentHash: hashHex, AmountSats: inv.amount} }()
	}
	f.mu.Unlock()
	return ch, nil
}

func (f *Fake) SendPaymentV2(_ context.Context, bolt11 string, amountSats, feeLimitSats int64, _ time.Duration) (*PaymentResult, error) {
	f.record(fmt.Sprintf("send_payment amount=%d fee_limit=%d bolt11=%.24s…", amountSats, feeLimitSats, bolt11))
	if strings.TrimSpace(bolt11) == "" {
		return nil, MapFailureReason("FAILURE_REASON_INCORRECT_PAYMENT_DETAILS", "empty invoice")
	}
	if f.SendFailure != "" {
		return nil, MapFailureReason(f.SendFailure, "scripted fake failure")
	}
	sum := sha256.Sum256([]byte("fake-payment:" + bolt11))
	f.mu.Lock()
	f.OutboundSats -= amountSats
	f.mu.Unlock()
	return &PaymentResult{PaymentHash: hex.EncodeToString(sum[:]), FeeSats: f.FeeSats}, nil
}

func (f *Fake) LookupInvoice(_ context.Context, paymentHash []byte) (InvoiceState, int64, error) {
	hashHex := hex.EncodeToString(paymentHash)
	f.mu.Lock()
	defer f.mu.Unlock()
	inv, ok := f.invoices[hashHex]
	if !ok {
		return InvoiceOpen, 0, nil
	}
	return inv.state, inv.amount, nil
}

func (f *Fake) ListInvoices(_ context.Context, _ uint64) ([]string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []string
	for h := range f.invoices {
		out = append(out, h)
	}
	return out, nil
}

func (f *Fake) ChannelBalance(_ context.Context) (int64, int64, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.OutboundSats, f.InboundSats, nil
}

var _ API = (*Fake)(nil)
