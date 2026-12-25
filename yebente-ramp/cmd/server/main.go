// Command server wires the Vuka ramp: config, store, Daraja + LND
// clients, HTTP API, and background workers. Sandbox mode (RAMP_ENV=sandbox)
// uses fake providers and the in-memory store: the demo wallet loop closes
// end to end with NO real money. Production refuses to boot until every
// config value and the live checklist attestation are present.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/altradits/yebente-ramp/internal/api"
	"github.com/altradits/yebente-ramp/internal/config"
	"github.com/altradits/yebente-ramp/internal/crypto"
	"github.com/altradits/yebente-ramp/internal/daraja"
	"github.com/altradits/yebente-ramp/internal/liquidity"
	"github.com/altradits/yebente-ramp/internal/lnd"
	"github.com/altradits/yebente-ramp/internal/quotes"
	"github.com/altradits/yebente-ramp/internal/store"
	"github.com/altradits/yebente-ramp/internal/webhooks"
	"github.com/altradits/yebente-ramp/internal/worker"
)

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	if err := run(log); err != nil {
		log.Error("fatal", "err", err.Error())
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}

	// Store: in-memory (sandbox + default build) or Postgres (-tags postgres).
	st, err := openStore(cfg, log)
	if err != nil {
		return err
	}

	// Pricing.
	rate := cfg.RateKesCentsPerBTC
	if rate <= 0 && cfg.Sandbox() {
		rate = 1_200_000_000 // KES 12,000,000 per BTC (sandbox peg)
	}
	engine := &quotes.Engine{
		Rate: quotes.StaticRate{CentsPerBTC: rate},
		Params: quotes.Params{
			SpreadBPS: cfg.DefaultSpreadBPS, FeeBPS: cfg.DefaultFeeBPS,
			MinKes: cfg.MinKesCents, MaxKes: cfg.MaxKesCents, TTL: cfg.QuoteTTL,
		},
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	// Providers.
	var dar daraja.API
	var ln lnd.API
	if cfg.Sandbox() {
		if cfg.DarajaShortCode == "" {
			cfg.DarajaShortCode = "600000"
		}
		if cfg.DarajaPasskey == "" {
			cfg.DarajaPasskey = "sandboxpasskey"
		}
		fakeDar := &daraja.Fake{Delay: 300 * time.Millisecond}
		dar = fakeDar
		fakeLND := lnd.NewFake()
		ln = fakeLND
		// Wire sandbox loop closers after service creation below.
		seedSandbox(st, cfg, log)
		_ = fakeDar
		_ = fakeLND
		sandboxDaraja = fakeDar
		sandboxLND = fakeLND
	} else {
		dc, err := daraja.New(cfg)
		if err != nil {
			return err
		}
		dar = dc
		if cfg.LNDRESTBaseURL == "" {
			return errors.New("production: set LND_REST_URL (REST transport) — see README macaroon section")
		}
		lc, err := lnd.NewRest(cfg)
		if err != nil {
			return err
		}
		ln = lc
	}

	svc := api.NewService(cfg, st, engine, dar, ln, log)

	if cfg.Sandbox() {
		fakeDar := sandboxDaraja
		fakeLND := sandboxLND
		fakeDar.Deliver = func(cb daraja.Callback) {
			cctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			_ = svc.HandleDarajaCallback(cctx, cb)
		}
		svc.OnSandboxHold = func(hash string) {
			_ = fakeLND.AcceptPayment(hash)
		}
	}

	// Background workers.
	runner := worker.NewJobRunner(st, svc, log)
	dispatcher := webhooks.New(st, crypto.Key(cfg.EncryptionKey), cfg.WebhookMaxAttempts, log)
	liq := liquidity.New(cfg, st, ln, log)
	holdListener := worker.NewHoldListener(st, ln, svc, log)

	go runner.Run(ctx, 500*time.Millisecond)
	go func() {
		t := time.NewTicker(time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				dispatcher.RunOnce(ctx)
			}
		}
	}()
	go func() {
		t := time.NewTicker(2 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				holdListener.ScanOnce(ctx)
			}
		}
	}()
	go func() {
		t := time.NewTicker(30 * time.Second)
		defer t.Stop()
		liq.Snapshot(ctx)
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				liq.Snapshot(ctx)
			}
		}
	}()
	go func() {
		t := time.NewTicker(time.Minute)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				worker.Sweep(ctx, st, log)
			}
		}
	}()

	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           api.NewRouter(svc, uiSubFS(), log),
		ReadHeaderTimeout: 5 * time.Second,
	}
	errCh := make(chan error, 1)
	go func() { errCh <- srv.ListenAndServe() }()
	log.Info("vuka ramp listening", "addr", cfg.Addr, "mode", string(cfg.Env), "sandbox", cfg.Sandbox(),
		"demo", "http://localhost"+cfg.Addr+"/vuka")

	select {
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		return srv.Shutdown(shutdownCtx)
	case err := <-errCh:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	}
}

var sandboxDaraja *daraja.Fake
var sandboxLND *lnd.Fake

func seedSandbox(st store.Store, cfg *config.Config, log *slog.Logger) {
	ctx := context.Background()
	key := &store.APIKey{
		KeyHash:   crypto.HashSecret(cfg.DemoAPIKey),
		KeyPrefix: "sk_test_vuka",
		Label:     "sandbox demo",
		Scopes: []string{
			store.ScopeQuotesRead, store.ScopeRampInitiate,
			store.ScopeRampRead, store.ScopeWebhooksManage,
		},
		IsLive: false,
	}
	if err := st.CreateAPIKey(ctx, key); err != nil {
		log.Error("seed demo key failed", "err", err.Error())
	}
	// Sandbox pools comfortably above the minimum gates.
	_ = st.SetMpesaFloatKesCents(ctx, 500_000_000, "sandbox-seed") // KES 5,000,000
	log.Info("sandbox seeded", "demo_key_prefix", "sk_test_vuka")
}
