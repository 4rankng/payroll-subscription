package transaction

import (
	"context"
	"errors"
	"testing"

	"api-server/internal/domain"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

// Test model for transaction testing
type TestModel struct {
	ID   uint   `gorm:"primaryKey"`
	Name string `gorm:"size:100"`
}

func setupTestDB(t *testing.T) *gorm.DB {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)

	// In-memory SQLite gives each pooled connection its own database, so a
	// transaction spanning connections would not see the migrated table.
	// Pin the pool to one connection to keep the fixture deterministic.
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)

	err = db.AutoMigrate(&TestModel{})
	require.NoError(t, err)

	return db
}

// dbForContext mirrors the resolution every repository performs (see
// internal/infra/persistence/base_repository.go dbForContext): the transaction
// is carried in the context, not in a handle. These tests therefore exercise
// the real contract that service code has to satisfy.
func dbForContext(ctx context.Context, base *gorm.DB) *gorm.DB {
	if txCtx, ok := domain.GetTransactionFromContext(ctx); ok && txCtx.TX != nil {
		if tx, isTx := txCtx.TX.(*gorm.DB); isTx && tx != nil {
			return tx.WithContext(ctx)
		}
	}
	return base.WithContext(ctx)
}

func countByName(t *testing.T, db *gorm.DB, name string) int64 {
	t.Helper()
	var count int64
	require.NoError(t, db.Model(&TestModel{}).Where("name = ?", name).Count(&count).Error)
	return count
}

func TestNewGormTransactionManager(t *testing.T) {
	db := setupTestDB(t)
	tm := NewGormTransactionManager(db)

	assert.NotNil(t, tm)
	assert.Implements(t, (*domain.TransactionManager)(nil), tm)
}

// The ctx handed to the closure must carry the transaction. A closure that
// ignores it and forwards the outer ctx silently loses atomicity.
func TestWithTransaction_ClosureContextCarriesTransaction(t *testing.T) {
	db := setupTestDB(t)
	tm := NewGormTransactionManager(db)

	var carriedTx *domain.TransactionContext
	err := tm.WithTransaction(context.Background(), func(txCtx context.Context) error {
		carriedTx, _ = domain.GetTransactionFromContext(txCtx)
		return nil
	})

	require.NoError(t, err)
	require.NotNil(t, carriedTx, "closure ctx must carry a TransactionContext")
	assert.NotNil(t, carriedTx.TX, "closure ctx must carry a live TX")
	assert.True(t, carriedTx.IsTransactional)
}

func TestWithTransaction_CommitsWriteMadeWithTxCtx(t *testing.T) {
	db := setupTestDB(t)
	tm := NewGormTransactionManager(db)

	err := tm.WithTransaction(context.Background(), func(txCtx context.Context) error {
		return dbForContext(txCtx, db).Create(&TestModel{Name: "committed"}).Error
	})

	require.NoError(t, err)
	assert.Equal(t, int64(1), countByName(t, db, "committed"))
}

func TestWithTransaction_RollsBackWriteMadeWithTxCtx(t *testing.T) {
	db := setupTestDB(t)
	tm := NewGormTransactionManager(db)
	sentinel := errors.New("force rollback")

	err := tm.WithTransaction(context.Background(), func(txCtx context.Context) error {
		if err := dbForContext(txCtx, db).Create(&TestModel{Name: "rolled-back"}).Error; err != nil {
			return err
		}
		return sentinel
	})

	assert.ErrorIs(t, err, sentinel)
	assert.Zero(t, countByName(t, db, "rolled-back"),
		"a write made with txCtx must roll back with the transaction")
}

// Characterisation test for the timesheet-service defect: forwarding the OUTER
// ctx inside the closure makes repositories fall back to the base connection, so
// the write escapes the transaction and survives a rollback. Asserted at the
// context level rather than by performing a competing write, which would contend
// for the single pinned SQLite connection.
func TestWithTransaction_OuterContextDoesNotCarryTransaction(t *testing.T) {
	db := setupTestDB(t)
	tm := NewGormTransactionManager(db)
	outerCtx := context.Background()

	var outerHasTx, innerHasTx bool
	var outerDB, innerDB *gorm.DB

	err := tm.WithTransaction(outerCtx, func(txCtx context.Context) error {
		_, outerHasTx = domain.GetTransactionFromContext(outerCtx)
		_, innerHasTx = domain.GetTransactionFromContext(txCtx)
		outerDB = dbForContext(outerCtx, db)
		innerDB = dbForContext(txCtx, db)
		return nil
	})

	require.NoError(t, err)
	assert.False(t, outerHasTx,
		"the outer ctx must NOT carry the transaction — using it inside a closure escapes the TX")
	assert.True(t, innerHasTx, "the closure ctx must carry the transaction")
	assert.NotSame(t, outerDB, innerDB,
		"dbForContext must resolve to different handles for outer ctx vs txCtx")
}

func TestWithTransactionResult_CommitsAndReturnsValue(t *testing.T) {
	db := setupTestDB(t)
	tm := NewGormTransactionManager(db)

	raw, err := tm.WithTransactionResult(context.Background(), func(txCtx context.Context) (interface{}, error) {
		if err := dbForContext(txCtx, db).Create(&TestModel{Name: "result"}).Error; err != nil {
			return nil, err
		}
		return "ok", nil
	})

	require.NoError(t, err)
	assert.Equal(t, "ok", raw)
	assert.Equal(t, int64(1), countByName(t, db, "result"))
}

func TestWithTransactionResult_RollsBackOnError(t *testing.T) {
	db := setupTestDB(t)
	tm := NewGormTransactionManager(db)
	sentinel := errors.New("force rollback")

	_, err := tm.WithTransactionResult(context.Background(), func(txCtx context.Context) (interface{}, error) {
		if err := dbForContext(txCtx, db).Create(&TestModel{Name: "result-rolled-back"}).Error; err != nil {
			return nil, err
		}
		return nil, sentinel
	})

	assert.ErrorIs(t, err, sentinel)
	assert.Zero(t, countByName(t, db, "result-rolled-back"))
}
