package persistence

import (
	"context"
	"errors"
	"testing"

	"api-server/internal/infra/transaction"

	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

type rollbackProbe struct {
	ID   uint `gorm:"primarykey"`
	Name string
}

// A service transaction that fails after a write must leave no rows behind:
// SafeCreate inside WithTransaction routes through the transaction handle, so
// the rollback removes the insert.
func TestTxWriteRollsBackOnError(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(t.TempDir()+"/rollback.db"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&rollbackProbe{}))

	tm := transaction.NewGormTransactionManager(db)
	base := NewBaseRepository(&Database{DB: db})

	err = tm.WithTransaction(context.Background(), func(ctx context.Context) error {
		if err := base.SafeCreate(ctx, &rollbackProbe{ID: 1, Name: "inside"}); err != nil {
			return err
		}
		return errors.New("force rollback")
	})
	require.Error(t, err)

	var count int64
	require.NoError(t, db.Model(&rollbackProbe{}).Count(&count).Error)
	require.Zero(t, count, "rolled-back transaction must leave no rows")
}
