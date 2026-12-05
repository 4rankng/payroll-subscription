package transaction

import (
	"context"

	"api-server/internal/domain"

	"gorm.io/gorm"
)

// GormTransactionManager implements TransactionManager using GORM
type GormTransactionManager struct {
	db *gorm.DB
}

// NewGormTransactionManager creates a new GORM transaction manager
func NewGormTransactionManager(db *gorm.DB) domain.TransactionManager {
	return &GormTransactionManager{
		db: db,
	}
}

// WithTransaction executes the given function within a database transaction
func (tm *GormTransactionManager) WithTransaction(ctx context.Context, fn func(ctx context.Context) error) error {
	if txCtx, ok := domain.GetTransactionFromContext(ctx); ok && txCtx.TX != nil {
		if tx, isTx := txCtx.TX.(*gorm.DB); isTx && tx != nil {
			return tm.withTransaction(ctx, tx, fn)
		}
	}
	return tm.withTransaction(ctx, tm.db, fn)
}

func (tm *GormTransactionManager) withTransaction(ctx context.Context, db *gorm.DB, fn func(ctx context.Context) error) error {
	return db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// Create transaction context
		txCtx := &domain.TransactionContext{
			TX:              tx,
			IsTransactional: true,
		}

		// Add transaction context to the context
		newCtx := domain.WithTransactionContext(ctx, txCtx)

		// Execute the function with transaction context
		return fn(newCtx)
	})
}

// WithTransactionResult executes the given function within a database transaction and returns a result
func (tm *GormTransactionManager) WithTransactionResult(ctx context.Context, fn func(ctx context.Context) (interface{}, error)) (interface{}, error) {
	var result interface{}
	var resultErr error

	db := tm.db
	if txCtx, ok := domain.GetTransactionFromContext(ctx); ok && txCtx.TX != nil {
		if tx, isTx := txCtx.TX.(*gorm.DB); isTx && tx != nil {
			db = tx
		}
	}
	err := db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// Create transaction context
		txCtx := &domain.TransactionContext{
			TX:              tx,
			IsTransactional: true,
		}

		// Add transaction context to the context
		newCtx := domain.WithTransactionContext(ctx, txCtx)

		// Execute the function with transaction context
		result, resultErr = fn(newCtx)
		return resultErr
	})

	if err != nil {
		return nil, err
	}

	return result, resultErr
}
