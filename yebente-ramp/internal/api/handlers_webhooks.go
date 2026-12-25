package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/altradits/yebente-ramp/internal/crypto"
	"github.com/altradits/yebente-ramp/internal/orders"
	"github.com/altradits/yebente-ramp/internal/store"
)

var knownEvents = map[string]bool{
	"payment.pending": true, "payment.funded": true, "payment.settled": true,
	"payment.failed": true, "payment.refunded": true,
}

type webhookPayload struct {
	Event             string `json:"event"`
	OrderID           string `json:"order_id"`
	State             string `json:"state"`
	Direction         string `json:"direction"`
	KesAmountCents    int64  `json:"kes_amount_cents"`
	SatsAmount        int64  `json:"sats_amount"`
	FailureCode       string `json:"failure_code,omitempty"`
	DarajaTransaction string `json:"daraja_transaction_id,omitempty"`
	CreatedAt         string `json:"created_at"`
}

// buildWebhookDeliveries prepares delivery rows for a state-change event.
// Called BEFORE the transition transaction (endpoints are read outside it);
// the rows themselves are enqueued inside the transaction (outbox).
func (s *Service) buildWebhookDeliveries(ctx context.Context, o *orders.Order, event string) ([]*store.WebhookDelivery, error) {
	endpoints, err := s.store.ListWebhookEndpoints(ctx, o.APIKeyID)
	if err != nil {
		return nil, err
	}
	payload, err := json.Marshal(webhookPayload{
		Event: event, OrderID: o.ID, State: string(o.State), Direction: string(o.Direction),
		KesAmountCents: o.KesAmountCents, SatsAmount: o.SatsAmount,
		FailureCode: o.FailureCode, DarajaTransaction: o.DarajaTransactionID,
		CreatedAt: s.nowT().Format(time.RFC3339),
	})
	if err != nil {
		return nil, err
	}
	var out []*store.WebhookDelivery
	for _, ep := range endpoints {
		if !ep.IsActive {
			continue
		}
		if len(ep.Events) > 0 {
			ok := false
			for _, e := range ep.Events {
				if e == event {
					ok = true
				}
			}
			if !ok {
				continue
			}
		}
		out = append(out, &store.WebhookDelivery{
			EndpointID: ep.ID, EventType: event, OrderID: o.ID,
			PayloadJSON: payload, NextAttemptAt: s.nowT(),
		})
	}
	return out, nil
}

type createWebhookRequest struct {
	URL    string   `json:"url"`
	Events []string `json:"events"`
}

func (s *Service) handleCreateWebhook(w http.ResponseWriter, r *http.Request) {
	var req createWebhookRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	key := apiKeyFrom(r.Context())
	u, err := url.Parse(strings.TrimSpace(req.URL))
	if err != nil || u.Host == "" {
		writeError(w, r, ErrInvalidRequest)
		return
	}
	if u.Scheme != "https" && !(s.cfg.Sandbox() && (u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1")) {
		writeError(w, r, errf(400, "invalid_request", "Webhook URL must be https"))
		return
	}
	for _, e := range req.Events {
		if !knownEvents[e] {
			writeError(w, r, errf(400, "invalid_request", "Unknown webhook event: "+e))
			return
		}
	}
	secret, err := crypto.RandomHex(32)
	if err != nil {
		writeError(w, r, ErrInternal)
		return
	}
	encSecret, err := s.enc.Encrypt([]byte(secret))
	if err != nil {
		writeError(w, r, ErrInternal)
		return
	}
	ep := &store.WebhookEndpoint{
		APIKeyID: key.ID, URL: req.URL, SecretEncrypted: encSecret,
		Events: req.Events, IsActive: true, CreatedAt: s.nowT(),
	}
	if err := s.store.CreateWebhookEndpoint(r.Context(), ep); err != nil {
		writeError(w, r, ErrInternal)
		return
	}
	// Secret shown once, here. Only its AES-GCM ciphertext is stored.
	writeJSON(w, http.StatusCreated, map[string]any{
		"id": ep.ID, "url": ep.URL, "events": ep.Events, "is_active": true,
		"secret": secret, "created_at": ep.CreatedAt.Format(time.RFC3339),
	})
}

func (s *Service) handleListWebhooks(w http.ResponseWriter, r *http.Request) {
	key := apiKeyFrom(r.Context())
	eps, err := s.store.ListWebhookEndpoints(r.Context(), key.ID)
	if err != nil {
		writeError(w, r, ErrInternal)
		return
	}
	out := make([]map[string]any, 0, len(eps))
	for _, ep := range eps {
		out = append(out, map[string]any{
			"id": ep.ID, "url": ep.URL, "events": ep.Events,
			"is_active": ep.IsActive, "created_at": ep.CreatedAt.Format(time.RFC3339),
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"webhooks": out})
}

func (s *Service) handleReplayWebhook(w http.ResponseWriter, r *http.Request) {
	key := apiKeyFrom(r.Context())
	d, err := s.store.GetWebhookDelivery(r.Context(), r.PathValue("id"))
	if err != nil {
		writeError(w, r, errf(404, "invalid_request", "Delivery not found"))
		return
	}
	ep, err := s.store.GetWebhookEndpoint(r.Context(), d.EndpointID)
	if err != nil || ep.APIKeyID != key.ID {
		writeError(w, r, errf(404, "invalid_request", "Delivery not found"))
		return
	}
	d.DeliveredAt = nil
	d.AttemptCount = 0
	d.NextAttemptAt = s.nowT()
	d.LastError = ""
	if err := s.store.UpdateWebhookDelivery(r.Context(), d); err != nil {
		writeError(w, r, ErrInternal)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"id": d.ID, "event_type": d.EventType, "attempt_count": 0, "next_attempt_at": d.NextAttemptAt.Format(time.RFC3339),
	})
}
