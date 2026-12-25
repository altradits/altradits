package ledger

import "testing"

func TestAllPostingRulesBalance(t *testing.T) {
	cases := []Group{
		OnRampFunded("o1", 100_000),
		OnRampSettled("o1", 100_000, 8333, 8208, 125),
		OnRampSettled("o1", 100_000, 8208, 8208, 0), // zero fee entry omitted
		OnRampRefunding("o1", 100_000),
		OnRampRefunded("o1", 100_000),
		OffRampFunded("o2", 10_000),
		OffRampDisbursed("o2", 10_000, 118_200, 1_200),
		OffRampDisbursed("o2", 10_000, 119_400, 0),
		OffRampHoldSettled("o2", 10_000),
		OffRampRefunded("o2", 10_000),
	}
	for _, g := range cases {
		if err := g.Validate(); err != nil {
			t.Fatalf("%s: %v (entries %+v)", g.Kind, err, g.Entries)
		}
	}
}

func TestUnbalancedRejected(t *testing.T) {
	g := Group{Kind: "bad", Entries: []Entry{
		{Account: AccountMpesaFloat, Asset: AssetKES, Direction: Debit, Amount: 100},
	}}
	if err := g.Validate(); err == nil {
		t.Fatal("unbalanced group accepted")
	}
	neg := Group{Kind: "neg", Entries: []Entry{
		{Account: AccountMpesaFloat, Asset: AssetKES, Direction: Debit, Amount: -5},
		{Account: AccountUserKesLiability, Asset: AssetKES, Direction: Credit, Amount: -5},
	}}
	if err := neg.Validate(); err == nil {
		t.Fatal("negative amount accepted")
	}
}
