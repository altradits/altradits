package daraja

import (
	"context"
	"encoding/base64"
	"time"
)

// STKRequest is a Lipa Na M-Pesa Online (STK Push) collection request:
// the customer approves aKES prompt on their phone.
type STKRequest struct {
	BusinessShortCode string // till/paybill that collects
	Phone             string // payer MSISDN 2547…
	AmountKes         int64  // whole KES (Daraja takes integer KES)
	AccountReference  string // order id (<=12 chars enforced by caller)
	TransactionDesc   string
	CallbackKind      string // "stk" segment in callback URL
}

// STKResponse is Daraja's acceptance. The money verdict arrives later
// on the callback, never in this response.
type STKResponse struct {
	CheckoutRequestID   string
	MerchantRequestID   string
	ResponseDescription string
	ConversationID      string
}

// STKPassword is base64(shortcode + passkey + timestamp) per Daraja spec.
func STKPassword(shortcode, passkey string, t time.Time) string {
	raw := shortcode + passkey + eat(t).Format(eatLayout)
	return base64.StdEncoding.EncodeToString([]byte(raw))
}

// STKPush sends the prompt. Amount must already be whole KES; callers
// reject sub-shilling cents in quotes (whole-KES rule), and we re-check.
func (c *Client) STKPush(ctx context.Context, shortcode, passkey string, req STKRequest) (*STKResponse, error) {
	if req.AmountKes <= 0 {
		return nil, &APIError{Code: "invalid_amount", Message: "STK amount must be positive whole KES"}
	}
	now := time.Now()
	payload := map[string]any{
		"BusinessShortCode": shortcode,
		"Password":          STKPassword(shortcode, passkey, now),
		"Timestamp":         eat(now).Format(eatLayout),
		"TransactionType":   "CustomerPayBillOnline",
		"Amount":            req.AmountKes,
		"PartyA":            req.Phone,
		"PartyB":            shortcode,
		"PhoneNumber":       req.Phone,
		"CallBackURL":       c.callbackURL(nonEmpty(req.CallbackKind, "stk")),
		"AccountReference":  req.AccountReference,
		"TransactionDesc":   req.TransactionDesc,
	}
	out, err := c.post(ctx, "/mpesa/stkpush/v1/processrequest", payload)
	if err != nil {
		return nil, err
	}
	return &STKResponse{
		CheckoutRequestID:   str(out, "CheckoutRequestID"),
		MerchantRequestID:   str(out, "MerchantRequestID"),
		ResponseDescription: str(out, "ResponseDescription"),
		ConversationID:      str(out, "ConversationID"),
	}, nil
}

func nonEmpty(v, def string) string {
	if v == "" {
		return def
	}
	return v
}
