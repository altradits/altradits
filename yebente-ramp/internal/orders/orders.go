// Package orders owns the order model and its finite state machine.
// Every transition is validated against the allowed-edge table below;
// an attempted invalid edge is blocked, logged as invalid_transition,
// and alerted. Money-affecting transitions happen only inside the
// service layer, together with their ledger postings.
package orders

import (
	"errors"
	"fmt"
	"time"
)

type Direction string

const (
	DirectionOnRamp         Direction = "onramp"          // KES -> sats
	DirectionOffRampPhone   Direction = "offramp_phone"   // sats -> KES to phone
	DirectionOffRampTill    Direction = "offramp_till"    // sats -> KES to Buy Goods till
	DirectionOffRampPaybill Direction = "offramp_paybill" // sats -> KES to paybill
)

func (d Direction) Valid() bool {
	switch d {
	case DirectionOnRamp, DirectionOffRampPhone, DirectionOffRampTill, DirectionOffRampPaybill:
		return true
	}
	return false
}

func (d Direction) IsOnRamp() bool { return d == DirectionOnRamp }

type State string

const (
	StateQuoted         State = "quoted"
	StatePendingPayment State = "pending_payment"
	StateFunded         State = "funded"
	StateSettling       State = "settling"
	StateSettled        State = "settled"
	StateFailed         State = "failed"
	StateRefunding      State = "refunding"
	StateRefunded       State = "refunded"
	StateExpired        State = "expired"
)

// AllowedEdges is THE transition table. Anything not listed here is an
// invalid_transition. Terminal states have no outgoing edges.
//
//	quoted ──▶ pending_payment ──(STK ok / hold ACCEPTED)──▶ funded ──▶ settling ──▶ settled
//	   │            │                                            │           │
//	   │            │(payment failed)                            │           │(payout/disbursement final fail)
//	   │            ▼                                            ▼           ▼
//	   └──▶ expired │                                         refunding ──(refund leg ok)──▶ refunded
//	                failed ◀──(hold invoice cancelled/expired, off-ramp)── refunding on off-ramp end
var AllowedEdges = map[State]map[State]bool{
	StateQuoted: {
		StatePendingPayment: true,
		StateExpired:        true,
		StateFailed:         true,
	},
	StatePendingPayment: {
		StateFunded:  true, // on-ramp: STK callback ok. off-ramp: hold invoice ACCEPTED.
		StateFailed:  true, // STK failed/cancelled; hold invoice cancelled/expired unpaid.
		StateExpired: true, // quote/payment window passed with no payment.
	},
	StateFunded: {
		StateSettling:  true, // payout (on-ramp) or KES disbursement (off-ramp) started.
		StateRefunding: true, // payout leg definitively impossible before sending.
		StateFailed:    true, // reserved: funded then failed pre-settling (alerts).
	},
	StateSettling: {
		StateSettled:   true, // both legs confirmed.
		StateRefunding: true, // payout/disbursement final failure.
	},
	StateRefunding: {
		StateRefunded: true, // on-ramp: B2C refund ok. off-ramp: hold invoice cancelled.
		StateFailed:   true, // refund leg failed finally (operators paged; funds in suspense ledger).
	},
	StateSettled:  {},
	StateFailed:   {},
	StateRefunded: {},
	StateExpired:  {},
}

var ErrInvalidTransition = errors.New("invalid_transition")

// CanTransition reports whether from -> to is an allowed edge.
func CanTransition(from, to State) bool {
	m, ok := AllowedEdges[from]
	return ok && m[to]
}

// CheckTransition returns ErrInvalidTransition wrapped with the edge.
func CheckTransition(from, to State) error {
	if !CanTransition(from, to) {
		return fmt.Errorf("%w: %s -> %s", ErrInvalidTransition, from, to)
	}
	return nil
}

func (s State) Terminal() bool {
	switch s {
	case StateSettled, StateFailed, StateRefunded, StateExpired:
		return true
	}
	return false
}

// Actor records who moved an order (order_state_transitions.actor).
type Actor string

const (
	ActorAPI            Actor = "api"
	ActorCallback       Actor = "callback"
	ActorWorker         Actor = "worker"
	ActorReconciliation Actor = "reconciliation"
	ActorSystem         Actor = "system"
)

// Order is one ramp payment. Field names mirror migrations/0001_init.sql.
type Order struct {
	ID        string
	QuoteID   string
	APIKeyID  string
	Direction Direction
	State     State

	KesAmountCents int64 // net KES to user/merchant (off-ramp) or paid by user (on-ramp)
	SatsAmount     int64 // net sats to user (on-ramp) or paid by user (off-ramp)
	FeeSats        int64 // on-ramp fee retained, in sats
	FeeKesCents    int64 // off-ramp fee retained, in KES cents

	PhoneNumber      string
	Bolt11Invoice    string
	LightningAddress string
	PaymentHash      string // hex, hold invoices (off-ramp)
	// PreimageEncrypted is AES-256-GCM ciphertext (internal/crypto).
	PreimageEncrypted []byte
	TillNumber        string
	PaybillNumber     string
	AccountRef        string

	DarajaCheckoutRequestID string
	DarajaConversationID    string
	DarajaTransactionID     string
	LNDPaymentID            string

	FailureCode   string
	FailureReason string

	CreatedAt time.Time
	UpdatedAt time.Time
	FundedAt  *time.Time
	SettledAt *time.Time
	FailedAt  *time.Time
}

// Transition is one append-only audit row.
type Transition struct {
	ID        string
	OrderID   string
	FromState *State // nil for the opening 'quoted' row
	ToState   State
	Reason    string
	Actor     Actor
	CreatedAt time.Time
}
