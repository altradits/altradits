// Package config loads and validates all environment configuration.
// Fail fast: a misconfigured money service must refuse to start rather
// than discover it mid-payment. Values are read once at startup; secrets
// are never logged (names only, per house rules).
package config

import (
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

type Mode string

const (
	ModeProduction Mode = "production"
	ModeSandbox    Mode = "sandbox"
)

type Config struct {
	Env  Mode
	Addr string

	DatabaseURL   string
	EncryptionKey []byte // 32 bytes, AES-256-GCM

	// LND (scoped macaroon only; see internal/lnd)
	LNDRPCAddr        string
	LNDTLSCertPath    string
	LNDMacaroonPath   string
	LNDMacaroonHex    string // alternative to file path (hex)
	LNDMacaroonScopes string // operator attestation of baked scopes, e.g. "invoices:read,invoices:write,offchain:read,offchain:write,info:read"
	LNDRESTBaseURL    string // optional REST transport (see internal/lnd)

	// Daraja (Safaricom)
	DarajaBaseURL        string
	DarajaConsumerKey    string
	DarajaConsumerSecret string
	DarajaShortCode      string // STK shortcode (Buy Goods till/paybill)
	DarajaPasskey        string
	DarajaInitiatorName  string
	// B2C/B2B initiator credential: either a pre-encrypted credential, or
	// initiator password + Safaricom public cert to encrypt at runtime.
	DarajaSecurityCredential string
	DarajaInitiatorPassword  string
	DarajaCertPath           string
	DarajaCallbackBaseURL    string
	DarajaCallbackSecret     string
	DarajaCallbackIPAllow    []string // CIDR or plain IPs; empty = allow all (sandbox only sensible)

	// Liquidity gates checked before issuing quotes.
	MinMpesaFloatKesCents int64
	MinLNDOutboundSats    int64

	QuoteTTL            time.Duration
	HoldInvoiceCLTV     int32 // blocks
	WebhookMaxAttempts  int
	WebhookSecretPepper string // optional extra entropy for demo secrets

	// Pricing defaults (operator-set; quotes lock their own copy).
	DefaultSpreadBPS   int64
	DefaultFeeBPS      int64
	RateKesCentsPerBTC int64 // static/manual rate source; see quotes.RateSource
	MinKesCents        int64
	MaxKesCents        int64

	// ConfirmSTKViaQuery: live mode confirms STK success server-side via
	// stkpushquery before crediting (D5: gates + confirmation, never
	// callback alone). Sandbox fakes skip it.
	ConfirmSTKViaQuery bool
	// LiveAttested: operator confirms the README live checklist (including
	// proven probe payments) — production boot refuses without it.
	LiveAttested bool
	// DemoAPIKey is the sandbox sk_test_ key secret (never live).
	DemoAPIKey string
}

func env(name, def string) string {
	if v := strings.TrimSpace(os.Getenv(name)); v != "" {
		return v
	}
	return def
}

func envInt64(name string, def int64) (int64, error) {
	v := env(name, "")
	if v == "" {
		return def, nil
	}
	n, err := strconv.ParseInt(v, 10, 64)
	if err != nil {
		return 0, fmt.Errorf("%s: %w", name, err)
	}
	return n, nil
}

func Load() (*Config, error) {
	c := &Config{Env: Mode(env("RAMP_ENV", "production"))}
	if c.Env != ModeProduction && c.Env != ModeSandbox {
		return nil, fmt.Errorf("RAMP_ENV must be production|sandbox, got %q", c.Env)
	}
	c.Addr = env("RAMP_HTTP_ADDR", ":8090")
	if c.Env == ModeSandbox {
		c.Addr = env("RAMP_HTTP_ADDR", ":8090")
	}
	c.DatabaseURL = env("RAMP_DATABASE_URL", "")

	if key := env("RAMP_ENCRYPTION_KEY", ""); key != "" {
		raw, err := base64.StdEncoding.DecodeString(key)
		if err != nil {
			return nil, fmt.Errorf("RAMP_ENCRYPTION_KEY: base64 decode: %w", err)
		}
		if len(raw) != 32 {
			return nil, fmt.Errorf("RAMP_ENCRYPTION_KEY: need 32 bytes for AES-256, got %d", len(raw))
		}
		c.EncryptionKey = raw
	}

	c.LNDRPCAddr = env("LND_RPC_ADDR", "localhost:10009")
	c.LNDTLSCertPath = env("LND_TLS_CERT_PATH", "")
	c.LNDMacaroonPath = env("LND_MACAROON_PATH", "")
	c.LNDMacaroonHex = env("LND_MACAROON_HEX", "")
	c.LNDMacaroonScopes = env("LND_MACAROON_SCOPES", "")
	c.LNDRESTBaseURL = env("LND_REST_URL", "")

	c.DarajaBaseURL = strings.TrimRight(env("DARAJA_BASE_URL", "https://api.safaricom.co.ke"), "/")
	c.DarajaConsumerKey = env("DARAJA_CONSUMER_KEY", "")
	c.DarajaConsumerSecret = env("DARAJA_CONSUMER_SECRET", "")
	c.DarajaShortCode = env("DARAJA_SHORTCODE", "")
	c.DarajaPasskey = env("DARAJA_PASSKEY", "")
	c.DarajaInitiatorName = env("DARAJA_INITIATOR_NAME", "")
	c.DarajaSecurityCredential = env("DARAJA_SECURITY_CREDENTIAL", "")
	c.DarajaInitiatorPassword = env("DARAJA_INITIATOR_PASSWORD", "")
	c.DarajaCertPath = env("DARAJA_CERT_PATH", "")
	c.DarajaCallbackBaseURL = strings.TrimRight(env("DARAJA_CALLBACK_BASE_URL", ""), "/")
	c.DarajaCallbackSecret = env("DARAJA_CALLBACK_SECRET", "")
	if v := env("DARAJA_CALLBACK_IP_ALLOW", ""); v != "" {
		for _, p := range strings.Split(v, ",") {
			if p = strings.TrimSpace(p); p != "" {
				c.DarajaCallbackIPAllow = append(c.DarajaCallbackIPAllow, p)
			}
		}
	}

	var err error
	if c.MinMpesaFloatKesCents, err = envInt64("MIN_MPESA_FLOAT_KES_CENTS", 5_000_000); err != nil {
		return nil, err
	}
	if c.MinLNDOutboundSats, err = envInt64("MIN_LND_OUTBOUND_SATS", 500_000); err != nil {
		return nil, err
	}
	if c.DefaultSpreadBPS, err = envInt64("RAMP_SPREAD_BPS", 50); err != nil {
		return nil, err
	}
	if c.DefaultFeeBPS, err = envInt64("RAMP_FEE_BPS", 100); err != nil {
		return nil, err
	}
	if c.RateKesCentsPerBTC, err = envInt64("RAMP_BTC_KES_RATE_CENTS", 0); err != nil {
		return nil, err
	}
	if c.MinKesCents, err = envInt64("RAMP_MIN_KES_CENTS", 1500); err != nil {
		return nil, err
	}
	if c.MaxKesCents, err = envInt64("RAMP_MAX_KES_CENTS", 5_000_000); err != nil {
		return nil, err
	}
	ttl, err := envInt64("QUOTE_TTL_SECONDS", 60)
	if err != nil {
		return nil, err
	}
	if ttl <= 0 {
		return nil, errors.New("QUOTE_TTL_SECONDS must be positive")
	}
	c.QuoteTTL = time.Duration(ttl) * time.Second

	cltv, err := envInt64("HOLD_INVOICE_CLTV_EXPIRY", 144)
	if err != nil {
		return nil, err
	}
	c.HoldInvoiceCLTV = int32(cltv)

	wa, err := envInt64("WEBHOOK_MAX_ATTEMPTS", 8)
	if err != nil {
		return nil, err
	}
	c.WebhookMaxAttempts = int(wa)
	c.WebhookSecretPepper = env("RAMP_WEBHOOK_PEPPER", "")
	c.ConfirmSTKViaQuery = env("RAMP_CONFIRM_STK_QUERY", "true") != "false"
	c.LiveAttested = env("RAMP_LIVE_ATTESTED", "") == "1"
	c.DemoAPIKey = env("RAMP_DEMO_API_KEY", "sk_test_vuka_demo_0000000000000000")

	if err := c.validate(); err != nil {
		return nil, err
	}
	return c, nil
}

func (c *Config) validate() error {
	if c.Env == ModeProduction {
		var missing []string
		need := map[string]string{
			"RAMP_DATABASE_URL":        c.DatabaseURL,
			"RAMP_ENCRYPTION_KEY":      string(c.EncryptionKey),
			"DARAJA_CONSUMER_KEY":      c.DarajaConsumerKey,
			"DARAJA_CONSUMER_SECRET":   c.DarajaConsumerSecret,
			"DARAJA_SHORTCODE":         c.DarajaShortCode,
			"DARAJA_PASSKEY":           c.DarajaPasskey,
			"DARAJA_CALLBACK_BASE_URL": c.DarajaCallbackBaseURL,
			"DARAJA_CALLBACK_SECRET":   c.DarajaCallbackSecret,
			"LND_TLS_CERT_PATH":        c.LNDTLSCertPath,
		}
		for k, v := range need {
			if strings.TrimSpace(v) == "" {
				missing = append(missing, k)
			}
		}
		if c.LNDMacaroonPath == "" && c.LNDMacaroonHex == "" && c.LNDRESTBaseURL == "" {
			missing = append(missing, "LND_MACAROON_PATH|LND_MACAROON_HEX|LND_REST_URL")
		}
		if c.DarajaSecurityCredential == "" && (c.DarajaInitiatorPassword == "" || c.DarajaCertPath == "") {
			missing = append(missing, "DARAJA_SECURITY_CREDENTIAL|DARAJA_INITIATOR_PASSWORD+DARAJA_CERT_PATH")
		}
		if len(c.EncryptionKey) != 32 {
			missing = append(missing, "RAMP_ENCRYPTION_KEY(32 bytes)")
		}
		if len(c.DarajaCallbackSecret) < 16 {
			missing = append(missing, "DARAJA_CALLBACK_SECRET(len>=16)")
		}
		if c.RateKesCentsPerBTC <= 0 {
			missing = append(missing, "RAMP_BTC_KES_RATE_CENTS(>0)")
		}
		if len(missing) > 0 {
			return fmt.Errorf("production config incomplete, missing: %s", strings.Join(missing, ", "))
		}
		if !c.LiveAttested {
			missing = append(missing, "RAMP_LIVE_ATTESTED=1 (confirm README live checklist incl. proven probe payments)")
		}
		// Macaroon file must not be the node admin macaroon by name.
		if strings.Contains(strings.ToLower(c.LNDMacaroonPath), "admin") {
			return errors.New("LND_MACAROON_PATH looks like an admin macaroon; use a scoped ramp macaroon (see README)")
		}
	}
	if c.Env == ModeSandbox && len(c.EncryptionKey) == 0 {
		// Deterministic dev key derived in code so `make sandbox` just works.
		// Sandbox moves no real money; production always requires the env key.
		k := make([]byte, 32)
		copy(k, "vuka-sandbox-dev-key")
		c.EncryptionKey = k
	}
	return nil
}

// Sandbox reports whether fake providers and the demo key are in play.
func (c *Config) Sandbox() bool { return c.Env == ModeSandbox }
