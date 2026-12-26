package daraja

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"sync"
	"time"
)

// Fake is the sandbox Daraja: no network, no money. It accepts requests,
// then asynchronously "calls back" with a scripted result through
// Deliver, exactly like Safaricom would. Used by sandbox mode and all
// integration tests. Result codes default to success (0); set
// STKResultCode / B2CResultCode to script failures (1032, 1037, 1…).
type Fake struct {
	Deliver func(cb Callback) // wired to the service callback handler in sandbox

	STKResultCode int64
	B2CResultCode int64
	B2BResultCode int64
	Delay         time.Duration

	mu    sync.Mutex
	calls []string
}

func (f *Fake) record(s string) {
	f.mu.Lock()
	f.calls = append(f.calls, s)
	f.mu.Unlock()
}

// Calls returns the recorded call log (test assertions).
func (f *Fake) Calls() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.calls...)
}

func fakeID(prefix string) string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return prefix + hex.EncodeToString(b)
}

func (f *Fake) delay() time.Duration {
	if f.Delay > 0 {
		return f.Delay
	}
	return 10 * time.Millisecond
}

func (f *Fake) deliverLater(cb Callback) {
	if f.Deliver == nil {
		return
	}
	d := f.Deliver
	go func() {
		time.Sleep(f.delay())
		d(cb)
	}()
}

func (f *Fake) STKPush(_ context.Context, _, _ string, req STKRequest) (*STKResponse, error) {
	f.record(fmt.Sprintf("stk amount=%d phone=%s acct=%s", req.AmountKes, req.Phone, req.AccountReference))
	checkout := fakeID("ws_CO_FAKE_")
	code := f.STKResultCode
	f.deliverLater(Callback{
		Kind: "stk", ResultCode: code, Final: true,
		CheckoutRequestID: checkout,
		AmountKes:         req.AmountKes,
		Phone:             req.Phone,
		Receipt:           fakeID("FAKE"),
		TransactionID:     fakeID("FAKE"),
		ResultDesc:        fakeDesc(code),
	})
	return &STKResponse{CheckoutRequestID: checkout, MerchantRequestID: fakeID("mr_"), ResponseDescription: "Accepted (sandbox fake)"}, nil
}

// QuerySTKResultCode scripts the STK query verdict (default "0").
func (f *Fake) QuerySTK(_ context.Context, _, _, checkoutRequestID string) (*STKQueryResult, error) {
	f.record("stkquery checkout=" + checkoutRequestID)
	code := "0"
	if f.STKResultCode != 0 {
		code = fmt.Sprintf("%d", f.STKResultCode)
	}
	return &STKQueryResult{ResultCode: code, ResultDesc: fakeDesc(f.STKResultCode)}, nil
}

func (f *Fake) B2CPay(_ context.Context, req PayoutRequest) (*PayoutResponse, error) {
	f.record(fmt.Sprintf("b2c amount=%d to=%s orig=%s", req.AmountKes, req.PartyB, req.OriginatorID))
	code := f.B2CResultCode
	f.deliverLater(Callback{
		Kind: "b2c_result", ResultCode: code, Final: true,
		OriginatorConversationID: req.OriginatorID,
		TransactionID:            fakeID("FAKE"),
		Receipt:                  fakeID("FAKE"),
		AmountKes:                req.AmountKes,
		ResultDesc:               fakeDesc(code),
	})
	return &PayoutResponse{OriginatorConversationID: req.OriginatorID, ConversationID: fakeID("conv_")}, nil
}

func (f *Fake) B2BPay(_ context.Context, req PayoutRequest) (*PayoutResponse, error) {
	f.record(fmt.Sprintf("b2b %s amount=%d to=%s acct=%s orig=%s", req.CommandID, req.AmountKes, req.PartyB, req.AccountReference, req.OriginatorID))
	code := f.B2BResultCode
	f.deliverLater(Callback{
		Kind: "b2b_result", ResultCode: code, Final: true,
		OriginatorConversationID: req.OriginatorID,
		TransactionID:            fakeID("FAKE"),
		Receipt:                  fakeID("FAKE"),
		AmountKes:                req.AmountKes,
		ResultDesc:               fakeDesc(code),
	})
	return &PayoutResponse{OriginatorConversationID: req.OriginatorID, ConversationID: fakeID("conv_")}, nil
}

func (f *Fake) QueryStatus(_ context.Context, _, originatorID, _ string) error {
	f.record("status_query orig=" + originatorID)
	// Sandbox answers: completed, unless a payout failure was scripted.
	code := f.B2CResultCode
	status := "Completed"
	if code != 0 {
		status = "Failed"
	}
	f.deliverLater(Callback{
		Kind: "status", ResultCode: code, Final: code == 0,
		StatusText:               status,
		OriginatorConversationID: originatorID,
		TransactionID:            fakeID("FAKE"),
		Receipt:                  fakeID("FAKE"),
	})
	return nil
}

func fakeDesc(code int64) string {
	switch code {
	case 0:
		return "Success"
	case 1:
		return "The balance is insufficient for the transaction"
	case 1032:
		return "Request cancelled by user"
	case 1037:
		return "DS timeout user cannot be reached"
	default:
		return fmt.Sprintf("fake result %d", code)
	}
}

var _ API = (*Fake)(nil)
