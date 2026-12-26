package crypto

import (
	"testing"
	"time"
)

func TestEncryptRoundTrip(t *testing.T) {
	k := Key(make([]byte, 32))
	ct, err := k.Encrypt([]byte("preimage-secret"))
	if err != nil {
		t.Fatal(err)
	}
	pt, err := k.Decrypt(ct)
	if err != nil {
		t.Fatal(err)
	}
	if string(pt) != "preimage-secret" {
		t.Fatalf("round trip mismatch: %q", pt)
	}
	other := Key(make([]byte, 32))
	other[0] = 1
	if _, err := other.Decrypt(ct); err == nil {
		t.Fatal("wrong key decrypted")
	}
	if _, err := Key([]byte("short")).Encrypt([]byte("x")); err == nil {
		t.Fatal("short key accepted")
	}
}

func TestWebhookSignVerify(t *testing.T) {
	ts := time.Unix(1_700_000_000, 0).UTC()
	body := []byte(`{"event":"payment.settled"}`)
	sig := SignWebhook("secret", ts, body)
	if !VerifyWebhook("secret", ts, body, sig) {
		t.Fatal("valid signature rejected")
	}
	if VerifyWebhook("wrong", ts, body, sig) {
		t.Fatal("wrong-secret signature accepted")
	}
	if VerifyWebhook("secret", ts, []byte("{}"), sig) {
		t.Fatal("tampered body accepted")
	}
}

func TestHashAndUUID(t *testing.T) {
	if HashSecret("abc") == HashSecret("abd") {
		t.Fatal("hash collision on different inputs")
	}
	u1, u2 := NewUUID(), NewUUID()
	if u1 == u2 || len(u1) != 36 {
		t.Fatalf("bad uuids %q %q", u1, u2)
	}
	h1 := RequestHash("POST", "/v1/quotes", []byte("{}"))
	h2 := RequestHash("POST", "/v1/quotes", []byte("{}"))
	if h1 != h2 {
		t.Fatal("request hash unstable")
	}
}
