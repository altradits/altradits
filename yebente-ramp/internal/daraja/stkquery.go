package daraja

import (
	"context"
	"fmt"
	"time"
)

// STKQueryResult is the server-side verdict of an STK prompt:
// ResultCode "0" = paid. Used in live mode to confirm a callback
// before crediting (callback match gates + this confirmation, D5).
type STKQueryResult struct {
	ResultCode string
	ResultDesc string
}

// QuerySTK asks Daraja what happened to a checkout request.
// POST /mpesa/stkpushquery/v1/query with the same password derivation
// as STK Push. Sandbox Fake returns success for its own checkouts.
func (c *Client) QuerySTK(ctx context.Context, shortcode, passkey, checkoutRequestID string) (*STKQueryResult, error) {
	now := time.Now()
	payload := map[string]any{
		"BusinessShortCode": shortcode,
		"Password":          STKPassword(shortcode, passkey, now),
		"Timestamp":         eat(now).Format(eatLayout),
		"CheckoutRequestID": checkoutRequestID,
	}
	out, err := c.post(ctx, "/mpesa/stkpushquery/v1/query", payload)
	if err != nil {
		return nil, err
	}
	return &STKQueryResult{
		ResultCode: firstStr(out, "ResultCode", "resultCode"),
		ResultDesc: firstStr(out, "ResultDesc", "resultDesc"),
	}, nil
}

func firstStr(m map[string]any, keys ...string) string {
	for _, k := range keys {
		if v := str(m, k); v != "" {
			return v
		}
		if n, ok := num(m[k]); ok {
			return fmt.Sprintf("%v", n)
		}
	}
	return ""
}
