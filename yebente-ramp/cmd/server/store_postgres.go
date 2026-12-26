//go:build postgres

package main

import (
	"errors"
	"log/slog"

	"github.com/altradits/yebente-ramp/internal/config"
	"github.com/altradits/yebente-ramp/internal/store"
	pgstore "github.com/altradits/yebente-ramp/internal/store/pg"
)

// Postgres build: durable store when RAMP_DATABASE_URL is set (apply
// migrations/0001_init.sql first). Sandbox without a URL stays in-memory.
func openStore(cfg *config.Config, log *slog.Logger) (store.Store, error) {
	if cfg.DatabaseURL == "" {
		if !cfg.Sandbox() {
			return nil, errors.New("postgres build: RAMP_DATABASE_URL is required outside sandbox")
		}
		return store.NewMemory(), nil
	}
	log.Info("using postgres store")
	return pgstore.New(cfg.DatabaseURL)
}
