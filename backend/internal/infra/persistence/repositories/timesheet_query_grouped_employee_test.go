package repositories

import (
	"testing"
	"time"

	"api-server/internal/domain"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

// newGroupedTimesheetTestRepository seeds two employees in one project so the
// grouped listing can prove that an employee filter narrows the result to that
// employee's group and rows instead of being silently ignored.
func newGroupedTimesheetTestRepository(t *testing.T) (*TimesheetQueryRepository, *gorm.DB) {
	t.Helper()

	dsn := "file:" + uuid.NewString() + "?mode=memory&cache=shared&_busy_timeout=5000&_time_format=sqlite"
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	require.NoError(t, err)

	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() { require.NoError(t, sqlDB.Close()) })

	require.NoError(t, db.Exec(`CREATE TABLE timesheets (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		project_id INTEGER NOT NULL,
		employee_id INTEGER NOT NULL,
		date DATE NOT NULL,
		hours_worked REAL NOT NULL DEFAULT 0,
		amount INTEGER NOT NULL DEFAULT 0,
		paytype TEXT NOT NULL DEFAULT '',
		timesheet_status TEXT NOT NULL,
		payment_status TEXT NOT NULL,
		created_by INTEGER NOT NULL DEFAULT 0,
		approved_by INTEGER,
		created_at DATETIME,
		updated_at DATETIME,
		deleted_at DATETIME
	)`).Error)
	require.NoError(t, db.Exec(`CREATE TABLE employees (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		fullname TEXT NOT NULL DEFAULT '',
		deleted_at DATETIME
	)`).Error)
	require.NoError(t, db.Exec(`CREATE TABLE projects (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT NOT NULL DEFAULT '',
		deleted_at DATETIME
	)`).Error)
	require.NoError(t, db.Exec(`CREATE TABLE project_employees (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		employee_id INTEGER NOT NULL,
		employee_code TEXT NOT NULL DEFAULT '',
		created_at DATETIME,
		deleted_at DATETIME
	)`).Error)

	require.NoError(t, db.Exec(`INSERT INTO employees (id, fullname) VALUES (1, 'NV Mot'), (2, 'NV Hai')`).Error)
	require.NoError(t, db.Exec(`INSERT INTO projects (id, name) VALUES (10, 'QA-D1')`).Error)
	require.NoError(t, db.Exec(`INSERT INTO project_employees (id, employee_id, employee_code, created_at) VALUES
		(1, 1, 'E1', '2026-11-01'), (2, 2, 'E2', '2026-11-01')`).Error)

	now := time.Date(2026, time.November, 28, 9, 0, 0, 0, time.Local)
	// Employee 1: 2 pending rows. Employee 2: 3 rows (2 pending + 1 approved).
	rows := []struct {
		employeeID uint
		status     domain.TimesheetStatus
	}{
		{1, domain.TimesheetStatusPendingApproval},
		{1, domain.TimesheetStatusPendingApproval},
		{2, domain.TimesheetStatusPendingApproval},
		{2, domain.TimesheetStatusPendingApproval},
		{2, domain.TimesheetStatusApproved},
	}
	for _, row := range rows {
		require.NoError(t, db.Exec(`INSERT INTO timesheets (
			project_id, employee_id, date, hours_worked, amount, paytype,
			timesheet_status, payment_status, created_at, updated_at
		) VALUES (?, ?, ?, 8, 296000, 'pt.nt.cn', ?, 'pending', ?, ?)`,
			10, row.employeeID, now, row.status, now, now).Error)
	}

	return NewTimesheetQueryRepository(db), db
}

// TestListGroupedByEmployeeFilterNarrowsToSelectedEmployee pins the grouped
// listing contract: with one employee selected, the response must contain only
// that employee's group and rows. The filter used to be parsed end-to-end but
// dropped inside the grouped query builder, so the UI showed every employee
// while the filter label claimed a single one.
func TestListGroupedByEmployeeFilterNarrowsToSelectedEmployee(t *testing.T) {
	repo, _ := newGroupedTimesheetTestRepository(t)

	employeeOne := uint(1)
	groups, timesheets, total, err := repo.ListGroupedByEmployee(t.Context(), domain.TimesheetFilters{
		EmployeeID: &employeeOne,
	})
	require.NoError(t, err)
	require.EqualValues(t, 1, total, "filtered count must cover one employee")
	require.Len(t, groups, 1)
	require.Equal(t, uint(1), groups[0].EmployeeID)
	require.Equal(t, 2, groups[0].EntryCount)
	require.Len(t, timesheets, 2)
	for _, ts := range timesheets {
		require.Equal(t, uint(1), ts.EmployeeID, "rows must belong to the selected employee")
	}

	employeeTwo := uint(2)
	groups, timesheets, total, err = repo.ListGroupedByEmployee(t.Context(), domain.TimesheetFilters{
		EmployeeID: &employeeTwo,
	})
	require.NoError(t, err)
	require.EqualValues(t, 1, total)
	require.Len(t, groups, 1)
	require.Equal(t, uint(2), groups[0].EmployeeID)
	require.Equal(t, 3, groups[0].EntryCount)
	require.Len(t, timesheets, 3)
}

// TestListGroupedByEmployeeWithoutFilterKeepsAllEmployees guards the unfiltered
// path: no employee filter means every employee group is listed.
func TestListGroupedByEmployeeWithoutFilterKeepsAllEmployees(t *testing.T) {
	repo, _ := newGroupedTimesheetTestRepository(t)

	groups, timesheets, total, err := repo.ListGroupedByEmployee(t.Context(), domain.TimesheetFilters{})
	require.NoError(t, err)
	require.EqualValues(t, 2, total)
	require.Len(t, groups, 2)
	require.Len(t, timesheets, 5)

	count, err := repo.CountDistinctEmployees(t.Context(), domain.TimesheetFilters{})
	require.NoError(t, err)
	require.EqualValues(t, 2, count)

	employeeOne := uint(1)
	count, err = repo.CountDistinctEmployees(t.Context(), domain.TimesheetFilters{EmployeeID: &employeeOne})
	require.NoError(t, err)
	require.EqualValues(t, 1, count)
}
