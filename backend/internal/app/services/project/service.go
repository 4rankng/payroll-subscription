package project

import (
	"api-server/internal/pkg/clock"
	"context"
	"fmt"
	"log/slog"
	"strings"

	"api-server/internal/constants"
	"api-server/internal/domain"
	auditctx "api-server/internal/pkg/context"
)

type ProjectService struct {
	ProjectRepo         domain.ProjectRepository
	EmployeeRepo        domain.EmployeeRepository
	ProjectEmployeeRepo domain.ProjectEmployeeRepository
	TimesheetRepo       domain.TimesheetRepository
	events              domain.EventBus
	cache               domain.CacheServiceUseCase
	logger              *slog.Logger
}

func NewProjectService(projectRepo domain.ProjectRepository, employeeRepo domain.EmployeeRepository, projectEmployeeRepo domain.ProjectEmployeeRepository, timesheetRepo domain.TimesheetRepository, events domain.EventBus, cache domain.CacheServiceUseCase, logger *slog.Logger) *ProjectService {
	return &ProjectService{
		ProjectRepo:         projectRepo,
		EmployeeRepo:        employeeRepo,
		ProjectEmployeeRepo: projectEmployeeRepo,
		TimesheetRepo:       timesheetRepo,
		events:              events,
		cache:               cache,
		logger:              logger,
	}
}

func (s *ProjectService) CreateProject(ctx context.Context, project *domain.Project, createdBy uint) (*domain.Project, error) {
	s.logger.Info("Creating project", "name", project.Name, "client", project.ClientName, "created_by", createdBy)

	// Auto-generate code if not provided
	if project.Code == "" {
		project.Code = s.generateProjectCode(project.ClientName)
		s.logger.Info("Auto-generated project code", "code", project.Code)
	}

	// Check if project code already exists
	if existingProject, err := s.ProjectRepo.GetByCode(ctx, project.Code); err == nil {
		s.logger.Error("Project with this code already exists", "code", project.Code, "existing_project_id", existingProject.ID)
		return nil, domain.NewConflictError(fmt.Sprintf("project with code '%s' already exists", project.Code))
	}

	// Validate project before creation
	if err := project.IsValid(); err != nil {
		s.logger.Error("Project validation failed", "error", err, "project", project.Name)
		return nil, err
	}

	if err := s.ProjectRepo.Create(ctx, project); err != nil {
		s.logger.Error("Failed to create project in database", "error", err, "project", project.Name, "created_by", createdBy)
		// Check if it's a database constraint violation (additional safety net)
		if strings.Contains(err.Error(), "UNIQUE") || strings.Contains(err.Error(), "duplicate") {
			return nil, domain.NewConflictError(fmt.Sprintf("project with code '%s' already exists", project.Code))
		}
		return nil, domain.NewInternalError(constants.MsgFailedToCreateProjectVN, err)
	}

	s.logger.Info("Project created successfully", "id", project.ID, "name", project.Name, "code", project.Code)

	// Publish domain event
	actorFullName := auditctx.GetFullName(ctx)
	if actorFullName == "" {
		actorFullName = "Unknown"
	}
	event := domain.NewProjectCreatedEvent(ctx, project, auditctx.GetUserIDOrZero(ctx), actorFullName)
	if err := s.events.Publish(ctx, event); err != nil {
		s.logger.Warn("Failed to publish ProjectCreatedEvent", "project_id", project.ID, "error", err)
	}

	s.invalidateProjectListCaches(ctx)

	return project, nil
}

// invalidateProjectListCaches drops the list/count/partner-summary snapshots.
// They key on filters or user, but their content changes on every create,
// update and delete — without the drop a partner reads a stale roster until
// the microcache TTL expires.
func (s *ProjectService) invalidateProjectListCaches(ctx context.Context) {
	if s.cache == nil {
		return
	}
	for _, key := range []string{"projects:list", "projects:count"} {
		_ = s.cache.Delete(ctx, key)
	}
	if err := s.cache.DeletePattern(ctx, "projects:partner_summary*"); err != nil {
		s.logger.Warn("failed to invalidate partner summary cache", "error", err)
	}
}

func (s *ProjectService) GetProject(ctx context.Context, id uint) (*domain.Project, error) {
	return s.ProjectRepo.GetByID(ctx, id)
}

func (s *ProjectService) GetProjectWithEmployeeCount(ctx context.Context, id uint) (*domain.ProjectWithEmployeeCount, error) {
	return s.ProjectRepo.GetByIDWithEmployeeCount(ctx, id)
}

func (s *ProjectService) UpdateProject(ctx context.Context, project *domain.Project, updatedBy uint) error {
	// Get the original project for the domain event's diff
	originalProject, err := s.ProjectRepo.GetByID(ctx, project.ID)
	if err != nil {
		return fmt.Errorf("failed to get original project: %w", err)
	}

	// Check if payment schedule is being changed
	// Currently no IsWeekly or IsMonthly fields exist, so we skip this check
	// When those fields are added back in the future, this check should be re-enabled

	if err := s.ProjectRepo.Update(ctx, project); err != nil {
		return fmt.Errorf("failed to update project: %w", err)
	}

	// Publish domain event
	actorFullName := auditctx.GetFullName(ctx)
	if actorFullName == "" {
		actorFullName = "Unknown"
	}
	event := domain.NewProjectUpdatedEvent(ctx, project, auditctx.GetUserIDOrZero(ctx), actorFullName, originalProject)
	if err := s.events.Publish(ctx, event); err != nil {
		s.logger.Warn("Failed to publish ProjectUpdatedEvent", "project_id", project.ID, "error", err)
	}

	s.invalidateProjectListCaches(ctx)

	return nil
}

func (s *ProjectService) DeleteProject(ctx context.Context, id uint, deletedBy uint) error {
	project, err := s.ProjectRepo.GetByID(ctx, id)
	if err != nil {
		return err
	}

	// Check if project has approved timesheets - if so, prevent deletion
	if err := s.validateProjectCanBeDeleted(ctx, id); err != nil {
		s.logger.Warn("Project deletion blocked due to validation failure",
			"project_id", id, "project_name", project.Name, "error", err)
		return err
	}

	s.logger.Info("Starting project deletion with cascade cleanup",
		"project_id", id, "project_name", project.Name, "deleted_by", deletedBy)

	// Perform cascade deletion of related entities
	if err := s.cascadeDeleteProjectRelations(ctx, id); err != nil {
		s.logger.Error("Failed to cascade delete project relations",
			"project_id", id, "error", err)
		return fmt.Errorf("failed to delete related project data: %w", err)
	}

	// Delete the project itself
	if err := s.ProjectRepo.Delete(ctx, id); err != nil {
		return fmt.Errorf("failed to delete project: %w", err)
	}

	s.logger.Info("Project successfully deleted", "project_id", id, "project_name", project.Name)

	// Publish domain event
	actorFullName := auditctx.GetFullName(ctx)
	if actorFullName == "" {
		actorFullName = "Unknown"
	}
	event := domain.NewProjectDeletedEvent(ctx, project.ID, project.Name, project.Code, deletedBy, actorFullName)
	if err := s.events.Publish(ctx, event); err != nil {
		s.logger.Warn("Failed to publish ProjectDeletedEvent", "project_id", id, "error", err)
	}

	s.invalidateProjectListCaches(ctx)

	return nil
}

func (s *ProjectService) ListProjectsWithEmployeeCount(ctx context.Context, filters domain.ProjectFilters) ([]*domain.ProjectWithEmployeeCount, error) {
	// Apply a short-lived microcache for high-traffic project list endpoints.
	if filters.Limit > 0 {
		cacheKey := s.generateProjectListCacheKey(filters)

		var cached []*domain.ProjectWithEmployeeCount
		if err := s.cache.Get(ctx, cacheKey, &cached); err == nil && len(cached) > 0 {
			return cached, nil
		}

		result, err := s.ProjectRepo.ListWithEmployeeCount(ctx, filters)
		if err != nil {
			return nil, err
		}

		if len(result) > 0 {
			_ = s.cache.Set(ctx, cacheKey, result, constants.ProjectListCacheTTL)
		}

		return result, nil
	}

	// Use the repository's ListWithEmployeeCount method which handles the two-query approach correctly
	return s.ProjectRepo.ListWithEmployeeCount(ctx, filters)
}

func (s *ProjectService) CountProjects(ctx context.Context, filters domain.ProjectFilters) (int64, error) {
	// Mirror the list microcache: counts are recomputed from the same accessible
	// set as the list and change at the same cadence, so a short TTL dedupes the
	// partner fan-out (multiple components calling /projects within the same
	// page burst) without going stale on permission changes.
	//
	// The count key deliberately ignores Limit/Offset — two list queries that
	// differ only in pagination share the same total count, so a single cache
	// entry serves both.
	if filters.Limit > 0 {
		cacheKey := s.generateProjectCountCacheKey(filters)

		var cached int64
		if err := s.cache.Get(ctx, cacheKey, &cached); err == nil {
			return cached, nil
		}

		count, err := s.ProjectRepo.Count(ctx, filters)
		if err != nil {
			return 0, err
		}

		_ = s.cache.Set(ctx, cacheKey, count, constants.ProjectListCacheTTL)
		return count, nil
	}

	return s.ProjectRepo.Count(ctx, filters)
}

// generateProjectCountCacheKey mirrors generateProjectListCacheKey but omits
// Limit/Offset, since the total count is invariant under pagination.
func (s *ProjectService) generateProjectCountCacheKey(filters domain.ProjectFilters) string {
	key := "projects:count"

	if filters.CreatedBy != nil {
		key = fmt.Sprintf("%s:created_by:%d", key, *filters.CreatedBy)
	}
	if filters.AccessibleBy != nil {
		key = fmt.Sprintf("%s:accessible_by:%d", key, *filters.AccessibleBy)
	}
	if filters.InUserViewOf != nil {
		key = fmt.Sprintf("%s:in_user_view:%d", key, *filters.InUserViewOf)
	}
	if filters.Search != "" {
		key = fmt.Sprintf("%s:search:%s", key, strings.ToLower(strings.TrimSpace(filters.Search)))
	}
	if filters.FromDate != nil {
		key = fmt.Sprintf("%s:from:%s", key, filters.FromDate.Format("2006-01-02"))
	}
	if filters.ToDate != nil {
		key = fmt.Sprintf("%s:to:%s", key, filters.ToDate.Format("2006-01-02"))
	}

	return key
}

func (s *ProjectService) GetProjectSummary(ctx context.Context) (*domain.ProjectSummary, error) {
	// Try to get from cache
	cacheKey := s.cache.GenerateDashboardCacheKey("project_summary")
	var summary domain.ProjectSummary
	err := s.cache.Get(ctx, cacheKey, &summary)
	if err == nil {
		// Cache hit
		return &summary, nil
	}

	// Cache miss - fetch from database
	result, err := s.ProjectRepo.GetSummary(ctx)
	if err != nil {
		return nil, err
	}

	// Cache the result with appropriate TTL
	_ = s.cache.Set(ctx, cacheKey, result, constants.ProjectListCacheTTL)

	return result, nil
}

// ListProjectIDsInUserView returns the IDs of projects whose teams contribute
// at least one employee visible in the user's employee view (PAYSUB-155) —
// the set the handler stamps is_claimed from, per user, after the list cache.
func (s *ProjectService) ListProjectIDsInUserView(ctx context.Context, userID uint) ([]uint, error) {
	return s.ProjectRepo.ListInUserViewIDs(ctx, userID)
}

// ListCanOpenProjectIDs returns the IDs of projects the user could open —
// the set form of CanUserAccessProject (PAYSUB-155 can_open stamping).
func (s *ProjectService) ListCanOpenProjectIDs(ctx context.Context, userID uint) ([]uint, error) {
	return s.ProjectRepo.ListCanOpenIDs(ctx, userID)
}

// GetPartnerProjectSummary returns project statistics for partner users over
// the same "accessible" set as the partner project list (AccessibleBy: owned
// + shared + assignment paths) — NOT CreatedBy. A partner whose projects were
// granted via project_users sees them in the list, so the summary must count
// them too; filtering by creator showed "Tổng dự án 0" above a non-empty
// list. userID == 0 (global callers) counts the whole table. scope == "mine"
// (PAYSUB-155, quanly-only) counts the user's employee-view composition set
// instead, so the strip above the /projects list matches the active tab.
func (s *ProjectService) GetPartnerProjectSummary(ctx context.Context, userID uint, scope string) (*domain.PartnerProjectSummary, error) {
	// scope=global (PAYSUB-155 "Tất cả" tab) and the userID==0 global callers
	// count the same whole-table set — share their cache entry.
	var cacheKey string
	filters := domain.ProjectFilters{}
	switch {
	case scope == "global":
		cacheKey = "projects:partner_summary:0"
	case scope == "mine" && userID > 0:
		cacheKey = fmt.Sprintf("projects:partner_summary:%d:mine", userID)
		filters.InUserViewOf = &userID
	case userID > 0:
		cacheKey = fmt.Sprintf("projects:partner_summary:%d", userID)
		filters.AccessibleBy = &userID
	default:
		cacheKey = "projects:partner_summary:0"
	}
	var summary domain.PartnerProjectSummary
	if err := s.cache.Get(ctx, cacheKey, &summary); err == nil {
		return &summary, nil
	}

	total, err := s.ProjectRepo.Count(ctx, filters)
	if err != nil {
		return nil, err
	}

	// Assignment slots across the set: an employee in two projects counts
	// once per project, mirroring the per-card nhân sự figures.
	projects, err := s.ProjectRepo.ListWithEmployeeCount(ctx, filters)
	if err != nil {
		return nil, err
	}
	totalEmployees := 0
	for _, p := range projects {
		totalEmployees += p.EmployeeCount
	}

	summary = domain.PartnerProjectSummary{
		TotalProjects:  int(total),
		TotalEmployees: totalEmployees,
	}

	_ = s.cache.Set(ctx, cacheKey, &summary, constants.ProjectListCacheTTL)
	return &summary, nil
}

// generateProjectListCacheKey builds a deterministic cache key for project list queries.
func (s *ProjectService) generateProjectListCacheKey(filters domain.ProjectFilters) string {
	key := "projects:list"

	if filters.CreatedBy != nil {
		key = fmt.Sprintf("%s:created_by:%d", key, *filters.CreatedBy)
	}
	if filters.AccessibleBy != nil {
		key = fmt.Sprintf("%s:accessible_by:%d", key, *filters.AccessibleBy)
	}
	if filters.InUserViewOf != nil {
		key = fmt.Sprintf("%s:in_user_view:%d", key, *filters.InUserViewOf)
	}
	if filters.Search != "" {
		key = fmt.Sprintf("%s:search:%s", key, strings.ToLower(strings.TrimSpace(filters.Search)))
	}
	if filters.FromDate != nil {
		key = fmt.Sprintf("%s:from:%s", key, filters.FromDate.Format("2006-01-02"))
	}
	if filters.ToDate != nil {
		key = fmt.Sprintf("%s:to:%s", key, filters.ToDate.Format("2006-01-02"))
	}
	if filters.Limit > 0 {
		key = fmt.Sprintf("%s:limit:%d", key, filters.Limit)
	}
	if filters.Offset > 0 {
		key = fmt.Sprintf("%s:offset:%d", key, filters.Offset)
	}
	if filters.SortBy != "" {
		key = fmt.Sprintf("%s:sort_by:%s", key, filters.SortBy)
	}
	if filters.SortOrder != "" {
		key = fmt.Sprintf("%s:sort_order:%s", key, filters.SortOrder)
	}

	return key
}

// generateProjectCode creates a project code from client name initials + sequential number
// Example: "Acme Corporation" -> "AC001", "AC002", etc.
func (s *ProjectService) generateProjectCode(clientName string) string {
	// Extract initials from client name
	initials := s.extractInitials(clientName)

	// Find the next available number for this client
	// Start from 001 and increment until we find an unused code
	for i := 1; i <= 999; i++ {
		code := fmt.Sprintf("%s%03d", initials, i)

		// Check if this code already exists
		// Note: In a production system, you might want to do this in a transaction
		// or use a database sequence to avoid race conditions
		if !s.codeExists(code) {
			return code
		}
	}

	// Fallback to timestamp-based code if we exhaust 999 possibilities
	timestamp := clock.Now().Unix()
	return fmt.Sprintf("%s%d", initials, timestamp%10000)
}

// extractInitials extracts initials from a client name
// Example: "Acme Corporation Ltd" -> "ACL"
func (s *ProjectService) extractInitials(clientName string) string {
	if clientName == "" {
		return "XX"
	}

	words := strings.Fields(strings.TrimSpace(clientName))
	if len(words) == 0 {
		return "XX"
	}

	var initials strings.Builder
	for _, word := range words {
		if len(word) > 0 {
			// Take the first character and convert to uppercase
			char := strings.ToUpper(string(word[0]))
			// Only include alphabetic characters
			if char >= "A" && char <= "Z" {
				initials.WriteString(char)
			}
		}
		// Limit to maximum 3 initials
		if initials.Len() >= 3 {
			break
		}
	}

	// Ensure we have at least 2 characters
	result := initials.String()
	if len(result) < 2 {
		result = result + "X"
		if len(result) < 2 {
			result = "XX"
		}
	}

	return result
}

// codeExists checks if a project code already exists in the database
func (s *ProjectService) codeExists(code string) bool {
	// Use CodeExistsIncludingDeleted to check both active and soft-deleted projects
	// This prevents code conflicts with soft-deleted projects due to unique index constraint
	return s.ProjectRepo.CodeExistsIncludingDeleted(context.Background(), code)
}

// validateProjectCanBeDeleted checks if a project can be safely deleted
// Projects cannot be deleted if they have approved timesheets or currently
// assigned employees
func (s *ProjectService) validateProjectCanBeDeleted(ctx context.Context, projectID uint) error {
	// Check if project has any approved timesheets
	filters := domain.TimesheetFilters{
		ProjectIDs:      []uint{projectID},
		TimesheetStatus: []domain.TimesheetStatus{domain.TimesheetStatusApproved},
		Limit:           1, // Just need to know if any exist
	}

	timesheets, err := s.getTimesheetRepo().List(ctx, filters)
	if err != nil {
		s.logger.Error("Failed to check for approved timesheets", "project_id", projectID, "error", err)
		return domain.NewInternalError(constants.MsgFailedToValidateProjectDeletionVN, err)
	}

	if len(timesheets) > 0 {
		return domain.NewValidationError(constants.MsgCannotDeleteProjectWithApprovedTimesheetsVN)
	}

	// Check for currently assigned employees
	assignments, err := s.ProjectEmployeeRepo.GetActiveAssignments(ctx, projectID)
	if err != nil {
		s.logger.Error("Failed to check for assigned employees", "project_id", projectID, "error", err)
		return domain.NewInternalError(constants.MsgFailedToValidateProjectDeletionVN, err)
	}
	if len(assignments) > 0 {
		return domain.NewValidationError(constants.MsgCannotDeleteProjectWithAssignedEmployeesVN)
	}

	return nil
}

// cascadeDeleteProjectRelations deletes all related entities for a project
// This includes timesheets and employee assignments
func (s *ProjectService) cascadeDeleteProjectRelations(ctx context.Context, projectID uint) error {
	s.logger.Info("Starting cascade deletion of project relations", "project_id", projectID)

	// Delete all timesheets for this project
	if err := s.deleteProjectTimesheets(ctx, projectID); err != nil {
		return fmt.Errorf("failed to delete project timesheets: %w", err)
	}

	// Delete all employee assignments for this project
	if err := s.deleteProjectEmployeeAssignments(ctx, projectID); err != nil {
		return fmt.Errorf("failed to delete project employee assignments: %w", err)
	}

	s.logger.Info("Completed cascade deletion of project relations", "project_id", projectID)
	return nil
}

// deleteProjectTimesheets removes all timesheets associated with a project
func (s *ProjectService) deleteProjectTimesheets(ctx context.Context, projectID uint) error {
	timesheetRepo := s.getTimesheetRepo()
	if timesheetRepo == nil {
		s.logger.Warn("Timesheet repository not available for cascade deletion", "project_id", projectID)
		return nil
	}

	if err := timesheetRepo.DeleteByProjectID(ctx, projectID); err != nil {
		return fmt.Errorf("failed to delete project timesheets: %w", err)
	}

	s.logger.Info("Deleted project timesheets", "project_id", projectID)
	return nil
}

// deleteProjectEmployeeAssignments removes all employee assignments for a project
func (s *ProjectService) deleteProjectEmployeeAssignments(ctx context.Context, projectID uint) error {
	if err := s.ProjectEmployeeRepo.DeleteByProjectID(ctx, projectID); err != nil {
		return fmt.Errorf("failed to delete project employee assignments: %w", err)
	}

	s.logger.Info("Deleted project employee assignments", "project_id", projectID)
	return nil
}

// getTimesheetRepo returns the timesheet repository
func (s *ProjectService) getTimesheetRepo() domain.TimesheetRepository {
	return s.TimesheetRepo
}
