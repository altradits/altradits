// Package liquidity tracks the two float pools the ramp pays from:
// the M-Pesa float (KES cents, mirrored in store.mpesa_float) and LND
// outbound balance (sats). Quotes are refused (liquidity_unavailable)
// when either pool is below its configured minimum. The monitor writes
// a snapshot every 30s and alerts; it never rebalances automatically
// (v1: operators act on the netting report).
package liquidity

import (
	"context"

	"github.com/altradits/yebente-ramp/internal/config"
	"github.com/altradits/yebente-ramp/internal/lnd"
	"github.com/altradits/yebente-ramp/internal/store"
)

type Logger interface {
	Error(msg string, args ...any)
	Info(msg string, args ...any)
}

type Checker struct {
	cfg   *config.Config
	store store.Store
	lnd   lnd.API
	log   Logger
}

func New(cfg *config.Config, st store.Store, ln lnd.API, log Logger) *Checker {
	return &Checker{cfg: cfg, store: st, lnd: ln, log: log}
}

// Balances reads both pools. Errors are returned, never hidden.
func (c *Checker) Balances(ctx context.Context) (floatCents, outboundSats, inboundSats int64, err error) {
	floatCents, err = c.store.MpesaFloatKesCents(ctx)
	if err != nil {
		return 0, 0, 0, err
	}
	outboundSats, inboundSats, err = c.lnd.ChannelBalance(ctx)
	return floatCents, outboundSats, inboundSats, err
}

// OK reports whether both pools clear their minimums (fail closed).
func (c *Checker) OK(ctx context.Context) bool {
	f, out, _, err := c.Balances(ctx)
	if err != nil {
		c.log.Error("ALERT liquidity read failed; quotes refused", "err", err.Error())
		return false
	}
	return f >= c.cfg.MinMpesaFloatKesCents && out >= c.cfg.MinLNDOutboundSats
}

// Snapshot records one liquidity_snapshots row and alerts when a pool is
// below minimum (the liquidity_unavailable flag quotes check).
func (c *Checker) Snapshot(ctx context.Context) {
	f, out, in, err := c.Balances(ctx)
	if err != nil {
		c.log.Error("ALERT liquidity snapshot failed", "err", err.Error())
		return
	}
	_ = c.store.RecordLiquiditySnapshot(ctx, &store.LiquiditySnapshot{
		MpesaFloatKesCents: f, LNDOutboundSats: out, LNDInboundSats: in,
	})
	if f < c.cfg.MinMpesaFloatKesCents {
		c.log.Error("ALERT mpesa float below minimum; off-ramp quotes refused", "float_cents", f, "min_cents", c.cfg.MinMpesaFloatKesCents)
	}
	if out < c.cfg.MinLNDOutboundSats {
		c.log.Error("ALERT lnd outbound below minimum; on-ramp quotes refused", "outbound_sats", out, "min_sats", c.cfg.MinLNDOutboundSats)
	}
	c.log.Info("liquidity snapshot", "float_cents", f, "outbound_sats", out, "inbound_sats", in)
}
