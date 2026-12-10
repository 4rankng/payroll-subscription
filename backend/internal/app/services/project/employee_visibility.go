package project

import (
	"context"
	"log/slog"

	employeeapp "api-server/internal/app/services/employee"
	"api-server/internal/domain"
)

// ProjectRosterVisibility states which employees of a project roster the user
// may see. Limited=false means the full roster; Limited=true restricts the
// roster to AccessibleEmployeeIDs (employees explicitly granted to the user).
// HiddenEmployeeIDs lists the rows the user removed from their own view
// (employee_view_hidden, PAYSUB-134); roster endpoints subtract them for
// quanly regardless of Limited.
type ProjectRosterVisibility struct {
	Limited               bool
	AccessibleEmployeeIDs map[uint]bool
	HiddenEmployeeIDs     map[uint]bool
}

// EmployeeVisibilityService owns the roster-visibility rule previously inlined
// in the project-employees list handler: quanly users with full project access
// see the whole roster; quanly without it see only employees granted to them;
// every other role sees the full roster (route authorization still applies).
type EmployeeVisibilityService struct {
	projectPermission  *ProjectPermissionService
	employeePermission *employeeapp.EmployeePermissionService
	logger             *slog.Logger
}

func NewEmployeeVisibilityService(
	projectPermission *ProjectPermissionService,
	employeePermission *employeeapp.EmployeePermissionService,
	logger *slog.Logger,
) *EmployeeVisibilityService {
	return &EmployeeVisibilityService{
		projectPermission:  projectPermission,
		employeePermission: employeePermission,
		logger:             logger,
	}
}

// ResolveForProject decides roster visibility for one user on one project.
func (s *EmployeeVisibilityService) ResolveForProject(ctx context.Context, projectID, userID uint, role string) (*ProjectRosterVisibility, error) {
	if role != string(domain.RoleQuanly) {
		return &ProjectRosterVisibility{}, nil
	}

	// Fetch once for every quanly: rows hidden from the user's own view leave
	// the roster whether access is full or limited.
	hiddenIDs, err := s.employeePermission.ListViewHiddenEmployeeIDs(ctx, userID)
	if err != nil {
		s.logger.ErrorContext(ctx, "Failed to list view-hidden employee IDs",
			"user_id", userID,
			"error", err,
		)
		return nil, err
	}
	hidden := make(map[uint]bool, len(hiddenIDs))
	for _, empID := range hiddenIDs {
		hidden[empID] = true
	}

	// Full project access (creator or explicit project_users grant) means the
	// quanly sees all employees; otherwise only the granted subset.
	canModify, err := s.projectPermission.CanUserModifyProject(ctx, projectID, userID)
	if err != nil {
		s.logger.ErrorContext(ctx, "Failed to check project modify permission",
			"project_id", projectID,
			"user_id", userID,
			"error", err,
		)
		return nil, err
	}
	if canModify {
		return &ProjectRosterVisibility{HiddenEmployeeIDs: hidden}, nil
	}

	grantedEmployeeIDs, err := s.employeePermission.GetAccessibleEmployeeIDs(ctx, userID)
	if err != nil {
		s.logger.ErrorContext(ctx, "Failed to get accessible employee IDs",
			"user_id", userID,
			"error", err,
		)
		return nil, err
	}

	accessible := make(map[uint]bool, len(grantedEmployeeIDs))
	for _, empID := range grantedEmployeeIDs {
		accessible[empID] = true
	}
	return &ProjectRosterVisibility{Limited: true, AccessibleEmployeeIDs: accessible, HiddenEmployeeIDs: hidden}, nil
}
