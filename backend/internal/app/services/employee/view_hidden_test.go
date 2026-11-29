package employee

import (
	"context"
	"testing"

	"api-server/internal/domain"
	"api-server/mocks"

	"github.com/golang/mock/gomock"
	"github.com/stretchr/testify/require"
)

// PAYSUB-134: "Xóa khỏi danh sách của tôi" must work on EVERY row of the
// quanly's own view — created and project-visible rows leave through the
// view exclusion, not only claim rows.

func TestSelfReleaseHidesRowWithoutClaimFromOwnView(t *testing.T) {
	ctrl := gomock.NewController(t)
	defer ctrl.Finish()

	employeeRepo := mocks.NewMockEmployeeRepository(ctrl)
	userRepo := mocks.NewMockUserRepository(ctrl)
	employeeUserRepo := newFakeEmployeeUserRepo()
	viewHidden := newFakeViewHiddenRepo()
	events := &recordingEventBus{}

	service := &EmployeePermissionService{viewHiddenRepo: viewHidden,
		employeeRepo:     employeeRepo,
		employeeUserRepo: employeeUserRepo,
		userRepo:         userRepo,
		eventBus:         events,
	}

	// Employee created by someone else and merely project-visible — no claim
	// row backs the membership, yet the row must still leave the caller's view.
	employeeRepo.EXPECT().GetByID(gomock.Any(), uint(31)).Return(&domain.Employee{ID: 31, Fullname: "Nguyễn Văn A", CreatedBy: 9}, nil)

	err := service.RevokeEmployeeAccess(context.Background(), 31, 44, 44, string(domain.RoleQuanly))
	require.NoError(t, err)
	require.True(t, viewHidden.hidden[[2]uint{31, 44}], "row must be excluded from the caller's own view")
	require.Empty(t, events.events, "no claim row existed, so no revoke audit event")
}

func TestSelfReleaseDoesNotHideOtherUsersViews(t *testing.T) {
	ctrl := gomock.NewController(t)
	defer ctrl.Finish()

	employeeRepo := mocks.NewMockEmployeeRepository(ctrl)
	userRepo := mocks.NewMockUserRepository(ctrl)
	employeeUserRepo := newFakeEmployeeUserRepo()
	employeeUserRepo.rows[[2]uint{31, 44}] = &domain.EmployeeUser{EmployeeID: 31, UserID: 44}
	viewHidden := newFakeViewHiddenRepo()
	events := &recordingEventBus{}

	service := &EmployeePermissionService{viewHiddenRepo: viewHidden,
		employeeRepo:     employeeRepo,
		employeeUserRepo: employeeUserRepo,
		userRepo:         userRepo,
		eventBus:         events,
	}

	// The creator (user 9) revokes partner B's grant — an access revocation,
	// never a change to anyone's view composition.
	employeeRepo.EXPECT().GetByID(gomock.Any(), uint(31)).Return(&domain.Employee{ID: 31, Fullname: "Nguyễn Văn A", CreatedBy: 9}, nil)
	userRepo.EXPECT().GetByID(gomock.Any(), uint(9)).Return(&domain.User{ID: 9, Fullname: "Chủ tạo", Role: domain.RoleQuanly}, nil)

	err := service.RevokeEmployeeAccess(context.Background(), 31, 44, 9, string(domain.RoleQuanly))
	require.NoError(t, err)
	require.Empty(t, viewHidden.hidden, "an admin/creator revoke must not exclude rows from any view")
}

func TestClaimProjectUnhidesTeamAndReleaseHidesIt(t *testing.T) {
	ctrl := gomock.NewController(t)
	defer ctrl.Finish()

	employeeRepo := mocks.NewMockEmployeeRepository(ctrl)
	userRepo := mocks.NewMockUserRepository(ctrl)
	employeeUserRepo := newFakeEmployeeUserRepo()
	projectEmployeeRepo := mocks.NewMockProjectEmployeeRepository(ctrl)
	viewHidden := newFakeViewHiddenRepo()
	events := &recordingEventBus{}

	service := &EmployeePermissionService{viewHiddenRepo: viewHidden,
		employeeRepo:        employeeRepo,
		employeeUserRepo:    employeeUserRepo,
		projectEmployeeRepo: projectEmployeeRepo,
		userRepo:            userRepo,
		eventBus:            events,
	}

	// The team was removed from the view earlier ("Gỡ dự án" or row remove).
	viewHidden.hidden[[2]uint{31, 44}] = true
	viewHidden.hidden[[2]uint{32, 44}] = true

	projectEmployeeRepo.EXPECT().GetByProject(gomock.Any(), uint(7)).Return([]*domain.ProjectEmployee{
		{EmployeeID: 31}, {EmployeeID: 32},
	}, nil).Times(2)
	// Claim grants + release audits each fetch the employee; the audit actor
	// lookup runs once per published event.
	employeeRepo.EXPECT().GetByID(gomock.Any(), uint(31)).Return(&domain.Employee{ID: 31, Fullname: "A", CreatedBy: 9}, nil).Times(2)
	employeeRepo.EXPECT().GetByID(gomock.Any(), uint(32)).Return(&domain.Employee{ID: 32, Fullname: "B", CreatedBy: 9}, nil).Times(2)
	userRepo.EXPECT().GetByID(gomock.Any(), uint(44)).Return(&domain.User{ID: 44, Fullname: "Quản lý B", Role: domain.RoleQuanly}, nil).AnyTimes()

	claimed, already, err := service.ClaimProjectEmployees(context.Background(), 7, 44, string(domain.RoleQuanly))
	require.NoError(t, err)
	require.Equal(t, 2, claimed)
	require.Equal(t, 0, already)
	require.Empty(t, viewHidden.hidden, "'+ Thêm dự án' must bring the whole team back into the view")

	// "Gỡ dự án": the whole team leaves the view and the claims drop.
	released, err := service.ReleaseProjectEmployees(context.Background(), 7, 44, string(domain.RoleQuanly))
	require.NoError(t, err)
	require.Equal(t, 2, released)
	require.True(t, viewHidden.hidden[[2]uint{31, 44}] && viewHidden.hidden[[2]uint{32, 44}],
		"'Gỡ dự án' must exclude the project team from the caller's view")
}

func TestRequestAccessUnhidesRemovedRow(t *testing.T) {
	ctrl := gomock.NewController(t)
	defer ctrl.Finish()

	employeeRepo := mocks.NewMockEmployeeRepository(ctrl)
	userRepo := mocks.NewMockUserRepository(ctrl)
	employeeUserRepo := newFakeEmployeeUserRepo()
	viewHidden := newFakeViewHiddenRepo()
	events := &recordingEventBus{}

	service := &EmployeePermissionService{viewHiddenRepo: viewHidden,
		employeeRepo:     employeeRepo,
		employeeUserRepo: employeeUserRepo,
		userRepo:         userRepo,
		eventBus:         events,
	}

	// The row was removed from the view; "yêu cầu quản lý lại từ 'Tất cả NV'"
	// must bring it back even for an own creation (grant would be a no-op).
	viewHidden.hidden[[2]uint{31, 44}] = true
	employeeRepo.EXPECT().GetByID(gomock.Any(), uint(31)).Return(&domain.Employee{ID: 31, Fullname: "A", CreatedBy: 44}, nil)

	already, err := service.RequestEmployeeAccess(context.Background(), 31, 44, string(domain.RoleQuanly))
	require.NoError(t, err)
	require.True(t, already)
	require.Empty(t, viewHidden.hidden, "re-request must clear the view exclusion")
}
