// Package crypto holds the small standard-library cryptography the ramp
// needs: AES-256-GCM field encryption for preimages and webhook secrets,
// SHA-256 key hashing, and HMAC-SHA256 webhook signing. No third-party
// crypto. Secrets are never logged by callers.
package crypto

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"time"
)

// Key is a 32-byte AES-256 key.
type Key []byte

func (k Key) aead() (cipher.AEAD, error) {
	if len(k) != 32 {
		return nil, fmt.Errorf("encryption key must be 32 bytes, got %d", len(k))
	}
	block, err := aes.NewCipher(k)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

// Encrypt seals plaintext with AES-256-GCM. Output is nonce || ciphertext.
func (k Key) Encrypt(plaintext []byte) ([]byte, error) {
	g, err := k.aead()
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, g.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	return g.Seal(nonce, nonce, plaintext, nil), nil
}

// Decrypt opens data produced by Encrypt.
func (k Key) Decrypt(data []byte) ([]byte, error) {
	g, err := k.aead()
	if err != nil {
		return nil, err
	}
	if len(data) < g.NonceSize() {
		return nil, errors.New("ciphertext too short")
	}
	return g.Open(nil, data[:g.NonceSize()], data[g.NonceSize():], nil)
}

// HashSecret is SHA-256 hex of an API-key secret, as stored in api_keys.key_hash.
func HashSecret(secret string) string {
	sum := sha256.Sum256([]byte(secret))
	return hex.EncodeToString(sum[:])
}

// SignWebhook returns hex(HMAC-SHA256(secret, timestamp + "." + body)).
// Callers send X-Timestamp (unix seconds) and X-Signature headers; receivers
// recompute and compare in constant time, then check timestamp freshness.
func SignWebhook(secret string, timestamp time.Time, body []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	fmt.Fprintf(mac, "%d.", timestamp.Unix())
	mac.Write(body)
	return hex.EncodeToString(mac.Sum(nil))
}

// VerifyWebhook recomputes and compares in constant time.
func VerifyWebhook(secret string, timestamp time.Time, body []byte, signature string) bool {
	want := SignWebhook(secret, timestamp, body)
	return subtle.ConstantTimeCompare([]byte(want), []byte(signature)) == 1
}

// RequestHash is SHA-256 hex of canonical method + "\n" + path + "\n" + body,
// the idempotency fingerprint stored in idempotency_keys.request_hash.
func RequestHash(method, path string, body []byte) string {
	h := sha256.New()
	h.Write([]byte(method))
	h.Write([]byte("\n"))
	h.Write([]byte(path))
	h.Write([]byte("\n"))
	h.Write(body)
	return hex.EncodeToString(h.Sum(nil))
}

// RandomHex returns n random bytes as hex (secrets, preimages).
func RandomHex(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

// RandomBytes returns n crypto-random bytes.
func RandomBytes(n int) ([]byte, error) {
	b := make([]byte, n)
	_, err := rand.Read(b)
	return b, err
}
