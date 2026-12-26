package api

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/altradits/yebente-ramp/internal/daraja"
	"github.com/altradits/yebente-ramp/internal/lnd"
	"github.com/altradits/yebente-ramp/internal/quotes"
)

// APIError is the deterministic wire error. Code is stable (clients may
// branch on it); Message is human text and may change.
type APIError struct {
	Code    string
	Message string
	Status  int
}

func (e *APIError) Error() string { return e.Code + ": " + e.Message }

func errf(status int, code, msg string) *APIError {
	return &APIError{Code: code, Message: msg, Status: status}
}

var (
	ErrInvalidRequest  = errf(400, "invalid_request", "Request is invalid")
	ErrUnauthorized    = errf(401, "unauthorized", "Missing or invalid API key")
	ErrForbiddenScope  = errf(403, "forbidden_scope", "API key lacks the required scope")
	ErrIdemRequired    = errf(400, "idempotency_key_required", "Idempotency-Key header is required on POST")
	ErrIdemReuse       = errf(409, "idempotency_key_reuse", "Idempotency key reused with a different request")
	ErrIdemInProgress  = errf(409, "request_in_progress", "A request with this idempotency key is still processing")
	ErrRateLimited     = errf(429, "rate_limited", "Too many requests")
	ErrPayloadTooLarge = errf(413, "payload_too_large", "Request body too large")
	ErrQuoteNotFound   = errf(404, "quote_not_found", "Quote not found")
	ErrQuoteExpired    = errf(409, "quote_expired", "Quote has expired")
	ErrQuoteConsumed   = errf(409, "quote_consumed", "Quote already used")
	ErrOrderNotFound   = errf(404, "order_not_found", "Order not found")
	ErrInvalidAmount   = errf(400, "invalid_amount", "Amount is invalid for this ramp")
	ErrAmountMismatch  = errf(409, "amount_mismatch", "Amount does not match the locked quote")
	ErrInvalidBolt11   = errf(400, "invalid_bolt11", "Lightning destination is invalid")
	ErrLiquidity       = errf(503, "liquidity_unavailable", "Ramp liquidity is temporarily unavailable")
	ErrDarajaConfig    = errf(500, "daraja_config_error", "Payment rail configuration error")
	ErrDarajaUnavail   = errf(502, "daraja_unavailable", "M-Pesa is unavailable right now")
	ErrLNDUnavail      = errf(502, "lnd_unavailable", "Lightning node is unavailable right now")
	ErrInternal        = errf(500, "internal_error", "Internal error")
	ErrInvalidTrans    = errf(500, "invalid_transition", "Invalid state transition blocked")
)

// httpStatusForCode maps stable codes that can arrive from provider layers.
func httpStatusForCode(code string) int {
	switch code {
	case "user_cancelled", "stk_timeout", "insufficient_funds":
		return 402
	case "daraja_config_error":
		return 500
	case "daraja_unavailable", "lnd_unavailable", "no_route":
		return 502
	case "invoice_expired":
		return 502
	case "invalid_bolt11", "invalid_amount", "invalid_request":
		return 400
	case "liquidity_unavailable":
		return 503
	case "amount_mismatch":
		return 409
	}
	return 500
}

func messageForCode(code string) string {
	switch code {
	case "user_cancelled":
		return "Cancelled on your phone"
	case "stk_timeout":
		return "M-Pesa prompt timed out"
	case "insufficient_funds":
		return "Insufficient funds"
	case "no_route":
		return "No Lightning route found"
	case "invoice_expired":
		return "Invoice expired"
	}
	return code
}

// toAPIError converts domain/provider errors to the wire shape.
func toAPIError(err error) *APIError {
	if err == nil {
		return nil
	}
	var ae *APIError
	if errors.As(err, &ae) {
		return ae
	}
	var de *daraja.APIError
	if errors.As(err, &de) {
		return &APIError{Code: de.Code, Message: messageForCode(de.Code), Status: httpStatusForCode(de.Code)}
	}
	var le *lnd.APIError
	if errors.As(err, &le) {
		return &APIError{Code: le.Code, Message: messageForCode(le.Code), Status: httpStatusForCode(le.Code)}
	}
	switch {
	case errors.Is(err, quotes.ErrExpired):
		return ErrQuoteExpired
	case errors.Is(err, quotes.ErrConsumed):
		return ErrQuoteConsumed
	case errors.Is(err, quotes.ErrInvalidAmount):
		return ErrInvalidAmount
	case errors.Is(err, quotes.ErrRateUnavailable):
		return ErrLiquidity
	}
	return ErrInternal
}

// writeJSON writes status + JSON body. Request id is echoed by middleware.
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// writeError emits the deterministic envelope:
// {"error":{"code","message","request_id"}}
func writeError(w http.ResponseWriter, r *http.Request, err error) {
	ae := toAPIError(err)
	rid := requestIDFrom(r.Context())
	writeJSON(w, ae.Status, map[string]any{
		"error": map[string]any{
			"code":       ae.Code,
			"message":    ae.Message,
			"request_id": rid,
		},
	})
}
