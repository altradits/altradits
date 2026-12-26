package api

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/altradits/yebente-ramp/internal/crypto"
	"github.com/altradits/yebente-ramp/internal/daraja"
	"github.com/altradits/yebente-ramp/internal/lnd"
	"github.com/altradits/yebente-ramp/internal/orders"
	"github.com/altradits/yebente-ramp/internal/store"
)

// OrderInput is the validated create-order body.
type OrderInput struct {
	QuoteID          string
	PhoneNumber      string
	Bolt11Invoice    string
	LightningAddress string
	TillNumber       string
	PaybillNumber    string
	AccountRef       string
}

type createOrderRequest struct {
	QuoteID          string `json:"quote_id"`
	PhoneNumber      string `json:"phone_number"`
	Bolt11Invoice    string `json:"bolt11_invoice"`
	LightningAddress string `json:"lightning_address"`
	TillNumber       string `json:"till_number"`
	PaybillNumber    string `json:"paybill_number"`
	AccountRef       string `json:"account_ref"`
}

type orderResponse struct {
	ID               string `json:"id"`
	QuoteID          string `json:"quote_id"`
	Direction        string `json:"direction"`
	State            string `json:"state"`
	KesAmountCents   int64  `json:"kes_amount_cents"`
	SatsAmount       int64  `json:"sats_amount"`
	FeeSats          int64  `json:"fee_sats"`
	FeeKesCents      int64  `json:"fee_kes_cents"`
	PhoneNumber      string `json:"phone_number,omitempty"`
	Bolt11Invoice    string `json:"bolt11_invoice,omitempty"`
	LightningAddress string `json:"lightning_address,omitempty"`
	// PaymentRequest is the off-ramp hold invoice the payer must pay.
	PaymentRequest      string `json:"payment_request,omitempty"`
	PaymentHash         string `json:"payment_hash,omitempty"`
	TillNumber          string `json:"till_number,omitempty"`
	PaybillNumber       string `json:"paybill_number,omitempty"`
	AccountRef          string `json:"account_ref,omitempty"`
	FailureCode         string `json:"failure_code,omitempty"`
	FailureReason       string `json:"failure_reason,omitempty"`
	DarajaTransactionID string `json:"daraja_transaction_id,omitempty"`
	CreatedAt           string `json:"created_at"`
	UpdatedAt           string `json:"updated_at"`
}

func orderJSON(o *orders.Order) orderResponse {
	r := orderResponse{
		ID: o.ID, QuoteID: o.QuoteID, Direction: string(o.Direction), State: string(o.State),
		KesAmountCents: o.KesAmountCents, SatsAmount: o.SatsAmount,
		FeeSats: o.FeeSats, FeeKesCents: o.FeeKesCents,
		PhoneNumber: o.PhoneNumber, Bolt11Invoice: o.Bolt11Invoice,
		LightningAddress: o.LightningAddress, PaymentHash: o.PaymentHash,
		TillNumber: o.TillNumber, PaybillNumber: o.PaybillNumber, AccountRef: o.AccountRef,
		FailureCode: o.FailureCode, FailureReason: o.FailureReason,
		DarajaTransactionID: o.DarajaTransactionID,
		CreatedAt:           o.CreatedAt.Format(time.RFC3339), UpdatedAt: o.UpdatedAt.Format(time.RFC3339),
	}
	if !o.Direction.IsOnRamp() {
		r.PaymentRequest = o.Bolt11Invoice
	}
	return r
}

// CreateOrderService consumes a quote and starts the rail leg. Rail
// failures after acceptance are recorded ON the order (state failed +
// failure_code) and the order is returned; validation failures are errors.
func (s *Service) CreateOrderService(ctx context.Context, apiKeyID string, in OrderInput) (*orders.Order, error) {
	q, err := s.store.GetQuote(ctx, in.QuoteID)
	if err != nil {
		return nil, ErrQuoteNotFound
	}
	if q.APIKeyID != "" && q.APIKeyID != apiKeyID {
		return nil, ErrQuoteNotFound
	}
	if err := q.CheckUsable(s.nowT()); err != nil {
		return nil, err
	}
	if !s.liquidityOK(ctx) {
		return nil, ErrLiquidity
	}

	phone := ""
	if in.PhoneNumber != "" {
		phone, err = daraja.NormalizePhone(in.PhoneNumber)
		if err != nil {
			return nil, errf(400, "invalid_request", "Invalid phone number")
		}
	}
	o := &orders.Order{
		ID: crypto.NewUUID(), QuoteID: q.ID, APIKeyID: apiKeyID,
		Direction: q.Direction, State: orders.StateQuoted,
		KesAmountCents: q.KesAmountCents, SatsAmount: q.SatsAmount,
		FeeSats: q.FeeSats, FeeKesCents: q.FeeKesCents,
		PhoneNumber: phone, Bolt11Invoice: strings.TrimSpace(in.Bolt11Invoice),
		LightningAddress: strings.TrimSpace(in.LightningAddress),
		TillNumber:       normalizeDigits(in.TillNumber), PaybillNumber: normalizeDigits(in.PaybillNumber),
		AccountRef: strings.TrimSpace(in.AccountRef),
		CreatedAt:  s.nowT(), UpdatedAt: s.nowT(),
	}
	if err := s.validateDestinations(o); err != nil {
		return nil, err
	}

	// Consume quote + create order + opening transition, atomically.
	if err := s.store.WithTx(ctx, func(tx store.Tx) error {
		if err := tx.ConsumeQuote(ctx, q.ID, s.nowT()); err != nil {
			return err
		}
		if err := tx.CreateOrder(ctx, o); err != nil {
			return err
		}
		return tx.AppendTransition(ctx, "", o.ID, nil, orders.StateQuoted, "order created", orders.ActorAPI)
	}); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			return nil, ErrQuoteNotFound
		}
		return nil, err
	}

	if o.Direction.IsOnRamp() {
		return s.startOnRamp(ctx, o)
	}
	return s.startOffRamp(ctx, o)
}

func normalizeDigits(s string) string {
	s = strings.ReplaceAll(s, " ", "")
	s = strings.ReplaceAll(s, "-", "")
	return s
}

func (s *Service) validateDestinations(o *orders.Order) error {
	switch o.Direction {
	case orders.DirectionOnRamp:
		if o.PhoneNumber == "" {
			return errf(400, "invalid_request", "phone_number is required to pay by M-Pesa")
		}
		hasBolt11 := o.Bolt11Invoice != ""
		hasLN := o.LightningAddress != ""
		if hasBolt11 == hasLN {
			return errf(400, "invalid_request", "Provide exactly one of bolt11_invoice or lightning_address")
		}
		if hasBolt11 {
			amt, hasAmt, err := lnd.Bolt11AmountSats(o.Bolt11Invoice)
			if err != nil {
				return errf(400, "invalid_bolt11", "Invoice does not parse: "+err.Error())
			}
			if hasAmt && amt != o.SatsAmount {
				return errf(409, "amount_mismatch", "Invoice amount does not match the quoted sats")
			}
		} else if !validLightningAddressShape(o.LightningAddress) {
			return errf(400, "invalid_bolt11", "Lightning address must look like user@domain")
		}
	case orders.DirectionOffRampPhone:
		if o.PhoneNumber == "" {
			return errf(400, "invalid_request", "phone_number is required for off-ramp to phone")
		}
	case orders.DirectionOffRampTill:
		if !validTillPaybill(o.TillNumber) {
			return errf(400, "invalid_request", "till_number must be 4-10 digits")
		}
	case orders.DirectionOffRampPaybill:
		if !validTillPaybill(o.PaybillNumber) {
			return errf(400, "invalid_request", "paybill_number must be 4-10 digits")
		}
		if o.AccountRef == "" || len(o.AccountRef) > 12 {
			return errf(400, "invalid_request", "account_ref is required (max 12 characters) for paybill")
		}
	}
	return nil
}

func validTillPaybill(s string) bool {
	if len(s) < 4 || len(s) > 10 {
		return false
	}
	for _, c := range s {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}

func validLightningAddressShape(a string) bool {
	parts := strings.Split(a, "@")
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return false
	}
	if strings.ContainsAny(a, " \t/") {
		return false
	}
	return strings.Contains(parts[1], ".")
}

// startOnRamp sends the STK prompt. Sync rail failure fails the order
// (recorded on the order, returned as the order resource).
func (s *Service) startOnRamp(ctx context.Context, o *orders.Order) (*orders.Order, error) {
	kesWhole, err := wholeKes(o.KesAmountCents)
	if err != nil {
		_ = s.failOrder(ctx, o, orders.ActorSystem, "amount not whole KES", "invalid_amount")
		o.State = orders.StateFailed
		o.FailureCode = "invalid_amount"
		return o, nil
	}
	ref := shortRef(o.ID)
	resp, err := s.daraja.STKPush(ctx, s.cfg.DarajaShortCode, s.cfg.DarajaPasskey, daraja.STKRequest{
		BusinessShortCode: s.cfg.DarajaShortCode,
		Phone:             o.PhoneNumber,
		AmountKes:         kesWhole,
		AccountReference:  ref,
		TransactionDesc:   "Vuka sats",
	})
	if err != nil {
		code := "daraja_unavailable"
		var de *daraja.APIError
		if errors.As(err, &de) {
			code = de.Code
		}
		s.log.Error("stk push failed", "order_id", o.ID, "code", code)
		_ = s.failOrder(ctx, o, orders.ActorSystem, "M-Pesa prompt could not be sent", code)
		o.State = orders.StateFailed
		o.FailureCode = code
		return o, nil
	}
	o.DarajaCheckoutRequestID = resp.CheckoutRequestID
	o.DarajaConversationID = resp.ConversationID
	if err := s.transition(ctx, o, orders.StatePendingPayment, orders.ActorAPI, "STK prompt sent", nil, nil, nil); err != nil {
		return nil, err
	}
	o.State = orders.StatePendingPayment
	return o, nil
}

// startOffRamp creates the hold invoice. The preimage is generated HERE,
// encrypted, and persisted with the order BEFORE the invoice can settle:
// losing it would lock payer funds until expiry.
func (s *Service) startOffRamp(ctx context.Context, o *orders.Order) (*orders.Order, error) {
	preimage := make([]byte, 32)
	if _, err := rand.Read(preimage); err != nil {
		return nil, ErrInternal
	}
	sum := sha256.Sum256(preimage)
	hashHex := hex.EncodeToString(sum[:])
	encPre, err := s.enc.Encrypt(preimage)
	if err != nil {
		return nil, ErrInternal
	}
	hold, err := s.lnd.AddHoldInvoice(ctx, o.SatsAmount, sum[:], s.cfg.HoldInvoiceCLTV, "Vuka "+shortRef(o.ID))
	if err != nil {
		code := "lnd_unavailable"
		var le *lnd.APIError
		if errors.As(err, &le) {
			code = le.Code
		}
		s.log.Error("add hold invoice failed", "order_id", o.ID, "code", code)
		_ = s.failOrder(ctx, o, orders.ActorSystem, "Could not create hold invoice", code)
		o.State = orders.StateFailed
		o.FailureCode = code
		return o, nil
	}
	o.PaymentHash = hashHex
	o.PreimageEncrypted = encPre
	o.Bolt11Invoice = hold.Bolt11
	if err := s.transition(ctx, o, orders.StatePendingPayment, orders.ActorAPI, "hold invoice issued", nil, nil, nil); err != nil {
		return nil, err
	}
	o.State = orders.StatePendingPayment
	if s.cfg.Sandbox() && s.OnSandboxHold != nil {
		go func(hash string) {
			time.Sleep(50 * time.Millisecond)
			s.OnSandboxHold(hash)
		}(hashHex)
	}
	return o, nil
}

func (s *Service) handleCreateOrder(w http.ResponseWriter, r *http.Request) {
	var req createOrderRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	key := apiKeyFrom(r.Context())
	o, err := s.CreateOrderService(r.Context(), key.ID, OrderInput{
		QuoteID: req.QuoteID, PhoneNumber: req.PhoneNumber,
		Bolt11Invoice: req.Bolt11Invoice, LightningAddress: req.LightningAddress,
		TillNumber: req.TillNumber, PaybillNumber: req.PaybillNumber, AccountRef: req.AccountRef,
	})
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, orderJSON(o))
}

func (s *Service) handleCreateOnRamp(w http.ResponseWriter, r *http.Request) {
	var req createOrderRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	key := apiKeyFrom(r.Context())
	o, err := s.CreateOrderService(r.Context(), key.ID, OrderInput{
		QuoteID: req.QuoteID, PhoneNumber: req.PhoneNumber,
		Bolt11Invoice: req.Bolt11Invoice, LightningAddress: req.LightningAddress,
	})
	if err != nil {
		writeError(w, r, err)
		return
	}
	if o.Direction != orders.DirectionOnRamp {
		writeError(w, r, ErrInvalidRequest)
		return
	}
	writeJSON(w, http.StatusCreated, orderJSON(o))
}

func (s *Service) handleCreateOffRamp(w http.ResponseWriter, r *http.Request) {
	var req createOrderRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	key := apiKeyFrom(r.Context())
	o, err := s.CreateOrderService(r.Context(), key.ID, OrderInput{
		QuoteID: req.QuoteID, PhoneNumber: req.PhoneNumber,
		TillNumber: req.TillNumber, PaybillNumber: req.PaybillNumber, AccountRef: req.AccountRef,
	})
	if err != nil {
		writeError(w, r, err)
		return
	}
	if o.Direction.IsOnRamp() {
		writeError(w, r, ErrInvalidRequest)
		return
	}
	writeJSON(w, http.StatusCreated, orderJSON(o))
}

func (s *Service) handleGetOrder(w http.ResponseWriter, r *http.Request) {
	key := apiKeyFrom(r.Context())
	o, err := s.store.GetOrder(r.Context(), r.PathValue("id"))
	if err != nil || o.APIKeyID != key.ID {
		writeError(w, r, ErrOrderNotFound)
		return
	}
	writeJSON(w, http.StatusOK, orderJSON(o))
}
