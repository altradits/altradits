package daraja

import (
	"context"
	"errors"
)

// QueryStatus asks Daraja for the fate of a payout by its
// OriginatorConversationID. The answer arrives asynchronously on the
// "status" callback (kind=status), exactly like lib/mpesa-b2c.js
// askStatus. This is the reconciliation path for dropped callbacks:
// never guess a payout's fate, ask.
func (c *Client) QueryStatus(ctx context.Context, initiatorName, originatorID, partyA string) error {
	if c.securityCred == "" {
		return errors.New("daraja: no security credential configured for status queries")
	}
	payload := map[string]any{
		"Initiator":              initiatorName,
		"SecurityCredential":     c.securityCred,
		"CommandID":              "TransactionStatusQuery",
		"OriginalConversationID": originatorID,
		"PartyA":                 partyA,
		"IdentifierType":         "4",
		"ResultURL":              c.callbackURL("status"),
		"QueueTimeOutURL":        c.callbackURL("b2c_timeout"),
		"Remarks":                "Ramp status query",
		"Occasion":               "Ramp",
	}
	_, err := c.post(ctx, "/mpesa/transactionstatus/v1/query", payload)
	return err
}
