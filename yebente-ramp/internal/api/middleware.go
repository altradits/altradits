package api

import (
	"bytes"
	"context"
	"crypto/subtle"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/altradits/yebente-ramp/internal/crypto"
	"github.com/altradits/yebente-ramp/internal/store"
)

type ctxKey int

const (
	ctxRequestID ctxKey = iota
	ctxAPIKey
)

func requestIDFrom(ctx context.Context) string {
	if v, ok := ctx.Value(ctxRequestID).(string); ok {
		return v
	}
	return ""
}

func apiKeyFrom(ctx context.Context) *store.APIKey {
	if v, ok := ctx.Value(ctxAPIKey).(*store.APIKey); ok {
		return v
	}
	return nil
}

// --- request id + logging ---------------------------------------------------

func requestIDMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rid := "req_" + mustHex(8)
		w.Header().Set("X-Request-Id", rid)
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxRequestID, rid)))
	})
}

func mustHex(n int) string {
	s, _ := crypto.RandomHex(n)
	return s
}

func loggingMiddleware(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			rec := &statusRecorder{ResponseWriter: w, status: 200, start: time.Now()}
			next.ServeHTTP(rec, r)
			rec.dur = time.Since(rec.start)
			log.Info("http",
				"request_id", requestIDFrom(r.Context()),
				"method", r.Method, "path", r.URL.Path, "status", rec.status,
				"duration_ms", rec.dur.Milliseconds(),
			)
		})
	}
}

type statusRecorder struct {
	http.ResponseWriter
	status int
	dur    time.Duration
	start  time.Time
	body   bytes.Buffer
}

func (s *statusRecorder) WriteHeader(code int) {
	s.status = code
	s.ResponseWriter.WriteHeader(code)
}

func (s *statusRecorder) Write(b []byte) (int, error) {
	if s.start.IsZero() {
		s.start = time.Now()
	}
	s.dur = time.Since(s.start)
	s.body.Write(b)
	return s.ResponseWriter.Write(b)
}

// --- auth -------------------------------------------------------------------

// authMiddleware authenticates X-API-Key against stored SHA-256 hashes.
// Comparisons are constant-time and failures are one generic 401 (no
// oracle for which part failed). In sandbox mode the demo key is minted
// in memory and also accepted; live keys are refused in sandbox and
// test keys refused in production.
func (s *Service) authMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		presented := strings.TrimSpace(r.Header.Get("X-API-Key"))
		if presented == "" && s.cfg.Sandbox() {
			presented = s.cfg.DemoAPIKey
		}
		if presented == "" {
			writeError(w, r, ErrUnauthorized)
			return
		}
		hash := crypto.HashSecret(presented)
		key, err := s.store.GetAPIKeyByHash(r.Context(), hash)
		if err != nil || key == nil || key.RevokedAt != nil {
			writeError(w, r, ErrUnauthorized)
			return
		}
		if subtle.ConstantTimeCompare([]byte(key.KeyHash), []byte(hash)) != 1 {
			writeError(w, r, ErrUnauthorized)
			return
		}
		if s.cfg.Sandbox() && key.IsLive {
			writeError(w, r, ErrUnauthorized)
			return
		}
		if !s.cfg.Sandbox() && !key.IsLive {
			writeError(w, r, ErrUnauthorized)
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxAPIKey, key)))
	})
}

func requireScope(scope string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			k := apiKeyFrom(r.Context())
			if k == nil || !k.HasScope(scope) {
				writeError(w, r, ErrForbiddenScope)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// --- rate limit (simple fixed window per API key, per instance) -------------

type rateLimiter struct {
	mu      sync.Mutex
	counts  map[string]int
	window  time.Time
	limit   int
	windowD time.Duration
}

func newRateLimiter(limit int, window time.Duration) *rateLimiter {
	return &rateLimiter{counts: map[string]int{}, window: time.Now(), limit: limit, windowD: window}
}

func (rl *rateLimiter) allow(key string) bool {
	rl.mu.Lock()
	defer rl.mu.Unlock()
	now := time.Now()
	if now.Sub(rl.window) > rl.windowD {
		rl.window = now
		rl.counts = map[string]int{}
	}
	rl.counts[key]++
	return rl.counts[key] <= rl.limit
}

func (s *Service) rateLimitMiddleware(limit int) func(http.Handler) http.Handler {
	rl := newRateLimiter(limit, time.Minute)
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			k := apiKeyFrom(r.Context())
			id := "anon"
			if k != nil {
				id = k.ID
			}
			if !rl.allow(id) {
				w.Header().Set("Retry-After", "60")
				writeError(w, r, ErrRateLimited)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// --- idempotency --------------------------------------------------------------

// idempotencyMiddleware implements the POST contract:
//   - Idempotency-Key required (400 idempotency_key_required otherwise)
//   - claim record BEFORE handling (status 0 = in-progress marker)
//   - same key + same request hash, completed -> replay stored response
//     verbatim with Idempotent-Replay: true
//   - same key + different hash -> 409 idempotency_key_reuse
//   - same key still processing -> 409 request_in_progress
//   - only sub-500 responses are stored as final (5xx may be retried)
func (s *Service) idempotencyMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			next.ServeHTTP(w, r)
			return
		}
		key := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
		if len(key) < 8 || len(key) > 255 {
			writeError(w, r, ErrIdemRequired)
			return
		}
		apiKey := apiKeyFrom(r.Context())
		if apiKey == nil {
			writeError(w, r, ErrUnauthorized)
			return
		}
		body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
		if err != nil {
			writeError(w, r, ErrInvalidRequest)
			return
		}
		r.Body.Close()
		hash := crypto.RequestHash(r.Method, r.URL.Path, body)
		endpoint := r.Method + " " + r.URL.Path

		if rec, err := s.store.GetIdempotency(r.Context(), apiKey.ID, key); err == nil && rec != nil {
			if rec.RequestHash != hash {
				writeError(w, r, ErrIdemReuse)
				return
			}
			if rec.Status == 0 {
				w.Header().Set("Retry-After", "1")
				writeError(w, r, ErrIdemInProgress)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("Idempotent-Replay", "true")
			w.WriteHeader(rec.Status)
			_, _ = w.Write(rec.Body)
			return
		}
		claim := &store.IdemRecord{
			Key: key, APIKeyID: apiKey.ID, Endpoint: endpoint, RequestHash: hash,
			Status: 0, ExpiresAt: time.Now().UTC().Add(24 * time.Hour),
		}
		if err := s.store.PutIdempotency(r.Context(), claim); err != nil {
			// Lost a race: re-read and replay/conflict as above.
			if rec, gerr := s.store.GetIdempotency(r.Context(), apiKey.ID, key); gerr == nil && rec != nil {
				if rec.RequestHash != hash {
					writeError(w, r, ErrIdemReuse)
					return
				}
				w.Header().Set("Retry-After", "1")
				writeError(w, r, ErrIdemInProgress)
				return
			}
			writeError(w, r, ErrInternal)
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		rec := &captureWriter{ResponseWriter: w, status: 200}
		next.ServeHTTP(rec, r)
		if rec.status >= 500 {
			// Never store 5xx as final: replace marker with a fresh claim
			// delete is not in the Store API; store the 5xx body with
			// status 0? Instead: mark expired so retries re-claim.
			claim.Status = 0
			claim.ExpiresAt = time.Now().UTC().Add(-time.Minute)
			_ = s.store.UpdateIdempotency(r.Context(), claim)
			return
		}
		claim.Status = rec.status
		claim.Body = append([]byte(nil), rec.body.Bytes()...)
		if claim.Body == nil {
			claim.Body = []byte("{}")
		}
		_ = s.store.UpdateIdempotency(r.Context(), claim)
	})
}

type captureWriter struct {
	http.ResponseWriter
	status int
	body   bytes.Buffer
}

func (c *captureWriter) WriteHeader(code int) {
	c.status = code
	c.ResponseWriter.WriteHeader(code)
}

func (c *captureWriter) Write(b []byte) (int, error) {
	c.body.Write(b)
	return c.ResponseWriter.Write(b)
}
