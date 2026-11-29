package persistence

import (
	"api-server/internal/pkg/clock"
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"api-server/internal/constants"
	"api-server/internal/domain"
	"api-server/internal/infra/observability"
	"api-server/internal/infra/persistence/common"
	auditctx "api-server/internal/pkg/context"
	"api-server/internal/pkg/timeutil"

	"gorm.io/gorm"
)

type UserRepository struct {
	*BaseRepository
}

func NewUserRepository(db *Database) domain.UserRepository {
	return &UserRepository{
		BaseRepository: NewBaseRepository(db),
	}
}

func (r *UserRepository) Create(ctx context.Context, user *domain.User) error {
	if err := user.IsValid(); err != nil {
		return err
	}

	log := observability.GetLogger()
	log.Info("Creating user in database", "username", user.Username, "email", user.Email)

	if err := r.dbForContext(ctx).Create(user).Error; err != nil {
		log.Error("Database error when creating user", "error", err, "username", user.Username, "email", user.Email)

		// Check for MySQL duplicate entry error (Error 1062)
		errMsg := err.Error()
		if strings.Contains(errMsg, "Duplicate entry") {
			if strings.Contains(errMsg, "cccd") || strings.Contains(errMsg, "unique_user_cccd") {
				return domain.NewConflictError("Số CCCD này đã được sử dụng bởi tài khoản khác")
			}
			if strings.Contains(errMsg, "mobile") || strings.Contains(errMsg, "unique_user_mobile") {
				return domain.NewConflictError("Số điện thoại này đã được sử dụng bởi tài khoản khác")
			}
			if strings.Contains(errMsg, "username") || strings.Contains(errMsg, "users.username") {
				return domain.NewConflictError(fmt.Sprintf("username '%s' already exists", user.Username))
			}
			if strings.Contains(errMsg, "email") || strings.Contains(errMsg, "users.email") {
				var emailStr string
				if user.Email != nil {
					emailStr = *user.Email
				}
				return domain.NewConflictError(fmt.Sprintf("email '%s' already exists", emailStr))
			}
			return domain.NewConflictError("user already exists")
		}
		// Return the actual error message for better debugging
		return domain.NewInternalError(fmt.Sprintf("failed to create user: %v", err), err)
	}

	log.Info("User created successfully", "id", user.ID, "username", user.Username)
	return nil
}

func (r *UserRepository) GetByID(ctx context.Context, id uint) (*domain.User, error) {
	var user domain.User
	if err := r.DB.WithContext(ctx).First(&user, id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, domain.NewNotFoundError("user not found")
		}
		return nil, domain.NewInternalError("failed to get user by ID", err)
	}

	return &user, nil
}

func (r *UserRepository) GetByIDs(ctx context.Context, ids []uint) (map[uint]*domain.User, error) {
	if len(ids) == 0 {
		return make(map[uint]*domain.User), nil
	}

	users, err := common.Chunk(ctx, r.DB.WithContext(ctx), ids, common.DefaultChunkSize,
		func(tx *gorm.DB, batch []uint) ([]*domain.User, error) {
			var batchUsers []*domain.User
			if err := tx.Where("id IN ?", batch).Find(&batchUsers).Error; err != nil {
				return nil, domain.NewInternalError("failed to get users by IDs", err)
			}
			return batchUsers, nil
		})
	if err != nil {
		return nil, err
	}

	// Convert to map for O(1) lookup
	userMap := make(map[uint]*domain.User, len(users))
	for _, user := range users {
		userMap[user.ID] = user
	}

	return userMap, nil
}

func (r *UserRepository) GetByEmail(ctx context.Context, email string) (*domain.User, error) {
	var user domain.User
	if err := r.DB.WithContext(ctx).Where("email = ?", email).First(&user).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, domain.NewNotFoundError("user not found")
		}
		return nil, domain.NewInternalError("failed to get user by email", err)
	}

	return &user, nil
}

func (r *UserRepository) GetByUsername(ctx context.Context, username string) (*domain.User, error) {
	var user domain.User
	if err := r.DB.WithContext(ctx).Where("username = ?", username).First(&user).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, domain.NewNotFoundError("user not found")
		}
		return nil, domain.NewInternalError("failed to get user by username", err)
	}

	return &user, nil
}

func (r *UserRepository) GetByUsernameIncludingDeleted(ctx context.Context, username string) (*domain.User, error) {
	var user domain.User
	if err := r.DB.WithContext(ctx).Unscoped().Where("username = ?", username).First(&user).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, domain.NewNotFoundError("user not found")
		}
		return nil, domain.NewInternalError("failed to get user by username", err)
	}

	return &user, nil
}

// GetUsernamesByPrefix returns all usernames (including soft-deleted) that start with the given prefix.
// Used to find existing username variants in a single query instead of N sequential lookups.
// Must resolve the transaction from ctx: employees auto-created inside one
// import transaction can share a base username, and only the tx connection
// sees the first, still-uncommitted insert.
func (r *UserRepository) GetUsernamesByPrefix(ctx context.Context, prefix string) ([]string, error) {
	var usernames []string
	err := r.dbForContext(ctx).
		Unscoped().
		Model(&domain.User{}).
		Where("username LIKE ?", prefix+"%").
		Pluck("username", &usernames).Error
	if err != nil {
		return nil, domain.NewInternalError("failed to get usernames by prefix", err)
	}
	return usernames, nil
}

func (r *UserRepository) Update(ctx context.Context, user *domain.User) error {
	return r.saveUser(r.DB.WithContext(ctx), user)
}

// UpdateUserAndInvalidateSessions saves the user record AND advances
// tokens_invalid_before in one transaction. A role change must kill every
// existing session atomically with the switch: a partial commit (role changed
// but sessions not killed) would leave the old role's tokens valid until
// expiry. Mirrors UpdatePasswordAndInvalidateSessions.
func (r *UserRepository) UpdateUserAndInvalidateSessions(ctx context.Context, user *domain.User, invalidBefore time.Time) error {
	ops := func(tx *gorm.DB) error {
		if err := r.saveUser(tx, user); err != nil {
			return err
		}
		if err := tx.Model(&domain.User{}).Where("id = ?", user.ID).
			Update("tokens_invalid_before", invalidBefore).Error; err != nil {
			return err
		}
		return nil
	}
	if err := r.ExecuteInTransaction(ctx, ops); err != nil {
		// saveUser maps its failures onto domain errors (conflict/validation);
		// keep those intact so the handler can translate them.
		var de *domain.DomainError
		if errors.As(err, &de) {
			return err
		}
		return domain.NewInternalError("failed to update user and invalidate sessions", err)
	}
	return nil
}

// saveUser persists the full user row and maps duplicate-key failures onto
// domain conflict errors. Shared by Update and UpdateUserAndInvalidateSessions.
func (r *UserRepository) saveUser(db *gorm.DB, user *domain.User) error {
	if err := user.IsValid(); err != nil {
		return err
	}

	if err := db.Save(user).Error; err != nil {
		errMsg := err.Error()
		if errors.Is(err, gorm.ErrDuplicatedKey) || strings.Contains(errMsg, "Duplicate entry") {
			if strings.Contains(errMsg, "cccd") || strings.Contains(errMsg, "unique_user_cccd") {
				return domain.NewConflictError("Số CCCD này đã được sử dụng bởi tài khoản khác")
			}
			if strings.Contains(errMsg, "mobile") || strings.Contains(errMsg, "unique_user_mobile") {
				return domain.NewConflictError("Số điện thoại này đã được sử dụng bởi tài khoản khác")
			}
			if strings.Contains(errMsg, "email") {
				return domain.NewConflictError("Email này đã được sử dụng bởi tài khoản khác")
			}
			if strings.Contains(errMsg, "username") {
				return domain.NewConflictError("Tên đăng nhập này đã tồn tại")
			}
			return domain.NewConflictError("Thông tin đã tồn tại trong hệ thống")
		}
		return domain.NewInternalError("failed to update user", err)
	}

	return nil
}

func (r *UserRepository) UpdateLastLogin(ctx context.Context, userID uint, lastLogin time.Time) error {
	if err := r.DB.WithContext(ctx).
		Model(&domain.User{}).
		Where("id = ?", userID).
		Update("last_login", lastLogin).Error; err != nil {
		return domain.NewInternalError("failed to update last login", err)
	}
	return nil
}

// UpdateTokensInvalidBefore records the instant at which all previously-issued
// JWTs for this user become invalid. AuthService.ValidateToken rejects any token
// whose IssuedAt is older than this timestamp.
func (r *UserRepository) UpdateTokensInvalidBefore(ctx context.Context, userID uint, invalidBefore time.Time) error {
	if err := r.DB.WithContext(ctx).
		Model(&domain.User{}).
		Where("id = ?", userID).
		Update("tokens_invalid_before", invalidBefore).Error; err != nil {
		return domain.NewInternalError("failed to update tokens_invalid_before", err)
	}
	return nil
}

// UpdatePasswordAndInvalidateSessions sets the user's password hash AND
// tokens_invalid_before in a single DB transaction (Red Team C1). Both writes
// commit atomically — a partial commit (password changed but sessions not
// killed) would leave stolen JWTs valid for up to 14 days. The password is
// written via a column-scoped UPDATE (not full-row Save) so concurrent profile
// edits aren't clobbered (Red Team Failure-Mode-F8).
func (r *UserRepository) UpdatePasswordAndInvalidateSessions(ctx context.Context, userID uint, hashedPassword string, invalidBefore time.Time) error {
	ops := func(tx *gorm.DB) error {
		if err := tx.Model(&domain.User{}).Where("id = ?", userID).
			Update("password", hashedPassword).Error; err != nil {
			return err
		}
		if err := tx.Model(&domain.User{}).Where("id = ?", userID).
			Update("tokens_invalid_before", invalidBefore).Error; err != nil {
			return err
		}
		return nil
	}
	if err := r.ExecuteInTransaction(ctx, ops); err != nil {
		return domain.NewInternalError(constants.MsgFailedToUpdateUserPasswordVN, err)
	}
	return nil
}

// userReferenceColumns lists the NOT NULL provenance pointers at the user
// row. They are repointed, never cleared: the columns cannot hold NULL and
// the rows they mark (projects, timesheets, uploads, grants) outlive
// accounts. The original actor stays recorded in audit_logs, which has no
// user foreign key.
var userReferenceColumns = []struct{ table, column string }{
	{"employees", "created_by"},
	{"projects", "created_by"},
	{"project_employees", "created_by"},
	{"payrates", "created_by"},
	{"assets", "uploaded_by"},
	{"timesheets", "created_by"},
	{"timesheet_import_jobs", "uploaded_by"},
	{"transfer_uploads", "uploaded_by"},
	{"billing_reports", "generated_by"},
	{"project_users", "granted_by"},
	{"employee_users", "granted_by"},
}

// Delete hard-deletes the user (PRD D16) after resolving every reference to
// the account, so removal succeeds regardless of the account's history:
//   - NOT NULL provenance pointers are repointed to the acting user (or to
//     another admin when the actor is the account being deleted);
//   - nullable identity pointers (timesheets.approved_by, employees.user_id)
//     are set NULL;
//   - user-scoped rows (blacklisted_tokens, push_subscriptions, project_users
//     memberships) are removed;
//   - employee_users memberships and notifications cascade on the user row.
//
// When no surviving admin can take over the references, the delete is
// refused with a conflict error instead of a database failure.
func (r *UserRepository) Delete(ctx context.Context, id uint) error {
	run := func(tx *gorm.DB) error {
		return r.deleteUserWithReferences(tx, id, auditctx.GetUserIDOrZero(ctx))
	}
	// Join the surrounding transaction when present (e.g. DeleteEmployee holds
	// related locks): a root-DB delete here would self-deadlock on them.
	if txCtx, ok := domain.GetTransactionFromContext(ctx); ok && txCtx.TX != nil {
		return run(txCtx.TX.WithContext(ctx))
	}
	if err := r.DB.WithContext(ctx).Transaction(run); err != nil {
		var domainErr *domain.DomainError
		if errors.As(err, &domainErr) {
			return domainErr
		}
		return domain.NewInternalError("failed to delete user", err)
	}
	return nil
}

func (r *UserRepository) deleteUserWithReferences(tx *gorm.DB, id, actorID uint) error {
	repointID := actorID
	if repointID == 0 || repointID == id {
		repointID = 0
		if err := tx.Raw("SELECT id FROM users WHERE id <> ? AND role = 'admin' ORDER BY id LIMIT 1", id).Scan(&repointID).Error; err != nil {
			return domain.NewInternalError("failed to delete user", err)
		}
	}

	if repointID == 0 {
		for _, ref := range userReferenceColumns {
			var count int64
			if err := tx.Table(ref.table).Where(ref.column+" = ?", id).Count(&count).Error; err != nil {
				return domain.NewInternalError("failed to delete user", err)
			}
			if count > 0 {
				return domain.NewConflictError(constants.MsgUserDeleteBlockedByRecordsVN)
			}
		}
	} else {
		for _, ref := range userReferenceColumns {
			if err := tx.Exec("UPDATE "+ref.table+" SET "+ref.column+" = ? WHERE "+ref.column+" = ?", repointID, id).Error; err != nil {
				return domain.NewInternalError("failed to delete user", err)
			}
		}
	}

	// Nullable identity pointers: keep the rows, forget the account.
	for _, ref := range []struct{ table, column string }{
		{"timesheets", "approved_by"},
		{"employees", "user_id"},
	} {
		if err := tx.Exec("UPDATE "+ref.table+" SET "+ref.column+" = NULL WHERE "+ref.column+" = ?", id).Error; err != nil {
			return domain.NewInternalError("failed to delete user", err)
		}
	}

	// User-scoped rows die with the account.
	for _, table := range []string{"blacklisted_tokens", "push_subscriptions", "project_users"} {
		if err := tx.Exec("DELETE FROM "+table+" WHERE user_id = ?", id).Error; err != nil {
			return domain.NewInternalError("failed to delete user", err)
		}
	}

	result := tx.Delete(&domain.User{}, id)
	if result.Error != nil {
		return domain.NewInternalError("failed to delete user", result.Error)
	}
	if result.RowsAffected == 0 {
		return domain.NewNotFoundError("user not found")
	}

	return nil
}

func (r *UserRepository) Restore(ctx context.Context, id uint) error {
	return r.DB.WithContext(ctx).Unscoped().Model(&domain.User{}).Where("id = ?", id).Update("deleted_at", nil).Error
}

func (r *UserRepository) List(ctx context.Context, limit, offset int) ([]*domain.User, error) {
	var users []*domain.User
	if err := r.DB.WithContext(ctx).Limit(limit).Offset(offset).Find(&users).Error; err != nil {
		return nil, domain.NewInternalError("failed to list users", err)
	}

	return users, nil
}

// ListByRole returns all users with the given role. Callers are internal
// background paths (notification fan-out, disbursement poller) that genuinely
// need every admin/partner — the role-bounded population is tiny (single
// digits), so pagination would add ceremony without benefit. The role index
// (idx_users_role) keeps the query cheap.
func (r *UserRepository) ListByRole(ctx context.Context, role domain.UserRole) ([]*domain.User, error) {
	var users []*domain.User
	if err := r.DB.WithContext(ctx).Where("role = ?", role).Find(&users).Error; err != nil {
		return nil, domain.NewInternalError("failed to list users by role", err)
	}

	return users, nil
}

func (r *UserRepository) Count(ctx context.Context) (int64, error) {
	var count int64
	if err := r.DB.WithContext(ctx).Model(&domain.User{}).Count(&count).Error; err != nil {
		return 0, domain.NewInternalError("failed to count users", err)
	}

	return count, nil
}

func (r *UserRepository) CountByRole(ctx context.Context, role domain.UserRole) (int64, error) {
	var count int64
	if err := r.DB.WithContext(ctx).Model(&domain.User{}).Where("role = ?", role).Count(&count).Error; err != nil {
		return 0, domain.NewInternalError("failed to count users by role", err)
	}

	return count, nil
}

func (r *UserRepository) CountRecentLogins(ctx context.Context, since time.Time) (int64, error) {
	var count int64
	if err := r.DB.WithContext(ctx).Model(&domain.User{}).Where("last_login >= ?", since).Count(&count).Error; err != nil {
		return 0, domain.NewInternalError("failed to count recent logins", err)
	}

	return count, nil
}

func (r *UserRepository) ExistsByUsername(ctx context.Context, username string) (bool, error) {
	var count int64
	if err := r.DB.WithContext(ctx).Model(&domain.User{}).Where("username = ?", username).Count(&count).Error; err != nil {
		return false, domain.NewInternalError("failed to check username existence", err)
	}

	return count > 0, nil
}

func (r *UserRepository) GetByCCCD(ctx context.Context, cccd string) (*domain.User, error) {
	var user domain.User
	if err := r.DB.WithContext(ctx).Where("cccd = ?", cccd).First(&user).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, domain.NewNotFoundError("user not found")
		}
		return nil, domain.NewInternalError("failed to get user by CCCD", err)
	}
	return &user, nil
}

func (r *UserRepository) GetByMobile(ctx context.Context, mobile string) (*domain.User, error) {
	var user domain.User
	if err := r.DB.WithContext(ctx).Where("mobile = ?", mobile).First(&user).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, domain.NewNotFoundError("user not found")
		}
		return nil, domain.NewInternalError("failed to get user by mobile", err)
	}
	return &user, nil
}

// FindUsersWithNullLastLogin returns a single page of users who have never
// logged in (last_login IS NULL). Use CountUsersWithNullLastLogin for the total
// and iterate offset/limit to process the full set without loading every row
// into memory at once. Backed by idx_users_last_login (migration 088).
func (r *UserRepository) FindUsersWithNullLastLogin(ctx context.Context, limit, offset int) ([]*domain.User, error) {
	if limit <= 0 || limit > bulkPageSizeMax {
		limit = bulkPageSizeDefault
	}
	var users []*domain.User
	if err := r.DB.WithContext(ctx).Where("last_login IS NULL").Limit(limit).Offset(offset).Find(&users).Error; err != nil {
		return nil, domain.NewInternalError("failed to find users with null last_login", err)
	}

	return users, nil
}

// CountUsersWithNullLastLogin returns the total number of users who have never
// logged in, for paginating FindUsersWithNullLastLogin.
func (r *UserRepository) CountUsersWithNullLastLogin(ctx context.Context) (int64, error) {
	var count int64
	if err := r.DB.WithContext(ctx).Model(&domain.User{}).Where("last_login IS NULL").Count(&count).Error; err != nil {
		return 0, domain.NewInternalError("failed to count users with null last_login", err)
	}
	return count, nil
}

// Bulk-page sizing for the never-logged-in reset job. Large enough to amortize
// per-page overhead, small enough to bound memory per iteration.
const (
	bulkPageSizeDefault = 500
	bulkPageSizeMax     = 2000
)

// GetCurrentProjectNamesByUserIDs returns each user's current project
// assignment names (active window: started and not yet ended), keyed by user
// id. Users without an active assignment are absent from the map.
func (r *UserRepository) GetCurrentProjectNamesByUserIDs(ctx context.Context, userIDs []uint) (map[uint][]string, error) {
	out := make(map[uint][]string, len(userIDs))
	if len(userIDs) == 0 {
		return out, nil
	}
	type row struct {
		UserID uint
		Name   string
	}
	var rows []row
	now := clock.Now()
	if err := r.DB.WithContext(ctx).Raw(`SELECT DISTINCT e.user_id AS user_id, p.name AS name
			FROM employees e
			JOIN project_employees pe ON pe.employee_id = e.id AND pe.start_date <= ?
			JOIN projects p ON p.id = pe.project_id
			WHERE e.user_id IN ?
			ORDER BY p.name`, now, userIDs).
		Scan(&rows).Error; err != nil {
		return nil, domain.NewInternalError("failed to load current project names", err)
	}
	for _, row := range rows {
		out[row.UserID] = append(out[row.UserID], row.Name)
	}
	return out, nil
}

// userSortableColumns is the exhaustive allowlist of users-table columns the
// list endpoint may order by. Anything else — including computed response
// fields like current_project_names — falls back to created_at.
var userSortableColumns = map[string]bool{
	"id":         true,
	"username":   true,
	"email":      true,
	"fullname":   true,
	"role":       true,
	"mobile":     true,
	"cccd":       true,
	"last_login": true,
	"created_at": true,
	"updated_at": true,
}

func (r *UserRepository) ListWithFilters(ctx context.Context, role *domain.UserRole, search string, ids []uint, lastLoginToday bool, projectID *uint, sortBy string, sortOrder string, limit, offset int) ([]*domain.User, int64, error) {
	var users []*domain.User
	var total int64

	query := r.DB.WithContext(ctx).Model(&domain.User{})

	// Apply IDs filter if provided
	if len(ids) > 0 {
		query = query.Where("id IN ?", ids)
	}

	// Apply role filter if provided
	if role != nil {
		query = query.Where("role = ?", *role)
	}

	// Apply project filter: only users holding a current assignment to the
	// project (an assignment row IS the active assignment).
	if projectID != nil {
		query = query.Where(`EXISTS (
			SELECT 1 FROM employees e
			JOIN project_employees pe ON pe.employee_id = e.id
				AND pe.start_date <= ?
			JOIN projects p ON p.id = pe.project_id
			WHERE e.user_id = users.id AND pe.project_id = ?
		)`, clock.Now(), *projectID)
	}

	// Apply search filter if provided (case-insensitive, partial match, vietnamese normalization)
	if search != "" {
		// Normalize search term for Vietnamese text
		normalizedSearch := "%" + search + "%"
		query = query.Where(
			"LOWER(username) LIKE LOWER(?) OR LOWER(fullname) LIKE LOWER(?) OR LOWER(email) LIKE LOWER(?)",
			normalizedSearch, normalizedSearch, normalizedSearch,
		)
	}

	// Apply last_login_today filter if enabled
	if lastLoginToday {
		query = query.Where("last_login >= ?", timeutil.TodayStart())
	}

	// Count total matching records
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, domain.NewInternalError("failed to count users", err)
	}

	// Apply sorting. The allowlist is the SQL-injection boundary AND the
	// existence boundary: computed response fields such as
	// current_project_names (assembled per page after the query) are not
	// users-table columns and would make ORDER BY fail with Error 1054.
	orderClause := common.SanitizeSortColumnAgainst(sortBy, userSortableColumns, "created_at") + " " + common.SanitizeSortOrder(sortOrder, "DESC")

	// Apply pagination and fetch results
	if err := query.Order(orderClause).Limit(limit).Offset(offset).Find(&users).Error; err != nil {
		return nil, 0, domain.NewInternalError("failed to list users with filters", err)
	}

	return users, total, nil
}
