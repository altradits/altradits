//go:build postgres

package pg

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/altradits/yebente-ramp/internal/crypto"
	"github.com/altradits/yebente-ramp/internal/ledger"
	"github.com/altradits/yebente-ramp/internal/orders"
	"github.com/altradits/yebente-ramp/internal/quotes"
	"github.com/altradits/yebente-ramp/internal/store"
)

// Requires a migrated database: createdb + psql -f migrations/0001_init.sql,
// then VUKA_TEST_DATABASE_URL=postgres://... go test -tags postgres ./internal/store/pg/
func TestPGConformance(t *testing.T) {
	dsn := os.Getenv("VUKA_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("VUKA_TEST_DATABASE_URL not set")
	}
	st, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()

	key := &store.APIKey{
		KeyHash:   crypto.HashSecret("sk_test_pg_" + crypto.NewUUID()),
		KeyPrefix: "sk_test_pg", Label: "pg test",
		Scopes: []string{store.ScopeQuotesRead, store.ScopeRampInitiate},
	}
	if err := st.CreateAPIKey(ctx, key); err != nil {
		t.Fatal(err)
	}
	got, err := st.GetAPIKeyByHash(ctx, key.KeyHash)
	if err != nil || got.ID != key.ID || len(got.Scopes) != 2 {
		t.Fatalf("get key: %v %+v", err, got)
	}

	q := &quotes.Quote{
		APIKeyID: key.ID, Direction: orders.DirectionOnRamp,
		KesAmountCents: 100000, SatsAmount: 8208, GrossSats: 8333,
		RateCentsPerBTC: 1_200_000_000, SpreadBPS: 50, FeeBPS: 100, FeeSats: 83,
		ExpiresAt: time.Now().UTC().Add(time.Minute), CreatedAt: time.Now().UTC(),
	}
	if err := st.CreateQuote(ctx, q); err != nil {
		t.Fatal(err)
	}
	o := &orders.Order{
		ID: crypto.NewUUID(), QuoteID: q.ID, APIKeyID: key.ID,
		Direction: orders.DirectionOnRamp, State: orders.StateQuoted,
		KesAmountCents: 100000, SatsAmount: 8208, FeeSats: 83,
		PhoneNumber: "254712345678", CreatedAt: time.Now().UTC(), UpdatedAt: time.Now().UTC(),
	}
	group := ledger.OnRampFunded(o.ID, 100000)
	job := &store.Job{Kind: store.JobOnRampPayout}
	err = st.WithTx(ctx, func(tx store.Tx) error {
		if err := tx.ConsumeQuote(ctx, q.ID, time.Now().UTC()); err != nil {
			return err
		}
		if err := tx.CreateOrder(ctx, o); err != nil {
			return err
		}
		from := orders.StateQuoted
		if err := tx.AppendTransition(ctx, "", o.ID, nil, orders.StateQuoted, "created", orders.ActorAPI); err != nil {
			return err
		}
		_ = from
		group.ID = crypto.NewUUID()
		if err := tx.PostGroup(ctx, group); err != nil {
			return err
		}
		return tx.EnqueueJob(ctx, job)
	})
	if err != nil {
		t.Fatalf("tx: %v", err)
	}
	// Replay post is idempotent.
	if err := st.PostGroup(ctx, group); err != nil {
		t.Fatalf("replay post: %v", err)
	}
	entries, err := st.ListEntries(ctx, o.ID)
	if err != nil || len(entries) != 2 {
		t.Fatalf("entries %v %d", err, len(entries))
	}
	totals, err := st.LedgerTotalsPerAsset(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for asset, tc := range totals {
		if tc[0] != tc[1] {
			t.Fatalf("unbalanced %s %v", asset, tc)
		}
	}
	// Jobs claim/complete.
	jobs, err := st.ClaimDueJobs(ctx, time.Now().UTC(), 5)
	if err != nil || len(jobs) != 1 {
		t.Fatalf("claim %v %d", err, len(jobs))
	}
	if err := st.CompleteJob(ctx, jobs[0].ID); err != nil {
		t.Fatal(err)
	}
	// Idempotency claim/update/replay.
	rec := &store.IdemRecord{Key: "pg-idem-1", APIKeyID: key.ID, Endpoint: "POST /v1/quotes",
		RequestHash: "abc", Status: 0, ExpiresAt: time.Now().UTC().Add(time.Hour)}
	if err := st.PutIdempotency(ctx, rec); err != nil {
		t.Fatal(err)
	}
	rec.Status, rec.Body = 201, []byte(`{"id":"x"}`)
	if err := st.UpdateIdempotency(ctx, rec); err != nil {
		t.Fatal(err)
	}
	gotRec, err := st.GetIdempotency(ctx, key.ID, "pg-idem-1")
	if err != nil || gotRec.Status != 201 {
		t.Fatalf("idem get %v %+v", err, gotRec)
	}
	// Liquidity mirror.
	if err := st.SetMpesaFloatKesCents(ctx, 12345, "test"); err != nil {
		t.Fatal(err)
	}
	if v, _ := st.MpesaFloatKesCents(ctx); v != 12345 {
		t.Fatalf("float %d", v)
	}
	// Consumed quote cannot be consumed again.
	if err := st.ConsumeQuote(ctx, q.ID, time.Now().UTC()); err == nil {
		t.Fatal("double consume accepted")
	}
}
