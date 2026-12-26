// Package worker runs the background loops: outbox job runner, hold
// invoice listener, liquidity monitor ticks, and reconciliation sweeps.
// Loops are tick-based and cancellation-aware; main owns their lifetimes.
package worker

import (
	"context"
	"encoding/hex"
	"sync"
	"time"

	"github.com/altradits/yebente-ramp/internal/lnd"
	"github.com/altradits/yebente-ramp/internal/orders"
	"github.com/altradits/yebente-ramp/internal/store"
)

type Logger interface {
	Error(msg string, args ...any)
	Info(msg string, args ...any)
}

// JobHandler processes one claimed job (the api.Service).
type JobHandler interface {
	ProcessJob(ctx context.Context, job *store.Job) error
}

// HoldHandler receives hold-invoice state events (the api.Service).
type HoldHandler interface {
	OnHoldAccepted(ctx context.Context, o *orders.Order, paidSats int64) error
	OnHoldCanceled(ctx context.Context, o *orders.Order) error
}

var jobBackoff = []time.Duration{10 * time.Second, 30 * time.Second, time.Minute, 5 * time.Minute, 15 * time.Minute}

func backoffFor(attempts int) time.Duration {
	i := attempts - 1
	if i < 0 {
		i = 0
	}
	if i >= len(jobBackoff) {
		i = len(jobBackoff) - 1
	}
	return jobBackoff[i]
}

// JobRunner claims due outbox jobs and runs them.
type JobRunner struct {
	store   store.Store
	handler JobHandler
	log     Logger
}

func NewJobRunner(st store.Store, h JobHandler, log Logger) *JobRunner {
	return &JobRunner{store: st, handler: h, log: log}
}

// Tick claims and processes one batch. Returns jobs processed.
func (r *JobRunner) Tick(ctx context.Context) int {
	jobs, err := r.store.ClaimDueJobs(ctx, time.Now().UTC(), 20)
	if err != nil {
		r.log.Error("job claim failed", "err", err.Error())
		return 0
	}
	for _, job := range jobs {
		if err := r.handler.ProcessJob(ctx, job); err != nil {
			next := time.Now().UTC().Add(backoffFor(job.Attempts))
			_ = r.store.FailJob(ctx, job.ID, next, err.Error())
			r.log.Error("job failed, rescheduled", "job_id", job.ID, "kind", string(job.Kind), "attempts", job.Attempts, "err", err.Error())
			continue
		}
		_ = r.store.CompleteJob(ctx, job.ID)
	}
	return len(jobs)
}

// Run loops Tick until ctx ends.
func (r *JobRunner) Run(ctx context.Context, interval time.Duration) {
	t := time.NewTicker(interval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			r.Tick(ctx)
		}
	}
}

// HoldListener subscribes to pending off-ramp hold invoices and forwards
// ACCEPTED/CANCELED edges to the handler. One subscription per invoice.
type HoldListener struct {
	store   store.Store
	lnd     lnd.API
	handler HoldHandler
	log     Logger

	mu   sync.Mutex
	live map[string]bool
}

func NewHoldListener(st store.Store, ln lnd.API, h HoldHandler, log Logger) *HoldListener {
	return &HoldListener{store: st, lnd: ln, handler: h, log: log, live: map[string]bool{}}
}

// ScanOnce starts subscriptions for every pending off-ramp invoice not
// already being watched. Returns how many new subscriptions started.
func (l *HoldListener) ScanOnce(ctx context.Context) int {
	pending, err := l.store.ListOrdersByState(ctx, []orders.State{orders.StatePendingPayment}, 100)
	if err != nil {
		return 0
	}
	started := 0
	for _, o := range pending {
		if o.Direction.IsOnRamp() || o.PaymentHash == "" {
			continue
		}
		l.mu.Lock()
		if l.live[o.PaymentHash] {
			l.mu.Unlock()
			continue
		}
		l.live[o.PaymentHash] = true
		l.mu.Unlock()
		started++
		go l.watch(ctx, o)
	}
	return started
}

func (l *HoldListener) watch(ctx context.Context, o *orders.Order) {
	defer func() {
		l.mu.Lock()
		delete(l.live, o.PaymentHash)
		l.mu.Unlock()
	}()
	hb, err := hex.DecodeString(o.PaymentHash)
	if err != nil {
		return
	}
	ch, err := l.lnd.SubscribeSingleInvoice(ctx, hb)
	if err != nil {
		l.log.Error("hold subscribe failed", "order_id", o.ID, "err", err.Error())
		return
	}
	for up := range ch {
		if up.Err != nil {
			l.log.Error("hold subscribe stream error", "order_id", o.ID, "err", up.Err.Error())
			return
		}
		// Always refetch: state may have moved via callbacks meanwhile.
		cur, err := l.store.GetOrder(ctx, o.ID)
		if err != nil {
			return
		}
		switch up.State {
		case lnd.InvoiceAccepted:
			if err := l.handler.OnHoldAccepted(ctx, cur, up.AmountSats); err != nil {
				l.log.Error("hold accepted handling failed", "order_id", o.ID, "err", err.Error())
			}
			return
		case lnd.InvoiceCanceled:
			if err := l.handler.OnHoldCanceled(ctx, cur); err != nil {
				l.log.Error("hold canceled handling failed", "order_id", o.ID, "err", err.Error())
			}
			return
		case lnd.InvoiceSettled:
			return
		}
	}
}

// Sweep enqueues reconciliation probes for stale non-terminal orders.
// "Stale" = untouched for over 2 minutes, so healthy flows are not spammed.
func Sweep(ctx context.Context, st store.Store, log Logger) {
	states := []orders.State{
		orders.StatePendingPayment, orders.StateFunded,
		orders.StateSettling, orders.StateRefunding,
	}
	list, err := st.ListOrdersByState(ctx, states, 100)
	if err != nil {
		return
	}
	cutoff := time.Now().UTC().Add(-2 * time.Minute)
	for _, o := range list {
		if o.UpdatedAt.After(cutoff) {
			continue
		}
		if err := st.EnqueueJob(ctx, &store.Job{OrderID: o.ID, Kind: store.JobReconciliation}); err != nil {
			log.Error("sweep enqueue failed", "order_id", o.ID, "err", err.Error())
		}
	}
}
