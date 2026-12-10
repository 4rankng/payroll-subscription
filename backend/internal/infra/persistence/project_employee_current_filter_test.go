package persistence

import (
	"context"
	"testing"
	"time"

	"api-server/internal/domain"

	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

// The timesheet-entry dialog lists employees through status "current".
// last_date is the assignment's last working day (schema: NULL means
// currently active), so "current" must return only assignments that have
// started and not ended — ended assignments (last_date in the past) and
// future ones must drop out instead of putting former employees into the
// entry roster forever.
func TestDistinctProjectEmployeesCurrentExcludesEnded(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(t.TempDir()+"/current.db"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.Exec(`
	CREATE TABLE project_employees (
		id INTEGER PRIMARY KEY, project_id INTEGER, employee_id INTEGER,
		employee_name TEXT, employee_cccd TEXT, employee_code TEXT, position TEXT,
		start_date DATETIME, last_date DATETIME, payment_schedule TEXT,
		pending_payment_schedule TEXT, schedule_effective_from DATETIME,
		check_in_enabled BOOLEAN, advance_request_enabled BOOLEAN,
		pending_check_in_enabled BOOLEAN, check_in_effective_from DATETIME, check_in_start_date DATETIME,
		created_by INTEGER, created_at DATETIME, updated_at DATETIME, deleted_at DATETIME);
	CREATE TABLE projects (id INTEGER PRIMARY KEY, deleted_at DATETIME);
	CREATE TABLE employees (id INTEGER PRIMARY KEY, fullname TEXT, deleted_at DATETIME);
	CREATE TABLE users (id INTEGER PRIMARY KEY, deleted_at DATETIME);
	CREATE TABLE timesheets (id INTEGER PRIMARY KEY, project_id INTEGER, employee_id INTEGER, date DATETIME, deleted_at DATETIME);
	`).Error)

	var projectID uint = 42
	now := time.Now()
	yesterday := now.AddDate(0, 0, -1)
	lastMonth := now.AddDate(0, -1, 0)
	nextWeek := now.AddDate(0, 0, 7)

	require.NoError(t, db.Exec("INSERT INTO projects (id) VALUES (?)", projectID).Error)

	insert := func(id, empID uint, name string, start, last interface{}) {
		require.NoError(t, db.Exec(
			"INSERT INTO project_employees (id, project_id, employee_id, employee_name, employee_cccd, position, start_date, last_date, created_by, payment_schedule, check_in_enabled) VALUES (?, ?, ?, ?, 'c', 'p', ?, ?, 1, 'weekly', 0)",
			id, projectID, empID, name, start, last).Error)
	}
	insert(1, 101, "Active worker", lastMonth, nil)          // started, no end — current
	insert(2, 102, "Ended worker", lastMonth, yesterday)     // started, ended yesterday — NOT current
	insert(3, 103, "Future worker", nextWeek, nil)           // starts next week — upcoming, NOT current
	insert(4, 104, "Ended today", lastMonth, now)            // last working day is today — still current

	repo := &ProjectEmployeeRepository{BaseRepository: &BaseRepository{DB: db}}

	// getDistinctProjectEmployees orders by MySQL-only GREATEST(), so the
	// filter semantics are asserted through the shared applyFilters builder
	// (the exact predicate this regression targets).
	var ids []uint
	require.NoError(t, repo.applyFilters(
		db.Model(&domain.ProjectEmployee{}),
		domain.ProjectEmployeeFilters{ProjectID: &projectID, Status: "current"},
	).Pluck("project_employees.id", &ids).Error)
	require.ElementsMatch(t, []uint{1, 4}, ids)

	count, err := repo.Count(context.Background(), domain.ProjectEmployeeFilters{
		ProjectID: &projectID,
		Status:    "current",
	})
	require.NoError(t, err)
	require.EqualValues(t, 2, count)
}
