package services

import (
	infraports "api-server/internal/domain/ports/infrastructure"
)

// domainLog is the logger domain services in this package use. It defaults to
// a no-op so the domain layer stays usable without infrastructure wiring; the
// bootstrap composition root installs the real logger via SetLogger.
var domainLog infraports.Logger = infraports.NoopLogger{}

// SetLogger wires the process-wide logger for this package's domain services.
// Call it once from the composition root at startup.
func SetLogger(logger infraports.Logger) {
	if logger == nil {
		logger = infraports.NoopLogger{}
	}
	domainLog = logger
}
