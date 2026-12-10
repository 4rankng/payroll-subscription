package employee

import (
	"context"
	"strings"

	"api-server/internal/app/services/audit"
	"api-server/internal/constants"
	"api-server/internal/domain"
	"api-server/internal/infra/observability"
)

// EmployeePermissionService handles employee access management
type EmployeePermissionService struct {
	employeeRepo        domain.EmployeeRepository
	employeeUserRepo    domain.EmployeeUserRepository
	projectEmployeeRepo domain.ProjectEmployeeRepository
	userRepo            domain.UserRepository
	viewHiddenRepo      domain.EmployeeViewHiddenRepository
	eventBus            domain.EventBus
	cache               domain.CacheServiceUseCase
}

// NewEmployeePermissionService creates a new employee permission service
func NewEmployeePermissionService(
	employeeRepo domain.EmployeeRepository,
	employeeUserRepo domain.EmployeeUserRepository,
	projectEmployeeRepo domain.ProjectEmployeeRepository,
	userRepo domain.UserRepository,
	viewHiddenRepo domain.EmployeeViewHiddenRepository,
	eventBus domain.EventBus,
	cache domain.CacheServiceUseCase,
) *EmployeePermissionService {
	return &EmployeePermissionService{
		employeeRepo:        employeeRepo,
		employeeUserRepo:    employeeUserRepo,
		projectEmployeeRepo: projectEmployeeRepo,
		userRepo:            userRepo,
		viewHiddenRepo:      viewHiddenRepo,
		eventBus:            eventBus,
		cache:               cache,
	}
}

// invalidateEmployeeListCache drops the cached scoped employee list/count
// snapshots. Their cache key carries only the request filters, but the list
// content also depends on mutable visibility inputs — claim rows
// (employee_users), own-view hidden rows (employee_view_hidden) and project
// memberships — so every access mutation must drop them or partners read a
// stale roster for up to EmployeeListCacheTTL after the change. Visibility
// mutations also change which projects still contribute a non-hidden
// employee to the user's view (PAYSUB-155 mine scope), so the project
// list/count snapshots drop too.
func (s *EmployeePermissionService) invalidateEmployeeListCache(ctx context.Context) {
	if s.cache == nil {
		return
	}
	for _, pattern := range []string{"employees:all_projects*", "employees:count*", "projects:list*", "projects:count*"} {
		if err := s.cache.DeletePattern(ctx, pattern); err != nil {
			observability.GetLogger().Warn("failed to invalidate employee list cache", "pattern", pattern, "error", err)
		}
	}
}

// GrantEmployeeAccess grants employee access to a user
func (s *EmployeePermissionService) GrantEmployeeAccess(ctx context.Context, employeeID, userID, grantedBy uint, granterRole string) error {
	// Verify granter is employee creator or admin
	employee, err := s.employeeRepo.GetByID(ctx, employeeID)
	if err != nil {
		return err
	}

	// Admins can grant access to any employee, partners can only grant access to employees they created
	if granterRole != string(domain.RoleAdmin) && employee.CreatedBy != grantedBy {
		return domain.NewForbiddenError(constants.MsgOnlyEmployeeCreatorOrAdminCanGrantAccessVN)
	}

	// Check if user exists and is a partner
	user, err := s.userRepo.GetByID(ctx, userID)
	if err != nil {
		return err
	}

	// Only allow granting to partner role users
	if user.Role != domain.RoleQuanly {
		return domain.NewValidationError(constants.MsgCanOnlyGrantEmployeeAccessToPartnerVN)
	}

	// Prevent granting access to yourself
	if userID == employee.CreatedBy {
		return domain.NewValidationError(constants.MsgCannotGrantAccessToEmployeeCreatorVN)
	}

	// Check if access already exists
	existing, err := s.employeeUserRepo.GetByEmployeeAndUser(ctx, employeeID, userID)
	if err != nil {
		return err
	}
	if existing != nil {
		return domain.NewValidationError(constants.MsgUserAlreadyHasAccessToEmployeeVN)
	}

	// Grant access
	employeeUser := &domain.EmployeeUser{
		EmployeeID: employeeID,
		UserID:     userID,
		GrantedBy:  grantedBy,
	}

	if err := s.employeeUserRepo.Create(ctx, employeeUser); err != nil {
		return err
	}

	// An explicit grant re-admits the employee to the grantee's view even if
	// they had removed it earlier ("Xóa khỏi danh sách" is reversible).
	if err := s.viewHiddenRepo.Unhide(ctx, employeeID, userID); err != nil {
		return err
	}

	// Publish permission domain event for audit and notifications
	employeeName := strings.TrimSpace(employee.Fullname)

	if s.eventBus != nil {
		actorFullName := audit.GetActorFullName(ctx, s.userRepo, grantedBy)
		event := domain.NewEmployeeAccessGrantedEvent(ctx, employeeID, employeeName, "", 0, string(user.Role), grantedBy, actorFullName)
		if err := s.eventBus.Publish(ctx, event); err != nil {
			observability.GetLogger().Error("failed to publish EmployeeAccessGrantedEvent", "error", err)
		}
	}

	s.invalidateEmployeeListCache(ctx)

	return nil
}

// RequestEmployeeAccess lets a partner self-service claim management of an
// employee from the global pool: creates an employee_users row so the employee
// appears in the partner's scoped list (ApplyAccessControl shared branch).
// Idempotent — requesting an already-managed employee is a success, not an error.
func (s *EmployeePermissionService) RequestEmployeeAccess(ctx context.Context, employeeID, userID uint, requesterRole string) (alreadyManaged bool, err error) {
	employee, err := s.employeeRepo.GetByID(ctx, employeeID)
	if err != nil {
		return false, err
	}

	// Self-service claim is a partner feature; admins already see everything.
	if requesterRole != string(domain.RoleQuanly) {
		return false, domain.NewValidationError(constants.MsgOnlyPartnerCanRequestEmployeeAccessVN)
	}

	// Re-add contract ("yêu cầu quản lý lại từ 'Tất cả NV'"): clear any
	// view exclusion the requester placed on this employee, even when the
	// grant below turns out to be a no-op (own creations stay managed).
	if err := s.viewHiddenRepo.Unhide(ctx, employeeID, userID); err != nil {
		return false, err
	}
	// Unhide just made the row visible again in the requester's own view —
	// the cached scoped list must go now; both early returns below skip the
	// shared invalidation at the function tail.
	s.invalidateEmployeeListCache(ctx)

	// The creator already manages their own employee.
	if userID == employee.CreatedBy {
		return true, nil
	}

	// Idempotency: already-claimed employees succeed without a duplicate row.
	existing, err := s.employeeUserRepo.GetByEmployeeAndUser(ctx, employeeID, userID)
	if err != nil {
		return false, err
	}
	if existing != nil {
		return true, nil
	}

	employeeUser := &domain.EmployeeUser{
		EmployeeID: employeeID,
		UserID:     userID,
		// Self-grant: the requester is both grantee and granter, auditable as such.
		GrantedBy: userID,
	}

	if err := s.employeeUserRepo.Create(ctx, employeeUser); err != nil {
		return false, err
	}

	// Publish the same permission event as an explicit grant for audit trail.
	if s.eventBus != nil {
		employeeName := strings.TrimSpace(employee.Fullname)
		actorFullName := audit.GetActorFullName(ctx, s.userRepo, userID)
		event := domain.NewEmployeeAccessGrantedEvent(ctx, employeeID, employeeName, "", 0, requesterRole, userID, actorFullName)
		if err := s.eventBus.Publish(ctx, event); err != nil {
			observability.GetLogger().Error("failed to publish EmployeeAccessGrantedEvent", "error", err)
		}
	}

	return false, nil
}

// ClaimProjectEmployees gives the requesting quanly management of every
// actively assigned employee of a project in one action (PAYSUB-90): all of
// the project's employees enter "Nhân viên của tôi" with no approval step.
// Idempotent — already-managed employees (own creations and existing grants)
// are counted, not re-granted.
func (s *EmployeePermissionService) ClaimProjectEmployees(ctx context.Context, projectID, userID uint, requesterRole string) (claimed, alreadyManaged int, err error) {
	if requesterRole != string(domain.RoleQuanly) {
		return 0, 0, domain.NewValidationError(constants.MsgOnlyPartnerCanRequestEmployeeAccessVN)
	}

	assignments, err := s.projectEmployeeRepo.GetByProject(ctx, projectID)
	if err != nil {
		return 0, 0, err
	}

	// "+ Thêm dự án" re-add contract: the project's whole active team enters
	// "Nhân viên của tôi" — clear any view exclusions first so rows previously
	// removed from the view come back with their project.
	teamIDs := make([]uint, 0, len(assignments))
	for _, assignment := range assignments {
		teamIDs = append(teamIDs, assignment.EmployeeID)
	}
	if err := s.viewHiddenRepo.UnhideMany(ctx, teamIDs, userID); err != nil {
		return 0, 0, err
	}

	for _, assignment := range assignments {
		employee, err := s.employeeRepo.GetByID(ctx, assignment.EmployeeID)
		if err != nil {
			return claimed, alreadyManaged, err
		}

		// The creator already manages their own employee.
		if employee.CreatedBy == userID {
			alreadyManaged++
			continue
		}

		// Idempotency: already-claimed employees succeed without a duplicate row.
		existing, err := s.employeeUserRepo.GetByEmployeeAndUser(ctx, assignment.EmployeeID, userID)
		if err != nil {
			return claimed, alreadyManaged, err
		}
		if existing != nil {
			alreadyManaged++
			continue
		}

		if err := s.employeeUserRepo.Create(ctx, &domain.EmployeeUser{
			EmployeeID: assignment.EmployeeID,
			UserID:     userID,
			// Self-grant: the requester is both grantee and granter, auditable as such.
			GrantedBy: userID,
		}); err != nil {
			return claimed, alreadyManaged, err
		}
		claimed++

		if s.eventBus != nil {
			employeeName := strings.TrimSpace(employee.Fullname)
			actorFullName := audit.GetActorFullName(ctx, s.userRepo, userID)
			event := domain.NewEmployeeAccessGrantedEvent(ctx, assignment.EmployeeID, employeeName, "", 0, requesterRole, userID, actorFullName)
			if err := s.eventBus.Publish(ctx, event); err != nil {
				observability.GetLogger().Error("failed to publish EmployeeAccessGrantedEvent", "error", err)
			}
		}
	}

	s.invalidateEmployeeListCache(ctx)

	return claimed, alreadyManaged, nil
}

// ReleaseProjectEmployees removes the requesting quanly's claims on every
// employee of a project (PAYSUB-90 mirror of ClaimProjectEmployees): the
// project's employees leave "Nhân viên của tôi". Claims on employees of
// other projects are untouched.
func (s *EmployeePermissionService) ReleaseProjectEmployees(ctx context.Context, projectID, userID uint, requesterRole string) (released int, err error) {
	if requesterRole != string(domain.RoleQuanly) {
		return 0, domain.NewValidationError(constants.MsgOnlyPartnerCanRequestEmployeeAccessVN)
	}

	assignments, err := s.projectEmployeeRepo.GetByProject(ctx, projectID)
	if err != nil {
		return 0, err
	}

	// "Gỡ dự án" contract ("Toàn bộ nhân viên của dự án X sẽ rời khỏi 'Nhân
	// viên của tôi'"): the whole active team leaves the view — drop the
	// requester's claims and exclude the rows from their scoped list, so the
	// project's employees actually leave even when a row stays reachable via
	// creation or another grant. Reversible via "+ Thêm dự án".
	teamIDs := make([]uint, 0, len(assignments))
	for _, assignment := range assignments {
		teamIDs = append(teamIDs, assignment.EmployeeID)
	}
	if err := s.viewHiddenRepo.HideMany(ctx, teamIDs, userID); err != nil {
		return 0, err
	}

	for _, assignment := range assignments {
		existing, err := s.employeeUserRepo.GetByEmployeeAndUser(ctx, assignment.EmployeeID, userID)
		if err != nil {
			return released, err
		}
		if existing == nil {
			continue
		}

		if err := s.employeeUserRepo.Delete(ctx, assignment.EmployeeID, userID); err != nil {
			return released, err
		}
		released++

		if s.eventBus != nil {
			employee, err := s.employeeRepo.GetByID(ctx, assignment.EmployeeID)
			if err != nil {
				return released, err
			}
			employeeName := strings.TrimSpace(employee.Fullname)
			actorFullName := audit.GetActorFullName(ctx, s.userRepo, userID)
			event := domain.NewEmployeeAccessRevokedEvent(ctx, assignment.EmployeeID, employeeName, "", 0, userID, userID, actorFullName)
			if err := s.eventBus.Publish(ctx, event); err != nil {
				observability.GetLogger().Error("failed to publish EmployeeAccessRevokedEvent", "error", err)
			}
		}
	}

	s.invalidateEmployeeListCache(ctx)

	return released, nil
}

// RevokeEmployeeAccess revokes employee access from a user
func (s *EmployeePermissionService) RevokeEmployeeAccess(ctx context.Context, employeeID, userID, revokedBy uint, revokerRole string) error {
	employee, err := s.employeeRepo.GetByID(ctx, employeeID)
	if err != nil {
		return err
	}

	// Admins can revoke access on any employee; a creator on their own
	// employees; a quanly may additionally release their own claim row
	// (self-service remove from "Nhân viên của tôi", mirror of the claim).
	isSelfRelease := revokedBy == userID && revokerRole == string(domain.RoleQuanly)
	if revokerRole != string(domain.RoleAdmin) && employee.CreatedBy != revokedBy && !isSelfRelease {
		return domain.NewForbiddenError(constants.MsgOnlyEmployeeCreatorOrAdminCanRevokeAccessVN)
	}

	// Idempotent no-row contract: without an employee_users row there is
	// nothing to revoke — succeed silently and publish no event (the creator's
	// "owner" entry is virtual and never backed by a row).
	existing, err := s.employeeUserRepo.GetByEmployeeAndUser(ctx, employeeID, userID)
	if err != nil {
		return err
	}

	// Self-release doubles as "Xóa khỏi danh sách của tôi" (PAYSUB-134): the
	// row leaves the caller's own view even when no claim row backs it —
	// created and project-visible rows cannot leave through a claim drop
	// alone. Only the requester's own view is touched; other users' lists and
	// the employee record itself are never affected.
	if isSelfRelease {
		if err := s.viewHiddenRepo.Hide(ctx, employeeID, userID); err != nil {
			return err
		}
		// The hidden row leaves the caller's scoped list immediately — the
		// cached list snapshot must go too even when no claim row exists
		// (the shared invalidation below only runs for row-backed revokes).
		s.invalidateEmployeeListCache(ctx)
	}

	if existing == nil {
		return nil
	}

	// Revoke access (soft delete)
	if err := s.employeeUserRepo.Delete(ctx, employeeID, userID); err != nil {
		return err
	}

	// Publish permission domain event for audit and notifications; the event
	// carries the revoked target so the audit record states whom the revoke
	// removed (self-releases make actor and target the same person).
	employeeName := strings.TrimSpace(employee.Fullname)

	if s.eventBus != nil {
		actorFullName := audit.GetActorFullName(ctx, s.userRepo, revokedBy)
		event := domain.NewEmployeeAccessRevokedEvent(ctx, employeeID, employeeName, "", 0, userID, revokedBy, actorFullName)
		if err := s.eventBus.Publish(ctx, event); err != nil {
			observability.GetLogger().Error("failed to publish EmployeeAccessRevokedEvent", "error", err)
		}
	}

	s.invalidateEmployeeListCache(ctx)

	return nil
}

// ListClaimedEmployeeIDs returns the employee IDs a user manages via
// employee_users claims (not creator ownership). Drives the scoped-list
// is_claimed annotation for the self-service remove action.
func (s *EmployeePermissionService) ListClaimedEmployeeIDs(ctx context.Context, userID uint) ([]uint, error) {
	return s.employeeUserRepo.GetUserEmployees(ctx, userID)
}

// ListViewHiddenEmployeeIDs returns the employee IDs the user removed from
// their own "Nhân viên của tôi" view (PAYSUB-134).
func (s *EmployeePermissionService) ListViewHiddenEmployeeIDs(ctx context.Context, userID uint) ([]uint, error) {
	return s.viewHiddenRepo.ListHiddenIDs(ctx, userID)
}

// GetEmployeeUsers retrieves all users with access to an employee, including the owner.
// Object-level authorization: the list exposes fullnames and emails, so only
// admin, the employee creator, or a user already granted access to this
// employee may read it. The route middleware's substring exclusion skips
// /users paths from the per-employee access gate, so this check is the
// authority for the endpoint — not a redundant second layer.
func (s *EmployeePermissionService) GetEmployeeUsers(ctx context.Context, employeeID uint, callerID uint, callerRole string) ([]*domain.EmployeeUser, error) {
	// Get the employee to identify the owner
	employee, err := s.employeeRepo.GetByID(ctx, employeeID)
	if err != nil {
		return nil, err
	}

	if callerRole != string(domain.RoleAdmin) && employee.CreatedBy != callerID {
		granted, err := s.employeeUserRepo.GetByEmployeeAndUser(ctx, employeeID, callerID)
		if err != nil {
			return nil, err
		}
		if granted == nil {
			return nil, domain.NewForbiddenError(constants.MsgOnlyCreatorAdminOrGrantedUserCanViewEmployeeUsersVN)
		}
	}

	// Get users who were explicitly granted access
	explicitUsers, err := s.employeeUserRepo.GetEmployeeUsers(ctx, employeeID)
	if err != nil {
		return nil, err
	}

	// Check if the owner is already in the explicit users list
	ownerAlreadyIncluded := false
	for _, user := range explicitUsers {
		if user.UserID == employee.CreatedBy {
			ownerAlreadyIncluded = true
			break
		}
	}

	// If owner is not in the list, add them
	if !ownerAlreadyIncluded {
		// Get the owner user details
		owner, err := s.userRepo.GetByID(ctx, employee.CreatedBy)
		if err != nil {
			return nil, err
		}

		// Create an employee user entry for the owner
		ownerEmployeeUser := &domain.EmployeeUser{
			ID:         0, // This will be 0 to indicate it's a virtual entry for the owner
			EmployeeID: employeeID,
			UserID:     employee.CreatedBy,
			GrantedBy:  employee.CreatedBy, // Owner granted access to themselves
			CreatedAt:  employee.CreatedAt, // Use employee creation date
			User:       *owner,
		}

		// Add owner to the beginning of the list
		allUsers := make([]*domain.EmployeeUser, 0, len(explicitUsers)+1)
		allUsers = append(allUsers, ownerEmployeeUser)
		allUsers = append(allUsers, explicitUsers...)

		return allUsers, nil
	}

	return explicitUsers, nil
}

// CanUserAccessEmployee checks if a user can access an employee
func (s *EmployeePermissionService) CanUserAccessEmployee(ctx context.Context, employeeID, userID uint) (bool, error) {
	// Check if user is creator
	employee, err := s.employeeRepo.GetByID(ctx, employeeID)
	if err != nil {
		return false, err
	}

	if employee.CreatedBy == userID {
		return true, nil
	}

	// Check if user has been granted explicit access
	hasExplicitAccess, err := s.employeeUserRepo.HasAccess(ctx, employeeID, userID)
	if err != nil {
		return false, err
	}
	if hasExplicitAccess {
		return true, nil
	}

	// Check if employee is assigned to a project the user has access to
	return s.projectEmployeeRepo.HasAccessViaProject(ctx, employeeID, userID)
}

// CanUserDeleteEmployee checks if a user can delete an employee (only creator)

// Only creator can delete

// GetAccessibleEmployeeIDs returns all employee IDs that a user has access to
// This includes employees they created and employees they've been granted access to
func (s *EmployeePermissionService) GetAccessibleEmployeeIDs(ctx context.Context, userID uint) ([]uint, error) {
	// Get employee IDs user has been granted access to via employee_users table
	grantedEmployeeIDs, err := s.employeeUserRepo.GetUserEmployees(ctx, userID)
	if err != nil {
		return nil, err
	}

	return grantedEmployeeIDs, nil
}
