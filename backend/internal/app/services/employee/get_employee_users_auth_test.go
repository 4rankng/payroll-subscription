package employee

import (
	"context"
	"testing"

	"api-server/internal/domain"
	"api-server/mocks"

	"github.com/golang/mock/gomock"
	"github.com/stretchr/testify/require"
)

// GetEmployeeUsers backs the in-memory fake from request_access_test.go with
// the list half of the repository, keyed like the rows map.
func (r *fakeEmployeeUserRepo) GetEmployeeUsers(_ context.Context, employeeID uint) ([]*domain.EmployeeUser, error) {
	var out []*domain.EmployeeUser
	for key, row := range r.rows {
		if key[0] == employeeID {
			out = append(out, row)
		}
	}
	return out, nil
}

// PAYSUB-26: GET /employees/:id/users leaks fullnames and emails, so only
// admin, the creator, or a granted user may read it. The route middleware's
// substring exclusion skips /users paths, making this service check the
// endpoint's authorization authority.
func TestGetEmployeeUsersAuthorization(t *testing.T) {
	newService := func(ctrl *gomock.Controller, employeeUserRepo *fakeEmployeeUserRepo, ownerID uint) (*EmployeePermissionService, *mocks.MockUserRepository) {
		employeeRepo := mocks.NewMockEmployeeRepository(ctrl)
		userRepo := mocks.NewMockUserRepository(ctrl)
		employeeRepo.EXPECT().GetByID(gomock.Any(), uint(31)).
			Return(&domain.Employee{ID: 31, Fullname: "Nguyễn Văn A", CreatedBy: ownerID}, nil)
		return &EmployeePermissionService{viewHiddenRepo: newFakeViewHiddenRepo(), 
			employeeRepo:     employeeRepo,
			employeeUserRepo: employeeUserRepo,
			userRepo:         userRepo,
			eventBus:         discardEventBus{},
		}, userRepo
	}

	t.Run("unrelated giamdoc is forbidden", func(t *testing.T) {
		ctrl := gomock.NewController(t)
		defer ctrl.Finish()

		service, userRepo := newService(ctrl, newFakeEmployeeUserRepo(), 9)
		userRepo.EXPECT().GetByID(gomock.Any(), uint(9)).Times(0) // must short-circuit before listing

		_, err := service.GetEmployeeUsers(context.Background(), 31, 77, string(domain.RoleGiamdoc))
		require.Error(t, err)
		require.Equal(t, "FORBIDDEN", err.(*domain.DomainError).Code)
	})

	t.Run("unrelated quanly with no claim row is forbidden", func(t *testing.T) {
		ctrl := gomock.NewController(t)
		defer ctrl.Finish()

		service, userRepo := newService(ctrl, newFakeEmployeeUserRepo(), 9)
		userRepo.EXPECT().GetByID(gomock.Any(), uint(9)).Times(0)

		_, err := service.GetEmployeeUsers(context.Background(), 31, 44, string(domain.RoleQuanly))
		require.Error(t, err)
		require.Equal(t, "FORBIDDEN", err.(*domain.DomainError).Code)
	})

	t.Run("creator reads the list", func(t *testing.T) {
		ctrl := gomock.NewController(t)
		defer ctrl.Finish()

		service, userRepo := newService(ctrl, newFakeEmployeeUserRepo(), 9)
		userRepo.EXPECT().GetByID(gomock.Any(), uint(9)).
			Return(&domain.User{ID: 9, Fullname: "Người tạo"}, nil)

		users, err := service.GetEmployeeUsers(context.Background(), 31, 9, string(domain.RoleQuanly))
		require.NoError(t, err)
		require.Len(t, users, 1, "creator appears as the virtual owner entry")
		require.Equal(t, uint(9), users[0].UserID)
	})

	t.Run("admin reads the list", func(t *testing.T) {
		ctrl := gomock.NewController(t)
		defer ctrl.Finish()

		service, userRepo := newService(ctrl, newFakeEmployeeUserRepo(), 9)
		userRepo.EXPECT().GetByID(gomock.Any(), uint(9)).
			Return(&domain.User{ID: 9, Fullname: "Người tạo"}, nil)

		users, err := service.GetEmployeeUsers(context.Background(), 31, 1, string(domain.RoleAdmin))
		require.NoError(t, err)
		require.Len(t, users, 1)
	})

	t.Run("granted user reads the list", func(t *testing.T) {
		ctrl := gomock.NewController(t)
		defer ctrl.Finish()

		employeeUserRepo := newFakeEmployeeUserRepo()
		employeeUserRepo.rows[[2]uint{31, 44}] = &domain.EmployeeUser{EmployeeID: 31, UserID: 44}
		service, userRepo := newService(ctrl, employeeUserRepo, 9)
		userRepo.EXPECT().GetByID(gomock.Any(), uint(9)).
			Return(&domain.User{ID: 9, Fullname: "Người tạo"}, nil)

		users, err := service.GetEmployeeUsers(context.Background(), 31, 44, string(domain.RoleQuanly))
		require.NoError(t, err)
		require.Len(t, users, 2, "owner entry plus the granted claim")
		require.Equal(t, uint(9), users[0].UserID, "owner entry comes first")
	})
}
