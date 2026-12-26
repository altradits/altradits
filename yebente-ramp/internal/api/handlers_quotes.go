package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/altradits/yebente-ramp/internal/crypto"
	"github.com/altradits/yebente-ramp/internal/orders"
	"github.com/altradits/yebente-ramp/internal/quotes"
	"github.com/altradits/yebente-ramp/internal/store"
)

type quoteResponse struct {
	ID             string `json:"id"`
	Direction      string `json:"direction"`
	KesAmountCents int64  `json:"kes_amount_cents"`
	SatsAmount     int64  `json:"sats_amount"`
	FeeSats        int64  `json:"fee_sats"`
	FeeKesCents    int64  `json:"fee_kes_cents"`
	SpreadBPS      int64  `json:"spread_bps"`
	FeeBPS         int64  `json:"fee_bps"`
	BtcKesRate     string `json:"btc_kes_rate"` // KES per BTC, audit display
	ExpiresAt      string `json:"expires_at"`
	CreatedAt      string `json:"created_at"`
}

func quoteJSON(q *quotes.Quote) quoteResponse {
	// Integer formatting only: KES per BTC = cents/100, two decimals.
	rateStr := fmt.Sprintf("%d.%02d", q.RateCentsPerBTC/100, q.RateCentsPerBTC%100)
	return quoteResponse{
		ID: q.ID, Direction: string(q.Direction),
		KesAmountCents: q.KesAmountCents, SatsAmount: q.SatsAmount,
		FeeSats: q.FeeSats, FeeKesCents: q.FeeKesCents,
		SpreadBPS: q.SpreadBPS, FeeBPS: q.FeeBPS,
		BtcKesRate: rateStr,
		ExpiresAt:  q.ExpiresAt.Format(time.RFC3339),
		CreatedAt:  q.CreatedAt.Format(time.RFC3339),
	}
}

type createQuoteRequest struct {
	Direction      string `json:"direction"`
	KesAmountCents int64  `json:"kes_amount_cents"`
	SatsAmount     int64  `json:"sats_amount"`
}

// CreateQuoteService locks a price. Liquidity gate first (spec §8).
func (s *Service) CreateQuoteService(ctx context.Context, apiKeyID string, dir orders.Direction, kesCents, sats int64) (*quotes.Quote, error) {
	if !dir.Valid() {
		return nil, ErrInvalidRequest
	}
	if !s.liquidityOK(ctx) {
		return nil, ErrLiquidity
	}
	var q *quotes.Quote
	var err error
	if dir.IsOnRamp() {
		if sats != 0 {
			return nil, errf(400, "invalid_request", "On-ramp quotes take kes_amount_cents, not sats_amount")
		}
		q, err = s.quotes.OnRamp(apiKeyID, kesCents)
	} else {
		if kesCents != 0 {
			return nil, errf(400, "invalid_request", "Off-ramp quotes take sats_amount, not kes_amount_cents")
		}
		q, err = s.quotes.OffRamp(apiKeyID, dir, sats)
	}
	if err != nil {
		return nil, err
	}
	q.ID = crypto.NewUUID()
	if err := s.store.CreateQuote(ctx, q); err != nil {
		return nil, err
	}
	return q, nil
}

func (s *Service) handleCreateQuote(w http.ResponseWriter, r *http.Request) {
	var req createQuoteRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	key := apiKeyFrom(r.Context())
	q, err := s.CreateQuoteService(r.Context(), key.ID, orders.Direction(req.Direction), req.KesAmountCents, req.SatsAmount)
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, quoteJSON(q))
}

func (s *Service) handleGetQuote(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	key := apiKeyFrom(r.Context())
	q, err := s.store.GetQuote(r.Context(), id)
	if err != nil {
		writeError(w, r, ErrQuoteNotFound)
		return
	}
	if q.APIKeyID != "" && q.APIKeyID != key.ID {
		writeError(w, r, ErrQuoteNotFound)
		return
	}
	writeJSON(w, http.StatusOK, quoteJSON(q))
}

// decodeJSON reads one JSON object with unknown-field rejection.
func decodeJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 100_000)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		writeError(w, r, ErrInvalidRequest)
		return false
	}
	return true
}

var _ = store.ErrNotFound
