package timesheet

import (
	"context"
	"errors"
	"testing"
	"time"

	"api-server/internal/app/services/infrastructure"
	"api-server/internal/domain"
	infraports "api-server/internal/domain/ports/infrastructure"
	"api-server/internal/pkg/clock"

	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

// These tests pin the transaction contract of CreateTimesheet: the insert must
// run on the transaction handle carried by the closure context, and a failed
// post-commit event publish must not fail or nil-panic the operation.

type txObservingTimesheetRepo struct {
	domain.TimesheetRepository
	created    *domain.Timesheet
	createTXOK bool
}

func (r *txObservingTimesheetRepo) Create(ctx context.Context, ts *domain.Timesheet) error {
	txCtx, ok := domain.GetTransactionFromContext(ctx)
	r.createTXOK = ok && txCtx.TX != nil
	r.created = ts
	return nil
}

func (r *txObservingTimesheetRepo) GetByProjectEmployeeDate(context.Context, uint, uint, time.Time) ([]*domain.Timesheet, error) {
	return nil, nil
}

func (r *txObservingTimesheetRepo) GetByProjectEmployeeDatePaytype(context.Context, uint, uint, time.Time, string) (*domain.Timesheet, error) {
	return nil, domain.NewNotFoundError("timesheet not found")
}

type txStubEmployeeRepo struct {
	domain.EmployeeRepository
}

func (txStubEmployeeRepo) GetByID(_ context.Context, id uint) (*domain.Employee, error) {
	return &domain.Employee{ID: id, Fullname: "Nhân viên A"}, nil
}

type txStubProjectRepo struct {
	domain.ProjectRepository
}

type txStubProjectEmployeeRepo struct {
	domain.ProjectEmployeeRepository
}

func (txStubProjectEmployeeRepo) GetActiveAssignmentByProjectAndEmployee(context.Context, uint, uint) (*domain.ProjectEmployee, error) {
	return &domain.ProjectEmployee{
		Position:  "Công nhân",
		StartDate: time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC),
	}, nil
}

type txStubPayrateRepo struct {
	domain.PayrateRepository
}

func (txStubPayrateRepo) GetActiveByProjectAndDate(context.Context, uint, time.Time) (*domain.Payrate, error) {
	return &domain.Payrate{
		ID:      1,
		Payrate: domain.PayrateConfiguration(`{"Công nhân":{"ngày thường":{"08:00-18:00":250000}}}`),
	}, nil
}

// missingCache always misses so validation reads reach the stub repos.
type missingCache struct {
	infraports.CachePort
}

func (missingCache) Get(context.Context, string, any) error { return errors.New("cache miss") }
func (missingCache) Set(context.Context, string, any, time.Duration) error {
	return nil
}
func (missingCache) Delete(context.Context, string) error                  { return nil }
func (missingCache) InvalidatePattern(context.Context, string) error       { return nil }
func (missingCache) Exists(context.Context, string) (bool, error)          { return false, nil }

type quietEventBus struct {
	domain.EventBus
}

func (quietEventBus) Publish(context.Context, ...domain.DomainEvent) error { return nil }
func (quietEventBus) Subscribe(string, domain.EventHandler)                {}
func (quietEventBus) SubscribeAll(domain.EventHandler)                     {}

type failingEventBus struct {
	quietEventBus
}

func (failingEventBus) Publish(context.Context, ...domain.DomainEvent) error {
	return errors.New("redis unavailable")
}

func newTxTestService(t *testing.T, bus domain.EventBus) (*TimesheetService, *txObservingTimesheetRepo) {
	t.Helper()
	gormDB, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)

	repo := &txObservingTimesheetRepo{}
	svc := NewTimesheetService(
		repo,
		&txStubEmployeeRepo{},
		&txStubProjectRepo{},
		&txStubProjectEmployeeRepo{},
		&txStubPayrateRepo{},
		infrastructure.NewTransactionManager(gormDB),
		missingCache{},
		bus,
	)
	return svc, repo
}

func txTestTimesheet() *domain.Timesheet {
	return &domain.Timesheet{
		ProjectID:   1,
		EmployeeID:  2,
		Date:        clock.Now().AddDate(0, 0, -1),
		HoursWorked: 8,
	}
}

func TestCreateTimesheetRunsInsertInsideTransaction(t *testing.T) {
	svc, repo := newTxTestService(t, quietEventBus{})

	result, err := svc.CreateTimesheet(context.Background(), txTestTimesheet(), "08:00-18:00", "ngày thường", 7, "admin")

	require.NoError(t, err)
	require.NotNil(t, result)
	require.True(t, repo.createTXOK, "timesheetRepo.Create must observe a live transaction on its context")
	require.Same(t, repo.created, result)
	require.Equal(t, uint(1), result.PayrateID, "payrate resolution must run inside the flow")
	require.Equal(t, "công nhân.ngày thường.08:00-18:00", result.PayType)
}

func TestCreateTimesheetSurvivesEventPublishFailure(t *testing.T) {
	svc, _ := newTxTestService(t, failingEventBus{})

	result, err := svc.CreateTimesheet(context.Background(), txTestTimesheet(), "08:00-18:00", "ngày thường", 7, "admin")

	require.NoError(t, err, "a failed event publish after commit must not fail the operation")
	require.NotNil(t, result, "result must be set before the event publish block")
}
