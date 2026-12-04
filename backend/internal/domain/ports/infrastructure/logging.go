package infrastructure

// Logger is the domain logging port. Domain services log through this
// interface instead of importing infra/observability directly; the
// composition root wires the observability logger via services.SetLogger,
// and the default is a no-op.
type Logger interface {
	Info(msg string, args ...any)
	Error(msg string, args ...any)
}

// NoopLogger is the default Logger: it discards everything.
type NoopLogger struct{}

// Info implements Logger by discarding the message.
func (NoopLogger) Info(msg string, args ...any) {}

// Error implements Logger by discarding the message.
func (NoopLogger) Error(msg string, args ...any) {}
