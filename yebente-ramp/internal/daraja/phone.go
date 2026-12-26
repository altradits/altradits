package daraja

import (
	"fmt"
	"strings"
)

// NormalizePhone converts a Kenyan MSISDN in any common local form
// (07…, 7…, +2547…, 2547…) to Daraja's 2547… form. Other countries are
// rejected: v1 is KES/Kenya only, and a wrong-length number must fail
// before any prompt is sent.
func NormalizePhone(input string) (string, error) {
	s := strings.ReplaceAll(strings.TrimSpace(input), " ", "")
	s = strings.TrimPrefix(s, "+")
	switch {
	case strings.HasPrefix(s, "254") && len(s) == 12:
		// already international
	case strings.HasPrefix(s, "0") && len(s) == 10:
		s = "254" + s[1:]
	case len(s) == 9 && (s[0] == '7' || s[0] == '1'):
		s = "254" + s
	default:
		return "", fmt.Errorf("invalid phone number shape")
	}
	// Kenya mobile: 254 7x… or 254 1x…
	if len(s) != 12 || !(s[3] == '7' || s[3] == '1') {
		return "", fmt.Errorf("not a Kenya mobile number")
	}
	for _, c := range s {
		if c < '0' || c > '9' {
			return "", fmt.Errorf("phone number must be digits")
		}
	}
	return s, nil
}

// MaskPhone renders 254712345678 as 2547****5678 for logs. Full numbers
// are never logged (house rule); callbacks store them only in the audit DB.
func MaskPhone(phone string) string {
	if len(phone) <= 8 {
		return "***"
	}
	return phone[:4] + "****" + phone[len(phone)-4:]
}
