package project_employee

import (
	"log/slog"
	"strconv"

	"api-server/internal/app/dto"
	"api-server/internal/app/services/employee"
	"api-server/internal/app/services/project"
	"api-server/internal/constants"
	"api-server/internal/domain"
	"api-server/internal/transport/http/helpers"
	"api-server/internal/transport/http/response"

	"github.com/gin-gonic/gin"
)

type Handler struct {
	projectEmployeeService    *project.ProjectEmployeeService
	employeeService           *employee.EmployeeService
	projectService            *project.ProjectService
	employeeVisibility        *project.EmployeeVisibilityService
	employeePermissionService *employee.EmployeePermissionService
	logger                    *slog.Logger
}

func NewHandler(projectEmployeeService *project.ProjectEmployeeService, employeeService *employee.EmployeeService, projectService *project.ProjectService, employeeVisibility *project.EmployeeVisibilityService, employeePermissionService *employee.EmployeePermissionService, logger *slog.Logger) *Handler {
	return &Handler{
		projectEmployeeService:    projectEmployeeService,
		employeeService:           employeeService,
		projectService:            projectService,
		employeeVisibility:        employeeVisibility,
		employeePermissionService: employeePermissionService,
		logger:                    logger,
	}
}

func (h *Handler) ListProjectEmployees(c *gin.Context) {
	projectID, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		response.BadRequest(c, "Project ID must be a valid number")
		return
	}

	projectIDUint := uint(projectID)
	filters := domain.ProjectEmployeeFilters{
		ProjectID: &projectIDUint,
		Limit:     50,
		Offset:    0,
		SortBy:    "created_at",
		SortOrder: "desc",
	}

	// Handle page/pageSize pagination (new model). Bulk-fetch contract: this
	// endpoint legitimately serves large rosters in one call, so its cap is
	// declared explicitly instead of the default 100.
	p := helpers.ParsePaginationCapped(c, 50, 10000)
	page, pageSize := p.Page, p.PageSize

	// Add status filter
	if status := c.Query("status"); status != "" {
		filters.Status = status
	}

	// Add free-text search across denormalized employee fields
	filters.Search = c.Query("search")

	// Roster visibility: every quanly goes through the fetch-all + filter
	// branch so the requester's view-hidden rows (employee_view_hidden) are
	// subtracted; every other role uses DB-level pagination on the full
	// roster. The rule lives in the app layer so workers and schedulers can
	// reuse it.
	userRole := c.GetString(constants.CtxUserRole)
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

	visibility, err := h.employeeVisibility.ResolveForProject(c.Request.Context(), projectIDUint, uid, userRole)
	if err != nil {
		response.InternalServerError(c, constants.MsgFailedToListEmployeesVN)
		return
	}
	accessibleEmployeeIDs := visibility.AccessibleEmployeeIDs // Use map for O(1) lookup
	hasLimitedAccess := visibility.Limited

	// Quanly needs the in-memory branch: limited access filters to granted
	// rows, and every quanly also drops rows removed from their own view.
	// Other roles have no view-hidden rows and use DB-level pagination.
	if userRole == string(domain.RoleQuanly) {
		// Get all assignments for the project without pagination
		allFilters := filters
		allFilters.Limit = 10000 // Large limit to get all
		allFilters.Offset = 0

		assignments, err := h.projectEmployeeService.ListAssignments(c.Request.Context(), allFilters)
		if err != nil {
			response.InternalServerError(c, constants.MsgFailedToListEmployeesVN)
			return
		}

		// Filter assignments: limited access keeps only granted rows, and the
		// requester's own-view hidden rows always drop.
		var filteredAssignments []*domain.ProjectEmployee
		for _, assignment := range assignments {
			if hasLimitedAccess && !accessibleEmployeeIDs[assignment.EmployeeID] {
				continue
			}
			if visibility.HiddenEmployeeIDs[assignment.EmployeeID] {
				continue
			}
			filteredAssignments = append(filteredAssignments, assignment)
		}

		// Apply pagination to filtered results
		total := int64(len(filteredAssignments))
		startIdx := (page - 1) * pageSize
		endIdx := startIdx + pageSize

		if startIdx >= len(filteredAssignments) {
			startIdx = len(filteredAssignments)
			endIdx = len(filteredAssignments)
		} else if endIdx > len(filteredAssignments) {
			endIdx = len(filteredAssignments)
		}

		paginatedAssignments := filteredAssignments[startIdx:endIdx]

		// Build response
		var assignmentResponses []dto.ProjectEmployeeResponse
		for _, assignment := range paginatedAssignments {
			assignmentResponses = append(assignmentResponses, dto.ProjectEmployeeResponse{
				ID:              assignment.ID,
				ProjectID:       assignment.ProjectID,
				EmployeeID:      assignment.EmployeeID,
				EmployeeName:    assignment.EmployeeName,
				EmployeeCCCD:    assignment.EmployeeCCCD,
				EmployeeCode:    assignment.EmployeeCode,
				Position:        assignment.Position,
				StartDate:       assignment.StartDate,
				PaymentSchedule: assignment.PaymentSchedule,
				CreatedBy:       assignment.CreatedBy,
				CreatedAt:       assignment.CreatedAt,
				UpdatedAt:       assignment.UpdatedAt,
			})
		}

		// Calculate pagination
		totalPages := (int(total) + pageSize - 1) / pageSize

		if len(assignmentResponses) == 0 {
			pagination := response.Pagination{
				Page:         page,
				PageSize:     pageSize,
				TotalPages:   totalPages,
				TotalRecords: int(total),
			}
			response.SuccessEmptyWithPagination(c, "No project employees found", pagination)
			return
		}

		pagination := response.Pagination{
			Page:         page,
			PageSize:     pageSize,
			TotalPages:   totalPages,
			TotalRecords: int(total),
		}

		message := "Project employees retrieved successfully"
		if page > 1 {
			message = "Page " + strconv.Itoa(page) + " of project employees retrieved successfully"
		}

		response.SuccessWithPagination(c, assignmentResponses, message, pagination)
		return
	}

	// User has full access - use normal pagination at DB level
	filters.Limit = pageSize
	filters.Offset = (page - 1) * pageSize

	assignments, err := h.projectEmployeeService.ListAssignments(c.Request.Context(), filters)
	if err != nil {
		response.InternalServerError(c, constants.MsgFailedToListEmployeesVN)
		return
	}

	total, err := h.projectEmployeeService.CountAssignments(c.Request.Context(), filters)
	if err != nil {
		response.InternalServerError(c, constants.MsgFailedToCountEmployeesVN)
		return
	}

	var assignmentResponses []dto.ProjectEmployeeResponse
	for _, assignment := range assignments {
		employeeName := assignment.Employee.Fullname
		if employeeName == "" {
			employeeName = assignment.EmployeeName
		}

		employeeCCCD := assignment.Employee.CCCD
		if employeeCCCD == "" {
			employeeCCCD = assignment.EmployeeCCCD
		}

		assignmentResponses = append(assignmentResponses, dto.ProjectEmployeeResponse{
			ID:              assignment.ID,
			ProjectID:       assignment.ProjectID,
			EmployeeID:      assignment.EmployeeID,
			EmployeeName:    employeeName,
			EmployeeCCCD:    employeeCCCD,
			EmployeeCode:    assignment.EmployeeCode,
			Position:        assignment.Position,
			StartDate:       assignment.StartDate,
			PaymentSchedule: assignment.PaymentSchedule,
			CreatedBy:       assignment.CreatedBy,
			CreatedAt:       assignment.CreatedAt,
			UpdatedAt:       assignment.UpdatedAt,
		})
	}

	// Calculate pagination
	totalPages := (int(total) + pageSize - 1) / pageSize

	if len(assignmentResponses) == 0 {
		pagination := response.Pagination{
			Page:         page,
			PageSize:     pageSize,
			TotalPages:   totalPages,
			TotalRecords: int(total),
		}
		response.SuccessEmptyWithPagination(c, "No project employees found", pagination)
		return
	}

	pagination := response.Pagination{
		Page:         page,
		PageSize:     pageSize,
		TotalPages:   totalPages,
		TotalRecords: int(total),
	}

	message := "Project employees retrieved successfully"
	if page > 1 {
		message = "Page " + strconv.Itoa(page) + " of project employees retrieved successfully"
	}

	response.SuccessWithPagination(c, assignmentResponses, message, pagination)
}
