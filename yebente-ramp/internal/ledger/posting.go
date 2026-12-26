package ledger

// Exact posting rules. Every group balances per asset (see Validate).
// KES amounts are cents, SATS amounts are satoshis, both int64.
// Zero-amount entries are omitted by constructors.

func entry(account string, asset Asset, dir Direction, amt int64, memo string) []Entry {
	if amt <= 0 {
		return nil
	}
	return []Entry{{Account: account, Asset: asset, Direction: dir, Amount: amt, Memo: memo}}
}

func cat(parts ...[]Entry) []Entry {
	var out []Entry
	for _, p := range parts {
		out = append(out, p...)
	}
	return out
}

// --- On-ramp (KES in, sats out) -------------------------------------------

// OnRampFunded: STK callback confirmed KES arrived.
// Dr mpesa_float_kes C / Cr user_kes_liability C
func OnRampFunded(orderID string, kesCents int64) Group {
	es := cat(
		entry(AccountMpesaFloat, AssetKES, Debit, kesCents, "STK confirmed"),
		entry(AccountUserKesLiability, AssetKES, Credit, kesCents, "KES owed to user until payout"),
	)
	return Group{OrderID: orderID, Kind: "onramp_stk_funded", Entries: es}
}

// OnRampSettled: LND payout of gross sats succeeded; user got net sats,
// Altradits kept the fee. Conversion legs park treasury counterparts:
// conversion_kes credit = KES received that must buy sats back (the
// rebalance report reads it), conversion_sats debit = sats pool converted.
// KES:  Dr user_kes_liability C / Cr conversion_kes C
// SATS: Dr conversion_sats G / Cr lnd_outbound_sats S / Cr revenue_fees_sats F
func OnRampSettled(orderID string, kesCents, grossSats, netSats, feeSats int64) Group {
	es := cat(
		entry(AccountUserKesLiability, AssetKES, Debit, kesCents, "KES liability extinguished at payout"),
		entry(AccountConversionKes, AssetKES, Credit, kesCents, "KES to rebalance into sats"),
		entry(AccountConversionSats, AssetSATS, Debit, grossSats, "sats pool converted"),
		entry(AccountLNDOutbound, AssetSATS, Credit, netSats, "paid to user wallet"),
		entry(AccountRevenueFeesSats, AssetSATS, Credit, feeSats, "Altradits fee"),
	)
	return Group{OrderID: orderID, Kind: "onramp_settled", Entries: es}
}

// OnRampRefunding: payout finally failed; KES liability parks in suspense
// until the B2C refund lands (or operators resolve manually).
// Dr user_kes_liability C / Cr suspense_kes C
func OnRampRefunding(orderID string, kesCents int64) Group {
	es := cat(
		entry(AccountUserKesLiability, AssetKES, Debit, kesCents, "payout failed, refund pending"),
		entry(AccountSuspenseKes, AssetKES, Credit, kesCents, "refund in suspense"),
	)
	return Group{OrderID: orderID, Kind: "onramp_refunding", Entries: es}
}

// OnRampRefunded: B2C refund to the payer's phone confirmed.
// Dr suspense_kes C / Cr mpesa_float_kes C
func OnRampRefunded(orderID string, kesCents int64) Group {
	es := cat(
		entry(AccountSuspenseKes, AssetKES, Debit, kesCents, "B2C refund sent"),
		entry(AccountMpesaFloat, AssetKES, Credit, kesCents, "KES left float"),
	)
	return Group{OrderID: orderID, Kind: "onramp_refunded", Entries: es}
}

// --- Off-ramp (sats in via hold invoice, KES out) --------------------------

// OffRampFunded: hold invoice ACCEPTED; user sats are escrowed in LND.
// Dr lnd_inbound_sats S / Cr user_sats_liability S
func OffRampFunded(orderID string, sats int64) Group {
	es := cat(
		entry(AccountLNDInbound, AssetSATS, Debit, sats, "hold invoice accepted"),
		entry(AccountUserSatsLiability, AssetSATS, Credit, sats, "sats owed conversion"),
	)
	return Group{OrderID: orderID, Kind: "offramp_hold_accepted", Entries: es}
}

// OffRampDisbursed: Daraja B2C/B2B confirmed KES left the float.
// KES:  Dr conversion_kes (K+fee) / Cr mpesa_float_kes K / Cr revenue_fees_kes fee
// SATS: Dr user_sats_liability S / Cr conversion_sats S
func OffRampDisbursed(orderID string, sats, kesNetCents, feeKesCents int64) Group {
	es := cat(
		entry(AccountConversionKes, AssetKES, Debit, kesNetCents+feeKesCents, "KES disbursed + fee converted"),
		entry(AccountMpesaFloat, AssetKES, Credit, kesNetCents, "paid to phone/till/paybill"),
		entry(AccountRevenueFeesKes, AssetKES, Credit, feeKesCents, "Altradits fee"),
		entry(AccountUserSatsLiability, AssetSATS, Debit, sats, "sats liability extinguished"),
		entry(AccountConversionSats, AssetSATS, Credit, sats, "sats converted to KES"),
	)
	return Group{OrderID: orderID, Kind: "offramp_disbursed", Entries: es}
}

// OffRampHoldSettled: preimage revealed to LND after disbursement confirmed;
// escrowed sats become spendable outbound pool balance.
// Dr lnd_outbound_sats S / Cr lnd_inbound_sats S
func OffRampHoldSettled(orderID string, sats int64) Group {
	es := cat(
		entry(AccountLNDOutbound, AssetSATS, Debit, sats, "hold settled into pool"),
		entry(AccountLNDInbound, AssetSATS, Credit, sats, "escrow captured"),
	)
	return Group{OrderID: orderID, Kind: "offramp_hold_settled", Entries: es}
}

// OffRampRefunded: disbursement finally failed; hold invoice cancelled by
// LND, which returns escrowed sats to the payer.
// Dr user_sats_liability S / Cr lnd_inbound_sats S
func OffRampRefunded(orderID string, sats int64) Group {
	es := cat(
		entry(AccountUserSatsLiability, AssetSATS, Debit, sats, "hold cancelled, sats returned"),
		entry(AccountLNDInbound, AssetSATS, Credit, sats, "escrow released"),
	)
	return Group{OrderID: orderID, Kind: "offramp_refunded", Entries: es}
}
