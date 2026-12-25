package quotes

import (
	"errors"
	"testing"
	"time"
)

func engine() *Engine {
	return &Engine{
		Rate:   StaticRate{CentsPerBTC: 1_200_000_000}, // KES 12,000,000 / BTC
		Params: Params{SpreadBPS: 50, FeeBPS: 100, MinKes: MinKesCents, MaxKes: MaxKesCents, TTL: 60 * time.Second},
	}
}

// Crew-verified worked examples (R=1,200,000,000 cents, spread 50bps, fee 100bps).
func TestOnRampWorkedExample(t *testing.T) {
	q, err := engine().OnRamp("k1", 100_000) // KES 1,000.00
	if err != nil {
		t.Fatal(err)
	}
	// satsMid=8333, afterSpread=8291, fee=83, net=8208.
	if q.SatsAmount != 8208 || q.FeeSats != 83 || q.GrossSats != 8333 {
		t.Fatalf("got net=%d fee=%d gross=%d, want 8208/83/8333", q.SatsAmount, q.FeeSats, q.GrossSats)
	}
	if q.SatsAmount+q.FeeSats > q.GrossSats {
		t.Fatal("legs exceed gross")
	}
}

func TestOffRampWorkedExample(t *testing.T) {
	q, err := engine().OffRamp("k1", "offramp_phone", 10_000)
	if err != nil {
		t.Fatal(err)
	}
	// kesMid=120000c, afterSpread=119400, netRaw=118206 -> KES 1182.00 whole.
	if q.KesAmountCents != 118_200 {
		t.Fatalf("net kes=%d want 118200", q.KesAmountCents)
	}
	// fee = (119400-118206) + 6c dust = 1200.
	if q.FeeKesCents != 1200 {
		t.Fatalf("fee=%d want 1200", q.FeeKesCents)
	}
	if q.KesAmountCents+q.FeeKesCents != 119_400 {
		t.Fatalf("legs %d+%d != afterSpread 119400", q.KesAmountCents, q.FeeKesCents)
	}
}

func TestOnRampRejectsSubShilling(t *testing.T) {
	if _, err := engine().OnRamp("k1", 150_050); !errors.Is(err, ErrInvalidAmount) {
		t.Fatalf("want ErrInvalidAmount, got %v", err)
	}
}

func TestQuoteExpiryAndConsumed(t *testing.T) {
	e := engine()
	q, err := e.OnRamp("k1", 100_000)
	if err != nil {
		t.Fatal(err)
	}
	if err := q.CheckUsable(q.ExpiresAt.Add(time.Second)); !errors.Is(err, ErrExpired) {
		t.Fatalf("want expired, got %v", err)
	}
	now := time.Now().UTC()
	q.ConsumedAt = &now
	if err := q.CheckUsable(now); !errors.Is(err, ErrConsumed) {
		t.Fatalf("want consumed, got %v", err)
	}
}

func TestRateUnavailable(t *testing.T) {
	e := &Engine{Rate: StaticRate{}, Params: DefaultParams()}
	if _, err := e.OnRamp("k1", 100_000); !errors.Is(err, ErrRateUnavailable) {
		t.Fatalf("want rate unavailable, got %v", err)
	}
}
