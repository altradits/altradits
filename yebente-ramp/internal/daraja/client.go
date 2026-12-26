// Package daraja is the Safaricom Daraja API client: OAuth token cache,
// STK Push (on-ramp collection), B2C (phone payout + refunds), B2B
// (till/paybill payout), and TransactionStatus reconciliation queries.
// Standard library only. Callback parsing lives in callbacks.go.
package daraja

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/altradits/yebente-ramp/internal/config"
)

const (
	eatLayout = "20060102150405" // Daraja timestamp format
)

// eat is Africa/Nairobi (UTC+3, no DST).
func eat(t time.Time) time.Time {
	return t.In(time.FixedZone("EAT", 3*60*60))
}

// Client is the live Daraja client. Safe for concurrent use.
type Client struct {
	base           string
	consumerKey    string
	consumerSecret string
	callbackBase   string
	callbackSecret string
	securityCred   string // pre-encrypted, or computed at construction
	http           *http.Client

	mu       sync.Mutex
	token    string
	tokenExp time.Time
}

// New builds a live client from config. B2C/B2B need a security
// credential: either DARAJA_SECURITY_CREDENTIAL verbatim, or the
// initiator password RSA-encrypted with Safaricom's public cert
// (PKCS#1 v1.5 padded, base64), mirroring lib/mpesa-b2c.js.
func New(cfg *config.Config) (*Client, error) {
	cred := strings.TrimSpace(cfg.DarajaSecurityCredential)
	if cred == "" && cfg.DarajaInitiatorPassword != "" && cfg.DarajaCertPath != "" {
		pemBytes, err := os.ReadFile(cfg.DarajaCertPath)
		if err != nil {
			return nil, fmt.Errorf("daraja cert: %w", err)
		}
		cred, err = encryptInitiatorPassword(string(pemBytes), cfg.DarajaInitiatorPassword)
		if err != nil {
			return nil, err
		}
	}
	return &Client{
		base: cfg.DarajaBaseURL, consumerKey: cfg.DarajaConsumerKey,
		consumerSecret: cfg.DarajaConsumerSecret,
		callbackBase:   cfg.DarajaCallbackBaseURL, callbackSecret: cfg.DarajaCallbackSecret,
		securityCred: cred,
		http:         &http.Client{Timeout: 20 * time.Second},
	}, nil
}

// NewWithHTTP lets tests point the client at an httptest server.
func NewWithHTTP(base, consumerKey, consumerSecret, callbackBase, callbackSecret, cred string, hc *http.Client) *Client {
	if hc == nil {
		hc = &http.Client{Timeout: 20 * time.Second}
	}
	return &Client{
		base: strings.TrimRight(base, "/"), consumerKey: consumerKey, consumerSecret: consumerSecret,
		callbackBase: strings.TrimRight(callbackBase, "/"), callbackSecret: callbackSecret,
		securityCred: cred, http: hc,
	}
}

func encryptInitiatorPassword(certPEM, password string) (string, error) {
	block, _ := pem.Decode([]byte(certPEM))
	if block == nil {
		return "", errors.New("daraja cert: no PEM block found")
	}
	cert, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		return "", fmt.Errorf("daraja cert parse: %w", err)
	}
	pub, ok := cert.PublicKey.(*rsa.PublicKey)
	if !ok {
		return "", errors.New("daraja cert: not an RSA public key")
	}
	enc, err := rsa.EncryptPKCS1v15(rand.Reader, pub, []byte(password))
	if err != nil {
		return "", fmt.Errorf("daraja credential encrypt: %w", err)
	}
	return base64.StdEncoding.EncodeToString(enc), nil
}

func (c *Client) callbackURL(kind string) string {
	return fmt.Sprintf("%s/v1/callbacks/daraja/%s/%s", c.callbackBase, kind, c.callbackSecret)
}

// accessToken returns a cached OAuth token, refreshing 5 minutes before
// expiry. The mutex is held across the fetch: concurrent callers queue
// rather than stampede Daraja's OAuth endpoint (single-flight).
func (c *Client) accessToken(ctx context.Context) (string, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.token != "" && time.Now().Before(c.tokenExp.Add(-5*time.Minute)) {
		return c.token, nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.base+"/oauth/v1/generate?grant_type=client_credentials", nil)
	if err != nil {
		return "", Unavailable(err.Error())
	}
	req.SetBasicAuth(c.consumerKey, c.consumerSecret)
	resp, err := c.http.Do(req)
	if err != nil {
		return "", Unavailable("oauth: " + err.Error())
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode != http.StatusOK {
		return "", Unavailable(fmt.Sprintf("oauth HTTP %d", resp.StatusCode))
	}
	var out struct {
		AccessToken string `json:"access_token"`
		ExpiresIn   string `json:"expires_in"`
	}
	if err := json.Unmarshal(body, &out); err != nil || out.AccessToken == "" {
		return "", Unavailable("oauth: bad response")
	}
	secs := 3599
	fmt.Sscan(out.ExpiresIn, &secs)
	c.token = out.AccessToken
	c.tokenExp = time.Now().Add(time.Duration(secs) * time.Second)
	return c.token, nil
}

func (c *Client) post(ctx context.Context, path string, payload any) (map[string]any, error) {
	tok, err := c.accessToken(ctx)
	if err != nil {
		return nil, err
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, Unavailable(err.Error())
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.base+path, bytes.NewReader(raw))
	if err != nil {
		return nil, Unavailable(err.Error())
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, Unavailable(err.Error())
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	var out map[string]any
	_ = json.Unmarshal(body, &out)
	if out == nil {
		out = map[string]any{}
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		msg, _ := out["errorMessage"].(string)
		if msg == "" {
			msg = fmt.Sprintf("HTTP %d", resp.StatusCode)
		}
		return nil, Unavailable(msg)
	}
	if code, ok := num(out["ResponseCode"]); ok && code != 0 {
		desc, _ := out["errorMessage"].(string)
		if desc == "" {
			desc, _ = out["ResponseDescription"].(string)
		}
		return nil, MapResultCode(int64(code), desc)
	}
	return out, nil
}

func num(v any) (float64, bool) {
	switch n := v.(type) {
	case float64:
		return n, true
	case string:
		var f float64
		_, err := fmt.Sscan(n, &f)
		return f, err == nil
	}
	return 0, false
}

func str(m map[string]any, k string) string {
	if v, ok := m[k].(string); ok {
		return v
	}
	return ""
}
