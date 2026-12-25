package daraja

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestPhoneNormalizeMask(t *testing.T) {
	cases := map[string]string{
		"0712345678":    "254712345678",
		"+254712345678": "254712345678",
		"254712345678":  "254712345678",
		"712345678":     "254712345678",
		"0112345678":    "254112345678",
	}
	for in, want := range cases {
		got, err := NormalizePhone(in)
		if err != nil || got != want {
			t.Fatalf("%s -> %s (%v) want %s", in, got, err, want)
		}
	}
	for _, bad := range []string{"12345", "254212345678", "+15551234567", "07123abc78"} {
		if _, err := NormalizePhone(bad); err == nil {
			t.Fatalf("%s should be rejected", bad)
		}
	}
	if MaskPhone("254712345678") != "2547****5678" {
		t.Fatalf("mask wrong: %s", MaskPhone("254712345678"))
	}
}

func TestSTKPasswordShape(t *testing.T) {
	pw := STKPassword("600000", "passkey", time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC))
	raw, err := base64.StdEncoding.DecodeString(pw)
	if err != nil {
		t.Fatal(err)
	}
	// EAT is UTC+3: 03:04:05 UTC -> 06:04:05 EAT.
	if string(raw) != "600000passkey20260102060405" {
		t.Fatalf("password raw = %s", raw)
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func jsonResp(req *http.Request, body string) *http.Response {
	return &http.Response{
		StatusCode: 200, Status: "200 OK", Header: make(http.Header),
		Body: io.NopCloser(strings.NewReader(body)), ContentLength: int64(len(body)), Request: req,
	}
}

func TestClientAgainstFakeServer(t *testing.T) {
	var stkBody map[string]any
	rt := roundTripFunc(func(r *http.Request) (*http.Response, error) {
		switch r.URL.Path {
		case "/oauth/v1/generate":
			u, p, ok := r.BasicAuth()
			if !ok || u != "ck" || p != "cs" {
				return &http.Response{StatusCode: 401, Body: io.NopCloser(strings.NewReader("")), Request: r}, nil
			}
			return jsonResp(r, `{"access_token":"tok123","expires_in":"3599"}`), nil
		case "/mpesa/stkpush/v1/processrequest":
			if r.Header.Get("Authorization") != "Bearer tok123" {
				return &http.Response{StatusCode: 401, Body: io.NopCloser(strings.NewReader("")), Request: r}, nil
			}
			b, _ := io.ReadAll(r.Body)
			_ = json.Unmarshal(b, &stkBody)
			return jsonResp(r, `{"MerchantRequestID":"mr1","CheckoutRequestID":"ws_CO_123","ResponseCode":"0","ResponseDescription":"Success","ConversationID":"conv1"}`), nil
		}
		return &http.Response{StatusCode: 404, Body: io.NopCloser(strings.NewReader("")), Request: r}, nil
	})
	hc := &http.Client{Transport: rt}
	c := NewWithHTTP("https://daraja.fake", "ck", "cs", "https://ramp.example.com", "secretsecret", "", hc)
	resp, err := c.STKPush(context.Background(), "600000", "passkey", STKRequest{
		Phone: "254712345678", AmountKes: 1000, AccountReference: "VUKAabcd1234", TransactionDesc: "Vuka sats",
	})
	if err != nil {
		t.Fatal(err)
	}
	if resp.CheckoutRequestID != "ws_CO_123" {
		t.Fatalf("checkout = %s", resp.CheckoutRequestID)
	}
	if stkBody["Amount"] != float64(1000) || stkBody["PartyA"] != "254712345678" {
		t.Fatalf("stk body amount/party wrong: %+v", stkBody)
	}
	cbURL, _ := stkBody["CallBackURL"].(string)
	if !strings.HasSuffix(cbURL, "/v1/callbacks/daraja/stk/secretsecret") {
		t.Fatalf("callback url = %s", cbURL)
	}
}

func TestCallbackParsing(t *testing.T) {
	stk := []byte(`{"Body":{"stkCallback":{"MerchantRequestID":"mr","CheckoutRequestID":"ws1","ResultCode":0,"ResultDesc":"Success","CallbackMetadata":{"Item":[{"Name":"Amount","Value":1000},{"Name":"MpesaReceiptNumber","Value":"QHX1234567"},{"Name":"PhoneNumber","Value":254712345678}]}}}}`)
	cb, err := ParseCallback("stk", stk)
	if err != nil {
		t.Fatal(err)
	}
	if cb.Kind != "stk" || !cb.Success() || cb.AmountKes != 1000 || cb.Receipt != "QHX1234567" || cb.Phone != "254712345678" {
		t.Fatalf("stk parse: %+v", cb)
	}

	b2c := []byte(`{"Result":{"ResultCode":0,"ResultDesc":"Success","OriginatorConversationID":"ord-1","ConversationID":"conv","TransactionID":"TX1","ResultParameters":{"ResultParameter":[{"Key":"TransactionReceipt","Value":"REC1"},{"Key":"TransactionAmount","Value":1182}]}}}`)
	cb2, err := ParseCallback("b2c_result", b2c)
	if err != nil {
		t.Fatal(err)
	}
	if cb2.OriginatorConversationID != "ord-1" || cb2.Receipt != "REC1" || cb2.AmountKes != 1182 || !cb2.Final {
		t.Fatalf("b2c parse: %+v", cb2)
	}

	status := []byte(`{"Result":{"ResultCode":0,"ResultDesc":"ok","OriginatorConversationID":"query-own","ConversationID":"c","ResultParameters":{"ResultParameter":[{"Key":"TransactionStatus","Value":"Completed"},{"Key":"OriginatorConversationID","Value":"ord-1"},{"Key":"ReceiptNo","Value":"REC9"}]}}}`)
	cb3, err := ParseCallback("status", status)
	if err != nil {
		t.Fatal(err)
	}
	if cb3.Kind != "status" || cb3.OriginatorConversationID != "ord-1" || !cb3.Final || !cb3.Success() {
		t.Fatalf("status parse: %+v", cb3)
	}
}

func TestErrorMapping(t *testing.T) {
	cases := map[int64]string{
		1:    "insufficient_funds",
		1032: "user_cancelled",
		1037: "stk_timeout",
		2001: "daraja_config_error",
		9999: "daraja_unavailable",
	}
	for code, want := range cases {
		if got := MapResultCode(code, "x").Code; got != want {
			t.Fatalf("%d -> %s want %s", code, got, want)
		}
	}
}
