package persistence

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

// TestProjectRepository_ListCanOpenIDs pins the set form of
// CanUserAccessProject (PAYSUB-155): un-revoked ownership, project_users
// grants, or an employee_users row on any assigned employee. The mine-scope
// filter rides on the same AccessibleEmployeeIDsUnion the employee view uses
// in production and is covered by the live integration flow (its project_users
// branch carries a NOW() window sqlite cannot evaluate).
func TestProjectRepository_ListCanOpenIDs(t *testing.T) {
	dsn := fmt.Sprintf("file:project-can-open-%d?mode=memory&cache=shared", time.Now().UnixNano())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.Exec(`CREATE TABLE projects (
		id INTEGER PRIMARY KEY,
		created_by INTEGER,
		owner_revoked_at DATETIME
	)`).Error)
	require.NoError(t, db.Exec(`CREATE TABLE project_users (
		project_id INTEGER NOT NULL,
		user_id INTEGER NOT NULL
	)`).Error)
	require.NoError(t, db.Exec(`CREATE TABLE project_employees (
		id INTEGER PRIMARY KEY,
		project_id INTEGER NOT NULL,
		employee_id INTEGER NOT NULL
	)`).Error)
	require.NoError(t, db.Exec(`CREATE TABLE employee_users (
		employee_id INTEGER NOT NULL,
		user_id INTEGER NOT NULL
	)`).Error)

	const uid = uint(7)
	seed := []string{
		// P1: owned, ownership intact.
		`INSERT INTO projects (id, created_by) VALUES (1, 7)`,
		// P2: owned but ownership revoked by an admin.
		`INSERT INTO projects (id, created_by, owner_revoked_at) VALUES (2, 7, '2026-01-01 00:00:00')`,
		// P3: explicit project_users grant.
		`INSERT INTO projects (id, created_by) VALUES (3, 9)`,
		`INSERT INTO project_users (project_id, user_id) VALUES (3, 7)`,
		// P4: employee-based access — assigned employee claimed by uid.
		`INSERT INTO projects (id, created_by) VALUES (4, 9)`,
		`INSERT INTO project_employees (id, project_id, employee_id) VALUES (40, 4, 400)`,
		`INSERT INTO employee_users (employee_id, user_id) VALUES (400, 7)`,
		// P5: assigned employee claimed by somebody else.
		`INSERT INTO projects (id, created_by) VALUES (5, 9)`,
		`INSERT INTO project_employees (id, project_id, employee_id) VALUES (50, 5, 500)`,
		`INSERT INTO employee_users (employee_id, user_id) VALUES (500, 8)`,
		// P6: no access path at all.
		`INSERT INTO projects (id, created_by) VALUES (6, 9)`,
	}
	for _, stmt := range seed {
		require.NoError(t, db.Exec(stmt).Error)
	}

	repo := &ProjectRepository{BaseRepository: &BaseRepository{DB: db}}
	ids, err := repo.ListCanOpenIDs(context.Background(), uid)
	require.NoError(t, err)
	require.ElementsMatch(t, []uint{1, 3, 4}, ids)
}
