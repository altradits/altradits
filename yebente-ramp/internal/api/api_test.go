package api_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/altradits/yebente-ramp/internal/api"
	"github.com/altradits/yebente-ramp/internal/config"
	"github.com/altradits/yebente-ramp/internal/crypto"
	"github.com/altradits/yebente-ramp/internal/daraja"
	"github.com/altradits/yebente-ramp/internal/ledger"
	"github.com/altradits/yebente-ramp/internal/lnd"
	"github.com/altradits/yebente-ramp/internal/orders"
	"github.com/altradits/yebente-ramp/internal/quotes"
	"github.com/altradits/yebente-ramp/internal/store"
	"github.com/altradits/yebente-ramp/internal/webhooks"
	"github.com/altradits/yebente-ramp/internal/worker"
)

const demoKey = "sk_test_vuka_demo_0000000000000000"

type harness struct {
	svc        *api.Service
	store      *store.MemoryStore
	dar        *daraja.Fake
	ln         *lnd.Fake
	runner     *worker.JobRunner
	listener   *worker.HoldListener
	handler    http.Handler
	ctx        context.Context
	cancel     context.CancelFunc
	dispatcher *webhooks.Dispatcher
}

func newHarness(t *testing.T) *harness {
	t.Helper()
	encKey := make([]byte, 32)
	copy(encKey, "test-encryption-key")
	cfg := &config.Config{
		Env: config.ModeSandbox, Addr: ":0",
		EncryptionKey:   encKey,
		DarajaShortCode: "600000", DarajaPasskey: "sandboxpasskey",
		DarajaCallbackSecret:  "sandbox-secret",
		MinMpesaFloatKesCents: 1, MinLNDOutboundSats: 1,
		DefaultSpreadBPS: 50, DefaultFeeBPS: 100,
		MinKesCents: 1500, MaxKesCents: 5_000_000,
		QuoteTTL: time.Minute, HoldInvoiceCLTV: 144, WebhookMaxAttempts: 8,
		DemoAPIKey: demoKey,
	}
	st := store.NewMemory()
	ctx0 := context.Background()
	key := &store.APIKey{
		KeyHash: crypto.HashSecret(demoKey), KeyPrefix: "sk_test_vuka", Label: "test",
		Scopes: []string{store.ScopeQuotesRead, store.ScopeRampInitiate, store.ScopeRampRead, store.ScopeWebhooksManage},
	}
	if err := st.CreateAPIKey(ctx0, key); err != nil {
		t.Fatal(err)
	}
	if err := st.SetMpesaFloatKesCents(ctx0, 500_000_000, "test-seed"); err != nil {
		t.Fatal(err)
	}
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	engine := &quotes.Engine{
		Rate:   quotes.StaticRate{CentsPerBTC: 1_200_000_000},
		Params: quotes.Params{SpreadBPS: 50, FeeBPS: 100, MinKes: 1500, MaxKes: 5_000_000, TTL: time.Minute},
	}
	fakeDar := &daraja.Fake{Delay: 5 * time.Millisecond}
	fakeLND := lnd.NewFake()
	svc := api.NewService(cfg, st, engine, fakeDar, fakeLND, log)
	fakeDar.Deliver = func(cb daraja.Callback) {
		cctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = svc.HandleDarajaCallback(cctx, cb)
	}
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	h := &harness{
		svc: svc, store: st, dar: fakeDar, ln: fakeLND,
		runner:   worker.NewJobRunner(st, svc, log),
		listener: worker.NewHoldListener(st, fakeLND, svc, log),
		handler:  api.NewRouter(svc, nil, log),
		ctx:      ctx, cancel: cancel,
		dispatcher: webhooks.New(st, crypto.Key(encKey), 8, log),
	}
	return h
}

func (h *harness) do(t *testing.T, method, path string, body any, key, idem string) (*httptest.ResponseRecorder, map[string]any) {
	t.Helper()
	var raw []byte
	if body != nil {
		raw, _ = json.Marshal(body)
	}
	req := httptest.NewRequest(method, path, bytes.NewReader(raw))
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if key != "" {
		req.Header.Set("X-API-Key", key)
	}
	if idem != "" {
		req.Header.Set("Idempotency-Key", idem)
	}
	rec := httptest.NewRecorder()
	h.handler.ServeHTTP(rec, req)
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	if out == nil {
		out = map[string]any{}
	}
	return rec, out
}

func (h *harness) quote(t *testing.T, body map[string]any) map[string]any {
	t.Helper()
	rec, out := h.do(t, "POST", "/v1/quotes", body, demoKey, "idem-quote-"+crypto.NewUUID())
	if rec.Code != 201 {
		t.Fatalf("quote status %d body %v", rec.Code, out)
	}
	return out
}

// drive ticks jobs and the hold listener until the order is terminal
// (or the deadline passes, failing the test with the last state).
func (h *harness) drive(t *testing.T, orderID string) *orders.Order {
	t.Helper()
	deadline := time.Now().Add(8 * time.Second)
	for time.Now().Before(deadline) {
		h.listener.ScanOnce(h.ctx)
		h.runner.Tick(h.ctx)
		o, err := h.store.GetOrder(h.ctx, orderID)
		if err != nil {
			t.Fatalf("get order: %v", err)
		}
		if o.State.Terminal() {
			return o
		}
		time.Sleep(15 * time.Millisecond)
	}
	o, _ := h.store.GetOrder(h.ctx, orderID)
	t.Fatalf("order %s stuck in state %s (failure %s)", orderID, o.State, o.FailureCode)
	return o
}

func (h *harness) assertBalanced(t *testing.T) {
	t.Helper()
	totals, err := h.store.LedgerTotalsPerAsset(h.ctx)
	if err != nil {
		t.Fatal(err)
	}
	for asset, tc := range totals {
		if tc[0] != tc[1] {
			t.Fatalf("ledger unbalanced for %s: debits %d credits %d", asset, tc[0], tc[1])
		}
	}
}

// bech32 helpers (mirror of lnd test helper, kept local to the package).
const charset = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"

func bolt11ForSats(sats int64) string {
	hrp := fmt.Sprintf("lnbc%dn", sats*10)
	data := make([]byte, 20)
	vals := expand(hrp)
	vals = append(vals, data...)
	vals = append(vals, 0, 0, 0, 0, 0, 0)
	chk := uint32(1)
	gen := []uint32{0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3}
	for _, v := range vals {
		top := chk >> 25
		chk = (chk&0x1ffffff)<<5 ^ uint32(v)
		for i := 0; i < 5; i++ {
			if (top>>uint(i))&1 == 1 {
				chk ^= gen[i]
			}
		}
	}
	chk ^= 1
	out := hrp + "1"
	for _, d := range data {
		out += string(charset[d])
	}
	for i := 0; i < 6; i++ {
		out += string(charset[byte((chk>>uint(5*(5-i)))&31)])
	}
	return out
}

func expand(hrp string) []byte {
	var out []byte
	for i := 0; i < len(hrp); i++ {
		out = append(out, hrp[i]>>5)
	}
	out = append(out, 0)
	for i := 0; i < len(hrp); i++ {
		out = append(out, hrp[i]&31)
	}
	return out
}

func TestOnRampLoopKEStoSats(t *testing.T) {
	h := newHarness(t)
	q := h.quote(t, map[string]any{"direction": "onramp", "kes_amount_cents": 100000})
	netSats := int64(q["sats_amount"].(float64))
	feeSats := int64(q["fee_sats"].(float64))
	if netSats != 8208 || feeSats != 83 {
		t.Fatalf("quote net/fee = %d/%d want 8208/83", netSats, feeSats)
	}
	rec, o := h.do(t, "POST", "/v1/orders", map[string]any{
		"quote_id": q["id"], "phone_number": "0712345678",
		"bolt11_invoice": bolt11ForSats(netSats),
	}, demoKey, "idem-order-"+crypto.NewUUID())
	if rec.Code != 201 {
		t.Fatalf("order status %d %v", rec.Code, o)
	}
	final := h.drive(t, o["id"].(string))
	if final.State != orders.StateSettled {
		t.Fatalf("final state %s failure %s", final.State, final.FailureCode)
	}
	h.assertBalanced(t)
	bal, _ := h.store.AccountBalance(h.ctx, ledger.AccountRevenueFeesSats)
	if bal != -feeSats {
		t.Fatalf("revenue_fees_sats balance %d want %d", bal, -feeSats)
	}
	kesBal, _ := h.store.AccountBalance(h.ctx, ledger.AccountUserKesLiability)
	if kesBal != 0 {
		t.Fatalf("user_kes_liability should be 0 after settle, got %d", kesBal)
	}
	// Duplicate STK callback after settlement: no-op, ledger unchanged.
	entriesBefore, _ := h.store.ListEntries(h.ctx, final.ID)
	_ = h.svc.HandleDarajaCallback(h.ctx, daraja.Callback{
		Kind: "stk", ResultCode: 0, Final: true,
		CheckoutRequestID: final.DarajaCheckoutRequestID,
		AmountKes:         1000, Phone: "254712345678",
	})
	entriesAfter, _ := h.store.ListEntries(h.ctx, final.ID)
	if len(entriesAfter) != len(entriesBefore) {
		t.Fatalf("duplicate callback changed ledger: %d -> %d entries", len(entriesBefore), len(entriesAfter))
	}
}

func TestOffRampLoopSatsToKES(t *testing.T) {
	h := newHarness(t)
	q := h.quote(t, map[string]any{"direction": "offramp_phone", "sats_amount": 10000})
	if int64(q["kes_amount_cents"].(float64)) != 118200 {
		t.Fatalf("quote kes %v want 118200", q["kes_amount_cents"])
	}
	rec, o := h.do(t, "POST", "/v1/orders", map[string]any{
		"quote_id": q["id"], "phone_number": "0712345678",
	}, demoKey, "idem-off-"+crypto.NewUUID())
	if rec.Code != 201 {
		t.Fatalf("order status %d %v", rec.Code, o)
	}
	if o["payment_request"] == "" {
		t.Fatal("hold invoice payment_request missing")
	}
	// Payer pays the hold invoice into escrow (fake user wallet).
	stored, _ := h.store.GetOrder(h.ctx, o["id"].(string))
	if err := h.ln.AcceptPayment(stored.PaymentHash); err != nil {
		t.Fatal(err)
	}
	final := h.drive(t, o["id"].(string))
	if final.State != orders.StateSettled {
		t.Fatalf("final state %s failure %s", final.State, final.FailureCode)
	}
	h.assertBalanced(t)
	bal, _ := h.store.AccountBalance(h.ctx, ledger.AccountRevenueFeesKes)
	if bal != -1200 {
		t.Fatalf("revenue_fees_kes balance %d want -1200", bal)
	}
	// Hold invoice settled at LND.
	hb, _ := hexDecode(stored.PaymentHash)
	st, _, _ := h.ln.LookupInvoice(h.ctx, hb)
	if st != lnd.InvoiceSettled {
		t.Fatalf("hold invoice state %s want SETTLED", st)
	}
}

func TestOnRampPayoutFailureRefunds(t *testing.T) {
	h := newHarness(t)
	h.ln.SendFailure = "FAILURE_REASON_NO_ROUTE"
	q := h.quote(t, map[string]any{"direction": "onramp", "kes_amount_cents": 100000})
	rec, o := h.do(t, "POST", "/v1/orders", map[string]any{
		"quote_id": q["id"], "phone_number": "0712345678",
		"bolt11_invoice": bolt11ForSats(int64(q["sats_amount"].(float64))),
	}, demoKey, "idem-refund-"+crypto.NewUUID())
	if rec.Code != 201 {
		t.Fatalf("order %d %v", rec.Code, o)
	}
	final := h.drive(t, o["id"].(string))
	if final.State != orders.StateRefunded {
		t.Fatalf("final %s want refunded (failure %s)", final.State, final.FailureCode)
	}
	if final.FailureCode != "no_route" {
		t.Fatalf("failure_code %s want no_route", final.FailureCode)
	}
	h.assertBalanced(t)
	kesBal, _ := h.store.AccountBalance(h.ctx, ledger.AccountUserKesLiability)
	if kesBal != 0 {
		t.Fatalf("user_kes_liability %d want 0 after refund", kesBal)
	}
}

func TestOffRampB2CFailureCancelsHold(t *testing.T) {
	h := newHarness(t)
	h.dar.B2CResultCode = 1 // insufficient funds: definitive disbursement failure
	q := h.quote(t, map[string]any{"direction": "offramp_phone", "sats_amount": 10000})
	rec, o := h.do(t, "POST", "/v1/orders", map[string]any{
		"quote_id": q["id"], "phone_number": "0712345678",
	}, demoKey, "idem-offfail-"+crypto.NewUUID())
	if rec.Code != 201 {
		t.Fatalf("order %d %v", rec.Code, o)
	}
	stored, _ := h.store.GetOrder(h.ctx, o["id"].(string))
	if err := h.ln.AcceptPayment(stored.PaymentHash); err != nil {
		t.Fatal(err)
	}
	final := h.drive(t, o["id"].(string))
	if final.State != orders.StateRefunded {
		t.Fatalf("final %s want refunded (failure %s)", final.State, final.FailureCode)
	}
	h.assertBalanced(t)
	hb, _ := hexDecode(stored.PaymentHash)
	st, _, _ := h.ln.LookupInvoice(h.ctx, hb)
	if st != lnd.InvoiceCanceled {
		t.Fatalf("hold invoice %s want CANCELED (payer refunded)", st)
	}
}

func hexDecode(s string) ([]byte, error) {
	b := make([]byte, len(s)/2)
	for i := 0; i < len(b); i++ {
		v, err := strconv.ParseUint(s[2*i:2*i+2], 16, 8)
		if err != nil {
			return nil, err
		}
		b[i] = byte(v)
	}
	return b, nil
}

func TestIdempotencyReplayReuseAndAuth(t *testing.T) {
	h := newHarness(t)
	body := map[string]any{"direction": "onramp", "kes_amount_cents": 100000}
	rec1, q1 := h.do(t, "POST", "/v1/quotes", body, demoKey, "fixed-idem-key-0001")
	if rec1.Code != 201 {
		t.Fatalf("first quote %d %v", rec1.Code, q1)
	}
	rec2, q2 := h.do(t, "POST", "/v1/quotes", body, demoKey, "fixed-idem-key-0001")
	if rec2.Code != 201 || q2["id"] != q1["id"] {
		t.Fatalf("replay mismatch %d %v vs %v", rec2.Code, q1, q2)
	}
	if rec2.Header().Get("Idempotent-Replay") != "true" {
		t.Fatal("missing Idempotent-Replay header")
	}
	// Same key, different body -> 409 idempotency_key_reuse.
	rec3, e3 := h.do(t, "POST", "/v1/quotes", map[string]any{"direction": "onramp", "kes_amount_cents": 200000}, demoKey, "fixed-idem-key-0001")
	if rec3.Code != 409 {
		t.Fatalf("reuse status %d want 409", rec3.Code)
	}
	if code, _ := e3["error"].(map[string]any)["code"].(string); code != "idempotency_key_reuse" {
		t.Fatalf("reuse code %q", code)
	}
	// Missing idempotency key -> 400.
	rec4, e4 := h.do(t, "POST", "/v1/quotes", body, demoKey, "")
	if rec4.Code != 400 {
		t.Fatalf("missing idem status %d", rec4.Code)
	}
	if code, _ := e4["error"].(map[string]any)["code"].(string); code != "idempotency_key_required" {
		t.Fatalf("missing idem code %q", code)
	}
	// Bad API key -> 401 (bogus presented key, sandbox fallback only for empty).
	rec5, e5 := h.do(t, "GET", "/v1/orders/nope", nil, "sk_test_bogus", "")
	if rec5.Code != 401 {
		t.Fatalf("bad auth status %d want 401", rec5.Code)
	}
	if errObj, ok := e5["error"].(map[string]any); !ok || errObj["request_id"] == "" {
		t.Fatalf("error envelope missing request_id: %v", e5)
	}
}

func TestWebhookDeliverySigned(t *testing.T) {
	h := newHarness(t)
	var gotBody []byte
	var gotSig, gotTS string
	rt := roundTripFunc(func(r *http.Request) (*http.Response, error) {
		gotBody, _ = io.ReadAll(r.Body)
		gotSig = r.Header.Get("X-Signature")
		gotTS = r.Header.Get("X-Timestamp")
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader("ok")), Header: make(http.Header), Request: r}, nil
	})
	h.dispatcher.SetHTTPClient(&http.Client{Transport: rt})

	rec, reg := h.do(t, "POST", "/v1/webhooks", map[string]any{
		"url": "https://hooks.example.com/vuka", "events": []string{"payment.settled"},
	}, demoKey, "idem-hook-"+crypto.NewUUID())
	if rec.Code != 201 {
		t.Fatalf("register webhook %d %v", rec.Code, reg)
	}
	secret, _ := reg["secret"].(string)
	if secret == "" {
		t.Fatal("webhook secret not returned once")
	}
	// Run an off-ramp to settlement, then dispatch.
	q := h.quote(t, map[string]any{"direction": "offramp_phone", "sats_amount": 10000})
	_, o := h.do(t, "POST", "/v1/orders", map[string]any{
		"quote_id": q["id"], "phone_number": "0712345678",
	}, demoKey, "idem-hook-order-"+crypto.NewUUID())
	stored, _ := h.store.GetOrder(h.ctx, o["id"].(string))
	_ = h.ln.AcceptPayment(stored.PaymentHash)
	final := h.drive(t, o["id"].(string))
	if final.State != orders.StateSettled {
		t.Fatalf("final %s", final.State)
	}
	if n := h.dispatcher.RunOnce(h.ctx); n < 1 {
		t.Fatal("dispatcher delivered nothing")
	}
	if gotSig == "" || len(gotBody) == 0 {
		t.Fatal("receiver got nothing")
	}
	ts, _ := strconv.ParseInt(gotTS, 10, 64)
	if !crypto.VerifyWebhook(secret, time.Unix(ts, 0).UTC(), gotBody, gotSig) {
		t.Fatal("webhook signature does not verify with registered secret")
	}
	if !strings.Contains(string(gotBody), `"event":"payment.settled"`) {
		t.Fatalf("payload wrong: %s", gotBody)
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
