package daraja

import "context"

// API is the Daraja surface the service layer depends on. The live
// Client and the sandbox Fake both implement it; tests swap freely.
type API interface {
	STKPush(ctx context.Context, shortcode, passkey string, req STKRequest) (*STKResponse, error)
	QuerySTK(ctx context.Context, shortcode, passkey, checkoutRequestID string) (*STKQueryResult, error)
	B2CPay(ctx context.Context, req PayoutRequest) (*PayoutResponse, error)
	B2BPay(ctx context.Context, req PayoutRequest) (*PayoutResponse, error)
	QueryStatus(ctx context.Context, initiatorName, originatorID, partyA string) error
}

var _ API = (*Client)(nil)
