package orders

import "testing"

func TestAllowedChains(t *testing.T) {
	onramp := []State{StateQuoted, StatePendingPayment, StateFunded, StateSettling, StateSettled}
	for i := 0; i+1 < len(onramp); i++ {
		if !CanTransition(onramp[i], onramp[i+1]) {
			t.Fatalf("edge %s -> %s should be allowed", onramp[i], onramp[i+1])
		}
	}
	offRefund := []State{StateSettling, StateRefunding, StateRefunded}
	for i := 0; i+1 < len(offRefund); i++ {
		if !CanTransition(offRefund[i], offRefund[i+1]) {
			t.Fatalf("edge %s -> %s should be allowed", offRefund[i], offRefund[i+1])
		}
	}
}

func TestInvalidEdgesBlocked(t *testing.T) {
	bad := [][2]State{
		{StateQuoted, StateSettled},
		{StateQuoted, StateFunded},
		{StatePendingPayment, StateSettled},
		{StateSettled, StateRefunding},
		{StateFailed, StatePendingPayment},
		{StateRefunded, StateSettling},
		{StateExpired, StateFunded},
		{StateFunded, StateQuoted},
	}
	for _, e := range bad {
		if CanTransition(e[0], e[1]) {
			t.Fatalf("edge %s -> %s must be blocked", e[0], e[1])
		}
		if err := CheckTransition(e[0], e[1]); err == nil {
			t.Fatalf("edge %s -> %s must error", e[0], e[1])
		}
	}
	for _, s := range []State{StateSettled, StateFailed, StateRefunded, StateExpired} {
		if !s.Terminal() {
			t.Fatalf("%s should be terminal", s)
		}
	}
}
