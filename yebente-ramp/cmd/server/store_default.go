//go:build !postgres

package main

import (
	"log/slog"

	"github.com/altradits/yebente-ramp/internal/config"
	"github.com/altradits/yebente-ramp/internal/store"
)

// Default build (zero third-party modules): in-memory store. Sandbox
// always uses it. Durable Postgres needs -tags postgres (single driver
// exception, see internal/store/pg).
func openStore(cfg *config.Config, log *slog.Logger) (store.Store, error) {
	if cfg.DatabaseURL != "" && !cfg.Sandbox() {
		log.Warn("RAMP_DATABASE_URL set but binary built without -tags postgres; using in-memory store (state will not survive restart)")
	}
	return store.NewMemory(), nil
}
