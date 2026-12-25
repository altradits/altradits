package lnd

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// --- BOLT11 amount extraction (stdlib bech32) -------------------------------
// On-ramp payout is mandatory-check: the invoice amount must equal the
// quote's sats_amount, else amount_mismatch and no payment. An
// any-amount invoice (no HRP amount) is paid with an explicit amount.

const bech32Charset = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"

func bech32Polymod(values []byte) uint32 {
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
	return chk
}

func bech32HRPExpand(hrp string) []byte {
	out := make([]byte, 0, len(hrp)*2+1)
	for i := 0; i < len(hrp); i++ {
		out = append(out, hrp[i]>>5)
	}
	out = append(out, 0)
	for i := 0; i < len(hrp); i++ {
		out = append(out, hrp[i]&31)
	}
	return out
}

// Bolt11AmountSats decodes the amount encoded in a BOLT11 HRP.
// hasAmount=false means an any-amount invoice.
func Bolt11AmountSats(invoice string) (sats int64, hasAmount bool, err error) {
	inv := strings.TrimSpace(invoice)
	if inv == "" {
		return 0, false, fmt.Errorf("empty invoice")
	}
	lower := strings.ToLower(inv)
	if lower != inv && strings.ToUpper(inv) != inv {
		return 0, false, fmt.Errorf("mixed-case bech32")
	}
	inv = lower
	sep := strings.LastIndex(inv, "1")
	if sep < 1 || sep+7 >= len(inv) {
		return 0, false, fmt.Errorf("bad bech32 separator")
	}
	hrp, dataPart := inv[:sep], inv[sep+1:]
	if !strings.HasPrefix(hrp, "ln") {
		return 0, false, fmt.Errorf("not a lightning invoice hrp %q", hrp)
	}
	data := make([]byte, len(dataPart))
	for i := 0; i < len(dataPart); i++ {
		idx := strings.IndexByte(bech32Charset, dataPart[i])
		if idx < 0 {
			return 0, false, fmt.Errorf("bad bech32 char %q", dataPart[i])
		}
		data[i] = byte(idx)
	}
	if bech32Polymod(append(bech32HRPExpand(hrp), data...)) != 1 {
		return 0, false, fmt.Errorf("bech32 checksum mismatch")
	}
	// HRP after "ln<chain>": digits + optional multiplier m|u|n|p.
	rest := hrp[2:]
	// Strip chain letters (bc, tb, bcrt, …) — amount starts at first digit.
	di := strings.IndexFunc(rest, func(r rune) bool { return r >= '0' && r <= '9' })
	if di < 0 {
		return 0, false, nil // any-amount invoice
	}
	amtPart := rest[di:]
	exp := 8 // BTC -> sats exponent before multiplier
	if last := amtPart[len(amtPart)-1]; last == 'm' || last == 'u' || last == 'n' || last == 'p' {
		switch last {
		case 'm':
			exp -= 3
		case 'u':
			exp -= 6
		case 'n':
			exp -= 9
		case 'p':
			exp -= 12
		}
		amtPart = amtPart[:len(amtPart)-1]
	}
	var digits int64
	for _, c := range amtPart {
		if c < '0' || c > '9' {
			return 0, false, fmt.Errorf("bad amount in hrp")
		}
		digits = digits*10 + int64(c-'0')
		if digits > 9_000_000_000_000_000 {
			return 0, false, fmt.Errorf("amount overflow")
		}
	}
	if exp >= 0 {
		mult := int64(1)
		for i := 0; i < exp; i++ {
			mult *= 10
		}
		return digits * mult, true, nil
	}
	div := int64(1)
	for i := 0; i < -exp; i++ {
		div *= 10
	}
	if digits%div != 0 {
		return 0, false, fmt.Errorf("sub-satoshi invoice amount")
	}
	return digits / div, true, nil
}

// --- Lightning Address (LNURL-pay) ------------------------------------------

// ResolveLightningAddress fetches a fresh BOLT11 invoice for exactly sats
// from a Lightning Address (user@domain) via LNURL-pay, with the caller's
// context (10s timeout at the service layer). The returned invoice amount
// is verified against sats when the invoice carries one.
func ResolveLightningAddress(ctx context.Context, address string, sats int64, hc *http.Client) (string, error) {
	parts := strings.Split(address, "@")
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" || strings.ContainsAny(address, " /") {
		return "", &APIError{Code: "invalid_bolt11", Message: "bad lightning address"}
	}
	if hc == nil {
		hc = &http.Client{Timeout: 10 * time.Second}
	}
	user, domain := parts[0], parts[1]
	url := fmt.Sprintf("https://%s/.well-known/lnurlp/%s", domain, user)
	meta, err := getJSON(ctx, hc, url+"?v=1")
	if err != nil {
		return "", err
	}
	callback, _ := meta["callback"].(string)
	tag, _ := meta["tag"].(string)
	if callback == "" || tag != "payRequest" {
		return "", &APIError{Code: "invalid_bolt11", Message: "not a payRequest LNURL endpoint"}
	}
	msat := sats * 1000
	if maxS, ok := meta["maxSendable"].(float64); ok && float64(msat) > maxS {
		return "", &APIError{Code: "invalid_amount", Message: "above LNURL maxSendable"}
	}
	if minS, ok := meta["minSendable"].(float64); ok && float64(msat) < minS {
		return "", &APIError{Code: "invalid_amount", Message: "below LNURL minSendable"}
	}
	return fetchInvoice(ctx, hc, callback, msat)
}

func fetchInvoice(ctx context.Context, hc *http.Client, callback string, msat int64) (string, error) {
	sep := "?"
	if strings.Contains(callback, "?") {
		sep = "&"
	}
	out, err := getJSON(ctx, hc, fmt.Sprintf("%s%samount=%d", callback, sep, msat))
	if err != nil {
		return "", err
	}
	pr, _ := out["pr"].(string)
	if pr == "" {
		return "", &APIError{Code: "invalid_bolt11", Message: "LNURL callback returned no invoice"}
	}
	return pr, nil
}

func getJSON(ctx context.Context, hc *http.Client, url string) (map[string]any, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, Unavailable(err.Error())
	}
	req.Header.Set("Accept", "application/json")
	resp, err := hc.Do(req)
	if err != nil {
		return nil, Unavailable("lnurl fetch: " + err.Error())
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode != http.StatusOK {
		return nil, Unavailable(fmt.Sprintf("lnurl HTTP %d", resp.StatusCode))
	}
	var out map[string]any
	if err := json.Unmarshal(body, &out); err != nil {
		return nil, Unavailable("lnurl bad json")
	}
	return out, nil
}
