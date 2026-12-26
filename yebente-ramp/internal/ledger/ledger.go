// Package ledger is the double-entry bookkeeping core.
// Invariants, enforced on every posting group before it is stored:
//   - every amount is a positive int64 minor unit;
//   - debits == credits per asset within the group;
//   - a posting group id is applied at most once (Post is idempotent:
//     re-posting the same group returns the stored group, writes nothing).
package ledger

import (
	"errors"
	"fmt"
	"time"
)

type Asset string

const (
	AssetKES  Asset = "KES"
	AssetSATS Asset = "SATS"
)

type Direction string

const (
	Debit  Direction = "debit"
	Credit Direction = "credit"
)

// Canonical account names (seeded by migrations/0001_init.sql).
const (
	AccountMpesaFloat       = "mpesa_float_kes"
	AccountDarajaInTransit  = "daraja_in_transit_kes"
	AccountUserKesLiability = "user_kes_liability"
	AccountMerchantKesLiab  = "merchant_kes_liability"
	AccountRevenueFeesKes   = "revenue_fees_kes"
	AccountSuspenseKes      = "suspense_kes"
	AccountConversionKes    = "conversion_kes"

	AccountLNDOutbound       = "lnd_outbound_sats"
	AccountLNDInbound        = "lnd_inbound_sats"
	AccountUserSatsLiability = "user_sats_liability"
	AccountRevenueFeesSats   = "revenue_fees_sats"
	AccountSuspenseSats      = "suspense_sats"
	AccountConversionSats    = "conversion_sats"
)

// Entry is one ledger line. Amount is always > 0.
type Entry struct {
	Account   string
	Asset     Asset
	Direction Direction
	Amount    int64
	Memo      string
}

// Group is one balanced money move for one order.
type Group struct {
	ID        string // uuid, idempotency anchor for the whole group
	OrderID   string
	Kind      string // e.g. "onramp_stk_funded", see posting.go
	Entries   []Entry
	CreatedAt time.Time
}

var (
	ErrUnbalanced   = errors.New("ledger group unbalanced per asset")
	ErrBadAmount    = errors.New("ledger amount must be positive")
	ErrUnknownAsset = errors.New("unknown ledger asset")
)

// Validate checks the group invariant without storing anything.
func (g Group) Validate() error {
	if len(g.Entries) == 0 {
		return errors.New("empty ledger group")
	}
	totals := map[Asset][2]int64{} // asset -> [debits, credits]
	for _, e := range g.Entries {
		if e.Amount <= 0 {
			return fmt.Errorf("%w: account %s amount %d", ErrBadAmount, e.Account, e.Amount)
		}
		if e.Asset != AssetKES && e.Asset != AssetSATS {
			return fmt.Errorf("%w: %s", ErrUnknownAsset, e.Asset)
		}
		t := totals[e.Asset]
		switch e.Direction {
		case Debit:
			t[0] += e.Amount
		case Credit:
			t[1] += e.Amount
		default:
			return fmt.Errorf("bad direction %q", e.Direction)
		}
		totals[e.Asset] = t
	}
	for asset, t := range totals {
		if t[0] != t[1] {
			return fmt.Errorf("%w: %s debits %d != credits %d (kind %s)", ErrUnbalanced, asset, t[0], t[1], g.Kind)
		}
	}
	return nil
}

// BalanceOf sums debits-credits for one account over stored entries.
// Asset/liability/revenue interpretation is documented in posting.go;
// the reconciliation worker only asserts total debits == total credits
// per asset, which Group.Validate guarantees by construction.
func BalanceOf(entries []Entry, account string) int64 {
	var bal int64
	for _, e := range entries {
		if e.Account != account {
			continue
		}
		if e.Direction == Debit {
			bal += e.Amount
		} else {
			bal -= e.Amount
		}
	}
	return bal
}
