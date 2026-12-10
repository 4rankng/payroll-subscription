package persistence

import (
	"context"
	"fmt"

	"api-server/internal/domain"
)

// TransactionCodeRepository persists transaction_codes rows — the VFIC codes
// that tie a Chuyển lô bank row back to its paid timesheets.
type TransactionCodeRepository struct {
	*BaseRepository
}

// NewTransactionCodeRepository wires the repository onto the shared database,
// returning the domain interface so callers depend on the port.
func NewTransactionCodeRepository(db *Database) domain.TransactionCodeRepository {
	return &TransactionCodeRepository{BaseRepository: NewBaseRepository(db)}
}

// CreateBatch inserts every code in one batch write. The unique index
// (uk_code) is the collision guard: a duplicate fails the whole batch, the
// caller aborts the export rather than hand out an untraceable code.
func (r *TransactionCodeRepository) CreateBatch(ctx context.Context, codes []*domain.TransactionCode) error {
	if len(codes) == 0 {
		return nil
	}
	if err := r.dbForContext(ctx).Create(&codes).Error; err != nil {
		return fmt.Errorf("transaction_codes: batch create: %w", err)
	}
	return nil
}

// GetByCodes returns the rows whose code is among the given values, in one
// indexed query; unknown values are simply absent from the result.
func (r *TransactionCodeRepository) GetByCodes(ctx context.Context, codes []string) ([]*domain.TransactionCode, error) {
	if len(codes) == 0 {
		return nil, nil
	}
	var rows []*domain.TransactionCode
	if err := r.dbForContext(ctx).Where("code IN ?", codes).Find(&rows).Error; err != nil {
		return nil, fmt.Errorf("transaction_codes: get by codes: %w", err)
	}
	return rows, nil
}
