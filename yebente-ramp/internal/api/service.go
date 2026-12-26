package api

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/altradits/yebente-ramp/internal/config"
	"github.com/altradits/yebente-ramp/internal/crypto"
	"github.com/altradits/yebente-ramp/internal/daraja"
	"github.com/altradits/yebente-ramp/internal/ledger"
	"github.com/altradits/yebente-ramp/internal/lnd"
	"github.com/altradits/yebente-ramp/internal/orders"
	"github.com/altradits/yebente-ramp/internal/quotes"
	"github.com/altradits/yebente-ramp/internal/store"
)

// Service is the ramp application core: quotes, orders, callbacks, jobs.
// All money moves go through transition(), which validates the FSM edge,
// then applies order update + audit transition + ledger posting + outbox
// job + webhook enqueue inside ONE store transaction.
type Service struct {
	cfg    *config.Config
	store  store.Store
	quotes *quotes.Engine
	daraja daraja.API
	lnd    lnd.API
	enc    crypto.Key
	log    *slog.Logger
	now    func() time.Time
	lnHTTP *http.Client
	// OnSandboxHold is called in sandbox mode after a hold invoice is
	// issued so the fake payer can pay it (wired in main).
	OnSandboxHold func(paymentHashHex string)
}

// NewService wires dependencies.
func NewService(cfg *config.Config, st store.Store, q *quotes.Engine, d daraja.API, l lnd.API, log *slog.Logger) *Service {
	if log == nil {
		log = slog.Default()
	}
	return &Service{
		cfg: cfg, store: st, quotes: q, daraja: d, lnd: l,
		enc: crypto.Key(cfg.EncryptionKey), log: log,
		now:    func() time.Time { return time.Now().UTC() },
		lnHTTP: &http.Client{Timeout: 10 * time.Second},
	}
}

// SetLNURLClient overrides the Lightning Address HTTP client (tests).
func (s *Service) SetLNURLClient(hc *http.Client) {
	if hc != nil {
		s.lnHTTP = hc
	}
}

func (s *Service) alert(msg string, args ...any) {
	s.log.Error("ALERT "+msg, args...)
}

func (s *Service) nowT() time.Time { return s.now() }

// groupID is deterministic per (order, kind) so ledger replays are
// idempotent even if a callback is delivered twice.
func groupID(orderID, kind string) string {
	sum := sha256.Sum256([]byte(orderID + ":" + kind))
	b := sum[:16]
	b[6] = (b[6] & 0x0f) | 0x50
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

func eventForState(st orders.State) string {
	switch st {
	case orders.StatePendingPayment:
		return "payment.pending"
	case orders.StateFunded:
		return "payment.funded"
	case orders.StateSettled:
		return "payment.settled"
	case orders.StateFailed:
		return "payment.failed"
	case orders.StateRefunded:
		return "payment.refunded"
	}
	return ""
}

// transition moves an order, atomically with posting/job/webhooks.
// mutate (may be nil) adjusts order fields before the state change.
// group may be nil (dispatch-only moves post nothing).
func (s *Service) transition(ctx context.Context, o *orders.Order, to orders.State, actor orders.Actor, reason string, group *ledger.Group, job *store.Job, mutate func(*orders.Order)) error {
	from := o.State
	if err := orders.CheckTransition(from, to); err != nil {
		s.alert("invalid_transition blocked", "order_id", o.ID, "from", string(from), "to", string(to), "reason", reason)
		return ErrInvalidTrans
	}
	next := *o
	if mutate != nil {
		mutate(&next)
	}
	next.State = to
	next.UpdatedAt = s.nowT()
	switch to {
	case orders.StateFunded:
		t := s.nowT()
		next.FundedAt = &t
	case orders.StateSettled:
		t := s.nowT()
		next.SettledAt = &t
	case orders.StateFailed, orders.StateRefunded, orders.StateExpired:
		t := s.nowT()
		next.FailedAt = &t
	}
	if group != nil {
		group.ID = groupID(o.ID, group.Kind)
		group.OrderID = o.ID
		group.CreatedAt = s.nowT()
	}
	// Webhook deliveries are computed BEFORE the transaction: the memory
	// store mutex is not re-entrant, and endpoint listing must not happen
	// inside WithTx.
	var deliveries []*store.WebhookDelivery
	if ev := eventForState(to); ev != "" {
		var err error
		deliveries, err = s.buildWebhookDeliveries(ctx, &next, ev)
		if err != nil {
			return err
		}
	}
	return s.store.WithTx(ctx, func(tx store.Tx) error {
		if err := tx.UpdateOrder(ctx, &next); err != nil {
			return err
		}
		fromP := &from
		if err := tx.AppendTransition(ctx, "", o.ID, fromP, to, reason, actor); err != nil {
			return err
		}
		if group != nil {
			if err := tx.PostGroup(ctx, *group); err != nil {
				return err
			}
		}
		if job != nil {
			if job.OrderID == "" {
				job.OrderID = o.ID
			}
			if err := tx.EnqueueJob(ctx, job); err != nil {
				return err
			}
		}
		for _, d := range deliveries {
			if err := tx.EnqueueWebhookDelivery(ctx, d); err != nil {
				return err
			}
		}
		return nil
	})
}

// failOrder transitions to failed with a stable failure code (no posting).
func (s *Service) failOrder(ctx context.Context, o *orders.Order, actor orders.Actor, reason, code string) error {
	return s.transition(ctx, o, orders.StateFailed, actor, reason, nil, nil, func(n *orders.Order) {
		n.FailureCode = code
		n.FailureReason = reason
	})
}

// liquidityOK enforces the float/outbound gates before quoting (spec §8).
// Fail closed: unreadable balances refuse quotes.
func (s *Service) liquidityOK(ctx context.Context) bool {
	floatCents, err := s.store.MpesaFloatKesCents(ctx)
	if err != nil {
		s.alert("liquidity float read failed", "err", err.Error())
		return false
	}
	if floatCents < s.cfg.MinMpesaFloatKesCents {
		return false
	}
	local, _, err := s.lnd.ChannelBalance(ctx)
	if err != nil {
		s.alert("liquidity lnd read failed", "err", err.Error())
		return false
	}
	return local >= s.cfg.MinLNDOutboundSats
}

// shortRef is the Daraja-safe (<=12 char) account reference for an order.
func shortRef(orderID string) string {
	h := sha256.Sum256([]byte(orderID))
	return "VUKA" + hex.EncodeToString(h[:4])
}

// wholeKes converts cents to Daraja integer KES, rejecting sub-shillings.
func wholeKes(cents int64) (int64, error) {
	if cents <= 0 || cents%100 != 0 {
		return 0, ErrInvalidAmount
	}
	return cents / 100, nil
}
