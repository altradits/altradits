// Package webhooks is the outbound delivery dispatcher.
// Signing recipe (also in docs/api.md):
//
//	X-Timestamp: <unix seconds>
//	X-Signature: hex(HMAC-SHA256(secret, "<unix-seconds>.<raw body>"))
//
// Receivers recompute over the raw body and reject stale timestamps
// (300s window recommended). Delivery: 10s timeout, retries with
// exponential backoff [1m, 5m, 30m, 2h, 6h, 24h] + jitter, capped at
// WEBHOOK_MAX_ATTEMPTS (default 8). Dead deliveries stay for replay via
// POST /v1/webhooks/{id}/replay.
package webhooks

import (
	"bytes"
	"context"
	"fmt"
	"io"
	mrand "math/rand"
	"net/http"
	"time"

	"github.com/altradits/yebente-ramp/internal/crypto"
	"github.com/altradits/yebente-ramp/internal/store"
)

var backoff = []time.Duration{
	1 * time.Minute, 5 * time.Minute, 30 * time.Minute,
	2 * time.Hour, 6 * time.Hour, 24 * time.Hour,
}

type Dispatcher struct {
	store       store.Store
	enc         crypto.Key
	maxAttempts int
	client      *http.Client
	log         Logger
}

type Logger interface {
	Error(msg string, args ...any)
	Info(msg string, args ...any)
}

// SetHTTPClient overrides the delivery client (tests).
func (d *Dispatcher) SetHTTPClient(hc *http.Client) {
	if hc != nil {
		d.client = hc
	}
}

func New(st store.Store, enc crypto.Key, maxAttempts int, log Logger) *Dispatcher {
	if maxAttempts <= 0 {
		maxAttempts = 8
	}
	return &Dispatcher{
		store: st, enc: enc, maxAttempts: maxAttempts, log: log,
		client: &http.Client{Timeout: 10 * time.Second},
	}
}

// BackoffFor returns the delay after attempt n (1-based), with ±10% jitter.
func BackoffFor(attempt int) time.Duration {
	i := attempt - 1
	if i < 0 {
		i = 0
	}
	if i >= len(backoff) {
		i = len(backoff) - 1
	}
	d := backoff[i]
	jitter := time.Duration(float64(d) * (mrand.Float64()*0.2 - 0.1))
	return d + jitter
}

// RunOnce delivers every due delivery once. Returns count delivered.
func (d *Dispatcher) RunOnce(ctx context.Context) int {
	due, err := d.store.DueWebhookDeliveries(ctx, time.Now().UTC(), 50)
	if err != nil {
		return 0
	}
	delivered := 0
	for _, del := range due {
		if d.deliver(ctx, del) {
			delivered++
		}
	}
	return delivered
}

func (d *Dispatcher) deliver(ctx context.Context, del *store.WebhookDelivery) bool {
	ep, err := d.store.GetWebhookEndpoint(ctx, del.EndpointID)
	if err != nil || !ep.IsActive {
		return false
	}
	secretBytes, err := d.enc.Decrypt(ep.SecretEncrypted)
	if err != nil {
		d.log.Error("webhook secret decrypt failed", "delivery_id", del.ID)
		return false
	}
	now := time.Now().UTC()
	sig := crypto.SignWebhook(string(secretBytes), now, del.PayloadJSON)
	del.Signature = sig
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, ep.URL, bytes.NewReader(del.PayloadJSON))
	if err != nil {
		d.scheduleRetry(ctx, del, err.Error())
		return false
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Signature", sig)
	req.Header.Set("X-Timestamp", formatUnix(now))
	req.Header.Set("X-Event-Type", del.EventType)
	resp, err := d.client.Do(req)
	del.AttemptCount++
	if err != nil {
		d.scheduleRetry(ctx, del, err.Error())
		return false
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 64<<10))
	resp.Body.Close()
	del.LastStatus = resp.StatusCode
	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		t := now
		del.DeliveredAt = &t
		del.LastError = ""
		_ = d.store.UpdateWebhookDelivery(ctx, del)
		return true
	}
	d.scheduleRetry(ctx, del, httpStatusText(resp.StatusCode))
	return false
}

func (d *Dispatcher) scheduleRetry(ctx context.Context, del *store.WebhookDelivery, errText string) {
	del.LastError = errText
	if del.AttemptCount >= d.maxAttempts {
		// Dead: park far in the future; manual replay re-arms it.
		del.NextAttemptAt = time.Now().UTC().Add(365 * 24 * time.Hour)
		d.log.Error("ALERT webhook delivery dead (max attempts)", "delivery_id", del.ID, "endpoint_id", del.EndpointID, "attempts", del.AttemptCount)
	} else {
		del.NextAttemptAt = time.Now().UTC().Add(BackoffFor(del.AttemptCount))
	}
	_ = d.store.UpdateWebhookDelivery(ctx, del)
}

func formatUnix(t time.Time) string {
	return fmt.Sprintf("%d", t.Unix())
}

func httpStatusText(code int) string {
	return fmt.Sprintf("HTTP %d", code)
}
