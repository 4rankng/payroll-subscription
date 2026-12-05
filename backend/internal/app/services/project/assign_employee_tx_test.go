package project

import (
	"context"
	"testing"
	"time"

	"api-server/internal/app/services/infrastructure"
	"api-server/internal/domain"
	domainServices "api-server/internal/domain/services"

	"github.com/stretchr/testify/assert"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

// Pins the transaction contract of AssignEmployee: the assignment write must
// run on the transaction handle carried by the closure context, so a batch
// caller that joins with its own transaction rolls back as one unit.

type txAssignEmployeeRepo struct {
	domain.EmployeeRepository
}

func (txAssignEmployeeRepo) GetByID(context.Context, uint) (*domain.Employee, error) {
	return &domain.Employee{ID: 2, Fullname: "Nhân viên A", CCCD: "011307000923"}, nil
}

type txAssignProjectRepo struct {
	domain.ProjectRepository
}

func (txAssignProjectRepo) GetByID(context.Context, uint) (*domain.Project, error) {
	return &domain.Project{ID: 1, Name: "Dự án A"}, nil
}

type txAssignProjectEmployeeRepo struct {
	domain.ProjectEmployeeRepository
	updateTXOK bool
}

func (txAssignProjectEmployeeRepo) Create(context.Context, *domain.ProjectEmployee) error {
	return nil
}

func (r *txAssignProjectEmployeeRepo) Update(ctx context.Context, _ *domain.ProjectEmployee) error {
	txCtx, ok := domain.GetTransactionFromContext(ctx)
	r.updateTXOK = ok && txCtx.TX != nil
	return nil
}

func (txAssignProjectEmployeeRepo) GetOverlappingAssignments(context.Context, uint, *time.Time, *time.Time) ([]*domain.ProjectEmployee, error) {
	return nil, nil
}

func TestAssignEmployeeWritesInsideTransaction(t *testing.T) {
	gormDB, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	assert.NoError(t, err)

	repo := &txAssignProjectEmployeeRepo{}
	svc := &ProjectEmployeeService{
		projectEmployeeRepo: repo,
		employeeRepo:        txAssignEmployeeRepo{},
		projectRepo:         txAssignProjectRepo{},
		assignmentService:   domainServices.NewEmployeeAssignmentService(repo, txAssignEmployeeRepo{}, txAssignProjectRepo{}, nil),
		transactionManager:  infrastructure.NewTransactionManager(gormDB),
	}

	assignment := &domain.ProjectEmployee{
		EmployeeID: 2,
		ProjectID:  1,
		Position:   "Công nhân",
		StartDate:  time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC),
	}

	result, err := svc.AssignEmployee(context.Background(), assignment, 7)

	assert.NoError(t, err)
	assert.NotNil(t, result)
	assert.True(t, repo.updateTXOK, "assignment update must observe a live transaction on its context")
}
