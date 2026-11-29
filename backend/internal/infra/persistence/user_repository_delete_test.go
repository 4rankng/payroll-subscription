package persistence

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"

	"api-server/internal/domain"
	auditctx "api-server/internal/pkg/context"
)

// newDeleteTestDB wires an in-memory sqlite DB with the reference tables the
// user delete cleans up. The tables are created with raw DDL matching the
// column names in migrations/schema.sql so the cleanup SQL is exercised as-is.
func newDeleteTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open("file:"+uuid.NewString()+"?mode=memory&cache=shared"), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := db.Exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, password TEXT NOT NULL, fullname TEXT NOT NULL, role TEXT NOT NULL)`).Error; err != nil {
		t.Fatalf("create users table: %v", err)
	}
	statements := []string{
		`CREATE TABLE employees (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, created_by INTEGER NOT NULL)`,
		`CREATE TABLE projects (id INTEGER PRIMARY KEY AUTOINCREMENT, created_by INTEGER NOT NULL)`,
		`CREATE TABLE project_employees (id INTEGER PRIMARY KEY AUTOINCREMENT, created_by INTEGER NOT NULL)`,
		`CREATE TABLE payrates (id INTEGER PRIMARY KEY AUTOINCREMENT, created_by INTEGER NOT NULL)`,
		`CREATE TABLE assets (id INTEGER PRIMARY KEY AUTOINCREMENT, uploaded_by INTEGER NOT NULL)`,
		`CREATE TABLE timesheets (id INTEGER PRIMARY KEY AUTOINCREMENT, created_by INTEGER NOT NULL, approved_by INTEGER)`,
		`CREATE TABLE timesheet_import_jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, uploaded_by INTEGER NOT NULL)`,
		`CREATE TABLE transfer_uploads (id INTEGER PRIMARY KEY AUTOINCREMENT, uploaded_by INTEGER NOT NULL)`,
		`CREATE TABLE billing_reports (id INTEGER PRIMARY KEY AUTOINCREMENT, generated_by INTEGER NOT NULL)`,
		`CREATE TABLE project_users (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, granted_by INTEGER NOT NULL)`,
		`CREATE TABLE employee_users (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, granted_by INTEGER NOT NULL)`,
		`CREATE TABLE blacklisted_tokens (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL)`,
		`CREATE TABLE push_subscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL)`,
	}
	for _, stmt := range statements {
		if err := db.Exec(stmt).Error; err != nil {
			t.Fatalf("create table: %v: %v", stmt, err)
		}
	}
	return db
}

func seedUser(t *testing.T, db *gorm.DB, id uint, role string) {
	t.Helper()
	if err := db.Exec(`INSERT INTO users (id, username, password, fullname, role) VALUES (?, ?, ?, ?, ?)`,
		id, "user-"+uuid.NewString()[:8], "test-hash", "User", role).Error; err != nil {
		t.Fatalf("seed user %d: %v", id, err)
	}
}

func TestUserRepositoryDeleteResolvesReferences(t *testing.T) {
	db := newDeleteTestDB(t)
	repo := NewUserRepository(&Database{DB: db})

	const target, actor = uint(1), uint(2)
	seedUser(t, db, target, "nhanvien")
	seedUser(t, db, actor, "admin")

	seed := []string{
		`INSERT INTO employees (user_id, created_by) VALUES (1, 1)`,
		`INSERT INTO projects (created_by) VALUES (1)`,
		`INSERT INTO project_employees (created_by) VALUES (1)`,
		`INSERT INTO payrates (created_by) VALUES (1)`,
		`INSERT INTO assets (uploaded_by) VALUES (1)`,
		`INSERT INTO timesheets (created_by, approved_by) VALUES (1, 1)`,
		`INSERT INTO timesheet_import_jobs (uploaded_by) VALUES (1)`,
		`INSERT INTO transfer_uploads (uploaded_by) VALUES (1)`,
		`INSERT INTO billing_reports (generated_by) VALUES (1)`,
		`INSERT INTO project_users (user_id, granted_by) VALUES (1, 1)`,
		`INSERT INTO employee_users (user_id, granted_by) VALUES (2, 1)`,
		`INSERT INTO blacklisted_tokens (user_id) VALUES (1)`,
		`INSERT INTO push_subscriptions (user_id) VALUES (1)`,
	}
	for _, stmt := range seed {
		if err := db.Exec(stmt).Error; err != nil {
			t.Fatalf("seed: %v: %v", stmt, err)
		}
	}

	ctx := auditctx.WithUserID(context.Background(), actor)
	if err := repo.Delete(ctx, target); err != nil {
		t.Fatalf("Delete: %v", err)
	}

	var remaining int64
	if err := db.Table("users").Where("id = ?", target).Count(&remaining).Error; err != nil {
		t.Fatalf("count users: %v", err)
	}
	if remaining != 0 {
		t.Fatalf("user row still exists")
	}

	// Provenance pointers follow the acting user; the rows survive.
	for _, ref := range userReferenceColumns {
		var mismatch int64
		if err := db.Table(ref.table).Where(ref.column+" = ?", target).Count(&mismatch).Error; err != nil {
			t.Fatalf("count %s.%s: %v", ref.table, ref.column, err)
		}
		if mismatch != 0 {
			t.Errorf("%s.%s still references deleted user", ref.table, ref.column)
		}
	}
	var projectsCreatedByActor int64
	if err := db.Table("projects").Where("created_by = ?", actor).Count(&projectsCreatedByActor).Error; err != nil {
		t.Fatalf("count projects: %v", err)
	}
	if projectsCreatedByActor != 1 {
		t.Errorf("projects.created_by not repointed to actor, got %d rows", projectsCreatedByActor)
	}
	var grantsKept int64
	if err := db.Table("employee_users").Where("user_id = 2 AND granted_by = ?", actor).Count(&grantsKept).Error; err != nil {
		t.Fatalf("count employee_users: %v", err)
	}
	if grantsKept != 1 {
		t.Errorf("employee_users grant not repointed to actor")
	}

	// Nullable identity pointers are cleared, rows kept.
	var orphanShells int64
	if err := db.Table("employees").Where("user_id IS NOT NULL").Count(&orphanShells).Error; err != nil {
		t.Fatalf("count employees: %v", err)
	}
	if orphanShells != 0 {
		t.Errorf("employees.user_id not cleared")
	}
	var unapproved int64
	if err := db.Table("timesheets").Where("approved_by IS NOT NULL").Count(&unapproved).Error; err != nil {
		t.Fatalf("count timesheets: %v", err)
	}
	if unapproved != 0 {
		t.Errorf("timesheets.approved_by not cleared")
	}

	// User-scoped rows die with the account; the other user's membership
	// row (granted_by repointed above) is untouched.
	for _, table := range []string{"blacklisted_tokens", "push_subscriptions", "project_users"} {
		var count int64
		if err := db.Table(table).Count(&count).Error; err != nil {
			t.Fatalf("count %s: %v", table, err)
		}
		if count != 0 {
			t.Errorf("%s still has %d rows for the deleted user", table, count)
		}
	}
}

func TestUserRepositoryDeleteSelfDeleteRepointsToOtherAdmin(t *testing.T) {
	db := newDeleteTestDB(t)
	repo := NewUserRepository(&Database{DB: db})

	const target, otherAdmin = uint(1), uint(3)
	seedUser(t, db, target, "admin")
	seedUser(t, db, otherAdmin, "admin")
	if err := db.Exec(`INSERT INTO projects (created_by) VALUES (1)`).Error; err != nil {
		t.Fatalf("seed project: %v", err)
	}

	ctx := auditctx.WithUserID(context.Background(), target)
	if err := repo.Delete(ctx, target); err != nil {
		t.Fatalf("Delete: %v", err)
	}

	var createdBy uint
	if err := db.Table("projects").Select("created_by").Limit(1).Scan(&createdBy).Error; err != nil {
		t.Fatalf("read project: %v", err)
	}
	if createdBy != otherAdmin {
		t.Errorf("projects.created_by = %d, want %d", createdBy, otherAdmin)
	}
}

func TestUserRepositoryDeleteSelfDeleteWithoutFallbackAdmin(t *testing.T) {
	db := newDeleteTestDB(t)
	repo := NewUserRepository(&Database{DB: db})

	const target = uint(1)
	seedUser(t, db, target, "giamdoc")
	if err := db.Exec(`INSERT INTO projects (created_by) VALUES (1)`).Error; err != nil {
		t.Fatalf("seed project: %v", err)
	}

	ctx := auditctx.WithUserID(context.Background(), target)
	err := repo.Delete(ctx, target)
	var domainErr *domain.DomainError
	if !errors.As(err, &domainErr) || domainErr.Code != "CONFLICT" {
		t.Fatalf("Delete error = %v, want conflict", err)
	}

	var remaining int64
	if err := db.Table("users").Where("id = ?", target).Count(&remaining).Error; err != nil {
		t.Fatalf("count users: %v", err)
	}
	if remaining != 1 {
		t.Fatalf("user should survive the refused delete")
	}
}

func TestUserRepositoryDeleteWithoutReferencesSelfDelete(t *testing.T) {
	db := newDeleteTestDB(t)
	repo := NewUserRepository(&Database{DB: db})

	const target = uint(1)
	seedUser(t, db, target, "nhanvien")

	ctx := auditctx.WithUserID(context.Background(), target)
	if err := repo.Delete(ctx, target); err != nil {
		t.Fatalf("Delete without references: %v", err)
	}
}

func TestUserRepositoryDeleteNotFound(t *testing.T) {
	db := newDeleteTestDB(t)
	repo := NewUserRepository(&Database{DB: db})

	err := repo.Delete(auditctx.WithUserID(context.Background(), 2), 99999)
	var domainErr *domain.DomainError
	if !errors.As(err, &domainErr) || domainErr.Code != "NOT_FOUND" {
		t.Fatalf("Delete error = %v, want not found", err)
	}
}
