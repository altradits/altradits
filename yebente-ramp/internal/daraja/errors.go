package daraja

import "fmt"

// APIError is a Daraja failure already mapped to the ramp's stable code
// vocabulary (docs/error_codes.md). Code is safe to return to clients.
type APIError struct {
	Code       string // user_cancelled|stk_timeout|insufficient_funds|daraja_config_error|daraja_unavailable|...
	ResultCode int64
	Message    string
}

func (e *APIError) Error() string {
	return fmt.Sprintf("daraja error %s (result %d): %s", e.Code, e.ResultCode, e.Message)
}

// MapResultCode maps a Daraja numeric result code to a stable ramp code.
// 0 is success and never reaches here.
func MapResultCode(code int64, desc string) *APIError {
	e := &APIError{ResultCode: code, Message: desc}
	switch code {
	case 1:
		e.Code = "insufficient_funds"
	case 1032:
		e.Code = "user_cancelled"
	case 1037:
		e.Code = "stk_timeout"
	case 2001, 2002:
		e.Code = "daraja_config_error"
	default:
		e.Code = "daraja_unavailable"
	}
	return e
}

// Unavailable wraps a transport/config failure as daraja_unavailable.
func Unavailable(msg string) *APIError {
	return &APIError{Code: "daraja_unavailable", Message: msg}
}
