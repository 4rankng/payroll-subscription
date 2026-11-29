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

// TestSummaryStatsAgreeWithGroupedVisibility reproduces the KPI-vs-list
// divergence: employee 31 is NOT created by the partner but is assigned to the
// project BY them, so the grouped list shows their rows while a summary built
// with a created-by-only scope silently drops them ("Đã duyệt 0" against a
// list showing "6 duyệt"). Summary stats built with the shared partner scope
// must count the same rows the grouped list returns.
func TestSummaryStatsAgreeWithGroupedVisibility(t *testing.T) {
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
		paid_amount INTEGER NOT NULL DEFAULT 0,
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
		created_by INTEGER NOT NULL DEFAULT 0,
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
		created_by INTEGER NOT NULL DEFAULT 0,
		created_at DATETIME,
		deleted_at DATETIME
	)`).Error)
	require.NoError(t, db.Exec(`CREATE TABLE employee_users (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		employee_id INTEGER NOT NULL,
		user_id INTEGER NOT NULL
	)`).Error)
	require.NoError(t, db.Exec(`CREATE TABLE project_users (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		project_id INTEGER NOT NULL,
		user_id INTEGER NOT NULL
	)`).Error)
	require.NoError(t, db.Exec(`CREATE TABLE users (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		username TEXT NOT NULL DEFAULT '',
		deleted_at DATETIME
	)`).Error)

	// Partner 5 created employees 1874 and 231. Employee 31 was created by 99
	// but assigned to project 82 BY partner 5 — visible to the partner through
	// the assignment, not through creation.
	require.NoError(t, db.Exec(`INSERT INTO employees (id, fullname, created_by) VALUES
		(31, 'Vu Duc Thang', 99), (1874, 'Qa R Digit Test', 5), (231, 'Nguyen Thi Loan', 5)`).Error)
	require.NoError(t, db.Exec(`INSERT INTO projects (id, name) VALUES (82, 'QA-D1-2811')`).Error)
	require.NoError(t, db.Exec(`INSERT INTO project_employees (id, employee_id, employee_code, created_by, created_at) VALUES
		(1, 31, '031205016356', 5, '2026-11-01'), (2, 1874, '031795872500', 5, '2026-11-01'), (3, 231, '037304001514', 5, '2026-11-01')`).Error)

	now := time.Date(2026, time.November, 15, 9, 0, 0, 0, time.Local)
	insert := func(employeeID uint, status domain.TimesheetStatus) {
		// updated_at stays NULL: sqlite's MAX() over DATETIME returns a string
		// that cannot scan into time.Time, and the zero value is handled by the
		// stats code (falls back to clock.Now()).
		require.NoError(t, db.Exec(`INSERT INTO timesheets (
			project_id, employee_id, date, hours_worked, amount, paid_amount, paytype,
			timesheet_status, payment_status, created_by, created_at
		) VALUES (82, ?, ?, 8, 296000, 296000, 'pt.nt.cn', ?, 'pending', 99, ?)`,
			employeeID, now, status, now).Error)
	}
	for range 6 {
		insert(31, domain.TimesheetStatusApproved)
	}
	insert(31, domain.TimesheetStatusRejected)
	for range 9 {
		insert(1874, domain.TimesheetStatusPendingApproval)
	}
	for range 7 {
		insert(1874, domain.TimesheetStatusApproved)
	}
	insert(1874, domain.TimesheetStatusRejected)
	insert(231, domain.TimesheetStatusApproved)

	partner := uint(5)
	from := time.Date(2026, time.November, 1, 0, 0, 0, 0, time.Local)
	to := time.Date(2026, time.November, 30, 0, 0, 0, 0, time.Local)
	scope := func() domain.TimesheetFilters {
		return domain.TimesheetFilters{
			ProjectIDs:                []uint{82},
			FromDate:                  &from,
			ToDate:                    &to,
			EmployeeCreatedBy:         &partner,
			EmployeeAssignedByPartner: &partner,
		}
	}

	analytics := NewTimesheetAnalyticsRepository(db)
	stats, err := analytics.GetSummaryStats(t.Context(), scope())
	require.NoError(t, err)
	require.Equal(t, 25, stats.TotalEntries, "summary must count every row the list shows")
	require.Equal(t, 9, stats.PendingApproval)
	require.Equal(t, 14, stats.ApprovedEntries)
	require.Equal(t, 2, stats.RejectedEntries)
	require.Equal(t, 3, stats.TotalEmployees)

	queryRepo := NewTimesheetQueryRepository(db)
	groups, rows, total, err := queryRepo.ListGroupedByEmployee(t.Context(), scope())
	require.NoError(t, err)
	require.EqualValues(t, 3, total)
	require.Len(t, groups, 3)
	require.Len(t, rows, 25)

	// The narrower created-by-only scope (the summary handler's old shape)
	// drops the assigned-by-partner employee entirely — the exact
	// under-count reported against the list.
	narrow := scope()
	narrow.EmployeeAssignedByPartner = nil
	stats, err = analytics.GetSummaryStats(t.Context(), narrow)
	require.NoError(t, err)
	require.Equal(t, 18, stats.TotalEntries, "created-by-only scope drops the assigned employee's rows")
	require.Equal(t, 8, stats.ApprovedEntries)
	require.Equal(t, 1, stats.RejectedEntries)
	require.Equal(t, 2, stats.TotalEmployees)
}
