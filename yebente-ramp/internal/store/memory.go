package store

import (
	"context"
	"sync"
	"time"

	"github.com/altradits/yebente-ramp/internal/crypto"
	"github.com/altradits/yebente-ramp/internal/ledger"
	"github.com/altradits/yebente-ramp/internal/orders"
	"github.com/altradits/yebente-ramp/internal/quotes"
)

// MemoryStore is the zero-dependency store for sandbox mode and tests.
// A single mutex serialises writes, which is exactly the atomicity the
// service layer needs at demo scale. It is NOT a production ledger:
// restart loses state. That is the documented sandbox trade-off.
type MemoryStore struct {
	mu sync.Mutex

	apiKeys     map[string]*APIKey       // by ID
	apiKeyHash  map[string]string        // hash -> ID
	quotes      map[string]*quotes.Quote // by ID
	ords        map[string]*orders.Order // by ID
	transitions map[string][]orders.Transition
	groups      map[string]ledger.Group     // by group ID
	idem        map[string]*IdemRecord      // apiKeyID+"\x00"+key
	endpoints   map[string]*WebhookEndpoint // by ID
	deliveries  map[string]*WebhookDelivery // by ID
	callbacks   map[string]*CallbackRecord  // by ID
	jobs        map[string]*Job             // by ID
	floatCents  int64
}

func NewMemory() *MemoryStore {
	return &MemoryStore{
		apiKeys: map[string]*APIKey{}, apiKeyHash: map[string]string{},
		quotes: map[string]*quotes.Quote{}, ords: map[string]*orders.Order{},
		transitions: map[string][]orders.Transition{}, groups: map[string]ledger.Group{},
		idem: map[string]*IdemRecord{}, endpoints: map[string]*WebhookEndpoint{},
		deliveries: map[string]*WebhookDelivery{}, callbacks: map[string]*CallbackRecord{},
		jobs: map[string]*Job{},
	}
}

func cloneOrder(o *orders.Order) *orders.Order {
	if o == nil {
		return nil
	}
	c := *o
	if o.PreimageEncrypted != nil {
		c.PreimageEncrypted = append([]byte(nil), o.PreimageEncrypted...)
	}
	cp := func(t *time.Time) *time.Time {
		if t == nil {
			return nil
		}
		v := *t
		return &v
	}
	c.FundedAt, c.SettledAt, c.FailedAt = cp(o.FundedAt), cp(o.SettledAt), cp(o.FailedAt)
	return &c
}

func (s *MemoryStore) CreateAPIKey(_ context.Context, k *APIKey) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if k.ID == "" {
		k.ID = crypto.NewUUID()
	}
	if _, dup := s.apiKeyHash[k.KeyHash]; dup {
		return ErrConflict
	}
	cp := *k
	cp.Scopes = append([]string(nil), k.Scopes...)
	s.apiKeys[k.ID] = &cp
	s.apiKeyHash[k.KeyHash] = k.ID
	return nil
}

func (s *MemoryStore) GetAPIKeyByHash(_ context.Context, hash string) (*APIKey, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	id, ok := s.apiKeyHash[hash]
	if !ok {
		return nil, ErrNotFound
	}
	k := s.apiKeys[id]
	cp := *k
	cp.Scopes = append([]string(nil), k.Scopes...)
	return &cp, nil
}

func (s *MemoryStore) GetAPIKey(_ context.Context, id string) (*APIKey, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	k, ok := s.apiKeys[id]
	if !ok {
		return nil, ErrNotFound
	}
	cp := *k
	cp.Scopes = append([]string(nil), k.Scopes...)
	return &cp, nil
}

func (s *MemoryStore) CreateQuote(_ context.Context, q *quotes.Quote) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if q.ID == "" {
		q.ID = crypto.NewUUID()
	}
	cp := *q
	s.quotes[q.ID] = &cp
	return nil
}

func (s *MemoryStore) GetQuote(_ context.Context, id string) (*quotes.Quote, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	q, ok := s.quotes[id]
	if !ok {
		return nil, ErrNotFound
	}
	cp := *q
	return &cp, nil
}

func (s *MemoryStore) ConsumeQuote(_ context.Context, id string, now time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	q, ok := s.quotes[id]
	if !ok {
		return ErrNotFound
	}
	if err := q.CheckUsable(now); err != nil {
		return err
	}
	t := now
	q.ConsumedAt = &t
	return nil
}

func (s *MemoryStore) CreateOrder(_ context.Context, o *orders.Order) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if o.ID == "" {
		o.ID = crypto.NewUUID()
	}
	if _, dup := s.ords[o.ID]; dup {
		return ErrConflict
	}
	if o.PaymentHash != "" {
		for _, x := range s.ords {
			if x.PaymentHash == o.PaymentHash {
				return ErrConflict
			}
		}
	}
	s.ords[o.ID] = cloneOrder(o)
	return nil
}

func (s *MemoryStore) GetOrder(_ context.Context, id string) (*orders.Order, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	o, ok := s.ords[id]
	if !ok {
		return nil, ErrNotFound
	}
	return cloneOrder(o), nil
}

func (s *MemoryStore) FindOrderByCheckout(_ context.Context, checkoutID string) (*orders.Order, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, o := range s.ords {
		if checkoutID != "" && o.DarajaCheckoutRequestID == checkoutID {
			return cloneOrder(o), nil
		}
	}
	return nil, ErrNotFound
}

func (s *MemoryStore) FindOrderByConversation(_ context.Context, convID string) (*orders.Order, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, o := range s.ords {
		if convID != "" && (o.DarajaConversationID == convID || o.ID == convID) {
			return cloneOrder(o), nil
		}
	}
	return nil, ErrNotFound
}

func (s *MemoryStore) FindOrderByPaymentHash(_ context.Context, hash string) (*orders.Order, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, o := range s.ords {
		if hash != "" && o.PaymentHash == hash {
			return cloneOrder(o), nil
		}
	}
	return nil, ErrNotFound
}

func (s *MemoryStore) ListOrdersByState(_ context.Context, states []orders.State, limit int) ([]*orders.Order, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	want := map[orders.State]bool{}
	for _, st := range states {
		want[st] = true
	}
	var out []*orders.Order
	for _, o := range s.ords {
		if want[o.State] && (limit <= 0 || len(out) < limit) {
			out = append(out, cloneOrder(o))
		}
	}
	return out, nil
}

func (s *MemoryStore) UpdateOrder(_ context.Context, o *orders.Order) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.ords[o.ID]; !ok {
		return ErrNotFound
	}
	s.ords[o.ID] = cloneOrder(o)
	return nil
}

func (s *MemoryStore) AppendTransition(_ context.Context, id, orderID string, from *orders.State, to orders.State, reason string, actor orders.Actor) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if id == "" {
		id = crypto.NewUUID()
	}
	tr := orders.Transition{ID: id, OrderID: orderID, ToState: to, Reason: reason, Actor: actor, CreatedAt: time.Now().UTC()}
	if from != nil {
		v := *from
		tr.FromState = &v
	}
	s.transitions[orderID] = append(s.transitions[orderID], tr)
	return nil
}

func (s *MemoryStore) ListTransitions(_ context.Context, orderID string) ([]orders.Transition, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]orders.Transition(nil), s.transitions[orderID]...), nil
}

func (s *MemoryStore) PostGroup(_ context.Context, g ledger.Group) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if g.ID == "" {
		g.ID = crypto.NewUUID()
	}
	if _, exists := s.groups[g.ID]; exists {
		return nil // idempotent replay: group already applied
	}
	if err := g.Validate(); err != nil {
		return err
	}
	if g.CreatedAt.IsZero() {
		g.CreatedAt = time.Now().UTC()
	}
	cp := g
	cp.Entries = append([]ledger.Entry(nil), g.Entries...)
	s.groups[g.ID] = cp
	return nil
}

func (s *MemoryStore) GroupExists(_ context.Context, groupID string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	_, ok := s.groups[groupID]
	return ok, nil
}

func (s *MemoryStore) ListEntries(_ context.Context, orderID string) ([]ledger.Entry, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []ledger.Entry
	for _, g := range s.groups {
		if g.OrderID == orderID {
			out = append(out, g.Entries...)
		}
	}
	return out, nil
}

func (s *MemoryStore) AccountBalance(_ context.Context, account string) (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var all []ledger.Entry
	for _, g := range s.groups {
		all = append(all, g.Entries...)
	}
	return ledger.BalanceOf(all, account), nil
}

func (s *MemoryStore) LedgerTotalsPerAsset(_ context.Context) (map[ledger.Asset][2]int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	totals := map[ledger.Asset][2]int64{}
	for _, g := range s.groups {
		for _, e := range g.Entries {
			t := totals[e.Asset]
			if e.Direction == ledger.Debit {
				t[0] += e.Amount
			} else {
				t[1] += e.Amount
			}
			totals[e.Asset] = t
		}
	}
	return totals, nil
}

func idemKey(apiKeyID, key string) string { return apiKeyID + "\x00" + key }

func (s *MemoryStore) GetIdempotency(_ context.Context, apiKeyID, key string) (*IdemRecord, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	r, ok := s.idem[idemKey(apiKeyID, key)]
	if !ok || time.Now().UTC().After(r.ExpiresAt) {
		return nil, ErrNotFound
	}
	cp := *r
	cp.Body = append([]byte(nil), r.Body...)
	return &cp, nil
}

func (s *MemoryStore) PutIdempotency(_ context.Context, r *IdemRecord) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	k := idemKey(r.APIKeyID, r.Key)
	if _, exists := s.idem[k]; exists {
		return ErrConflict
	}
	cp := *r
	cp.Body = append([]byte(nil), r.Body...)
	s.idem[k] = &cp
	return nil
}

func (s *MemoryStore) UpdateIdempotency(_ context.Context, r *IdemRecord) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	k := idemKey(r.APIKeyID, r.Key)
	if _, exists := s.idem[k]; !exists {
		return ErrNotFound
	}
	cp := *r
	cp.Body = append([]byte(nil), r.Body...)
	s.idem[k] = &cp
	return nil
}

func (s *MemoryStore) CreateWebhookEndpoint(_ context.Context, e *WebhookEndpoint) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if e.ID == "" {
		e.ID = crypto.NewUUID()
	}
	cp := *e
	cp.SecretEncrypted = append([]byte(nil), e.SecretEncrypted...)
	cp.Events = append([]string(nil), e.Events...)
	if e.CreatedAt.IsZero() {
		cp.CreatedAt = time.Now().UTC()
	}
	s.endpoints[e.ID] = &cp
	return nil
}

func (s *MemoryStore) ListWebhookEndpoints(_ context.Context, apiKeyID string) ([]*WebhookEndpoint, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []*WebhookEndpoint
	for _, e := range s.endpoints {
		if e.APIKeyID == apiKeyID {
			cp := *e
			out = append(out, &cp)
		}
	}
	return out, nil
}

func (s *MemoryStore) GetWebhookEndpoint(_ context.Context, id string) (*WebhookEndpoint, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	e, ok := s.endpoints[id]
	if !ok {
		return nil, ErrNotFound
	}
	cp := *e
	cp.SecretEncrypted = append([]byte(nil), e.SecretEncrypted...)
	return &cp, nil
}

func (s *MemoryStore) EnqueueWebhookDelivery(_ context.Context, d *WebhookDelivery) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if d.ID == "" {
		d.ID = crypto.NewUUID()
	}
	cp := *d
	cp.PayloadJSON = append([]byte(nil), d.PayloadJSON...)
	if cp.NextAttemptAt.IsZero() {
		cp.NextAttemptAt = time.Now().UTC()
	}
	if cp.CreatedAt.IsZero() {
		cp.CreatedAt = time.Now().UTC()
	}
	s.deliveries[d.ID] = &cp
	return nil
}

func (s *MemoryStore) DueWebhookDeliveries(_ context.Context, now time.Time, limit int) ([]*WebhookDelivery, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []*WebhookDelivery
	for _, d := range s.deliveries {
		if d.DeliveredAt == nil && !d.NextAttemptAt.After(now) {
			cp := *d
			out = append(out, &cp)
			if limit > 0 && len(out) >= limit {
				break
			}
		}
	}
	return out, nil
}

func (s *MemoryStore) GetWebhookDelivery(_ context.Context, id string) (*WebhookDelivery, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	d, ok := s.deliveries[id]
	if !ok {
		return nil, ErrNotFound
	}
	cp := *d
	cp.PayloadJSON = append([]byte(nil), d.PayloadJSON...)
	return &cp, nil
}

func (s *MemoryStore) UpdateWebhookDelivery(_ context.Context, d *WebhookDelivery) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.deliveries[d.ID]; !ok {
		return ErrNotFound
	}
	cp := *d
	cp.PayloadJSON = append([]byte(nil), d.PayloadJSON...)
	s.deliveries[d.ID] = &cp
	return nil
}

func (s *MemoryStore) RecordCallback(_ context.Context, c *CallbackRecord) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if c.ID == "" {
		c.ID = crypto.NewUUID()
	}
	if c.CreatedAt.IsZero() {
		c.CreatedAt = time.Now().UTC()
	}
	cp := *c
	cp.RawJSON = append([]byte(nil), c.RawJSON...)
	s.callbacks[c.ID] = &cp
	return nil
}

func (s *MemoryStore) MarkCallbackProcessed(_ context.Context, id string, at time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, ok := s.callbacks[id]
	if !ok {
		return ErrNotFound
	}
	c.ProcessedAt = &at
	return nil
}

func (s *MemoryStore) EnqueueJob(_ context.Context, j *Job) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if j.ID == "" {
		j.ID = crypto.NewUUID()
	}
	cp := *j
	cp.PayloadJSON = append([]byte(nil), j.PayloadJSON...)
	if cp.Status == "" {
		cp.Status = "pending"
	}
	now := time.Now().UTC()
	if cp.NextAttemptAt.IsZero() {
		cp.NextAttemptAt = now
	}
	cp.CreatedAt, cp.UpdatedAt = now, now
	s.jobs[j.ID] = &cp
	return nil
}

func (s *MemoryStore) ClaimDueJobs(_ context.Context, now time.Time, limit int) ([]*Job, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []*Job
	for _, j := range s.jobs {
		if j.Status == "pending" && !j.NextAttemptAt.After(now) {
			j.Status = "running"
			j.Attempts++
			j.UpdatedAt = now
			cp := *j
			out = append(out, &cp)
			if limit > 0 && len(out) >= limit {
				break
			}
		}
	}
	return out, nil
}

func (s *MemoryStore) CompleteJob(_ context.Context, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	j, ok := s.jobs[id]
	if !ok {
		return ErrNotFound
	}
	j.Status, j.UpdatedAt = "done", time.Now().UTC()
	return nil
}

func (s *MemoryStore) FailJob(_ context.Context, id string, nextAt time.Time, errText string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	j, ok := s.jobs[id]
	if !ok {
		return ErrNotFound
	}
	// Bounded retry: after 8 attempts mark failed terminally.
	if j.Attempts >= 8 {
		j.Status = "failed"
	} else {
		j.Status = "pending"
	}
	j.NextAttemptAt, j.LastError, j.UpdatedAt = nextAt, errText, time.Now().UTC()
	return nil
}

func (s *MemoryStore) MpesaFloatKesCents(_ context.Context) (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.floatCents, nil
}

func (s *MemoryStore) SetMpesaFloatKesCents(_ context.Context, cents int64, _ string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.floatCents = cents
	return nil
}

func (s *MemoryStore) RecordLiquiditySnapshot(_ context.Context, _ *LiquiditySnapshot) error {
	return nil // snapshots are audit-only; live balances are read on demand
}

// memTx adapts MemoryStore to Tx. The store lock is NOT re-acquired here:
// WithTx holds it for the whole function. Public Tx methods on MemoryStore
// lock themselves, so memTx calls the unlocked internals via the locking
// methods would deadlock. Instead WithTx sets a flag-free path: it locks,
// then tx methods call the *Locked helpers below.
type memTx struct{ s *MemoryStore }

func (m *MemoryStore) WithTx(_ context.Context, fn func(Tx) error) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	return fn(&memTx{s: m})
}

func (t *memTx) CreateOrder(_ context.Context, o *orders.Order) error {
	if o.ID == "" {
		o.ID = crypto.NewUUID()
	}
	if _, dup := t.s.ords[o.ID]; dup {
		return ErrConflict
	}
	t.s.ords[o.ID] = cloneOrder(o)
	return nil
}

func (t *memTx) UpdateOrder(_ context.Context, o *orders.Order) error {
	if _, ok := t.s.ords[o.ID]; !ok {
		return ErrNotFound
	}
	t.s.ords[o.ID] = cloneOrder(o)
	return nil
}

func (t *memTx) AppendTransition(_ context.Context, id, orderID string, from *orders.State, to orders.State, reason string, actor orders.Actor) error {
	if id == "" {
		id = crypto.NewUUID()
	}
	tr := orders.Transition{ID: id, OrderID: orderID, ToState: to, Reason: reason, Actor: actor, CreatedAt: time.Now().UTC()}
	if from != nil {
		v := *from
		tr.FromState = &v
	}
	t.s.transitions[orderID] = append(t.s.transitions[orderID], tr)
	return nil
}

func (t *memTx) PostGroup(_ context.Context, g ledger.Group) error {
	if err := g.Validate(); err != nil {
		return err
	}
	if g.ID == "" {
		g.ID = crypto.NewUUID()
	}
	if _, exists := t.s.groups[g.ID]; exists {
		return nil
	}
	if g.CreatedAt.IsZero() {
		g.CreatedAt = time.Now().UTC()
	}
	t.s.groups[g.ID] = g
	return nil
}

func (t *memTx) EnqueueJob(_ context.Context, j *Job) error {
	if j.ID == "" {
		j.ID = crypto.NewUUID()
	}
	cp := *j
	if cp.Status == "" {
		cp.Status = "pending"
	}
	now := time.Now().UTC()
	if cp.NextAttemptAt.IsZero() {
		cp.NextAttemptAt = now
	}
	cp.CreatedAt, cp.UpdatedAt = now, now
	t.s.jobs[j.ID] = &cp
	return nil
}

func (t *memTx) EnqueueWebhookDelivery(_ context.Context, d *WebhookDelivery) error {
	if d.ID == "" {
		d.ID = crypto.NewUUID()
	}
	cp := *d
	now := time.Now().UTC()
	if cp.NextAttemptAt.IsZero() {
		cp.NextAttemptAt = now
	}
	if cp.CreatedAt.IsZero() {
		cp.CreatedAt = now
	}
	t.s.deliveries[d.ID] = &cp
	return nil
}

func (t *memTx) ConsumeQuote(_ context.Context, id string, now time.Time) error {
	q, ok := t.s.quotes[id]
	if !ok {
		return ErrNotFound
	}
	if err := q.CheckUsable(now); err != nil {
		return err
	}
	tt := now
	q.ConsumedAt = &tt
	return nil
}
