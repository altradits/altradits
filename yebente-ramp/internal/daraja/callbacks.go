package daraja

import (
	"encoding/json"
	"fmt"
)

// Callback is Daraja's flattened result, both shapes:
//   - STK:       Body.stkCallback {CheckoutRequestID, ResultCode,
//     ResultDesc, CallbackMetadata.Item[{Name,Value}]}
//   - B2C/B2B/status: Result {ResultCode, OriginatorConversationID,
//     ConversationID, TransactionID, ResultParameters.ResultParameter[{Key,Value}]}
//
// Final means the fate is known (paid or not). A status answer saying
// "still processing" is NOT final; money waits for a final answer.
type Callback struct {
	Kind                     string // stk|b2c_result|b2c_timeout|b2b_result|b2b_timeout|status|unknown
	ResultCode               int64
	ResultDesc               string
	CheckoutRequestID        string
	OriginatorConversationID string
	ConversationID           string
	TransactionID            string
	// STK metadata
	AmountKes int64
	Receipt   string // MpesaReceiptNumber / TransactionReceipt
	Phone     string
	Balance   string
	// Status-query flattened params
	StatusText string // TransactionStatus param, when present
	Final      bool
	Items      map[string]string
}

func (cb Callback) Success() bool { return cb.ResultCode == 0 }

// ParseCallback decodes a raw Daraja callback body. kindHint comes from
// the URL segment the callback arrived on.
func ParseCallback(kindHint string, raw []byte) (Callback, error) {
	cb := Callback{Kind: kindHint, Items: map[string]string{}}
	var probe struct {
		Body struct {
			StkCallback *struct {
				MerchantRequestID string `json:"MerchantRequestID"`
				CheckoutRequestID string `json:"CheckoutRequestID"`
				ResultCode        int64  `json:"ResultCode"`
				ResultDesc        string `json:"ResultDesc"`
				CallbackMetadata  *struct {
					Item []struct {
						Name  string          `json:"Name"`
						Value json.RawMessage `json:"Value"`
					} `json:"Item"`
				} `json:"CallbackMetadata"`
			} `json:"stkCallback"`
		} `json:"Body"`
		Result *struct {
			ResultCode               int64  `json:"ResultCode"`
			ResultDesc               string `json:"ResultDesc"`
			OriginatorConversationID string `json:"OriginatorConversationID"`
			ConversationID           string `json:"ConversationID"`
			TransactionID            string `json:"TransactionID"`
			ResultParameters         *struct {
				ResultParameter []struct {
					Key   string `json:"Key"`
					Value any    `json:"Value"`
				} `json:"ResultParameter"`
			} `json:"ResultParameters"`
		} `json:"Result"`
	}
	if err := json.Unmarshal(raw, &probe); err != nil {
		return cb, fmt.Errorf("daraja callback json: %w", err)
	}
	if probe.Body.StkCallback != nil {
		s := probe.Body.StkCallback
		cb.Kind = "stk"
		cb.ResultCode = s.ResultCode
		cb.ResultDesc = s.ResultDesc
		cb.CheckoutRequestID = s.CheckoutRequestID
		cb.Final = true
		if s.CallbackMetadata != nil {
			for _, it := range s.CallbackMetadata.Item {
				v := rawStr(it.Value)
				cb.Items[it.Name] = v
			}
		}
		if cb.Items["Amount"] != "" {
			fmt.Sscan(cb.Items["Amount"], &cb.AmountKes)
		}
		cb.Receipt = cb.Items["MpesaReceiptNumber"]
		cb.TransactionID = cb.Receipt
		cb.Phone = cb.Items["PhoneNumber"]
		cb.Balance = cb.Items["Balance"]
		return cb, nil
	}
	if probe.Result != nil {
		r := probe.Result
		cb.ResultCode = r.ResultCode
		cb.ResultDesc = r.ResultDesc
		cb.OriginatorConversationID = r.OriginatorConversationID
		cb.ConversationID = r.ConversationID
		cb.TransactionID = r.TransactionID
		if r.ResultParameters != nil {
			for _, p := range r.ResultParameters.ResultParameter {
				cb.Items[p.Key] = fmt.Sprint(p.Value)
			}
		}
		if st, ok := cb.Items["TransactionStatus"]; ok {
			// Status answer: the payout it describes is named inside params.
			cb.Kind = "status"
			cb.StatusText = st
			cb.OriginatorConversationID = firstNonEmpty(cb.Items["OriginatorConversationID"], cb.OriginatorConversationID)
			cb.Final = r.ResultCode == 0 && (st == "Completed" || st == "Failed" || st == "Cancelled" || st == "Expired")
			cb.Receipt = firstNonEmpty(cb.Items["ReceiptNo"], cb.TransactionID)
			if cb.Receipt != "" {
				cb.TransactionID = cb.Receipt
			}
			if a := cb.Items["Amount"]; a != "" {
				fmt.Sscan(a, &cb.AmountKes)
			}
			return cb, nil
		}
		cb.Final = true // numeric ResultCode present: fate known
		cb.Receipt = firstNonEmpty(cb.Items["TransactionReceipt"], cb.TransactionID)
		if a := cb.Items["TransactionAmount"]; a != "" {
			fmt.Sscan(a, &cb.AmountKes)
		}
		if p := cb.Items["DebitPartyDetails"]; p != "" {
			cb.Phone = p
		}
		return cb, nil
	}
	cb.Kind = "unknown"
	return cb, fmt.Errorf("daraja callback: unrecognised shape")
}

func rawStr(raw json.RawMessage) string {
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		return s
	}
	var n float64
	if err := json.Unmarshal(raw, &n); err == nil {
		if n == float64(int64(n)) {
			return fmt.Sprintf("%d", int64(n))
		}
		return fmt.Sprint(n)
	}
	return string(raw)
}

func firstNonEmpty(a, b string) string {
	if a != "" {
		return a
	}
	return b
}
