package persistence

import (
	"context"
	"database/sql"
	"fmt"
	"sync"
	"testing"
	"time"

	sqlite3 "github.com/mattn/go-sqlite3"
	"github.com/stretchr/testify/require"
	gormsqlite "gorm.io/driver/sqlite"
	"gorm.io/gorm"

	"api-server/internal/domain"
	"api-server/internal/infra/persistence/query_builders"
)

// Count and the project-scoped list must agree: the header/pagination total
// comes from Count while the rows come from the list WHERE. When only the
// list applied the per-user employee_view_hidden exclusion, a user who
// removed employees from "Nhân viên của tôi" saw rows for 2 people under a
// "94 người" header with empty trailing pages. This pins the count to the
// same visibility contract, including the ProjectID subquery.

// nowDriverOnce registers a sqlite driver whose now() scalar exists, so the
// accessibility UNION's `start_date <= NOW()` window can be prepared.
// Production MySQL has NOW() natively; plain sqlite errors on it.
var nowDriverOnce = sync.OnceValue(func() error {
	sql.Register("sqlite3_count_now", &sqlite3.SQLiteDriver{
		ConnectHook: func(conn *sqlite3.SQLiteConn) error {
			return conn.RegisterFunc("now", func() string {
				return time.Now().UTC().Format("2006-01-02 15:04:05")
			}, false)
		},
	})
	return nil
})

func openEmployeeCountDB(t *testing.T) *gorm.DB {
	t.Helper()
	require.NoError(t, nowDriverOnce())
	dsn := fmt.Sprintf("file:employee-count-view-%d?mode=memory&cache=shared", time.Now().UnixNano())
	db, err := gorm.Open(&gormsqlite.Dialector{DriverName: "sqlite3_count_now", DSN: dsn}, &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.Exec(`CREATE TABLE employees (
		id INTEGER PRIMARY KEY,
		created_by INTEGER,
		deleted_at DATETIME
	)`).Error)
	require.NoError(t, db.Exec(`CREATE TABLE employee_users (
		employee_id INTEGER NOT NULL,
		user_id INTEGER NOT NULL
	)`).Error)
	require.NoError(t, db.Exec(`CREATE TABLE project_employees (
		id INTEGER PRIMARY KEY,
		project_id INTEGER NOT NULL,
		employee_id INTEGER NOT NULL,
		start_date DATETIME,
		created_by INTEGER,
		deleted_at DATETIME
	)`).Error)
	require.NoError(t, db.Exec(`CREATE TABLE project_users (
		project_id INTEGER NOT NULL,
		user_id INTEGER NOT NULL
	)`).Error)
	require.NoError(t, db.Exec(`CREATE TABLE employee_view_hidden (
		employee_id INTEGER NOT NULL,
		user_id INTEGER NOT NULL
	)`).Error)
	return db
}

func TestEmployeeRepository_CountUsesListViewScope(t *testing.T) {
	db := openEmployeeCountDB(t)

	uid := uint(7)
	seed := []string{
		`INSERT INTO employees (id, created_by) VALUES (901, 7)`,
		`INSERT INTO employees (id, created_by) VALUES (902, 7)`,
		// The user removed 902 from their own view ("Xóa khỏi danh sách").
		`INSERT INTO employee_view_hidden (employee_id, user_id) VALUES (902, 7)`,
	}
	for _, stmt := range seed {
		require.NoError(t, db.Exec(stmt).Error)
	}
	// One project each: Yusen 72 holds the visible employee, Masan 11 the
	// hidden one.
	assign := func(id int, projectID, employeeID uint) {
		require.NoError(t, db.Exec(
			`INSERT INTO project_employees (id, project_id, employee_id, start_date, created_by) VALUES (?, ?, ?, ?, 7)`,
			id, projectID, employeeID, time.Now().AddDate(0, -1, 0),
		).Error)
	}
	assign(1, 72, 901)
	assign(2, 11, 902)

	repo := &EmployeeRepository{
		BaseRepository:      &BaseRepository{DB: db},
		projectQueryBuilder: query_builders.NewEmployeeProjectQueryBuilder(db),
	}
	ctx := context.Background()

	// Full view: the hidden row leaves the count.
	total, err := repo.Count(ctx, domain.EmployeeFilters{AccessibleBy: &uid})
	require.NoError(t, err)
	require.EqualValues(t, 1, total)

	// Yusen: the project subquery keeps the visible row.
	yusenID := uint(72)
	got, err := repo.Count(ctx, domain.EmployeeFilters{AccessibleBy: &uid, ProjectID: &yusenID})
	require.NoError(t, err)
	require.EqualValues(t, 1, got)

	// Masan: holds only the hidden row. A count that ignored either the
	// hidden exclusion or the project subquery would return 1 here.
	masanID := uint(11)
	got, err = repo.Count(ctx, domain.EmployeeFilters{AccessibleBy: &uid, ProjectID: &masanID})
	require.NoError(t, err)
	require.EqualValues(t, 0, got)

	// A project with no assignments counts nothing.
	empty := uint(999)
	got, err = repo.Count(ctx, domain.EmployeeFilters{AccessibleBy: &uid, ProjectID: &empty})
	require.NoError(t, err)
	require.EqualValues(t, 0, got)
}
