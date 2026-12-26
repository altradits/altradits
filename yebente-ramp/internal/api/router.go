package api

import (
	"io/fs"
	"log/slog"
	"net/http"
	"strings"

	"github.com/altradits/yebente-ramp/internal/store"
)

// NewRouter wires all routes. uiFS is the embedded web/ tree (may be nil
// in tests that do not need the demo page).
func NewRouter(s *Service, uiFS fs.FS, log *slog.Logger) http.Handler {
	mux := http.NewServeMux()

	// Public: health + demo UI.
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		body := map[string]any{
			"status": "ok", "mode": string(s.cfg.Env), "sandbox": s.cfg.Sandbox(),
			"name": "Vuka",
		}
		if s.cfg.Sandbox() {
			body["demo_api_key"] = s.cfg.DemoAPIKey
		}
		writeJSON(w, http.StatusOK, body)
	})
	if uiFS != nil {
		mux.Handle("GET /vuka", uiHandler(uiFS, "index.html"))
		mux.Handle("GET /vuka/", uiHandler(uiFS, ""))
		mux.Handle("GET /", uiHandler(uiFS, "index.html"))
	}

	// Daraja callbacks: secret-segment + gates, no API key, no idempotency.
	mux.Handle("POST /v1/callbacks/daraja/{kind}/{secret}", http.HandlerFunc(s.handleDarajaCallback))

	// API routes (auth -> rate limit -> idempotency -> scope).
	api := func(scope string, limit int, h http.HandlerFunc) http.Handler {
		return s.authMiddleware(s.rateLimitMiddleware(limit)(s.idempotencyMiddleware(requireScope(scope)(h))))
	}
	mux.Handle("POST /v1/quotes", api(store.ScopeQuotesRead, 60, s.handleCreateQuote))
	mux.Handle("GET /v1/quotes/{id}", api(store.ScopeRampRead, 300, s.handleGetQuote))
	mux.Handle("POST /v1/orders", api(store.ScopeRampInitiate, 60, s.handleCreateOrder))
	mux.Handle("POST /v1/onramp", api(store.ScopeRampInitiate, 60, s.handleCreateOnRamp))
	mux.Handle("POST /v1/offramp", api(store.ScopeRampInitiate, 60, s.handleCreateOffRamp))
	mux.Handle("GET /v1/orders/{id}", api(store.ScopeRampRead, 300, s.handleGetOrder))
	mux.Handle("POST /v1/webhooks", api(store.ScopeWebhooksManage, 60, s.handleCreateWebhook))
	mux.Handle("GET /v1/webhooks", api(store.ScopeWebhooksManage, 300, s.handleListWebhooks))
	mux.Handle("POST /v1/webhooks/{id}/replay", api(store.ScopeWebhooksManage, 60, s.handleReplayWebhook))

	var h http.Handler = mux
	h = loggingMiddleware(log)(h)
	h = requestIDMiddleware(h)
	return h
}

const uiCSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

func uiHandler(uiFS fs.FS, fixed string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := fixed
		if name == "" {
			name = strings.TrimPrefix(r.URL.Path, "/vuka/")
			if name == "" {
				name = "index.html"
			}
		}
		// No traversal outside the embedded tree.
		if strings.Contains(name, "..") {
			http.NotFound(w, r)
			return
		}
		data, err := fs.ReadFile(uiFS, name)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Security-Policy", uiCSP)
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		switch {
		case strings.HasSuffix(name, ".html"):
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
		case strings.HasSuffix(name, ".js"):
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		case strings.HasSuffix(name, ".css"):
			w.Header().Set("Content-Type", "text/css; charset=utf-8")
		case strings.HasSuffix(name, ".woff2"):
			w.Header().Set("Content-Type", "font/woff2")
		}
		w.Header().Set("Cache-Control", "no-cache")
		_, _ = w.Write(data)
	})
}
