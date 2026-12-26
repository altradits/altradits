// Package quotes is the integer-only pricing engine.
// Rates are int64 KES cents per BTC. Spread and fee are basis points.
// Rounding (documented, deterministic):
//   - on-ramp: gross sats FLOOR to the user; fee FLOOR; user keeps the rest.
//     Dust from flooring stays in the sats pool (conversion accounting).
//   - off-ramp: gross KES FLOOR to the recipient; fee FLOOR; dust stays
//     with the sats payer's conversion (pool keeps it in conversion_sats).
//
// No float64 ever touches money. NUMERIC rate in the DB is audit-only.
package quotes

import (
	"errors"
	"fmt"
	"time"

	"github.com/altradits/yebente-ramp/internal/orders"
)

const (
	SatsPerBTC     int64 = 100_000_000
	BPSDenominator int64 = 10_000
	MinKesCents    int64 = 1_500     // KES 15, matches site limits
	MaxKesCents    int64 = 5_000_000 // KES 50,000
	MinSats        int64 = 1_000     // dust below this is not worth an invoice
	MaxSats        int64 = 250_000_000
)

var (
	ErrInvalidAmount   = errors.New("invalid_amount")
	ErrRateUnavailable = errors.New("rate_unavailable")
	ErrExpired         = errors.New("quote_expired")
	ErrConsumed        = errors.New("quote_consumed")
)

// RateSource supplies cents-per-BTC. Implementations: static (config),
// or a market adapter. Kept tiny on purpose; pricing must never guess.
type RateSource interface {
	RateKesCentsPerBTC() (int64, error)
}

// StaticRate is the operator-configured rate (sandbox default, or a
// manually pegged production rate changed deliberately, never silently).
type StaticRate struct{ CentsPerBTC int64 }

func (s StaticRate) RateKesCentsPerBTC() (int64, error) {
	if s.CentsPerBTC <= 0 {
		return 0, ErrRateUnavailable
	}
	return s.CentsPerBTC, nil
}

// Params are the operator pricing knobs locked into each quote.
type Params struct {
	SpreadBPS int64
	FeeBPS    int64
	MinKes    int64
	MaxKes    int64
	TTL       time.Duration
}

// DefaultParams: 0.50% spread (operator haircut/rate-risk buffer) +
// 1% fee (Altradits revenue, matching the site's published 1% story).
func DefaultParams() Params {
	return Params{SpreadBPS: 50, FeeBPS: 100, MinKes: MinKesCents, MaxKes: MaxKesCents, TTL: 60 * time.Second}
}

// Quote is a locked, single-use price. Field names mirror the quotes table.
// KesAmountCents/SatsAmount are NET to the user (after spread+fee effects
// as defined per direction); FeeSats/FeeKesCents is Altradits' cut.
type Quote struct {
	ID              string
	APIKeyID        string
	Direction       orders.Direction
	KesAmountCents  int64
	SatsAmount      int64
	GrossSats       int64 // on-ramp only: before fee (net + fee)
	RateCentsPerBTC int64 // effective rate locked (audit)
	SpreadBPS       int64
	FeeBPS          int64
	FeeSats         int64
	FeeKesCents     int64
	ExpiresAt       time.Time
	ConsumedAt      *time.Time
	CreatedAt       time.Time
}

// Engine creates quotes. Stateless apart from rate source + params.
type Engine struct {
	Rate   RateSource
	Params Params
	Now    func() time.Time
}

func (e *Engine) now() time.Time {
	if e.Now != nil {
		return e.Now()
	}
	return time.Now().UTC()
}

// OnRamp: user pays KesCents, receives sats at rate*(1+spread), minus fee.
// Integer KES only (KesCents % 100 == 0): Daraja STK accepts integer KES.
func (e *Engine) OnRamp(apiKeyID string, kesCents int64) (*Quote, error) {
	if kesCents <= 0 || kesCents%100 != 0 {
		return nil, fmt.Errorf("%w: on-ramp KES must be whole shillings, got %d cents", ErrInvalidAmount, kesCents)
	}
	if kesCents < e.Params.MinKes || kesCents > e.Params.MaxKes {
		return nil, fmt.Errorf("%w: KES cents %d outside [%d,%d]", ErrInvalidAmount, kesCents, e.Params.MinKes, e.Params.MaxKes)
	}
	rate, err := e.Rate.RateKesCentsPerBTC()
	if err != nil || rate <= 0 {
		return nil, fmt.Errorf("%w: %v", ErrRateUnavailable, err)
	}
	// Sequential flooring (crew-verified formulas): mid -> spread -> fee.
	// fee is the residual of its step, so legs always sum exactly:
	// satsMid = satsNet + feeSats + spreadSats.
	satsMid := kesCents * SatsPerBTC / rate // floor
	afterSpread := satsMid * (BPSDenominator - e.Params.SpreadBPS) / BPSDenominator
	net := afterSpread * (BPSDenominator - e.Params.FeeBPS) / BPSDenominator
	fee := afterSpread - net
	gross := satsMid
	if gross < MinSats || gross > MaxSats {
		return nil, fmt.Errorf("%w: sats %d outside bounds", ErrInvalidAmount, gross)
	}
	if net <= 0 {
		return nil, fmt.Errorf("%w: fee consumes amount", ErrInvalidAmount)
	}
	effRate := kesCents * SatsPerBTC / gross // audit: rate actually locked
	q := &Quote{
		APIKeyID: apiKeyID, Direction: orders.DirectionOnRamp,
		KesAmountCents: kesCents, SatsAmount: net, GrossSats: gross,
		RateCentsPerBTC: effRate, SpreadBPS: e.Params.SpreadBPS, FeeBPS: e.Params.FeeBPS,
		FeeSats: fee, ExpiresAt: e.now().Add(e.Params.TTL), CreatedAt: e.now(),
	}
	return q, nil
}

// OffRamp: user pays Sats, receives KES at rate*(1-spread), minus fee.
// Kes whole-shilling only (Daraja B2C/B2B integer KES).
func (e *Engine) OffRamp(apiKeyID string, dir orders.Direction, sats int64) (*Quote, error) {
	if dir == orders.DirectionOnRamp || !dir.Valid() {
		return nil, fmt.Errorf("%w: bad off-ramp direction %q", ErrInvalidAmount, dir)
	}
	if sats < MinSats || sats > MaxSats {
		return nil, fmt.Errorf("%w: sats %d outside [%d,%d]", ErrInvalidAmount, sats, MinSats, MaxSats)
	}
	rate, err := e.Rate.RateKesCentsPerBTC()
	if err != nil || rate <= 0 {
		return nil, fmt.Errorf("%w: %v", ErrRateUnavailable, err)
	}
	// Sequential flooring: mid -> spread -> fee (residual) -> whole KES.
	kesMid := sats * rate / SatsPerBTC // floor
	afterSpread := kesMid * (BPSDenominator - e.Params.SpreadBPS) / BPSDenominator
	netRaw := afterSpread * (BPSDenominator - e.Params.FeeBPS) / BPSDenominator
	feeKes := afterSpread - netRaw
	// Round net KES down to whole shillings for Daraja integer amounts;
	// sub-shilling dust is retained by Altradits inside feeKes so the
	// ledger legs (net + fee) always sum to the converted gross.
	wholeNet := netRaw / 100 * 100
	feeKes += netRaw - wholeNet
	effRate := rate
	if wholeNet < e.Params.MinKes || wholeNet > e.Params.MaxKes {
		return nil, fmt.Errorf("%w: net KES cents %d outside [%d,%d]", ErrInvalidAmount, wholeNet, e.Params.MinKes, e.Params.MaxKes)
	}
	if wholeNet <= 0 {
		return nil, fmt.Errorf("%w: fee consumes amount", ErrInvalidAmount)
	}
	q := &Quote{
		APIKeyID: apiKeyID, Direction: dir,
		KesAmountCents: wholeNet, SatsAmount: sats,
		RateCentsPerBTC: effRate, SpreadBPS: e.Params.SpreadBPS, FeeBPS: e.Params.FeeBPS,
		FeeKesCents: feeKes, ExpiresAt: e.now().Add(e.Params.TTL), CreatedAt: e.now(),
	}
	return q, nil
}

func (q *Quote) CheckUsable(now time.Time) error {
	if q.ConsumedAt != nil {
		return ErrConsumed
	}
	if now.After(q.ExpiresAt) {
		return ErrExpired
	}
	return nil
}

// applySpreadUp: rate * (1 + bps/10000), integer floor on the uplift.
func applySpreadUp(rate, bps int64) int64 {
	return rate + rate*bps/BPSDenominator
}

func applySpreadDown(rate, bps int64) int64 {
	return rate - rate*bps/BPSDenominator
}
