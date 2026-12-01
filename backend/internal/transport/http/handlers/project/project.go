package project

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"strconv"
	"time"

	"api-server/internal/app/dto"
	"api-server/internal/constants"
	"api-server/internal/domain"
	"api-server/internal/transport/http/helpers"
	"api-server/internal/transport/http/response"

	"github.com/gin-gonic/gin"

	"api-server/internal/app/services/payroll"
	"api-server/internal/app/services/project"
	"api-server/internal/app/services/timesheet"
	"api-server/internal/pkg/clock"
	"api-server/internal/pkg/timeutil"
)

// Helper function to convert ProjectWithEmployeeCount to ProjectResponse
func projectWithEmployeeCountToResponse(project *domain.ProjectWithEmployeeCount) dto.ProjectResponse {
	return dto.ProjectResponse{
		ID:               project.ID,
		ClientName:       project.ClientName,
		Name:             project.Name,
		Code:             project.Code,
		Description:      project.Description,
		OffDays:          project.OffDays,
		SalaryPeriodFrom: project.SalaryPeriodFrom,
		SalaryPeriodTo:   project.SalaryPeriodTo,
		EmployeeCount:    project.EmployeeCount,
		CreatedBy:        project.CreatedBy,
		CreatedAt:        project.CreatedAt,
		UpdatedAt:        project.UpdatedAt,
	}
}

// stampPartnerProjectFlags annotates quanly list rows with the two per-user
// view flags (PAYSUB-155): is_claimed — the project contributes at least one
// employee to this user's "Nhân viên của tôi" (the same predicate the
// scope=mine filter applies) — and can_open — the set form of
// CanUserAccessProject, so the UI can suppress navigation that would 403.
func (h *Handler) stampPartnerProjectFlags(ctx context.Context, responses []dto.ProjectResponse, userID uint) error {
	mineIDs, err := h.projectService.ListProjectIDsInUserView(ctx, userID)
	if err != nil {
		return err
	}
	openIDs, err := h.projectService.ListCanOpenProjectIDs(ctx, userID)
	if err != nil {
		return err
	}

	mineSet := make(map[uint]bool, len(mineIDs))
	for _, id := range mineIDs {
		mineSet[id] = true
	}
	openSet := make(map[uint]bool, len(openIDs))
	for _, id := range openIDs {
		openSet[id] = true
	}

	for i := range responses {
		claimed := mineSet[responses[i].ID]
		open := openSet[responses[i].ID]
		responses[i].IsClaimed = &claimed
		responses[i].CanOpen = &open
	}
	return nil
}

// Helper function to convert Project to ProjectResponse with zero employee count
func projectToResponse(project *domain.Project) dto.ProjectResponse {
	return dto.ProjectResponse{
		ID:               project.ID,
		ClientName:       project.ClientName,
		Name:             project.Name,
		Code:             project.Code,
		Description:      project.Description,
		OffDays:          project.OffDays,
		SalaryPeriodFrom: project.SalaryPeriodFrom,
		SalaryPeriodTo:   project.SalaryPeriodTo,
		EmployeeCount:    0, // Default to 0 when not calculated
		CreatedBy:        project.CreatedBy,
		CreatedAt:        project.CreatedAt,
		UpdatedAt:        project.UpdatedAt,
	}
}

// decodeSalaryPeriodDay reads one salary-period day-of-month update field
// sent as raw JSON: an absent key keeps the stored value (caller checks for
// nil raw), JSON null clears it, a number sets it. Values outside 1–31 are
// rejected with a Vietnamese validation message.
func decodeSalaryPeriodDay(raw json.RawMessage) (*int, error) {
	trimmed := bytes.TrimSpace(raw)
	if bytes.Equal(trimmed, []byte("null")) {
		return nil, nil
	}
	var day int
	if err := json.Unmarshal(trimmed, &day); err != nil {
		return nil, fmt.Errorf("ngày kỳ lương phải là số từ 1 đến 31")
	}
	if day < 1 || day > 31 {
		return nil, fmt.Errorf("ngày kỳ lương phải là số từ 1 đến 31")
	}
	return &day, nil
}

type Handler struct {
	logger                   *slog.Logger
	projectService           *project.ProjectService
	payrateService           *payroll.PayrateService
	timesheetService         *timesheet.TimesheetService
	projectEmployeeService   *project.ProjectEmployeeService
	projectPermissionService *project.ProjectPermissionService
	clock                    clock.Clock
}

func NewHandlerWithServices(
	projectService *project.ProjectService,
	payrateService *payroll.PayrateService,
	timesheetService *timesheet.TimesheetService,
	projectEmployeeService *project.ProjectEmployeeService,
	projectPermissionService *project.ProjectPermissionService,
	clk clock.Clock,
) *Handler {
	if clk == nil {
		clk = clock.New()
	}
	return &Handler{
		logger:                   slog.Default(),
		projectService:           projectService,
		payrateService:           payrateService,
		timesheetService:         timesheetService,
		projectEmployeeService:   projectEmployeeService,
		projectPermissionService: projectPermissionService,
		clock:                    clk,
	}
}

// Helper function to build comprehensive project response with related data
func (h *Handler) buildDetailedProjectResponse(ctx context.Context, project *domain.Project) (*dto.ProjectDetailedResponse, error) {
	response := &dto.ProjectDetailedResponse{
		ID:               project.ID,
		ClientName:       project.ClientName,
		Name:             project.Name,
		Code:             project.Code,
		Description:      project.Description,
		OffDays:          project.OffDays,
		SalaryPeriodFrom: project.SalaryPeriodFrom,
		SalaryPeriodTo:   project.SalaryPeriodTo,

		CreatedBy: project.CreatedBy,
		CreatedAt: project.CreatedAt,
		UpdatedAt: project.UpdatedAt,
	}

	// Get employee assignments if service is available
	if h.projectEmployeeService != nil {
		activeFilters := domain.ProjectEmployeeFilters{
			ProjectID: &project.ID,
		}

		// Use CountAssignments for accurate total (no Limit cap)
		activeEmployees, countErr := h.projectEmployeeService.CountAssignments(ctx, activeFilters)

		// Fetch assignments for position counts and recent employees
		listFilters := domain.ProjectEmployeeFilters{
			ProjectID: &project.ID,
			Limit:     1000,
			Offset:    0,
			SortBy:    "created_at",
			SortOrder: "desc",
		}

		if assignments, err := h.projectEmployeeService.ListAssignments(ctx, listFilters); err == nil && countErr == nil {
			positionCounts := make(map[string]int)
			var recentEmployees []dto.ProjectRecentEmployee

			// Deduplicate by employee — count position only from latest assignment
			seenEmployees := make(map[uint]bool)
			for i, assignment := range assignments {
				if seenEmployees[assignment.EmployeeID] {
					continue
				}
				seenEmployees[assignment.EmployeeID] = true
				positionCounts[assignment.Position]++

				if i < 5 {
					recentEmployees = append(recentEmployees, dto.ProjectRecentEmployee{
						EmployeeID: assignment.EmployeeID,
						FullName:   assignment.EmployeeName,
						Position:   assignment.Position,
						StartDate:  assignment.StartDate.Format("2006-01-02"),
					})
				}
			}

			var positions []dto.ProjectPositionCount
			for position, count := range positionCounts {
				positions = append(positions, dto.ProjectPositionCount{
					Position: position,
					Count:    count,
				})
			}

			response.EmployeeAssignments = &dto.ProjectEmployeeAssignments{
				TotalEmployees:  int(activeEmployees),
				Positions:       positions,
				RecentEmployees: recentEmployees,
			}
		}
	}

	// Get current payrate if service is available
	if h.payrateService != nil {
		if payrate, err := h.payrateService.GetActivePayrateByProjectAndDate(ctx, project.ID, h.clock.Now()); err == nil {
			// Parse payrate configuration
			config, _ := payrate.Payrate.Parse()

			response.CurrentPayrate = &dto.ProjectCurrentPayrate{
				ID:            payrate.ID,
				FromDate:      payrate.FromDate.Format("2006-01-02"),
				Configuration: config,
				Status:        "active", // Payrate status field no longer exists, using active default
			}
		}
	}

	// Get timesheet summary if service is available
	if h.timesheetService != nil && h.projectEmployeeService != nil {
		// Get the project's employees (assignments are open-ended now)
		activeFilters := domain.ProjectEmployeeFilters{
			ProjectID: &project.ID,
			Limit:     1000,
		}

		activeEmployees, err := h.projectEmployeeService.ListAssignments(ctx, activeFilters)
		if err != nil {
			// If we can't get currently working employees, skip timesheet summary
		} else {
			// Create map of currently working employee IDs
			activeEmployeeIDs := make(map[uint]bool)
			for _, emp := range activeEmployees {
				// Since we filtered by ActiveOnly, all these employees should be active
				activeEmployeeIDs[emp.EmployeeID] = true
			}

			// Get timesheets for the project
			now := h.clock.Now()
			monthStart := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, now.Location())

			filters := domain.TimesheetFilters{
				ProjectIDs: []uint{project.ID},
				FromDate:   &monthStart,
				ToDate:     &now,
				Limit:      1000,
			}

			if timesheets, err := h.timesheetService.ListTimesheets(ctx, filters); err == nil {
				totalTimesheets := 0
				pendingApproval := 0
				approvedCount := 0
				totalHours := 0.0
				totalAmount := int64(0)
				currentMonthHours := 0.0
				var lastEntryDate *string

				// Only include timesheets from currently working employees
				for _, ts := range timesheets {
					if !activeEmployeeIDs[ts.EmployeeID] {
						continue // Skip timesheets from non-working employees
					}

					totalTimesheets++

					switch ts.Status {
					case domain.TimesheetStatusPendingApproval:
						pendingApproval++
					case domain.TimesheetStatusApproved:
						approvedCount++
					}

					totalHours += ts.HoursWorked
					totalAmount += ts.Amount
					currentMonthHours += ts.HoursWorked

					// Update last entry date
					dateStr := ts.Date.Format("2006-01-02")
					if lastEntryDate == nil || dateStr > *lastEntryDate {
						lastEntryDate = &dateStr
					}
				}

				response.TimesheetSummary = &dto.ProjectTimesheetSummary{
					TotalTimesheets:   totalTimesheets,
					PendingApproval:   pendingApproval,
					ApprovedCount:     approvedCount,
					TotalHoursWorked:  totalHours,
					TotalAmountVND:    totalAmount,
					CurrentMonthHours: currentMonthHours,
					LastEntryDate:     lastEntryDate,
				}
			}
		}
	}

	// Financial summary: payout aggregates recomputed from the project's
	// timesheets. Receivables were removed with the customer-billing model.
	response.FinancialSummary = &dto.ProjectFinancialSummary{
		TotalPayoutVND:    project.TotalPayoutVND,
		PendingPayableVND: project.PendingPayableVND,
	}

	// Add recent activity (simplified - could be enhanced with audit logs)
	var recentActivity []dto.ProjectRecentActivity
	recentActivity = append(recentActivity, dto.ProjectRecentActivity{
		Type:        "project_updated",
		Description: "Project information was updated",
		Date:        project.UpdatedAt,
	})

	response.RecentActivity = recentActivity

	return response, nil
}

// CreateProject creates a new project
// @Summary Create a new project
// @Description Create a new project with the provided information
// @Tags projects
// @Accept json
// @Produce json
// @Param project body dto.CreateProjectRequest true "Project creation data"
// @Success 201 {object} dto.ProjectResponse
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /projects [post]
func (h *Handler) CreateProject(c *gin.Context) {
	var req dto.CreateProjectRequest
	if !helpers.BindJSON(c, &req) {
		return
	}

	// Get user ID from context (set by auth middleware)
	userID, exists := c.Get(constants.CtxUserID)
	if !exists {
		response.Forbidden(c, constants.MsgUserIDNotFoundInContextVN)
		return
	}

	// Create project model
	project := &domain.Project{
		ClientName: req.ClientName,
		Name:       req.Name,
		Code:       req.Code,
		CreatedBy:  userID.(uint),
	}
	if req.OffDays != nil {
		project.OffDays = *req.OffDays
	} else {
		project.OffDays = 0 // default: no fixed off days
	}
	project.SalaryPeriodFrom = req.SalaryPeriodFrom
	project.SalaryPeriodTo = req.SalaryPeriodTo

	createdProject, err := h.projectService.CreateProject(c.Request.Context(), project, userID.(uint))
	if err != nil {
		response.HandleDomainError(c, err)
		return
	}

	projectResponse := projectToResponse(createdProject)

	response.SuccessCreated(c, projectResponse, constants.MsgProjectCreatedSuccessfullyVN)
}

// GetProject retrieves a project by ID with comprehensive information
// @Summary Get a project by ID with comprehensive information
// @Description Get comprehensive project information including employee assignments, payrates, timesheets, and financial summary
// @Tags projects
// @Accept json
// @Produce json
// @Param id path int true "Project ID"
// @Success 200 {object} dto.ProjectDetailedResponse
// @Failure 400 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /projects/{id} [get]
func (h *Handler) GetProject(c *gin.Context) {
	id, ok := helpers.ParseIDParam(c, "id", constants.MsgInvalidProjectIDVN)
	if !ok {
		return
	}

	// Get basic project info first
	project, err := h.projectService.GetProject(c.Request.Context(), id)
	if err != nil {
		response.HandleDomainError(c, err)
		return
	}

	// If comprehensive services are available, build detailed response
	if h.timesheetService != nil || h.projectEmployeeService != nil {
		detailedResponse, err := h.buildDetailedProjectResponse(c.Request.Context(), project)
		if err != nil {
			response.InternalServerError(c, constants.MsgFailedToBuildComprehensiveResponseVN)
			return
		}
		response.Success(c, detailedResponse, constants.MsgProjectDetailsRetrievedSuccessfullyVN)
		return
	}

	// Fallback to basic response with employee count
	projectWithCount, err := h.projectService.GetProjectWithEmployeeCount(c.Request.Context(), id)
	if err != nil {
		response.HandleDomainError(c, err)
		return
	}

	projectResponse := projectWithEmployeeCountToResponse(projectWithCount)
	response.Success(c, projectResponse, constants.MsgProjectRetrievedSuccessfullyVN)
}

// ListProjects lists all projects with pagination and filtering
// @Summary List projects
// @Description Get a list of projects with pagination and filtering options
// @Tags projects
// @Accept json
// @Produce json
// @Param created_by query int false "Filter by creator user ID"
// @Param fromDate query string false "Filter by creation date from (YYYY-MM-DD)"
// @Param toDate query string false "Filter by creation date to (YYYY-MM-DD)"
// @Param search query string false "Search by project name, code, or client name"
// @Param page query int false "Page number" default(1)
// @Param pageSize query int false "Page size" default(100)
// @Param sort_by query string false "Sort by field" default(created_at)
// @Param sort_order query string false "Sort order (asc/desc)" default(desc)
// @Success 200 {object} dto.ListProjectsResponse
// @Failure 400 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /projects [get]
func (h *Handler) ListProjects(c *gin.Context) {
	filters := domain.ProjectFilters{
		Limit:     100, // default
		Offset:    0,   // default
		SortBy:    "created_at",
		SortOrder: "desc",
	}

	// Handle page/pageSize pagination (new model)
	page := 1
	if p := c.Query("page"); p != "" {
		if pageNum, err := strconv.Atoi(p); err == nil && pageNum > 0 {
			page = pageNum
		}
	}

	pageSize := 100
	if ps := c.Query("pageSize"); ps != "" {
		if size, err := strconv.Atoi(ps); err == nil && size > 0 && size <= 100 {
			pageSize = size
		}
	}

	// Convert to offset/limit for repository
	filters.Limit = pageSize
	filters.Offset = (page - 1) * pageSize

	if sortBy := c.Query("sort_by"); sortBy != "" {
		// Validate sortBy field to prevent SQL injection
		allowedSortFields := []string{
			"created_at", "updated_at", "name", "client_name", "code",
		}
		validSortBy := false
		for _, field := range allowedSortFields {
			if sortBy == field {
				validSortBy = true
				break
			}
		}
		if validSortBy {
			filters.SortBy = sortBy
		}
	}

	if sortOrder := c.Query("sort_order"); sortOrder != "" {
		if sortOrder == "asc" || sortOrder == "desc" {
			filters.SortOrder = sortOrder
		}
	}

	// Handle search
	if search := c.Query("search"); search != "" {
		filters.Search = search
	}

	if createdBy := c.Query("created_by"); createdBy != "" {
		if id, err := strconv.ParseUint(createdBy, 10, 64); err == nil {
			uid := uint(id)
			filters.CreatedBy = &uid
		}
	}

	// Handle date range filtering
	if fromDate := c.Query("fromDate"); fromDate != "" {
		if parsedDate, err := time.Parse("2006-01-02", fromDate); err == nil {
			filters.FromDate = &parsedDate
		}
	}

	if toDate := c.Query("toDate"); toDate != "" {
		if parsedDate, err := time.Parse("2006-01-02", toDate); err == nil {
			// Set to end of day for inclusive filtering
			endOfDay := timeutil.EndOfDay(parsedDate)
			filters.ToDate = &endOfDay
		}
	}

	// Apply partner role filtering - show both created and shared projects
	userRole := c.GetString(constants.CtxUserRole)
	isQuanly := userRole == string(domain.RoleQuanly)
	var quanlyID uint
	if isQuanly {
		userID, exists := c.Get(constants.CtxUserID)
		if !exists {
			response.Forbidden(c, constants.MsgUserIDNotFoundInContextVN)
			return
		}
		uid, ok := userID.(uint)
		if !ok {
			response.Forbidden(c, constants.MsgInvalidUserIDVN)
			return
		}
		quanlyID = uid

		// Partner-only scope=global mirrors GET /employees?scope=global
		// (PAYSUB-134): the "Nhân viên của tôi" claim picker composes the view
		// from any project team the claim API accepts, so the picker's pool is
		// the whole project list. Partner-only scope=mine (PAYSUB-155) is the
		// "Dự án của tôi" composition set: projects whose teams contribute at
		// least one employee to this quanly's employee view. The scoped
		// default (created + shared) stays the projects page's visibility rule.
		switch c.Query("scope") {
		case "global":
			// no access filter — whole table
		case "mine":
			filters.InUserViewOf = &uid
		default:
			filters.AccessibleBy = &uid
		}
	}

	projects, err := h.projectService.ListProjectsWithEmployeeCount(c.Request.Context(), filters)
	if err != nil {
		response.InternalServerError(c, constants.MsgFailedToListProjectsVN)
		return
	}

	total, err := h.projectService.CountProjects(c.Request.Context(), filters)
	if err != nil {
		response.InternalServerError(c, constants.MsgFailedToCountProjectsVN)
		return
	}

	var projectResponses []dto.ProjectResponse
	for _, project := range projects {
		projectResponses = append(projectResponses, projectWithEmployeeCountToResponse(project))
	}

	// PAYSUB-155: quanly rows carry per-user view flags, stamped AFTER the
	// service microcache so shared cache entries never bake another user's
	// flags in. is_claimed = the project contributes rows to this quanly's
	// "Nhân viên của tôi"; can_open = the project detail would not 403.
	if isQuanly {
		if err := h.stampPartnerProjectFlags(c.Request.Context(), projectResponses, quanlyID); err != nil {
			response.InternalServerError(c, constants.MsgFailedToListProjectsVN)
			return
		}
	}

	// Calculate pagination
	totalPages := (int(total) + pageSize - 1) / pageSize

	if len(projectResponses) == 0 {
		pagination := response.Pagination{
			Page:         page,
			PageSize:     pageSize,
			TotalPages:   totalPages,
			TotalRecords: int(total),
		}
		response.SuccessEmptyWithPagination(c, constants.MsgNoProjectsFoundVN, pagination)
		return
	}

	pagination := response.Pagination{
		Page:         page,
		PageSize:     pageSize,
		TotalPages:   totalPages,
		TotalRecords: int(total),
	}

	message := constants.MsgProjectsRetrievedSuccessfullyVN
	if page > 1 {
		message = fmt.Sprintf(constants.MsgPageOfProjectsRetrievedVN, page)
	}

	response.SuccessWithPagination(c, projectResponses, message, pagination)
}

// UpdateProject updates an existing project
// @Summary Update a project
// @Description Update project information
// @Tags projects
// @Accept json
// @Produce json
// @Param id path int true "Project ID"
// @Param project body dto.UpdateProjectRequest true "Project update data"
// @Success 200 {object} dto.ProjectResponse
// @Failure 400 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /projects/{id} [put]
func (h *Handler) UpdateProject(c *gin.Context) {
	id, ok := helpers.ParseIDParam(c, "id", constants.MsgInvalidProjectIDVN)
	if !ok {
		return
	}

	var req dto.UpdateProjectRequest
	if !helpers.BindJSON(c, &req) {
		return
	}

	userID, exists := c.Get(constants.CtxUserID)
	if !exists {
		response.Forbidden(c, constants.MsgUserIDNotFoundInContextVN)
		return
	}

	// Get existing project
	project, err := h.projectService.GetProject(c.Request.Context(), id)
	if err != nil {
		response.HandleDomainError(c, err)
		return
	}

	// Access control handled by middleware (ProjectPermissionService.CanUserAccessProject)

	// Update fields
	if req.ClientName != nil {
		project.ClientName = *req.ClientName
	}
	if req.Name != nil {
		project.Name = *req.Name
	}
	if req.Code != nil {
		project.Code = *req.Code
	}
	if req.Description != nil {
		project.Description = *req.Description
	}
	if req.OffDays != nil {
		project.OffDays = *req.OffDays
	}
	// Kỳ lương window: absent key keeps the stored value, null clears it,
	// a number sets it (1–31).
	if len(req.SalaryPeriodFrom) > 0 {
		decoded, decodeErr := decodeSalaryPeriodDay(req.SalaryPeriodFrom)
		if decodeErr != nil {
			response.BadRequest(c, decodeErr.Error())
			return
		}
		project.SalaryPeriodFrom = decoded
	}
	if len(req.SalaryPeriodTo) > 0 {
		decoded, decodeErr := decodeSalaryPeriodDay(req.SalaryPeriodTo)
		if decodeErr != nil {
			response.BadRequest(c, decodeErr.Error())
			return
		}
		project.SalaryPeriodTo = decoded
	}

	if err := h.projectService.UpdateProject(c.Request.Context(), project, userID.(uint)); err != nil {
		response.HandleDomainError(c, err)
		return
	}

	// Get updated project with employee count
	updatedProject, err := h.projectService.GetProjectWithEmployeeCount(c.Request.Context(), id)
	if err != nil {
		response.InternalServerError(c, constants.MsgFailedToGetUpdatedProjectVN)
		return
	}

	projectResponse := projectWithEmployeeCountToResponse(updatedProject)

	response.Success(c, projectResponse, constants.MsgProjectUpdatedSuccessfullyVN)
}

// DeleteProject deletes a project
// @Summary Delete a project
// @Description Delete a project by ID
// @Tags projects
// @Accept json
// @Produce json
// @Param id path int true "Project ID"
// @Success 204 "No Content"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /projects/{id} [delete]
func (h *Handler) DeleteProject(c *gin.Context) {
	id, ok := helpers.ParseIDParam(c, "id", constants.MsgInvalidProjectIDVN)
	if !ok {
		return
	}

	userID, exists := c.Get(constants.CtxUserID)
	if !exists {
		response.Forbidden(c, constants.MsgUserIDNotFoundInContextVN)
		return
	}

	// Access control handled by middleware (ProjectPermissionService.CanUserAccessProject)

	if err := h.projectService.DeleteProject(c.Request.Context(), id, userID.(uint)); err != nil {
		response.HandleDomainError(c, err)
		return
	}

	response.NoContent(c)
}
