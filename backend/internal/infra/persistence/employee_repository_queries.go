package persistence

import (
	"context"
	"time"

	"api-server/internal/domain"
	"api-server/internal/infra/persistence/query_builders"
)

func (r *EmployeeRepository) List(ctx context.Context, filters domain.EmployeeFilters) ([]*domain.Employee, error) {
	var employees []*domain.Employee
	query := r.queryBuilder.BuildListQuery(filters)

	err := query.Find(&employees).Error
	return employees, err
}

// ListWithProjects returns employees with their current active project information
func (r *EmployeeRepository) ListWithProjects(ctx context.Context, filters domain.EmployeeFilters) ([]*domain.EmployeeWithProject, error) {
	// Get employees using the query builder
	employeesQuery := r.projectQueryBuilder.BuildListWithProjectsQuery(filters)
	var employees []*domain.Employee
	err := employeesQuery.Find(&employees).Error
	if err != nil {
		return nil, err
	}

	if len(employees) == 0 {
		return []*domain.EmployeeWithProject{}, nil
	}

	// Extract employee IDs for project lookup
	employeeIDs := make([]uint, len(employees))
	for i, emp := range employees {
		employeeIDs[i] = emp.ID
	}

	// Get project assignments
	assignments, err := r.projectQueryBuilder.FetchProjectAssignments(ctx, employeeIDs)
	if err != nil {
		return nil, err
	}

	// Map to EmployeeWithProject
	return r.projectQueryBuilder.MapToEmployeeWithProject(employees, assignments), nil
}

// ListAccessibleIDs returns IDs of all employees accessible to a user via the
// same access rules as ApplyAccessControl (created by them, shared via
// employee_users, or assigned to their projects). Used by the global-pool list
// to annotate rows with is_accessible.
func (r *EmployeeRepository) ListAccessibleIDs(ctx context.Context, userID uint) ([]uint, error) {
	accessFilters := domain.EmployeeFilters{
		AccessibleBy: &userID,
		Limit:        10000,
	}
	// Reuse the exact ApplyAccessControl semantics: same query shape, IDs only.
	var ids []uint
	err := r.queryBuilder.BuildListQuery(accessFilters).
		Select("employees.id").
		Pluck("employees.id", &ids).Error
	if err != nil {
		return nil, err
	}
	return ids, nil
}

// ListWithAllProjects returns employees with all their current active projects
func (r *EmployeeRepository) ListWithAllProjects(ctx context.Context, filters domain.EmployeeFilters) ([]*domain.EmployeeWithProjects, error) {
	// Get employees using the query builder
	employeesQuery := r.projectQueryBuilder.BuildListWithAllProjectsQuery(filters)
	var employees []*domain.Employee
	err := employeesQuery.Find(&employees).Error
	if err != nil {
		return nil, err
	}

	if len(employees) == 0 {
		return []*domain.EmployeeWithProjects{}, nil
	}

	// Extract employee IDs for project lookup
	employeeIDs := make([]uint, len(employees))
	for i, emp := range employees {
		employeeIDs[i] = emp.ID
	}

	// Get project assignments with payment info
	assignments, err := r.projectQueryBuilder.FetchProjectAssignmentsWithPayment(ctx, employeeIDs)
	if err != nil {
		return nil, err
	}

	// Map to EmployeeWithProjects
	return r.projectQueryBuilder.MapToEmployeeWithProjects(employees, assignments), nil
}

// GetDuplicateIdentities lists phone numbers and CCCDs carried by more than one
// employee record.
// Only rows whose value actually collides are returned, and empty strings are
// excluded: many legacy employee rows share a blank mobile, and a blank is never
// a login identifier (identity.EmployeesByMobile skips empty candidates).
func (r *EmployeeRepository) GetDuplicateIdentities(ctx context.Context) ([]*domain.DuplicateIdentityGroup, error) {
	type row struct {
		Field      string
		Value      string
		EmployeeID uint
		UserID     *uint
	}

	collect := func(field string) ([]row, error) {
		var rows []row
		err := r.DB.WithContext(ctx).
			Model(&domain.Employee{}).
			Select(field+" AS value, id AS employee_id, user_id").
			Where("").
			Where(field+" IS NOT NULL AND "+field+" <> ''").
			Where(field+" IN (?)",
				r.DB.Model(&domain.Employee{}).
					Select(field).
					Where("").
					Where(field+" IS NOT NULL AND "+field+" <> ''").
					Group(field).
					Having("COUNT(*) > 1"),
			).
			Order(field + " ASC, id ASC").
			Scan(&rows).Error
		if err != nil {
			return nil, err
		}
		for i := range rows {
			rows[i].Field = field
		}
		return rows, nil
	}

	mobileRows, err := collect("mobile")
	if err != nil {
		return nil, err
	}
	cccdRows, err := collect("cccd")
	if err != nil {
		return nil, err
	}

	groups := make([]*domain.DuplicateIdentityGroup, 0)
	index := make(map[string]*domain.DuplicateIdentityGroup)
	for _, rw := range append(mobileRows, cccdRows...) {
		key := rw.Field + "\x00" + rw.Value
		g, ok := index[key]
		if !ok {
			g = &domain.DuplicateIdentityGroup{
				Field:       rw.Field,
				Value:       rw.Value,
				EmployeeIDs: []uint{},
				UserIDs:     []uint{},
			}
			index[key] = g
			groups = append(groups, g)
		}
		g.EmployeeIDs = append(g.EmployeeIDs, rw.EmployeeID)
		if rw.UserID != nil {
			g.UserIDs = append(g.UserIDs, *rw.UserID)
		} else {
			g.UserIDs = append(g.UserIDs, 0)
		}
		g.Count = len(g.EmployeeIDs)
	}

	return groups, nil
}

// mapEmployeesWithProjects attaches each employee's project assignments in the
// EmployeeWithProjects shape shared by the list and data-quality queries.
func (r *EmployeeRepository) mapEmployeesWithProjects(employees []*domain.Employee, assignments []query_builders.ProjectAssignment) []*domain.EmployeeWithProjects {
	projectsByEmployee := r.projectQueryBuilder.GroupAssignmentsByEmployee(assignments)

	empWithProjects := make([]*domain.EmployeeWithProjects, 0, len(employees))
	for _, emp := range employees {
		empWithAllProjects := &domain.EmployeeWithProjects{
			Employee:        *emp,
			CurrentProjects: []domain.CurrentProject{},
		}

		// Add all projects for this employee
		for _, assignment := range projectsByEmployee[emp.ID] {
			empWithAllProjects.CurrentProjects = append(empWithAllProjects.CurrentProjects, domain.CurrentProject{
				ProjectID:  assignment.ProjectID,
				Name:       assignment.ProjectName,
				Code:       assignment.ProjectCode,
				ClientName: assignment.ProjectClientName,
				Position:   assignment.Position,
				StartDate:  assignment.StartDate,
			})
		}

		empWithProjects = append(empWithProjects, empWithAllProjects)
	}

	return empWithProjects
}

// GetEmployeesWithMissingMobile returns active employees with no mobile number
// on file, with their project assignments — the data behind the partner
// dashboard "thiếu số điện thoại" nudge. Scoping rides on filters.AccessibleBy.
func (r *EmployeeRepository) GetEmployeesWithMissingMobile(ctx context.Context, filters domain.EmployeeFilters) ([]*domain.EmployeeWithProjects, error) {
	var employees []*domain.Employee
	if err := r.projectQueryBuilder.BuildMissingMobileQuery(filters).Find(&employees).Error; err != nil {
		return nil, err
	}

	if len(employees) == 0 {
		return []*domain.EmployeeWithProjects{}, nil
	}

	employeeIDs := make([]uint, len(employees))
	for i, emp := range employees {
		employeeIDs[i] = emp.ID
	}

	assignments, err := r.projectQueryBuilder.FetchProjectAssignments(ctx, employeeIDs)
	if err != nil {
		return nil, err
	}

	return r.mapEmployeesWithProjects(employees, assignments), nil
}

// CountEmployeesWithMissingMobile counts employees with no mobile number on file.
func (r *EmployeeRepository) CountEmployeesWithMissingMobile(ctx context.Context, filters domain.EmployeeFilters) (int64, error) {
	var count int64
	err := r.projectQueryBuilder.BuildMissingMobileCountQuery(filters).Count(&count).Error
	return count, err
}

// Count returns the number of employees matching the same WHERE the
// project-scoped list (ListWithAllProjects) applies — including the
// accessibility scope that excludes employees the user hid from their own
// view (employee_view_hidden). One query serves every role.
func (r *EmployeeRepository) Count(ctx context.Context, filters domain.EmployeeFilters) (int64, error) {
	var count int64
	err := r.projectQueryBuilder.BuildCountAllProjectsQuery(filters).Count(&count).Error
	return count, err
}

func (r *EmployeeRepository) GetByProject(ctx context.Context, projectID uint) ([]*domain.Employee, error) {
	return r.GetByProjectWithCreatorFilter(ctx, projectID, nil)
}

func (r *EmployeeRepository) GetByProjectWithCreatorFilter(ctx context.Context, projectID uint, createdBy *uint) ([]*domain.Employee, error) {
	var employees []*domain.Employee
	query := r.projectQueryBuilder.BuildGetByProjectQuery(projectID, createdBy)
	err := query.Find(&employees).Error
	return employees, err
}

// GetActiveEmployees returns all active employees with their creator preloaded.
//
// NOTE (ck:debug 2026-07-04): this method currently has NO callers (verified
// via grep — the project-employee and dashboard paths use distinct methods:
// GetActiveEmployeesForProjectWithCreatorFilter, GetActiveEmployeesBySchedule).
// The original audit flagged it as an unbounded query; since it is dead code,
// the correct fix is deletion rather than pagination. It is retained here only
// pending confirmation; remove if no caller surfaces.
func (r *EmployeeRepository) GetActiveEmployees(ctx context.Context) ([]*domain.Employee, error) {
	var employees []*domain.Employee
	err := r.DB.WithContext(ctx).
		Preload("Creator").
		Find(&employees).Error

	return employees, err
}

func (r *EmployeeRepository) GetByCreator(ctx context.Context, creatorID uint) ([]*domain.Employee, error) {
	var employees []*domain.Employee
	query := r.queryBuilder.BuildGetByCreatorQuery(creatorID)
	err := query.Find(&employees).Error
	return employees, err
}

func (r *EmployeeRepository) GetUnassignedEmployeesAtDate(ctx context.Context, atDate time.Time, filters domain.EmployeeFilters) ([]*domain.Employee, error) {
	var employees []*domain.Employee
	query := r.queryBuilder.BuildUnassignedAtDateQuery(atDate, filters)

	err := query.Find(&employees).Error
	return employees, err
}

// SearchEmployees searches for employees by fullname, email, CCCD, or mobile
func (r *EmployeeRepository) SearchEmployees(ctx context.Context, search string, limit int) ([]*domain.EmployeeWithProject, error) {
	var empWithProjects []*domain.EmployeeWithProject

	query := r.queryBuilder.BuildSearchQuery(search, limit)

	// GORM maps columns by name: employees.* fills the embedded Employee, the
	// aliased project columns fill the project fields.
	if err := query.Scan(&empWithProjects).Error; err != nil {
		return nil, err
	}

	return empWithProjects, nil
}
