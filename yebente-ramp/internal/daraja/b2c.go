package daraja

import (
	"context"
	"errors"
)

// PayoutRequest is a business disbursement: B2C to a phone, or B2B to a
// till/paybill (CommandID chooses). PartyB is the destination account.
type PayoutRequest struct {
	CommandID        string // BusinessPayment (B2C) | BusinessPayBill | BusinessBuyGoods
	InitiatorName    string
	AmountKes        int64  // whole KES
	PartyA           string // our shortcode (source)
	PartyB           string // phone (B2C) or till/paybill number (B2B)
	AccountReference string // B2B only
	Remarks          string
	Occassion        string // Daraja's spelling, sic
	OriginatorID     string // unique per payout; reused verbatim on retries
	ResultKind       string // callback segment: b2c_result | b2b_result
}

// PayoutResponse is Daraja's acceptance; finality arrives on callback
// (or TransactionStatus if the callback is dropped).
type PayoutResponse struct {
	OriginatorConversationID string
	ConversationID           string
	ResponseDescription      string
}

func (c *Client) payout(ctx context.Context, path string, req PayoutRequest) (*PayoutResponse, error) {
	if c.securityCred == "" {
		return nil, errors.New("daraja: no security credential configured for payouts")
	}
	if req.AmountKes <= 0 {
		return nil, &APIError{Code: "invalid_amount", Message: "payout amount must be positive whole KES"}
	}
	timeoutKind := "b2c_timeout"
	resultKind := req.ResultKind
	if resultKind == "" {
		resultKind = "b2c_result"
	}
	if req.CommandID != "BusinessPayment" {
		timeoutKind = "b2b_timeout"
	}
	payload := map[string]any{
		"OriginatorConversationID": req.OriginatorID,
		"InitiatorName":            req.InitiatorName,
		"SecurityCredential":       c.securityCred,
		"CommandID":                req.CommandID,
		"Amount":                   req.AmountKes,
		"PartyA":                   req.PartyA,
		"PartyB":                   req.PartyB,
		"Remarks":                  req.Remarks,
		"QueueTimeOutURL":          c.callbackURL(timeoutKind),
		"ResultURL":                c.callbackURL(resultKind),
		"Occassion":                req.Occassion,
	}
	if req.AccountReference != "" {
		payload["AccountReference"] = req.AccountReference
	}
	out, err := c.post(ctx, path, payload)
	if err != nil {
		return nil, err
	}
	return &PayoutResponse{
		OriginatorConversationID: str(out, "OriginatorConversationID"),
		ConversationID:           str(out, "ConversationID"),
		ResponseDescription:      str(out, "ResponseDescription"),
	}, nil
}

// B2CPay disburses KES to a phone (off-ramp cash-out and on-ramp refunds).
func (c *Client) B2CPay(ctx context.Context, req PayoutRequest) (*PayoutResponse, error) {
	req.CommandID = "BusinessPayment"
	if req.ResultKind == "" {
		req.ResultKind = "b2c_result"
	}
	return c.payout(ctx, "/mpesa/b2c/v3/paymentrequest", req)
}

// B2BPay settles KES to a merchant till (BusinessBuyGoods) or paybill
// (BusinessPayBill). CommandID must be set by the caller accordingly.
func (c *Client) B2BPay(ctx context.Context, req PayoutRequest) (*PayoutResponse, error) {
	if req.CommandID != "BusinessPayBill" && req.CommandID != "BusinessBuyGoods" {
		return nil, &APIError{Code: "invalid_request", Message: "B2B CommandID must be BusinessPayBill or BusinessBuyGoods"}
	}
	if req.ResultKind == "" {
		req.ResultKind = "b2b_result"
	}
	return c.payout(ctx, "/mpesa/b2b/v1/paymentrequest", req)
}
