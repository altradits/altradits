package api

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"fmt"
	"net"
	"net/http"
	"strings"

	"github.com/altradits/yebente-ramp/internal/daraja"
	"github.com/altradits/yebente-ramp/internal/ledger"
	"github.com/altradits/yebente-ramp/internal/orders"
	"github.com/altradits/yebente-ramp/internal/store"
)

// --- Daraja callback HTTP handler -------------------------------------------
// Trust model (D5): secret path segment (constant-time) + optional IP
// allowlist + stored order/amount/phone match gates + (live) server-side
// STK confirmation. Raw body is persisted to daraja_callbacks BEFORE any
// processing. Timeout callbacks never move money.

func ipAllowed(ip string, allow []string) bool {
	if len(allow) == 0 {
		return true
	}
	parsed := net.ParseIP(ip)
	if parsed == nil {
		return false
	}
	for _, a := range allow {
		if strings.Contains(a, "/") {
			if _, n, err := net.ParseCIDR(a); err == nil && n.Contains(parsed) {
				return true
			}
			continue
		}
		if p := net.ParseIP(a); p != nil && p.Equal(parsed) {
			return true
		}
	}
	return false
}

func (s *Service) handleDarajaCallback(w http.ResponseWriter, r *http.Request) {
	kind := r.PathValue("kind")
	secret := r.PathValue("secret")
	// Constant-time secret check (hash both sides to fixed length first).
	want := s.cfg.DarajaCallbackSecret
	if s.cfg.Sandbox() && want == "" {
		want = "sandbox-secret"
	}
	if !secretsEqual(secret, want) {
		s.alert("daraja callback bad secret", "kind", kind)
		writeJSON(w, http.StatusForbidden, map[string]any{"ResultCode": 1, "ResultDesc": "invalid callback"})
		return
	}
	ip := clientIP(r)
	if !ipAllowed(ip, s.cfg.DarajaCallbackIPAllow) {
		s.alert("daraja callback ip refused", "kind", kind, "ip", ip)
		writeJSON(w, http.StatusForbidden, map[string]any{"ResultCode": 1, "ResultDesc": "invalid callback"})
		return
	}
	body := readBodyLimited(r)
	cb, perr := daraja.ParseCallback(kind, body)
	// Audit first, always.
	rec := &store.CallbackRecord{
		Kind: cb.Kind, CheckoutReqID: cb.CheckoutRequestID,
		OrigConvID: cb.OriginatorConversationID, ConvID: cb.ConversationID,
		TransactionID: firstNonEmpty(cb.TransactionID, cb.Receipt),
		RawJSON:       append([]byte(nil), body...), SourceIP: ip,
	}
	if perr == nil {
		code := int(cb.ResultCode)
		rec.ResultCode = &code
	}
	_ = s.store.RecordCallback(r.Context(), rec)
	if perr != nil {
		s.alert("daraja callback parse failed", "kind", kind, "err", perr.Error())
		writeJSON(w, http.StatusOK, map[string]any{"ResultCode": 0, "ResultDesc": "recorded"})
		return
	}
	if err := s.HandleDarajaCallback(r.Context(), cb); err != nil {
		s.log.Error("daraja callback handling failed", "kind", cb.Kind, "err", err.Error())
	}
	now := s.nowT()
	_ = s.store.MarkCallbackProcessed(r.Context(), rec.ID, now)
	// Daraja expects a 200 ack; verdicts travel on the order, not here.
	writeJSON(w, http.StatusOK, map[string]any{"ResultCode": 0, "ResultDesc": "Accepted"})
}

func secretsEqual(a, b string) bool {
	ha := sha256.Sum256([]byte(a))
	hb := sha256.Sum256([]byte(b))
	return subtle.ConstantTimeCompare(ha[:], hb[:]) == 1
}

func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil {
		return host
	}
	return r.RemoteAddr
}

func readBodyLimited(r *http.Request) []byte {
	defer r.Body.Close()
	buf := make([]byte, 0, 4096)
	tmp := make([]byte, 4096)
	for {
		n, err := r.Body.Read(tmp)
		buf = append(buf, tmp[:n]...)
		if err != nil || len(buf) > 2<<20 {
			break
		}
	}
	return buf
}

func firstNonEmpty(a, b string) string {
	if a != "" {
		return a
	}
	return b
}

// HandleDarajaCallback is the service entry used by HTTP callbacks,
// sandbox fakes, and reconciliation replays. Idempotent: duplicate or
// late callbacks in the same/terminal state are no-ops.
func (s *Service) HandleDarajaCallback(ctx context.Context, cb daraja.Callback) error {
	switch cb.Kind {
	case "stk":
		return s.handleSTK(ctx, cb)
	case "b2c_result", "b2b_result", "status":
		return s.handlePayoutCallback(ctx, cb)
	case "b2c_timeout", "b2b_timeout":
		// No money verdict. Probe status instead.
		if o, err := s.findByOriginator(ctx, cb.OriginatorConversationID); err == nil && o != nil {
			s.enqueueProbe(ctx, o.ID)
		}
		return nil
	}
	return fmt.Errorf("unknown callback kind %q", cb.Kind)
}

func (s *Service) findByOriginator(ctx context.Context, originatorID string) (*orders.Order, error) {
	if originatorID == "" {
		return nil, store.ErrNotFound
	}
	// We send OriginatorConversationID = order ID (stable across retries).
	if o, err := s.store.GetOrder(ctx, originatorID); err == nil {
		return o, nil
	}
	return s.store.FindOrderByConversation(ctx, originatorID)
}

func (s *Service) enqueueProbe(ctx context.Context, orderID string) {
	_ = s.store.EnqueueJob(ctx, &store.Job{OrderID: orderID, Kind: store.JobReconciliation})
}

func (s *Service) handleSTK(ctx context.Context, cb daraja.Callback) error {
	o, err := s.store.FindOrderByCheckout(ctx, cb.CheckoutRequestID)
	if err != nil {
		s.alert("stk callback unknown checkout", "checkout", cb.CheckoutRequestID)
		return nil // ack; nothing to move
	}
	if o.State != orders.StatePendingPayment {
		return nil // duplicate/late: no-op
	}
	if cb.ResultCode != 0 {
		code := daraja.MapResultCode(cb.ResultCode, cb.ResultDesc).Code
		return s.failOrder(ctx, o, orders.ActorCallback, cb.ResultDesc, code)
	}
	// Match gates before any credit.
	if cb.AmountKes != 0 && cb.AmountKes*100 != o.KesAmountCents {
		s.alert("stk amount mismatch, holding pending", "order_id", o.ID)
		s.enqueueProbe(ctx, o.ID)
		return nil
	}
	if cb.Phone != "" {
		if norm, err := daraja.NormalizePhone(cb.Phone); err == nil && norm != o.PhoneNumber {
			s.alert("stk phone mismatch, holding pending", "order_id", o.ID, "phone", daraja.MaskPhone(norm))
			s.enqueueProbe(ctx, o.ID)
			return nil
		}
	}
	// Live confirmation round-trip (D5): never credit on callback alone.
	if !s.cfg.Sandbox() && s.cfg.ConfirmSTKViaQuery {
		res, err := s.daraja.QuerySTK(ctx, s.cfg.DarajaShortCode, s.cfg.DarajaPasskey, cb.CheckoutRequestID)
		if err != nil || res == nil || res.ResultCode != "0" {
			desc := "query unconfirmed"
			code := "49"
			if res != nil {
				code = res.ResultCode
				desc = res.ResultDesc
			}
			s.log.Warn("stk query not confirming yet", "order_id", o.ID, "code", code)
			if code != "0" && code != "49" && code != "" {
				// Definitive query failure (e.g. 1032): fail the order.
				ci := daraja.MapResultCode(parseCode(code), desc)
				return s.failOrder(ctx, o, orders.ActorCallback, desc, ci.Code)
			}
			s.enqueueProbe(ctx, o.ID)
			return nil
		}
	}
	g := ledger.OnRampFunded(o.ID, o.KesAmountCents)
	job := &store.Job{Kind: store.JobOnRampPayout}
	receipt := firstNonEmpty(cb.Receipt, cb.TransactionID)
	err = s.transition(ctx, o, orders.StateFunded, orders.ActorCallback, "STK confirmed", &g, job, func(n *orders.Order) {
		n.DarajaTransactionID = receipt
	})
	if err != nil {
		return err
	}
	// Mirror the float (sandbox + prod bookkeeping both use the mirror).
	if cur, ferr := s.store.MpesaFloatKesCents(ctx); ferr == nil {
		_ = s.store.SetMpesaFloatKesCents(ctx, cur+o.KesAmountCents, "stk-callback")
	}
	return nil
}

func parseCode(s string) int64 {
	var n int64
	fmt.Sscan(s, &n)
	return n
}

// handlePayoutCallback drives B2C/B2B verdicts by order state+direction.
func (s *Service) handlePayoutCallback(ctx context.Context, cb daraja.Callback) error {
	o, err := s.findByOriginator(ctx, cb.OriginatorConversationID)
	if err != nil {
		s.alert("payout callback unknown originator", "orig", cb.OriginatorConversationID)
		return nil
	}
	if !cb.Final {
		return nil // still processing: wait / probe later
	}
	// Amount gate (callback amount is whole KES when present).
	if cb.AmountKes != 0 && cb.AmountKes*100 != expectedCallbackKes(o) {
		s.alert("payout amount mismatch, holding state", "order_id", o.ID, "state", string(o.State))
		s.enqueueProbe(ctx, o.ID)
		return nil
	}
	if o.Direction.IsOnRamp() {
		return s.onRampRefundCallback(ctx, o, cb)
	}
	return s.offRampDisburseCallback(ctx, o, cb)
}

func expectedCallbackKes(o *orders.Order) int64 {
	// On-ramp refunds pay back the full KES received; off-ramp
	// disbursements pay the net KES quoted.
	return o.KesAmountCents
}

func (s *Service) onRampRefundCallback(ctx context.Context, o *orders.Order, cb daraja.Callback) error {
	if o.State != orders.StateRefunding {
		return nil
	}
	if cb.ResultCode != 0 {
		// Stay refunding. NEVER re-issue with a new originator id;
		// probe status instead (same originator, Daraja dedupes).
		s.alert("refund b2c failed, staying refunding", "order_id", o.ID, "code", cb.ResultCode)
		s.enqueueProbe(ctx, o.ID)
		return nil
	}
	g := ledger.OnRampRefunded(o.ID, o.KesAmountCents)
	txID := firstNonEmpty(cb.Receipt, cb.TransactionID)
	if txID == "" {
		txID = o.DarajaTransactionID
	}
	if err := s.transition(ctx, o, orders.StateRefunded, orders.ActorCallback, "B2C refund confirmed", &g, nil, func(n *orders.Order) {
		n.DarajaTransactionID = txID
	}); err != nil {
		return err
	}
	if cur, ferr := s.store.MpesaFloatKesCents(ctx); ferr == nil {
		_ = s.store.SetMpesaFloatKesCents(ctx, cur-o.KesAmountCents, "refund-b2c")
	}
	return nil
}

func (s *Service) offRampDisburseCallback(ctx context.Context, o *orders.Order, cb daraja.Callback) error {
	if o.State != orders.StateSettling {
		return nil
	}
	if cb.ResultCode != 0 {
		// Definitive disbursement failure -> refunding -> cancel hold.
		// (Unknown/timeout never reaches here: Final=false handled above.)
		code := daraja.MapResultCode(cb.ResultCode, cb.ResultDesc).Code
		job := &store.Job{Kind: store.JobCancelHold}
		return s.transition(ctx, o, orders.StateRefunding, orders.ActorCallback, "disbursement failed: "+cb.ResultDesc, nil, job, func(n *orders.Order) {
			n.FailureCode = code
			n.FailureReason = cb.ResultDesc
		})
	}
	// KES left the float. Post disbursement, then settle the hold invoice.
	g := ledger.OffRampDisbursed(o.ID, o.SatsAmount, o.KesAmountCents, o.FeeKesCents)
	// Post disbursement WITHOUT leaving settling (settle step decides settled).
	// We post in its own tx via transition-free path: use WithTx directly.
	txID := firstNonEmpty(cb.Receipt, cb.TransactionID)
	if err := s.store.WithTx(ctx, func(tx store.Tx) error {
		gg := g
		gg.ID = groupID(o.ID, gg.Kind)
		gg.OrderID = o.ID
		gg.CreatedAt = s.nowT()
		if err := tx.PostGroup(ctx, gg); err != nil {
			return err
		}
		return tx.UpdateOrder(ctx, func() *orders.Order {
			n := *o
			n.DarajaTransactionID = txID
			n.UpdatedAt = s.nowT()
			return &n
		}())
	}); err != nil {
		return err
	}
	if cur, ferr := s.store.MpesaFloatKesCents(ctx); ferr == nil {
		_ = s.store.SetMpesaFloatKesCents(ctx, cur-o.KesAmountCents-o.FeeKesCents, "disburse")
	}
	return s.trySettleHold(ctx, o)
}

// trySettleHold reveals the preimage; success completes the off-ramp.
// Failure keeps the order in settling with a retry job — never re-disburses.
func (s *Service) trySettleHold(ctx context.Context, o *orders.Order) error {
	if len(o.PreimageEncrypted) == 0 {
		s.alert("hold settle missing preimage", "order_id", o.ID)
		s.enqueueProbe(ctx, o.ID)
		return nil
	}
	pre, err := s.enc.Decrypt(o.PreimageEncrypted)
	if err != nil {
		s.alert("hold settle preimage decrypt failed", "order_id", o.ID)
		s.enqueueProbe(ctx, o.ID)
		return nil
	}
	if err := s.lnd.SettleInvoice(ctx, pre); err != nil {
		s.log.Error("settle hold invoice failed, will retry", "order_id", o.ID, "err", err.Error())
		_ = s.store.EnqueueJob(ctx, &store.Job{OrderID: o.ID, Kind: store.JobSettleHold})
		return nil
	}
	g := ledger.OffRampHoldSettled(o.ID, o.SatsAmount)
	return s.transition(ctx, o, orders.StateSettled, orders.ActorWorker, "hold settled after disbursement", &g, nil, nil)
}
