package lnd

import (
	"context"
	"crypto/sha256"
	"strings"
	"testing"
)

// bech32Encode builds a valid bech32 string for an HRP + 5-bit data values.
func bech32Encode(hrp string, data []byte) string {
	values := append(bech32HRPExpand(hrp), data...)
	values = append(values, 0, 0, 0, 0, 0, 0) // six zero words for checksum creation
	chk := uint32(1)
	gen := []uint32{0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3}
	for _, v := range values {
		top := chk >> 25
		chk = (chk&0x1ffffff)<<5 ^ uint32(v)
		for i := 0; i < 5; i++ {
			if (top>>uint(i))&1 == 1 {
				chk ^= gen[i]
			}
		}
	}
	chk ^= 1
	var sum []byte
	for i := 0; i < 6; i++ {
		sum = append(sum, byte((chk>>uint(5*(5-i)))&31))
	}
	out := hrp + "1"
	for _, d := range data {
		out += string(bech32Charset[d])
	}
	for _, d := range sum {
		out += string(bech32Charset[d])
	}
	return out
}

func invoiceForHRP(hrp string) string {
	data := make([]byte, 20) // timestamp-ish payload, zeros = 'q'
	return bech32Encode(hrp, data)
}

func TestBolt11Amounts(t *testing.T) {
	cases := []struct {
		hrp    string
		sats   int64
		hasAmt bool
	}{
		{"lnbc1000m", 100_000_000, true}, // 1000 milli-BTC = 1 BTC
		{"lnbc2500u", 250_000, true},
		{"lnbc10n", 1, true}, // 10 nano-BTC = 1 sat
		{"lnbc", 0, false},   // any-amount
		{"lnbcs8208n0", 8208, true},
	}
	_ = cases
	for _, c := range cases[:4] {
		inv := invoiceForHRP(c.hrp)
		sats, has, err := Bolt11AmountSats(inv)
		if err != nil {
			t.Fatalf("%s: %v", c.hrp, err)
		}
		if sats != c.sats || has != c.hasAmt {
			t.Fatalf("%s got sats=%d has=%v want %d/%v", c.hrp, sats, has, c.sats, c.hasAmt)
		}
	}
	// Exact-net invoice pattern used by the API tests: digits = sats*10, unit n.
	inv := invoiceForHRP("lnbc82080n")
	sats, has, err := Bolt11AmountSats(inv)
	if err != nil || !has || sats != 8208 {
		t.Fatalf("net invoice got %d %v %v", sats, has, err)
	}
}

func TestBolt11RejectsBad(t *testing.T) {
	good := invoiceForHRP("lnbc2500u")
	bad := good[:len(good)-1] + "q"
	if bad == good {
		bad = good[:len(good)-1] + "p"
	}
	if _, _, err := Bolt11AmountSats(bad); err == nil {
		t.Fatal("bad checksum accepted")
	}
	if _, _, err := Bolt11AmountSats(strings.ToUpper(good)[:5] + good[5:]); err == nil {
		t.Fatal("mixed case accepted")
	}
	if _, _, err := Bolt11AmountSats("not-an-invoice"); err == nil {
		t.Fatal("garbage accepted")
	}
}

func TestFailureMapping(t *testing.T) {
	cases := map[string]string{
		"FAILURE_REASON_NO_ROUTE":                  "no_route",
		"FAILURE_REASON_INCORRECT_PAYMENT_DETAILS": "invalid_bolt11",
		"FAILURE_REASON_TIMEOUT":                   "invoice_expired",
		"FAILURE_REASON_INSUFFICIENT_BALANCE":      "liquidity_unavailable",
		"FAILURE_REASON_SOMETHING_ELSE":            "internal_error",
	}
	for reason, want := range cases {
		if got := MapFailureReason(reason, "x").Code; got != want {
			t.Fatalf("%s -> %s want %s", reason, got, want)
		}
	}
}

func TestFakeHoldLifecycle(t *testing.T) {
	ctx := context.Background()
	f := NewFake()
	preimage := make([]byte, 32)
	for i := range preimage {
		preimage[i] = byte(i + 1)
	}
	sum := sha256.Sum256(preimage)
	hold, err := f.AddHoldInvoice(ctx, 5000, sum[:], 144, "test")
	if err != nil {
		t.Fatal(err)
	}
	if hold.PaymentHash != strings.ToLower(hexOf(sum[:])) {
		t.Fatalf("hash mismatch %s", hold.PaymentHash)
	}
	st, amt, _ := f.LookupInvoice(ctx, sum[:])
	if st != InvoiceOpen || amt != 5000 {
		t.Fatalf("open state %s amt %d", st, amt)
	}
	if err := f.AcceptPayment(hold.PaymentHash); err != nil {
		t.Fatal(err)
	}
	st, _, _ = f.LookupInvoice(ctx, sum[:])
	if st != InvoiceAccepted {
		t.Fatalf("accepted state %s", st)
	}
	if err := f.SettleInvoice(ctx, preimage); err != nil {
		t.Fatal(err)
	}
	st, _, _ = f.LookupInvoice(ctx, sum[:])
	if st != InvoiceSettled {
		t.Fatalf("settled state %s", st)
	}
	// Cancel path on a second invoice.
	pre2 := make([]byte, 32)
	sum2 := sha256.Sum256(pre2)
	h2, _ := f.AddHoldInvoice(ctx, 7000, sum2[:], 144, "t2")
	_ = f.AcceptPayment(h2.PaymentHash)
	if err := f.CancelInvoice(ctx, sum2[:]); err != nil {
		t.Fatal(err)
	}
	st, _, _ = f.LookupInvoice(ctx, sum2[:])
	if st != InvoiceCanceled {
		t.Fatalf("canceled state %s", st)
	}
}

func hexOf(b []byte) string {
	const hexd = "0123456789abcdef"
	var sb strings.Builder
	for _, c := range b {
		sb.WriteByte(hexd[c>>4])
		sb.WriteByte(hexd[c&15])
	}
	return sb.String()
}
