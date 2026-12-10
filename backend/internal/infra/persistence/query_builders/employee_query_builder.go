package query_builders

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"api-server/internal/domain"
	"api-server/internal/infra/persistence/common"
	"api-server/internal/pkg/utils"

	"gorm.io/gorm"
)

// EmployeeQueryBuilder handles complex query building for employee operations
type EmployeeQueryBuilder struct {
	*common.BaseQueryBuilder
}

// NewEmployeeQueryBuilder creates a new employee query builder
func NewEmployeeQueryBuilder(db *gorm.DB) *EmployeeQueryBuilder {
	preloads := []string{"Creator", "User"}
	return &EmployeeQueryBuilder{
		BaseQueryBuilder: common.NewBaseQueryBuilder(db, "created_at", "DESC", preloads),
	}
}

// BuildListQuery builds a query for listing employees with filters
func (b *EmployeeQueryBuilder) BuildListQuery(filters domain.EmployeeFilters) *gorm.DB {
	query := b.BuildBaseQuery(&domain.Employee{})
	query = b.ApplyDefaultPreloads(query)

	query = b.ApplyFilters(query, filters)

	// Apply sorting and pagination using BaseQueryBuilder
	query = b.ApplyListOptions(query, filters.SortBy, filters.SortOrder, filters.Limit, filters.Offset)

	return query
}

// BuildGetByIDQuery builds a query for getting an employee by ID
func (b *EmployeeQueryBuilder) BuildGetByIDQuery(id uint) *gorm.DB {
	return b.DB.Model(&domain.Employee{}).
		Preload("Creator").
		Preload("User").
		Preload("Bank").
		Where("id = ?", id)
}

// BuildGetByIDForUpdateQuery builds a query for getting an employee by ID with lock
func (b *EmployeeQueryBuilder) BuildGetByIDForUpdateQuery(id uint) *gorm.DB {
	return b.DB.Model(&domain.Employee{}).
		Where("id = ?", id)
}

// BuildGetByFieldQuery builds a query for getting an employee by a specific field
func (b *EmployeeQueryBuilder) BuildGetByFieldQuery(fieldName string, value interface{}) *gorm.DB {
	return b.DB.Model(&domain.Employee{}).
		Preload("Creator").
		Preload("User").
		Where(fieldName+" = ?", value)
}

// BuildGetByFieldWithoutUserQuery builds a query for getting an employee by a specific field without preloading User
func (b *EmployeeQueryBuilder) BuildGetByFieldWithoutUserQuery(fieldName string, value interface{}) *gorm.DB {
	return b.DB.Model(&domain.Employee{}).
		Preload("Creator").
		Where(fieldName+" = ?", value)
}

// BuildExistsQuery builds a query to check if an employee exists by a specific field
func (b *EmployeeQueryBuilder) BuildExistsQuery(fieldName string, value interface{}) *gorm.DB {
	return b.DB.Model(&domain.Employee{}).
		Where(fieldName+" = ?", value)
}

// BuildSearchQuery builds a query for searching employees
func (b *EmployeeQueryBuilder) BuildSearchQuery(search string, limit int) *gorm.DB {
	query := b.DB.Model(&domain.Employee{}).
		Select(`employees.*,
			projects.id as project_id,
			projects.name as project_name,
			projects.code as project_code,
			projects.client_name as project_client_name,
			pe.position as position`).
		Joins(`LEFT JOIN project_employees pe ON employees.id = pe.employee_id
		   AND pe.start_date <= CURDATE()`).
		Joins("LEFT JOIN projects ON pe.project_id = projects.id")

	// Apply search filter using normalized column
	normalizedSearch := utils.NormalizeVietnameseForSearch(search)
	query = query.Where("employees.search_normalized LIKE ?", normalizedSearch)

	// Apply limit - default to 100 for max search results
	if limit > 0 && limit <= 100 {
		query = query.Limit(limit)
	} else {
		query = query.Limit(100)
	}

	// Order by fullname for consistent results
	query = query.Order("employees.fullname ASC")

	return query
}

// ApplyFilters applies employee filters to a query
func (b *EmployeeQueryBuilder) ApplyFilters(query *gorm.DB, filters domain.EmployeeFilters) *gorm.DB {
	// Use common FilterBuilder for date range filter
	query = b.GetFilterBuilder().ApplyDateRange(query, &filters)

	// Apply creator filter only if not using AccessibleBy filter
	if filters.CreatedBy != nil && filters.AccessibleBy == nil {
		query = b.GetFilterBuilder().ApplyCreator(query, &filters)
	}

	// Filter for accessible employees (owned, shared, or assigned to projects)
	if filters.AccessibleBy != nil && !filters.SkipAccessibilityFilter {
		query = b.ApplyAccessControl(query, filters)
	}

	// Filter by project (requires join) - employee-specific logic
	if filters.ProjectID != nil {
		subQuery := b.DB.Model(&domain.ProjectEmployee{}).
			Select("employee_id").
			Where("project_id = ?", *filters.ProjectID)
		query = query.Where("employees.id IN (?)", subQuery)
	}

	// Filter by status (working or unassigned) - employee-specific logic, last_date aware.
	// last_date is the assignment's last working day (schema: NULL means
	// currently active); an assignment whose last_date has passed no longer
	// counts as working.
	switch filters.Status {
	case "working":
		// Employees currently assigned to at least one project
		query = query.Where(`EXISTS (
			SELECT 1 FROM project_employees pe
			WHERE pe.employee_id = employees.id
			AND pe.start_date <= NOW()
			AND (pe.last_date IS NULL OR pe.last_date >= CURDATE())
		)`)
	case "unassigned":
		// Employees NOT assigned to any project
		query = query.Where(`NOT EXISTS (
			SELECT 1 FROM project_employees pe
			WHERE pe.employee_id = employees.id
			AND pe.start_date <= NOW()
			AND (pe.last_date IS NULL OR pe.last_date >= CURDATE())
		)`)
	}

	// Search functionality with Vietnamese normalization using virtual column - employee-specific
	if filters.Search != "" {
		normalizedSearch := utils.NormalizeVietnameseForSearch(filters.Search)
		query = query.Where("employees.search_normalized LIKE ?", normalizedSearch)
	}

	return query
}

// ApplyAccessControl applies user-based access control to a query
// This handles owned, shared, and project-assigned employees
func (b *EmployeeQueryBuilder) ApplyAccessControl(query *gorm.DB, filters domain.EmployeeFilters) *gorm.DB {
	if filters.AccessibleBy == nil {
		return query
	}

	userID := *filters.AccessibleBy

	ids, err := resolveAccessibleEmployeeIDs(b.DB, userID)
	if err != nil {
		// Resolution failed: fall back to the row-local predicate (no shared-ID
		// prequery) so the request still returns correctly scoped rows.
		slog.Warn("employee_access_resolution_failed", "error", err, "user_id", userID)
		return query.Where(
			"(employees.created_by = ? OR EXISTS (SELECT 1 FROM project_employees pe WHERE pe.employee_id = employees.id AND pe.created_by = ?) OR EXISTS (SELECT 1 FROM project_employees pe2 INNER JOIN project_users pu ON pe2.project_id = pu.project_id WHERE pe2.employee_id = employees.id AND pu.user_id = ? AND pe2.start_date <= NOW())) AND employees.id NOT IN (SELECT employee_id FROM employee_view_hidden WHERE user_id = ?)",
			userID, userID, userID, userID,
		)
	}

	if len(ids) == 0 {
		return query.Where("1 = 0")
	}

	return query.Where("employees.id IN (?)", ids)
}

// AccessibleEmployeeIDsUnion returns the raw 4-branch UNION subquery of
// employee IDs visible to the user BEFORE the employee_view_hidden exclusion:
// employees they created, employees shared via employee_users, employees with
// a project_employees row they created, and employees assigned to a project
// the user holds a project_users grant on (the started-assignment window
// applies only to this last branch). Single source of the visibility
// predicate: resolveAccessibleEmployeeIDs wraps it with the per-user
// view-hidden exclusion for employee listings, and the project repository
// embeds it for view-composition filters (projects whose teams contribute
// rows to the user's employee view).
func AccessibleEmployeeIDsUnion(db *gorm.DB, userID uint) *gorm.DB {
	return db.Raw(`
		SELECT id FROM (
			SELECT id FROM employees WHERE created_by = ?
			UNION
			SELECT employee_id FROM employee_users WHERE user_id = ?
			UNION
			SELECT employee_id FROM project_employees WHERE created_by = ?
			UNION
			SELECT pe2.employee_id
			FROM project_employees pe2
			INNER JOIN project_users pu ON pe2.project_id = pu.project_id
			WHERE pu.user_id = ?
			  AND pe2.start_date <= NOW()
		) avail
	`, userID, userID, userID, userID)
}

// resolveAccessibleEmployeeIDs returns the IDs of all employees visible to the
// user: employees they created, employees shared via employee_users, employees
// with a project_employees row they created, and employees assigned to a
// project the user holds a project_users grant on (the active-date window
// applies only to this last branch — matching the historical EXISTS branches
// exactly). One UNION of keyed lookups replaces the per-row OR-of-EXISTS
// predicate MySQL previously evaluated for every employee row. Employees the
// user removed from their own "Nhân viên của tôi" view (employee_view_hidden)
// are excluded — a per-user view filter, never an access change. Shared by
// EmployeeQueryBuilder and EmployeeProjectQueryBuilder.
func resolveAccessibleEmployeeIDs(db *gorm.DB, userID uint) ([]uint, error) {
	var ids []uint
	err := db.Raw(`
		SELECT id FROM (?) avail
		WHERE avail.id NOT IN (
			SELECT employee_id FROM employee_view_hidden WHERE user_id = ?
		)
	`, AccessibleEmployeeIDsUnion(db, userID), userID).Scan(&ids).Error
	return ids, err
}

// BuildGetByIDsQuery builds a query for getting employees by IDs with batching
func (b *EmployeeQueryBuilder) BuildGetByIDsQuery(ctx context.Context, ids []int64) *gorm.DB {
	query := b.DB.Model(&domain.Employee{}).
		Preload("Creator").
		Preload("User").
		Preload("Bank")

	if len(ids) == 0 {
		return query.Where("1 = 0") // Return no results
	}

	const batchSize = 1000 // Safe batch size to stay under MySQL's 32KB query limit

	// For large ID lists, this method returns a query covering ONLY the first
	// batchSize IDs — silent truncation. The sole production caller
	// (EmployeeRepository.GetByIDs) pre-chunks to batchSize so it never hits
	// this branch. Per red-team F8 we intentionally do NOT change the return
	// signature to (*gorm.DB, error) — that would break the existing caller.
	// Instead, emit a warning so ops can detect any future direct caller that
	// overflows. The correct fix for such a caller is to use common.Chunk.
	if len(ids) > batchSize {
		slog.Warn("employee_query_builder_truncated_ids",
			"requested", len(ids), "cap", batchSize,
			"note", "caller must pre-chunk via common.Chunk; returning first batch only")
		return query.Where("id IN ?", ids[:batchSize])
	}

	return query.Where("id IN ?", ids)
}

// BuildUnassignedAtDateQuery builds a query for getting unassigned employees at a specific date
func (b *EmployeeQueryBuilder) BuildUnassignedAtDateQuery(atDate time.Time, filters domain.EmployeeFilters) *gorm.DB {
	query := b.DB.Model(&domain.Employee{}).
		Preload("Creator")

	// Apply search filter if provided
	if filters.Search != "" {
		normalizedSearch := utils.NormalizeVietnameseForSearch(filters.Search)
		query = query.Where("employees.search_normalized LIKE ?", normalizedSearch)
	}

	// Find employees NOT assigned to any active project at the given date
	query = query.Where(`NOT EXISTS (
		SELECT 1 FROM project_employees pe
		WHERE pe.employee_id = employees.id
		AND pe.start_date <= ?
	)`, atDate)

	// Apply sorting
	sortBy := "created_at"
	if filters.SortBy != "" {
		sortBy = filters.SortBy
	}

	sortOrder := "DESC"
	if filters.SortOrder != "" {
		sortOrder = filters.SortOrder
	}

	query = query.Order(fmt.Sprintf("%s %s", common.SanitizeSortColumn(sortBy, "created_at"), common.SanitizeSortOrder(sortOrder, "DESC")))

	// Apply pagination
	if filters.Limit > 0 {
		query = query.Limit(filters.Limit)
	}
	if filters.Offset > 0 {
		query = query.Offset(filters.Offset)
	}

	return query
}

// BuildGetActiveCountAtDateQuery builds a query for counting active employees at a specific date
func (b *EmployeeQueryBuilder) BuildGetActiveCountAtDateQuery(date time.Time) *gorm.DB {
	return b.DB.Model(&domain.Employee{}).
		Where("created_at <= ?", date)
}

// BuildGetActiveCountAtDateForCreatorQuery builds a query for counting active employees for a creator at a specific date
func (b *EmployeeQueryBuilder) BuildGetActiveCountAtDateForCreatorQuery(date time.Time, createdBy uint) *gorm.DB {
	return b.DB.Model(&domain.Employee{}).
		Where("created_at <= ? AND created_by = ?", date, createdBy)
}

// BuildGetByCreatorQuery builds a query for getting employees by creator
func (b *EmployeeQueryBuilder) BuildGetByCreatorQuery(creatorID uint) *gorm.DB {
	return b.DB.Model(&domain.Employee{}).
		Preload("Creator").
		Where("created_by = ?", creatorID)
}

// BuildGetDuplicateCCCDsQuery builds a query for getting duplicate CCCDs
func (b *EmployeeQueryBuilder) BuildGetDuplicateCCCDsQuery() *gorm.DB {
	return b.DB.Model(&domain.Employee{}).
		Select("cccd").
		Group("cccd").
		Having("COUNT(*) > 1")
}
