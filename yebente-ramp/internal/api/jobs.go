package api

import (
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"time"

	"github.com/altradits/yebente-ramp/internal/daraja"
	"github.com/altradits/yebente-ramp/internal/ledger"
	"github.com/altradits/yebente-ramp/internal/lnd"
	"github.com/altradits/yebente-ramp/internal/orders"
	"github.com/altradits/yebente-ramp/internal/store"
)

// ProcessJob runs one outbox job. Returning an error reschedules with
// backoff (worker); returning nil completes it. Money verdicts that
// arrive asynchronously (Daraja callbacks) complete jobs by transition,
// and the job runner then sees a terminal/advanced state and no-ops.
func (s *Service) ProcessJob(ctx context.Context, job *store.Job) error {
	o, err := s.store.GetOrder(ctx, job.OrderID)
	if err != nil {
		return nil // order gone: nothing to do
	}
	switch job.Kind {
	case store.JobOnRampPayout:
		return s.jobOnRampPayout(ctx, o)
	case store.JobOffRampDisburse:
		return s.jobOffRampDisburse(ctx, o)
	case store.JobRefundB2C:
		return s.jobRefundB2C(ctx, o)
	case store.JobSettleHold:
		return s.jobSettleHold(ctx, o)
	case store.JobCancelHold:
		return s.jobCancelHold(ctx, o)
	case store.JobReconciliation:
		return s.jobReconcile(ctx, o, job)
	}
	return nil
}

func feeLimitSats(netSats int64) int64 {
	// max(10 sats, ceil(1% of amount)) — bounded, never unlimited.
	fee := (netSats + 99) / 100
	if fee < 10 {
		fee = 10
	}
	return fee
}

func (s *Service) jobOnRampPayout(ctx context.Context, o *orders.Order) error {
	if o.State != orders.StateFunded {
		return nil
	}
	if err := s.transition(ctx, o, orders.StateSettling, orders.ActorWorker, "payout dispatched", nil, nil, nil); err != nil {
		return err
	}
	o.State = orders.StateSettling

	bolt11 := o.Bolt11Invoice
	if o.LightningAddress != "" {
		cctx, cancel := context.WithTimeout(ctx, 10*time.Second)
		inv, err := lnd.ResolveLightningAddress(cctx, o.LightningAddress, o.SatsAmount, s.lnHTTP)
		cancel()
		if err != nil {
			return s.payoutFailed(ctx, o, errorCodeOf(err), "Lightning Address resolution failed")
		}
		bolt11 = inv
	}
	// Mandatory BOLT11 amount verification.
	amt, hasAmt, perr := lnd.Bolt11AmountSats(bolt11)
	if perr != nil {
		return s.payoutFailed(ctx, o, "invalid_bolt11", "Invoice does not parse")
	}
	if hasAmt && amt != o.SatsAmount {
		return s.payoutFailed(ctx, o, "amount_mismatch", "Invoice amount differs from quote")
	}
	payAmount := int64(0)
	if !hasAmt {
		payAmount = o.SatsAmount
	}
	res, err := s.lnd.SendPaymentV2(ctx, bolt11, payAmount, feeLimitSats(o.SatsAmount), 30*time.Second)
	if err != nil {
		code := errorCodeOf(err)
		if code == "lnd_unavailable" || code == "internal_error" {
			// Outcome unknown: stay settling, probe adds a retry path.
			s.enqueueProbe(ctx, o.ID)
			return fmt.Errorf("payout outcome unknown: %w", err)
		}
		return s.payoutFailed(ctx, o, code, err.Error())
	}
	g := ledger.OnRampSettled(o.ID, o.KesAmountCents, o.SatsAmount+o.FeeSats, o.SatsAmount, o.FeeSats)
	return s.transition(ctx, o, orders.StateSettled, orders.ActorWorker, "Lightning payout succeeded", &g, nil, func(n *orders.Order) {
		n.LNDPaymentID = res.PaymentHash
	})
}

// payoutFailed: settling -> refunding (post suspense leg) + refund job.
func (s *Service) payoutFailed(ctx context.Context, o *orders.Order, code, reason string) error {
	g := ledger.OnRampRefunding(o.ID, o.KesAmountCents)
	job := &store.Job{Kind: store.JobRefundB2C}
	return s.transition(ctx, o, orders.StateRefunding, orders.ActorWorker, "payout failed: "+reason, &g, job, func(n *orders.Order) {
		n.FailureCode = code
		n.FailureReason = reason
	})
}

func errorCodeOf(err error) string {
	var le *lnd.APIError
	if errors.As(err, &le) {
		return le.Code
	}
	var de *daraja.APIError
	if errors.As(err, &de) {
		return de.Code
	}
	return "internal_error"
}

func (s *Service) jobRefundB2C(ctx context.Context, o *orders.Order) error {
	if o.State != orders.StateRefunding || !o.Direction.IsOnRamp() {
		return nil
	}
	kesWhole, err := wholeKes(o.KesAmountCents)
	if err != nil {
		return nil
	}
	// Stable originator per order+leg: Daraja dedupes retries on this id.
	_, err = s.daraja.B2CPay(ctx, daraja.PayoutRequest{
		InitiatorName: s.cfg.DarajaInitiatorName,
		AmountKes:     kesWhole,
		PartyA:        s.cfg.DarajaShortCode,
		PartyB:        o.PhoneNumber,
		Remarks:       "Vuka refund",
		Occassion:     "Vuka",
		OriginatorID:  o.ID,
		ResultKind:    "b2c_result",
	})
	if err != nil {
		// Sync failure may still have been accepted; callback/status is
		// the verdict. Probe, don't re-issue blindly.
		s.log.Error("refund b2c sync error, probing", "order_id", o.ID, "err", err.Error())
		s.enqueueProbe(ctx, o.ID)
		return nil
	}
	return nil // verdict arrives on callback
}

func (s *Service) jobOffRampDisburse(ctx context.Context, o *orders.Order) error {
	if o.State != orders.StateFunded {
		return nil
	}
	if err := s.transition(ctx, o, orders.StateSettling, orders.ActorWorker, "KES disbursement dispatched", nil, nil, nil); err != nil {
		return err
	}
	o.State = orders.StateSettling
	kesWhole, err := wholeKes(o.KesAmountCents)
	if err != nil {
		return nil
	}
	var req daraja.PayoutRequest
	switch o.Direction {
	case orders.DirectionOffRampPhone:
		req = daraja.PayoutRequest{
			InitiatorName: s.cfg.DarajaInitiatorName, AmountKes: kesWhole,
			PartyA: s.cfg.DarajaShortCode, PartyB: o.PhoneNumber,
			Remarks: "Vuka cash out", Occassion: "Vuka", OriginatorID: o.ID, ResultKind: "b2c_result",
		}
		_, err = s.daraja.B2CPay(ctx, req)
	case orders.DirectionOffRampTill:
		req = daraja.PayoutRequest{
			CommandID: "BusinessBuyGoods", InitiatorName: s.cfg.DarajaInitiatorName, AmountKes: kesWhole,
			PartyA: s.cfg.DarajaShortCode, PartyB: o.TillNumber, AccountReference: o.AccountRef,
			Remarks: "Vuka till payment", Occassion: "Vuka", OriginatorID: o.ID, ResultKind: "b2b_result",
		}
		_, err = s.daraja.B2BPay(ctx, req)
	case orders.DirectionOffRampPaybill:
		req = daraja.PayoutRequest{
			CommandID: "BusinessPayBill", InitiatorName: s.cfg.DarajaInitiatorName, AmountKes: kesWhole,
			PartyA: s.cfg.DarajaShortCode, PartyB: o.PaybillNumber, AccountReference: o.AccountRef,
			Remarks: "Vuka paybill payment", Occassion: "Vuka", OriginatorID: o.ID, ResultKind: "b2b_result",
		}
		_, err = s.daraja.B2BPay(ctx, req)
	}
	if err != nil {
		// Sync error: outcome may be ambiguous. Probe status; never
		// cancel a hold invoice on an unknown disbursement outcome.
		s.log.Error("disburse sync error, probing", "order_id", o.ID, "err", err.Error())
		s.enqueueProbe(ctx, o.ID)
		return nil
	}
	return nil // verdict on callback
}

func (s *Service) jobSettleHold(ctx context.Context, o *orders.Order) error {
	if o.State != orders.StateSettling {
		return nil
	}
	return s.trySettleHold(ctx, o)
}

func (s *Service) jobCancelHold(ctx context.Context, o *orders.Order) error {
	if o.State != orders.StateRefunding || o.Direction.IsOnRamp() {
		return nil
	}
	hashBytes, err := hex.DecodeString(o.PaymentHash)
	if err != nil {
		s.alert("cancel hold bad hash", "order_id", o.ID)
		return nil
	}
	if err := s.lnd.CancelInvoice(ctx, hashBytes); err != nil {
		// Cancel is idempotent; retry via probe.
		s.log.Error("cancel hold failed, retrying via probe", "order_id", o.ID, "err", err.Error())
		s.enqueueProbe(ctx, o.ID)
		return nil
	}
	g := ledger.OffRampRefunded(o.ID, o.SatsAmount)
	return s.transition(ctx, o, orders.StateRefunded, orders.ActorWorker, "hold invoice cancelled, payer refunded", &g, nil, nil)
}

// OnHoldAccepted is called by the hold-invoice listener when LND reports
// ACCEPTED with the paid amount. Amount gate: paid == quoted sats.
func (s *Service) OnHoldAccepted(ctx context.Context, o *orders.Order, paidSats int64) error {
	if o.State != orders.StatePendingPayment {
		return nil
	}
	if paidSats != 0 && paidSats != o.SatsAmount {
		s.alert("hold accepted amount mismatch", "order_id", o.ID, "paid", paidSats, "want", o.SatsAmount)
		return nil // hold stays; operators resolve before expiry
	}
	g := ledger.OffRampFunded(o.ID, o.SatsAmount)
	job := &store.Job{Kind: store.JobOffRampDisburse}
	return s.transition(ctx, o, orders.StateFunded, orders.ActorWorker, "hold invoice ACCEPTED", &g, job, nil)
}

// OnHoldCanceled: invoice cancelled/expired before acceptance.
func (s *Service) OnHoldCanceled(ctx context.Context, o *orders.Order) error {
	if o.State != orders.StatePendingPayment {
		return nil
	}
	return s.failOrder(ctx, o, orders.ActorWorker, "hold invoice cancelled or expired unpaid", "invoice_expired")
}

func (s *Service) jobReconcile(ctx context.Context, o *orders.Order, job *store.Job) error {
	// Bounded probes: after several attempts, alert and stop enqueueing.
	// (Attempt counting lives on jobs; here we just act per state.)
	switch o.State {
	case orders.StatePendingPayment:
		if o.Direction.IsOnRamp() {
			// Confirm STK server-side (live) or check fake verdict.
			if !s.cfg.Sandbox() && s.cfg.ConfirmSTKViaQuery && o.DarajaCheckoutRequestID != "" {
				res, err := s.daraja.QuerySTK(ctx, s.cfg.DarajaShortCode, s.cfg.DarajaPasskey, o.DarajaCheckoutRequestID)
				if err == nil && res != nil && res.ResultCode == "0" {
					// Re-enter through the callback path with a synthetic success.
					return s.handleSTK(ctx, daraja.Callback{
						Kind: "stk", ResultCode: 0, Final: true,
						CheckoutRequestID: o.DarajaCheckoutRequestID,
						AmountKes:         o.KesAmountCents / 100, Phone: o.PhoneNumber,
					})
				}
			}
			// Sandbox fake callbacks normally arrive by themselves.
			return nil
		}
		// Off-ramp: poll the hold invoice.
		if o.PaymentHash != "" {
			hb, err := hex.DecodeString(o.PaymentHash)
			if err == nil {
				st, amt, lerr := s.lnd.LookupInvoice(ctx, hb)
				if lerr == nil {
					switch st {
					case lnd.InvoiceAccepted:
						return s.OnHoldAccepted(ctx, o, amt)
					case lnd.InvoiceCanceled:
						return s.OnHoldCanceled(ctx, o)
					}
				}
			}
		}
	case orders.StateSettling:
		if o.Direction.IsOnRamp() {
			// Payout outcome unknown earlier: retry payout job once per probe.
			// SendPayment retry is safe only if previous attempt definitively
			// failed at LND; our ProcessJob left state settling on unknown,
			// so re-running payout would double-pay risk. Probe LND by
			// payment hash is not available for arbitrary invoices via REST
			// here; alert operators after logging. Stay settling.
			s.alert("stuck settling on-ramp needs operator review", "order_id", o.ID)
			return nil
		}
		// Ask Daraja for the disbursement fate (async answer on 'status').
		_ = s.daraja.QueryStatus(ctx, s.cfg.DarajaInitiatorName, o.ID, s.cfg.DarajaShortCode)
	case orders.StateRefunding:
		if o.Direction.IsOnRamp() {
			_ = s.daraja.QueryStatus(ctx, s.cfg.DarajaInitiatorName, o.ID, s.cfg.DarajaShortCode)
		} else {
			return s.jobCancelHold(ctx, o)
		}
	case orders.StateFunded:
		if o.Direction.IsOnRamp() {
			return s.jobOnRampPayout(ctx, o)
		}
		return s.jobOffRampDisburse(ctx, o)
	}
	return nil
}
