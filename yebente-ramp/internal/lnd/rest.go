package lnd

import (
	"bufio"
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/altradits/yebente-ramp/internal/config"
)

// RestClient talks to LND's REST gateway (same transport lib/lightning.js
// uses on the live site). Macaroon travels as Grpc-Metadata-macaroon hex.
// Hold-invoice subscribe is implemented by polling LookupInvoice behind
// the same interface a streaming gRPC client would expose.
type RestClient struct {
	base     string
	macaroon string // hex
	http     *http.Client
}

var requiredScopes = []string{"invoices:read", "invoices:write", "offchain:read", "offchain:write"}

// MacaroonGuard refuses admin-flavoured macaroons. LND macaroon caveats
// are an opaque bakery format; rather than fake-parsing them we require
// the operator's scope attestation (LND_MACAROON_SCOPES, from the exact
// bakemacaroon command in README) and refuse: filenames containing
// "admin", attestation containing "admin", or attestation missing any
// required permission. Production also refuses an empty attestation.
func MacaroonGuard(cfg *config.Config) error {
	att := strings.ToLower(cfg.LNDMacaroonScopes)
	if strings.Contains(strings.ToLower(cfg.LNDMacaroonPath), "admin") || strings.Contains(att, "admin") {
		return errors.New("lnd: macaroon looks like an ADMIN macaroon; bake a scoped ramp macaroon (README)")
	}
	if cfg.Env == config.ModeProduction {
		if att == "" {
			return errors.New("lnd: LND_MACAROON_SCOPES attestation required in production")
		}
		for _, s := range requiredScopes {
			if !strings.Contains(att, s) {
				return fmt.Errorf("lnd: macaroon attestation missing %s; refusing to start", s)
			}
		}
	}
	return nil
}

// NewRest builds a live client from config. LND_REST_URL is the base
// (e.g. https://localhost:8080). TLS cert from LND_TLS_CERT_PATH when set.
func NewRest(cfg *config.Config) (*RestClient, error) {
	if err := MacaroonGuard(cfg); err != nil {
		return nil, err
	}
	base := strings.TrimRight(cfg.LNDRESTBaseURL, "/")
	if base == "" {
		return nil, errors.New("lnd: LND_REST_URL not set")
	}
	mac := strings.TrimSpace(cfg.LNDMacaroonHex)
	if mac == "" && cfg.LNDMacaroonPath != "" {
		raw, err := os.ReadFile(cfg.LNDMacaroonPath)
		if err != nil {
			return nil, fmt.Errorf("lnd macaroon read: %w", err)
		}
		mac = hex.EncodeToString(raw)
	}
	tr := &http.Transport{}
	if cfg.LNDTLSCertPath != "" {
		pemBytes, err := os.ReadFile(cfg.LNDTLSCertPath)
		if err != nil {
			return nil, fmt.Errorf("lnd tls cert: %w", err)
		}
		pool := x509.NewCertPool()
		if !pool.AppendCertsFromPEM(pemBytes) {
			return nil, errors.New("lnd tls cert: no certificates parsed")
		}
		tr.TLSClientConfig = &tls.Config{RootCAs: pool, MinVersion: tls.VersionTLS12}
	}
	return &RestClient{base: base, macaroon: mac, http: &http.Client{Transport: tr, Timeout: 30 * time.Second}}, nil
}

func (c *RestClient) call(ctx context.Context, method, path string, body any) ([]byte, int, error) {
	var rdr io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return nil, 0, Unavailable(err.Error())
		}
		rdr = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.base+path, rdr)
	if err != nil {
		return nil, 0, Unavailable(err.Error())
	}
	if c.macaroon != "" {
		req.Header.Set("Grpc-Metadata-macaroon", c.macaroon)
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, 0, Unavailable(err.Error())
	}
	defer resp.Body.Close()
	out, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	return out, resp.StatusCode, nil
}

func b64(b []byte) string { return base64.StdEncoding.EncodeToString(b) }

func decodeHash(s string) ([]byte, error) {
	if b, err := hex.DecodeString(s); err == nil && len(b) == 32 {
		return b, nil
	}
	return base64.StdEncoding.DecodeString(s)
}

func (c *RestClient) AddHoldInvoice(ctx context.Context, valueSats int64, paymentHash []byte, cltvExpiry int32, memo string) (*HoldInvoice, error) {
	// Same shape the live site uses (lib/lightning.js createHoldInvoice):
	// POST /v2/invoices/hodl {hash base64, value sats string, expiry secs}.
	// CLTV expiry translates to invoice expiry seconds at ~10min/block,
	// clamped to [600, 7 days] like the JS.
	secs := int64(cltvExpiry) * 600
	if secs < 600 {
		secs = 86400
	}
	if secs > 7*86400 {
		secs = 7 * 86400
	}
	body, status, err := c.call(ctx, http.MethodPost, "/v2/invoices/hodl", map[string]any{
		"memo":   memo,
		"hash":   b64(paymentHash),
		"value":  strconv.FormatInt(valueSats, 10),
		"expiry": strconv.FormatInt(secs, 10),
	})
	if err != nil {
		return nil, err
	}
	if status != http.StatusOK {
		return nil, Unavailable(fmt.Sprintf("add hold invoice HTTP %d: %s", status, truncate(body)))
	}
	var out struct {
		PaymentHash    string `json:"payment_hash"`
		PaymentRequest string `json:"payment_request"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return nil, Unavailable("add hold invoice: bad json")
	}
	hashBytes, err := decodeHash(out.PaymentHash)
	if err != nil {
		hashBytes = paymentHash
	}
	return &HoldInvoice{Bolt11: out.PaymentRequest, PaymentHash: hex.EncodeToString(hashBytes)}, nil
}

func (c *RestClient) SettleInvoice(ctx context.Context, preimage []byte) error {
	body, status, err := c.call(ctx, http.MethodPost, "/v2/invoices/settle", map[string]any{"preimage": b64(preimage)})
	if err != nil {
		return err
	}
	if status != http.StatusOK {
		return Unavailable(fmt.Sprintf("settle invoice HTTP %d: %s", status, truncate(body)))
	}
	return nil
}

func (c *RestClient) CancelInvoice(ctx context.Context, paymentHash []byte) error {
	body, status, err := c.call(ctx, http.MethodPost, "/v2/invoices/cancel", map[string]any{"payment_hash": b64(paymentHash)})
	if err != nil {
		return err
	}
	if status != http.StatusOK {
		return Unavailable(fmt.Sprintf("cancel invoice HTTP %d: %s", status, truncate(body)))
	}
	return nil
}

// SendPaymentV2 mirrors lib/lightning.js payInvoice: POST /v2/router/send
// streaming NDJSON, last result wins. Only an explicit FAILED is final;
// unclear answers surface as lnd_unavailable so callers reconcile via
// LookupInvoice/ListPayments instead of blindly refunding.
func (c *RestClient) SendPaymentV2(ctx context.Context, bolt11 string, amountSats, feeLimitSats int64, timeout time.Duration) (*PaymentResult, error) {
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	payload := map[string]any{
		"payment_request":     bolt11,
		"fee_limit_sat":       strconv.FormatInt(feeLimitSats, 10),
		"timeout_seconds":     int(timeout.Seconds()),
		"no_inflight_updates": true,
		"allow_self_payment":  false,
	}
	if amountSats > 0 {
		payload["amt_sat"] = strconv.FormatInt(amountSats, 10)
	}
	raw, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.base+"/v2/router/send", bytes.NewReader(raw))
	if err != nil {
		return nil, Unavailable(err.Error())
	}
	if c.macaroon != "" {
		req.Header.Set("Grpc-Metadata-macaroon", c.macaroon)
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, Unavailable(err.Error())
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, Unavailable(fmt.Sprintf("send payment HTTP %d", resp.StatusCode))
	}
	type result struct {
		Status        string `json:"status"`
		FailureReason string `json:"failure_reason"`
		FeeSat        string `json:"fee_sat"`
		PaymentHash   string `json:"payment_hash"`
		Error         *struct {
			Message string `json:"message"`
		} `json:"error"`
		Result *struct {
			Status        string `json:"status"`
			FailureReason string `json:"failure_reason"`
			FeeSat        string `json:"fee_sat"`
			PaymentHash   string `json:"payment_hash"`
		} `json:"result"`
	}
	var last *result
	sc := bufio.NewScanner(io.LimitReader(resp.Body, 4<<20))
	sc.Buffer(make([]byte, 64*1024), 1024*1024)
	for sc.Scan() {
		line := bytes.TrimSpace(sc.Bytes())
		if len(line) == 0 {
			continue
		}
		var r result
		if err := json.Unmarshal(line, &r); err == nil {
			cp := r
			last = &cp
		}
	}
	if last == nil {
		return nil, Unavailable("send payment: empty stream (outcome unknown, reconcile)")
	}
	p := last
	if last.Result != nil {
		p = &result{Status: last.Result.Status, FailureReason: last.Result.FailureReason, FeeSat: last.Result.FeeSat, PaymentHash: last.Result.PaymentHash, Error: last.Error}
	}
	switch p.Status {
	case "SUCCEEDED":
		fee, _ := strconv.ParseInt(p.FeeSat, 10, 64)
		hash := p.PaymentHash
		if hb, err := decodeHash(hash); err == nil {
			hash = hex.EncodeToString(hb)
		}
		return &PaymentResult{PaymentHash: hash, FeeSats: fee}, nil
	case "FAILED":
		return nil, MapFailureReason(p.FailureReason, "lnd payment failed")
	default:
		msg := "outcome unknown"
		if p.Error != nil && p.Error.Message != "" {
			msg = p.Error.Message
		}
		return nil, Unavailable("send payment: " + msg + " (outcome unknown, reconcile)")
	}
}

func (c *RestClient) LookupInvoice(ctx context.Context, paymentHash []byte) (InvoiceState, int64, error) {
	body, status, err := c.call(ctx, http.MethodGet, "/v1/invoice/"+hex.EncodeToString(paymentHash), nil)
	if err != nil {
		return "", 0, err
	}
	if status != http.StatusOK {
		return "", 0, Unavailable(fmt.Sprintf("lookup invoice HTTP %d", status))
	}
	var out struct {
		State     string `json:"state"`
		ValueMsat string `json:"value_msat"`
		AmtPaid   string `json:"amt_paid_msat"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return "", 0, Unavailable("lookup invoice: bad json")
	}
	paid, _ := strconv.ParseInt(out.AmtPaid, 10, 64)
	val, _ := strconv.ParseInt(out.ValueMsat, 10, 64)
	amt := paid / 1000
	if amt == 0 {
		amt = val / 1000
	}
	return InvoiceState(out.State), amt, nil
}

// SubscribeSingleInvoice polls LookupInvoice (REST has no simple
// single-invoice stream like gRPC SubscribeSingleInvoice; polling
// behind this interface keeps service code transport-agnostic).
func (c *RestClient) SubscribeSingleInvoice(ctx context.Context, paymentHash []byte) (<-chan InvoiceUpdate, error) {
	ch := make(chan InvoiceUpdate, 4)
	go func() {
		defer close(ch)
		var last InvoiceState
		for {
			st, amt, err := c.LookupInvoice(ctx, paymentHash)
			if err != nil {
				select {
				case ch <- InvoiceUpdate{Err: err}:
				case <-ctx.Done():
					return
				}
				return
			}
			if st != last {
				last = st
				select {
				case ch <- InvoiceUpdate{State: st, PaymentHash: hex.EncodeToString(paymentHash), AmountSats: amt}:
				case <-ctx.Done():
					return
				}
				if st == InvoiceSettled || st == InvoiceCanceled {
					return
				}
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(2 * time.Second):
			}
		}
	}()
	return ch, nil
}

func (c *RestClient) ListInvoices(ctx context.Context, numMax uint64) ([]string, error) {
	if numMax == 0 {
		numMax = 100
	}
	body, status, err := c.call(ctx, http.MethodGet, fmt.Sprintf("/v1/invoices?num_max_invoices=%d&reversed=true", numMax), nil)
	if err != nil {
		return nil, err
	}
	if status != http.StatusOK {
		return nil, Unavailable(fmt.Sprintf("list invoices HTTP %d", status))
	}
	var out struct {
		Invoices []struct {
			PaymentHash string `json:"payment_hash"`
		} `json:"invoices"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return nil, Unavailable("list invoices: bad json")
	}
	hashes := make([]string, 0, len(out.Invoices))
	for _, inv := range out.Invoices {
		if hb, err := decodeHash(inv.PaymentHash); err == nil {
			hashes = append(hashes, hex.EncodeToString(hb))
		} else {
			hashes = append(hashes, inv.PaymentHash)
		}
	}
	return hashes, nil
}

func (c *RestClient) ChannelBalance(ctx context.Context) (int64, int64, error) {
	body, status, err := c.call(ctx, http.MethodGet, "/v1/balance/channels", nil)
	if err != nil {
		return 0, 0, err
	}
	if status != http.StatusOK {
		return 0, 0, Unavailable(fmt.Sprintf("channel balance HTTP %d", status))
	}
	var out struct {
		Local  string `json:"local_balance"`
		Remote string `json:"remote_balance"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return 0, 0, Unavailable("channel balance: bad json")
	}
	local, _ := strconv.ParseInt(out.Local, 10, 64)
	remote, _ := strconv.ParseInt(out.Remote, 10, 64)
	return local, remote, nil
}

var _ API = (*RestClient)(nil)

func truncate(b []byte) string {
	s := strings.TrimSpace(string(b))
	if len(s) > 200 {
		return s[:200]
	}
	return s
}
